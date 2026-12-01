'use strict'

/**
 * 脚本启动器独立运行时（不进任务中心）。
 *
 * - 自己维护运行记录、日志、取消
 * - 内部运行：捕获 stdout/stderr，支持 PROGRESS / RESULT 协议
 * - 新窗口：detached 独立控制台，等同双击
 * - 默认工作目录 = 工具安装目录
 */

const { EventEmitter } = require('node:events')
const { spawn, execFile, execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')

const MAX_LOGS = 800

class ScriptRunner extends EventEmitter {
  constructor({ installDir, appRoot }) {
    super()
    this.installDir = installDir
    this.appRoot = appRoot
    this.jobs = new Map()
    this.children = new Map()
    this.timer = null
  }

  summary(job) {
    return {
      id: job.id,
      name: job.name,
      path: job.path,
      mode: job.mode,
      status: job.status,
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      exitCode: job.exitCode,
      error: job.error,
      progress: job.progress,
      logs: job.logs.length,
    }
  }

  list() {
    return [...this.jobs.values()].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)).map((job) => this.summary(job))
  }

  getLogs(id, offset = 0) {
    const job = this.jobs.get(id)
    return job ? { lines: job.logs.slice(offset), total: job.logs.length } : { lines: [], total: 0 }
  }

  scheduleChanged() {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.emit('changed', this.list())
    }, 120)
  }

  log(job, line, stream = 'out') {
    job.logs.push({ t: Date.now(), stream, line })
    if (job.logs.length > MAX_LOGS) job.logs.splice(0, job.logs.length - MAX_LOGS)
    this.emit('log', { id: job.id, stream, line })
    this.scheduleChanged()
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
        this.scheduleChanged()
        return
      } catch {
        /* 普通日志 */
      }
    }
    if (line.startsWith('RESULT ')) {
      try {
        job.result = JSON.parse(line.slice(7))
        return
      } catch {
        /* 普通日志 */
      }
    }
    this.log(job, line)
  }

  attach(job, child) {
    // Windows 批处理 / PowerShell 默认按系统 ANSI（中文是 GBK）输出，
    // 直接按 UTF-8 解码会乱码；JS/Python 等仍按 UTF-8。
    const ext = path.extname(job.path || '').toLowerCase()
    const useGbk = process.platform === 'win32' && ['.bat', '.cmd', '.ps1'].includes(ext)
    const bind = (stream, name) => {
      if (!stream) return
      let decoder
      try {
        decoder = new TextDecoder(useGbk ? 'gbk' : 'utf-8')
      } catch {
        decoder = new TextDecoder('utf-8')
      }
      let buffer = ''
      stream.on('data', (chunk) => {
        buffer += decoder.decode(chunk, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) this.handleLine(job, line)
      })
      stream.on('end', () => {
        buffer += decoder.decode()
        if (buffer.trim()) this.handleLine(job, buffer.trim())
      })
      stream.on('error', (err) => this.log(job, `[${name}] ${err.message}`, 'err'))
    }
    bind(child.stdout, 'stdout')
    bind(child.stderr, 'stderr')
  }

  run({ name, path: scriptPath, args = [], cwd, window: windowMode = false }) {
    if (!scriptPath || !fs.existsSync(scriptPath)) {
      throw new Error(`脚本不存在：${scriptPath || '(空)'}`)
    }

    const ext = path.extname(scriptPath).toLowerCase()
    const safeArgs = Array.isArray(args) ? args.map(String) : []
    const workDir = cwd || this.installDir || path.dirname(scriptPath)
    const env = { ...process.env }

    let command = scriptPath
    let commandArgs = safeArgs
    let useShell = false

    if (ext === '.ps1') {
      command = 'powershell.exe'
      commandArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...(windowMode ? ['-NoExit'] : []), '-File', scriptPath, ...safeArgs]
    } else if (ext === '.bat' || ext === '.cmd') {
      const quote = (value) => (/[\s"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)
      command = `"${scriptPath}"${safeArgs.length ? ' ' + safeArgs.map(quote).join(' ') : ''}`
      commandArgs = []
      useShell = true
    } else if (ext === '.mjs' || ext === '.js' || ext === '.cjs') {
      command = process.execPath
      commandArgs = [scriptPath, ...safeArgs]
      env.ELECTRON_RUN_AS_NODE = '1'
    } else if (ext === '.py') {
      command = 'python'
      commandArgs = [scriptPath, ...safeArgs]
    }

    const job = {
      id: crypto.randomUUID(),
      name: name || path.basename(scriptPath),
      path: scriptPath,
      mode: windowMode ? 'window' : 'internal',
      status: 'running',
      startedAt: new Date().toISOString(),
      endedAt: null,
      exitCode: null,
      error: null,
      progress: { percent: 0, message: windowMode ? '新窗口运行中' : '启动中' },
      logs: [],
      result: null,
    }
    this.jobs.set(job.id, job)

    if (windowMode) {
      this.log(job, `在新窗口运行：${scriptPath}`)
      this.log(job, '输出在独立控制台窗口里，本页只记录启动与退出。')
      // Electron 是 GUI 进程，直接 spawn 控制台程序不会分配窗口。
      // 写一个 GBK 编码的临时 .cmd（不是 UTF-8），再用 start 创建控制台；
      // cmd 默认按系统 ANSI(GBK) 解析批处理，UTF-8 会把中文路径变乱码。
      const quote = (value) => `"${String(value).replace(/"/g, '""')}"`
      const argsLine = safeArgs.map(quote).join(' ')
      const launchLine =
        ext === '.bat' || ext === '.cmd'
          ? `start "" ${quote(scriptPath)}${argsLine ? ` ${argsLine}` : ''}`
          : `start "" ${quote(command)} ${commandArgs.map(quote).join(' ')}`
      const launcher = path.join(os.tmpdir(), `nebula-window-${job.id}.cmd`)
      const content = `@echo off\r\ncd /d ${quote(workDir)}\r\n${launchLine}\r\n`
      const ps = [
        `$t = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(content, 'utf8').toString('base64')}'))`,
        `[IO.File]::WriteAllText(${JSON.stringify(launcher).replace(/"/g, "'")}, $t, [Text.Encoding]::GetEncoding(936))`,
      ].join('; ')
      const encoded = Buffer.from(ps, 'utf16le').toString('base64')
      execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
        windowsHide: true,
        timeout: 10000,
      })
      const child = spawn('cmd.exe', ['/d', '/c', launcher], {
        cwd: workDir,
        env,
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      })
      child.unref()
      this.children.set(job.id, child)
      child.on('error', (err) => this.finish(job, 'failed', err.message))
      child.on('exit', (code) => {
        this.finish(
          job,
          code === 0 ? 'succeeded' : 'failed',
          code === 0 ? '已在新窗口启动' : `新窗口启动失败，退出码 ${code}`,
          code,
        )
      })
      return this.summary(job)
    }

    this.log(job, `$ ${useShell ? command : `${command} ${commandArgs.join(' ')}`}`)
    const child = spawn(command, useShell ? undefined : commandArgs, {
      cwd: workDir,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...(useShell ? { shell: true } : {}),
    })
    this.children.set(job.id, child)
    this.attach(job, child)
    child.on('error', (err) => this.finish(job, 'failed', err.message))
    child.on('exit', (code) => this.finish(job, code === 0 ? 'succeeded' : 'failed', code === 0 ? null : `退出码 ${code}`, code))
    return this.summary(job)
  }

  finish(job, status, error = null, exitCode = null) {
    if (job.status === 'canceled' && status !== 'canceled') return
    job.status = status
    job.error = error
    job.exitCode = exitCode
    job.endedAt = new Date().toISOString()
    if (status === 'succeeded') job.progress = { percent: 100, message: '已完成' }
    this.log(job, `运行${status === 'succeeded' ? '完成' : status === 'canceled' ? '已取消' : '失败'}${error ? `：${error}` : ''}`)
    this.children.delete(job.id)
    this.scheduleChanged()
  }

  cancel(id) {
    const job = this.jobs.get(id)
    if (!job) return { ok: false, error: '记录不存在' }
    if (job.status !== 'running') return { ok: false, error: '已经结束' }
    job.status = 'canceled'
    job.error = '已取消'
    job.endedAt = new Date().toISOString()
    const child = this.children.get(id)
    if (child?.pid) {
      try {
        execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {})
      } catch {
        child.kill()
      }
    }
    this.log(job, '运行已取消')
    this.children.delete(id)
    this.scheduleChanged()
    return { ok: true }
  }

  clear() {
    for (const [id, job] of this.jobs) {
      if (job.status !== 'running') this.jobs.delete(id)
    }
    this.scheduleChanged()
    return { ok: true }
  }
}

module.exports = { ScriptRunner }
