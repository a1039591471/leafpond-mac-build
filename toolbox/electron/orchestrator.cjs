'use strict'

/**
 * 任务编排器（主进程）
 *
 * 轻活：由渲染进程里的工具自己完成，不经过这里。
 * 重活：提交到本编排器，按组件类型分发：
 *   - node : 用应用自带的 Electron 以 Node 模式跑 workers/*.mjs
 *   - cli  : 执行外部命令（components.json 里声明）
 *   - http : 调用本地 HTTP 服务
 *
 * 统一负责：排队、并发上限、进度、日志、取消、历史。
 */

const { EventEmitter } = require('node:events')
const { spawn, execFile } = require('node:child_process')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const MAX_LOGS = 1200

const now = () => new Date().toISOString()
const uid = () => crypto.randomUUID()

class Orchestrator extends EventEmitter {
  constructor({ appRoot, installDir = '', maxConcurrent = 2 }) {
    super()
    this.appRoot = appRoot
    this.installDir = installDir
    this.maxConcurrent = maxConcurrent
    this.jobs = new Map()
    this.queue = []
    this.running = new Map()
    this.components = this.loadComponents()
    this.emitTimer = null
  }

  loadComponents() {
    const builtin = [
      {
        id: 'inline',
        name: '本机轻工具',
        kind: 'inline',
        heavy: false,
        description: 'JSON、哈希、正则、时间戳等，直接在界面里完成，不进队列。',
        capabilities: ['json', 'base64', 'hash', 'regex', 'text', 'color', 'uuid'],
      },
      {
        id: 'node-worker',
        name: 'Node 重活 Worker',
        kind: 'node',
        heavy: true,
        description: '用应用自带运行时跑 workers/*.mjs，适合批量文件处理。',
        capabilities: ['batch-hash'],
        script: 'workers/hash-folder.mjs',
      },
      {
        id: 'ollama',
        name: 'Ollama 本地服务',
        kind: 'http',
        heavy: true,
        description: '本地模型推理服务，探活地址 /api/tags。',
        capabilities: ['llm'],
        probeUrl: 'http://127.0.0.1:11434/api/tags',
      },
    ]

    let custom = []
    const configFile = path.join(this.appRoot, 'components.json')
    try {
      const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'))
      if (Array.isArray(parsed)) custom = parsed
    } catch {
      /* 没有自定义组件 */
    }

    const map = new Map()
    for (const component of [...builtin, ...custom]) {
      if (!component || !component.id) continue
      map.set(component.id, component)
    }
    return map
  }

  listComponents() {
    return [...this.components.values()].map((component) => ({
      ...component,
      jobs: [...this.jobs.values()].filter((job) => job.componentId === component.id).length,
    }))
  }

  summary(job) {
    return {
      id: job.id,
      componentId: job.componentId,
      title: job.title,
      status: job.status,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      exitCode: job.exitCode,
      error: job.error,
      progress: job.progress,
      input: job.input,
      result: job.result ?? null,
      logs: job.logs.length,
    }
  }

  listJobs() {
    return [...this.jobs.values()]
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .map((job) => this.summary(job))
  }

  getLogs(jobId, offset = 0) {
    const job = this.jobs.get(jobId)
    if (!job) return { lines: [], total: 0 }
    return { lines: job.logs.slice(offset), total: job.logs.length }
  }

