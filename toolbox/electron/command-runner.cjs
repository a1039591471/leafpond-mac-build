'use strict'

/** 命令执行器：在系统里运行命令片段，内部捕获输出或开新控制台窗口。 */

const { spawn, execFileSync } = require('node:child_process')
const fsp = require('node:fs/promises')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')

const MAX_JOBS = 40
const MAX_LOGS = 1000

const SHELLS = {
  powershell: { label: 'PowerShell', exe: 'powershell.exe' },
  pwsh: { label: 'PowerShell 7', exe: 'pwsh.exe' },
  cmd: { label: 'CMD', exe: 'cmd.exe' },
  bash: { label: 'Bash', exe: 'bash.exe' },
}

function shellArgs(shell, command) {
  if (shell === 'cmd') return ['/d', '/s', '/c', command]
  if (shell === 'powershell') return ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command]
  if (shell === 'pwsh') return ['-NoProfile', '-Command', command]
  return ['-lc', command]
}

function writeAnsiFile(file, text) {
  const base64 = Buffer.from(text, 'utf8').toString('base64')
  const script = [
    `$t = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${base64}'))`,
    `[IO.File]::WriteAllText(${JSON.stringify(file).replace(/"/g, "'")}, $t, [Text.Encoding]::GetEncoding(936))`,
  ].join('; ')
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, timeout: 10000 },
  )
}

class CommandRunner {
  constructor({ dataDir, onLog, onChanged }) {
    this.dataDir = dataDir
    this.onLog = onLog || (() => {})
    this.onChanged = onChanged || (() => {})
    this.jobs = new Map()
    this.children = new Map()
    this.tempDir = path.join(dataDir, 'command-runner')
    fs.mkdirSync(this.tempDir, { recursive: true })
  }

  summary(job) {
    return {
      id: job.id,
      name: job.name,
      shell: job.shell,
      mode: job.mode,
      status: job.status,
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      exitCode: job.exitCode,
      error: job.error,
      logs: job.logs.length,
    }
  }

  list() {
    return [...this.jobs.values()]
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))
      .slice(0, MAX_JOBS)
      .map((job) => this.summary(job))
  }

  getLogs(id, offset = 0) {
    const job = this.jobs.get(id)
    return job ? { lines: job.logs.slice(offset), total: job.logs.length } : { lines: [], total: 0 }
  }

  log(job, line, stream = 'out') {
    if (job.logs.length >= MAX_LOGS) job.logs.splice(0, job.logs.length - MAX_LOGS + 1)
    job.logs.push({ t: Date.now(), stream, line })
    this.onChanged('log', { jobId: job.id, stream, line })
  }

  attach(job, child) {
    const useGbk = process.platform === 'win32' && (job.shell === 'cmd' || job.shell === 'powershell')
    const bind = (stream) => {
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
        for (const line of lines) this.log(job, line)
      })
      stream.on('end', () => {
        buffer += decoder.decode()
        if (buffer.trim()) this.log(job, buffer.trim())
      })
    }
    bind(child.stdout)
    bind(child.stderr)
  }

  finish(job, status, error = null, exitCode = null) {
    job.status = status
    job.error = error
    job.exitCode = exitCode
    job.endedAt = new Date().toISOString()
    this.children.delete(job.id)
    this.onChanged('changed', this.summary(job))
  }

  run({ name, command, shell = 'powershell', cwd, window: windowMode = false }) {
    const text = String(command || '').trim()
    if (!text) throw new Error('命令不能为空')
    const shellId = SHELLS[shell] ? shell : 'powershell'
    // 留空 = 用户目录，即从开始菜单打开 cmd 时的默认目录
    const defaultDir = process.env.USERPROFILE || os.homedir()
    const workDir = cwd && fs.existsSync(cwd) ? cwd : defaultDir
    const job = {
      id: crypto.randomUUID(),
      name: name || text.split(/\r?\n/)[0].slice(0, 60),
      command: text,
      shell: shellId,
      mode: windowMode ? 'window' : 'internal',
      status: 'running',
      startedAt: new Date().toISOString(),
      endedAt: null,
      exitCode: null,
      error: null,
      logs: [],
    }
    this.jobs.set(job.id, job)
    if (this.jobs.size > MAX_JOBS) {
      const oldest = [...this.jobs.values()].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1)).slice(MAX_JOBS)
      for (const item of oldest) this.jobs.delete(item.id)
    }
    this.log(job, `$ ${text}`)

    if (windowMode) {
      void this.launchWindow(job, text, shellId, workDir)
      return this.summary(job)
    }

    const exe = SHELLS[shellId].exe
    const child = spawn(exe, shellArgs(shellId, text), {
      cwd: workDir,
      env: process.env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    this.children.set(job.id, child)
    this.attach(job, child)
    child.on('error', (err) => this.finish(job, 'failed', err.message))
    child.on('exit', (code) => this.finish(job, code === 0 ? 'succeeded' : 'failed', code === 0 ? null : `退出码 ${code}`, code))
    return this.summary(job)
  }

  async launchWindow(job, command, shellId, workDir) {
    try {
      const stamp = job.id
      let scriptFile
      let launcherLine
      if (shellId === 'cmd') {
        scriptFile = path.join(this.tempDir, `cmd-${stamp}.cmd`)
        const body = `@echo off\r\n${command}\r\n`
        writeAnsiFile(scriptFile, body)
        launcherLine = `start "" cmd.exe /k "${scriptFile}"`
      } else if (shellId === 'bash') {
        scriptFile = path.join(this.tempDir, `bash-${stamp}.sh`)
        await fsp.writeFile(scriptFile, command, 'utf8')
        launcherLine = `start "" bash.exe -lc "bash '${scriptFile.replace(/'/g, "'\\''")}'"`
      } else {
        scriptFile = path.join(this.tempDir, `ps-${stamp}.ps1`)
        await fsp.writeFile(scriptFile, `\ufeff${command}\r\n`, 'utf8')
        const exe = shellId === 'pwsh' ? 'pwsh.exe' : 'powershell.exe'
        launcherLine = `start "" ${exe} -NoProfile -ExecutionPolicy Bypass -NoExit -File "${scriptFile}"`
      }
      const launcher = path.join(this.tempDir, `launch-${stamp}.cmd`)
      const body = `@echo off\r\ncd /d "${workDir}"\r\n${launcherLine}\r\n`
      writeAnsiFile(launcher, body)
      const child = spawn('cmd.exe', ['/d', '/c', launcher], {
        cwd: workDir,
        env: process.env,
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      })
      child.unref()
      this.children.set(job.id, child)
      child.on('error', (err) => this.finish(job, 'failed', err.message))
      child.on('exit', (code) => this.finish(job, code === 0 ? 'succeeded' : 'failed', code === 0 ? '已在新窗口启动' : `启动失败，退出码 ${code}`, code))
    } catch (err) {
      this.finish(job, 'failed', err.message || String(err))
    }
  }

  cancel(id) {
    const child = this.children.get(id)
    if (!child) return { ok: false, error: '任务不存在或已结束' }
    try {
      child.kill()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  clear() {
    for (const job of [...this.jobs.values()]) {
      if (job.status !== 'running') this.jobs.delete(job.id)
    }
    return { ok: true }
  }
}

module.exports = { CommandRunner, SHELLS }
