'use strict'

/**
 * Windows 底层键盘钩子：抢占 Alt+Space。
 * 钩子先于 RegisterHotKey 拿到按键，并返回 1 吞掉，所以即使别的程序注册了也能被我们唤起。
 * 非 Windows 返回 false，由调用方回退到 globalShortcut。
 */

const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

let child = null
let log = () => {}
let onTrigger = () => {}
let retryTimer = null
let stopped = false

function start({ appRoot, onTrigger: trigger, onLog }) {
  if (process.platform !== 'win32') return false
  log = onLog || (() => {})
  onTrigger = trigger || (() => {})
  stopped = false
  stopProcess()

  const script = path.join(appRoot, 'electron', 'hotkey-hook.ps1')
  if (!fs.existsSync(script)) {
    log('Alt+Space 钩子缺失：electron/hotkey-hook.ps1')
    return false
  }

  try {
    child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-ParentPid', String(process.pid)],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    )
  } catch (err) {
    log(`Alt+Space 钩子启动失败：${err.message}`)
    return false
  }

  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (data) => {
    const text = String(data)
    if (text.includes('ALT_SPACE')) onTrigger()
    if (text.includes('HOOK_FAILED')) log(`Alt+Space 钩子注册失败：${text.trim()}`)
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (data) => {
    const text = String(data).trim()
    if (text) log(`Alt+Space 钩子错误：${text.slice(0, 300)}`)
  })
  child.on('exit', () => {
    child = null
    if (!stopped) {
      // 意外退出时自动重启，避免热键永久失效
      retryTimer = setTimeout(() => {
        retryTimer = null
        if (!stopped) start({ appRoot, onTrigger, onLog: log })
      }, 2000)
    }
  })

  return true
}

function stopProcess() {
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = null
  }
  if (child) {
    const current = child
    child = null
    try {
      current.kill()
    } catch {
      /* ignore */
    }
  }
}

function stop() {
  stopped = true
  stopProcess()
}

function isRunning() {
  return Boolean(child)
}

module.exports = { start, stop, isRunning }