  scheduleEmit() {
    if (this.emitTimer) return
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null
      this.emit('changed')
    }, 120)
  }

  log(job, line, stream = 'out') {
    job.logs.push({ t: Date.now(), stream, line })
    if (job.logs.length > MAX_LOGS) job.logs.splice(0, job.logs.length - MAX_LOGS)
    this.emit('log', { jobId: job.id, stream, line })
    this.scheduleEmit()
  }

  submit({ componentId, title, input = {} }) {
    const component = this.components.get(componentId)
    if (!component) throw new Error(`未知组件：${componentId}`)
    if (component.kind === 'inline') throw new Error('轻工具不需要进入任务队列')
    if (component.kind === 'node' && !fs.existsSync(path.join(this.appRoot, component.script))) {
      throw new Error(`找不到 worker 脚本：${component.script}`)
    }

    const job = {
      id: uid(),
      componentId,
      title: title || component.name,
      status: 'queued',
      createdAt: now(),
      startedAt: null,
      endedAt: null,
      exitCode: null,
      error: null,
      progress: { percent: 0, message: '排队中' },
      input,
      logs: [],
    }
    this.jobs.set(job.id, job)
    this.queue.push(job.id)
    this.log(job, `任务已入队 · 组件 ${component.name}`)
    this.scheduleEmit()
    this.pump()
    return this.summary(job)
  }

  pump() {
    while (this.running.size < this.maxConcurrent && this.queue.length > 0) {
      const id = this.queue.shift()
      const job = this.jobs.get(id)
      if (!job || job.status !== 'queued') continue
      this.start(job)
    }
  }

  start(job) {
    const component = this.components.get(job.componentId)
    job.status = 'running'
    job.startedAt = now()
    job.progress = { percent: 0, message: '启动中' }
    this.running.set(job.id, { job, child: null })
    this.log(job, `开始执行 · ${component.name}`)
    this.scheduleEmit()

    try {
      if (component.kind === 'node') this.runNode(job, component)
      else if (component.kind === 'cli') this.runCli(job, component)
      else if (component.kind === 'script') this.runScript(job, component)
      else if (component.kind === 'http') this.runHttp(job, component)
      else throw new Error(`不支持的组件类型：${component.kind}`)
    } catch (err) {
      this.finish(job, 'failed', err.message || String(err))
    }
  }

  handleLine(job, line) {
    if (!line) return
    if (line.startsWith('PROGRESS ')) {
      try {
        const data = JSON.parse(line.slice(9))
        job.progress = {
          percent: Math.max(0, Math.min(100, Number(data.percent) || 0)),
          message: data.message || job.progress.message,
        }
        this.scheduleEmit()
        return
      } catch {
        /* 不是合法进度行，按普通日志处理 */
      }
    }
    if (line.startsWith('RESULT ')) {
      try {
        job.result = JSON.parse(line.slice(7))
        return
      } catch {
        /* 忽略 */
      }
    }
    this.log(job, line)
  }

  attachStreams(job, child) {
    const bind = (stream, name) => {
      if (!stream) return
      let buffer = ''
      stream.setEncoding('utf8')
      stream.on('data', (chunk) => {
        buffer += chunk
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) this.handleLine(job, line)
      })
      stream.on('end', () => {
        if (buffer.trim()) this.handleLine(job, buffer.trim())
      })
      stream.on('error', (err) => this.log(job, `[${name}] ${err.message}`, 'err'))
    }
    bind(child.stdout, 'stdout')
    bind(child.stderr, 'stderr')
  }

  runNode(job, component) {
    const script = path.join(this.appRoot, component.script)
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    const child = spawn(process.execPath, [script, JSON.stringify(job.input)], {
      cwd: this.appRoot,
      env,
      windowsHide: true,
    })
    this.running.get(job.id).child = child
    this.attachStreams(job, child)
    child.on('error', (err) => this.finish(job, 'failed', err.message))
    child.on('exit', (code) => {
      if (job.status === 'canceled') return
      this.finish(job, code === 0 ? 'succeeded' : 'failed', code === 0 ? null : `退出码 ${code}`, code)
    })
  }

  runCli(job, component) {
    const input = job.input || {}
    const command = input.command || component.command
    const args = Array.isArray(input.args) ? input.args : component.args || []
    if (!command) throw new Error('CLI 组件缺少 command')

    const child = spawn(command, args, {
      cwd: input.cwd || component.cwd || this.appRoot,
      env: { ...process.env, ...(component.env || {}) },
      windowsHide: true,
    })
    this.running.get(job.id).child = child
    this.attachStreams(job, child)
    child.on('error', (err) => this.finish(job, 'failed', err.message))
    child.on('exit', (code) => {
      if (job.status === 'canceled') return
      this.finish(job, code === 0 ? 'succeeded' : 'failed', code === 0 ? null : `退出码 ${code}`, code)
    })
  }

  runScript(job, component) {
    const input = job.input || {}
    const scriptPath = input.path
    if (!scriptPath || !fs.existsSync(scriptPath)) {
      throw new Error(`脚本不存在：${scriptPath || '(空)'}`)
    }

    const ext = path.extname(scriptPath).toLowerCase()
    const args = Array.isArray(input.args) ? input.args.map(String) : []
    // 工作目录默认是工具安装目录（不是脚本所在目录）
    const cwd = input.cwd || this.installDir || path.dirname(scriptPath)
    const env = { ...process.env, ...(component.env || {}) }

    let command = scriptPath
    let commandArgs = args
    let useShell = false

    if (ext === '.ps1') {
      command = 'powershell.exe'
      commandArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args]
    } else if (ext === '.bat' || ext === '.cmd') {
      // cmd 的参数解析很挑：路径含空格时必须整体加引号，并且交给 shell 处理
      const quote = (value) => (/[\s"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
      command = `"${scriptPath}"${args.length ? ' ' + args.map(quote).join(' ') : ''}`
      commandArgs = []
      useShell = true
    } else if (ext === '.mjs' || ext === '.js' || ext === '.cjs') {
      command = process.execPath
      commandArgs = [scriptPath, ...args]
      env.ELECTRON_RUN_AS_NODE = '1'
    } else if (ext === '.py') {
      command = input.python || 'python'
      commandArgs = [scriptPath, ...args]
    }

    const display = useShell ? command : `${command} ${commandArgs.join(' ')}`

    // 新窗口模式：detached + 独立控制台，效果等同双击；日志不进任务中心
    if (input.window) {
      this.log(job, `在新窗口运行：${scriptPath}`)
      this.log(job, '输出在独立的控制台窗口里，本页只记录启动与退出状态。')
      job.progress = { percent: 0, message: '新窗口运行中' }
      const options = { cwd, env, detached: true, stdio: 'ignore', windowsHide: false }
      const child = useShell
        ? spawn(command, { ...options, shell: true })
        : spawn(command, commandArgs, options)
      child.unref()
      this.running.get(job.id).child = child
      child.on('error', (err) => this.finish(job, 'failed', err.message))
      child.on('exit', (code) => {
        if (job.status === 'canceled') return
        this.finish(job, code === 0 ? 'succeeded' : 'failed', code === 0 ? null : `退出码 ${code}`, code)
      })
      return
    }

    this.log(job, `$ ${display}`)
    const child = useShell
      ? spawn(command, { cwd, env, windowsHide: true, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn(command, commandArgs, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    this.running.get(job.id).child = child
    this.attachStreams(job, child)
    child.on('error', (err) => this.finish(job, 'failed', err.message))
    child.on('exit', (code) => {
      if (job.status === 'canceled') return
      this.finish(job, code === 0 ? 'succeeded' : 'failed', code === 0 ? null : `退出码 ${code}`, code)
    })
  }

  async runHttp(job, component) {
    const url = job.input.url || component.probeUrl
    const controller = new AbortController()
    this.running.get(job.id).controller = controller
    try {
      const response = await fetch(url, {
        method: job.input.method || 'GET',
        headers: { 'content-type': 'application/json' },
        body: job.input.body ? JSON.stringify(job.input.body) : undefined,
        signal: controller.signal,
      })
      const text = await response.text()
      this.log(job, `${response.status} ${text.slice(0, 2000)}`)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      job.result = { status: response.status, body: text.slice(0, 4000) }
      this.finish(job, 'succeeded')
    } catch (err) {
      if (job.status === 'canceled') return
      this.finish(job, 'failed', err.message || String(err))
    }
  }

  finish(job, status, error = null, exitCode = null) {
    if (job.status === 'canceled' && status !== 'canceled') return
    job.status = status
    job.error = error
    job.exitCode = exitCode
    job.endedAt = now()
    if (status === 'succeeded') job.progress = { percent: 100, message: '已完成' }
    this.log(job, `任务${status === 'succeeded' ? '完成' : status === 'canceled' ? '已取消' : '失败'}${error ? `：${error}` : ''}`)
    this.running.delete(job.id)
    this.scheduleEmit()
    this.pump()
  }

  cancel(jobId) {
    const job = this.jobs.get(jobId)
    if (!job) return { ok: false, error: '任务不存在' }
    if (job.status === 'queued') {
      job.status = 'canceled'
      job.endedAt = now()
      job.error = '已取消'
      this.queue = this.queue.filter((id) => id !== jobId)
      this.log(job, '任务已取消（未开始）')
      this.scheduleEmit()
      return { ok: true }
    }
    if (job.status !== 'running') return { ok: false, error: '任务已结束' }

    job.status = 'canceled'
    job.endedAt = now()
    job.error = '已取消'
    const running = this.running.get(jobId)
    if (running?.controller) running.controller.abort()
    if (running?.child?.pid) {
      try {
        execFile('taskkill', ['/pid', String(running.child.pid), '/T', '/F'], () => {})
      } catch {
        running.child.kill()
      }
    }
    this.log(job, '任务已取消')
    this.running.delete(jobId)
    this.scheduleEmit()
    this.pump()
    return { ok: true }
  }

  clearFinished() {
    for (const [id, job] of this.jobs) {
      if (job.status !== 'running' && job.status !== 'queued') this.jobs.delete(id)
    }
    this.scheduleEmit()
    return { ok: true }
  }

  async probe(componentId) {
    const component = this.components.get(componentId)
    if (!component) return { ok: false, error: '组件不存在' }
    if (component.kind === 'inline') return { ok: true, detail: '前端内置，无需探活' }
    if (component.kind === 'node') {
      const file = path.join(this.appRoot, component.script)
      return fs.existsSync(file)
        ? { ok: true, detail: `脚本就绪：${component.script}` }
        : { ok: false, error: `缺少 ${component.script}` }
    }
    if (component.kind === 'cli') {
      return new Promise((resolve) => {
        execFile('where', [component.command], (err) => {
          resolve(err ? { ok: false, error: `PATH 中找不到 ${component.command}` } : { ok: true, detail: '命令可用' })
        })
      })
    }
    if (component.kind === 'http') {
      try {
        const response = await fetch(component.probeUrl, { signal: AbortSignal.timeout(2500) })
        return { ok: response.ok, detail: `HTTP ${response.status}` }
      } catch (err) {
        return { ok: false, error: err.message || String(err) }
      }
    }
    return { ok: false, error: '未知类型' }
  }
}

module.exports = { Orchestrator }
