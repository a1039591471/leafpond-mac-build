'use strict'

/**
 * 全局快捷搜索窗（Alt+Space）。
 *
 * - 独立小窗口，不占任务栏，失焦自动隐藏
 * - 搜索源：工具箱工具、动作、桌面/开始菜单快捷方式、（登录后）笔记、Everything（默认关闭）
 * - Everything 只在手动开启后才调用 es.exe
 */

const { BrowserWindow, globalShortcut, screen, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { execFile } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const altSpaceHook = require('./hotkey-hook.cjs')

let quickWindow = null
let appRootRef = null
let isDevRef = false
let shortcutsCache = { at: 0, items: [] }
let desktopDirRef = ''
let dataDirRef = ''
let currentAccelerator = ''
let config = { everything: false, esPath: '', everythingDir: '' }

const SHORTCUT_EXT = /\.(lnk|url|exe)$/i
const SHORTCUT_LIMIT = 500

function configFile() {
  return path.join(appRootRef ? path.join(appRootRef, '..') : process.cwd(), 'quick-config.json')
}

function loadConfig(dataDir) {
  try {
    const raw = fs.readFileSync(path.join(dataDir, 'quick-config.json'), 'utf8')
    config = { everything: false, esPath: '', everythingDir: '', ...JSON.parse(raw) }
  } catch {
    config = { everything: false, esPath: '', everythingDir: '' }
  }
  return config
}

function saveConfig(dataDir, patch) {
  config = { ...config, ...patch }
  try {
    fs.writeFileSync(path.join(dataDir, 'quick-config.json'), JSON.stringify(config, null, 2), 'utf8')
  } catch {
    /* ignore */
  }
  return config
}

function scanDir(dir, depth, out) {
  if (!dir || depth < 0 || out.length >= SHORTCUT_LIMIT) return
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (out.length >= SHORTCUT_LIMIT) return
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (/uninstall|卸载|temp|cache/i.test(entry.name)) continue
      scanDir(full, depth - 1, out)
    } else if (SHORTCUT_EXT.test(entry.name)) {
      const name = entry.name.replace(SHORTCUT_EXT, '')
      if (!name.trim()) continue
      out.push({ name, path: full, group: '快捷方式' })
    }
  }
}

function listShortcuts() {
  if (Date.now() - shortcutsCache.at < 15000 && shortcutsCache.items.length) return shortcutsCache.items
  const home = process.env.USERPROFILE || process.env.HOME || ''
  const dirs = [
    desktopDirRef || path.join(home, 'Desktop'),
    path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Desktop'),
    path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ]
  const items = []
  for (const dir of dirs) scanDir(dir, 2, items)
  shortcutsCache = { at: Date.now(), items }
  return items
}

function findEs() {
  if (config.esPath && fs.existsSync(config.esPath)) return config.esPath
  const candidates = [
    config.everythingDir ? path.join(config.everythingDir, 'es.exe') : '',
    'C:\\Program Files\\Everything\\es.exe',
    'C:\\Program Files (x86)\\Everything\\es.exe',
  ].filter(Boolean)
  return candidates.find((item) => fs.existsSync(item)) || ''
}

/** 绿色版 Everything 目录（仅用于展示状态，不会启动它） */
function findEverythingExe() {
  const candidates = [
    config.everythingDir ? path.join(config.everythingDir, 'Everything.exe') : '',
    config.esPath ? path.join(path.dirname(config.esPath), 'Everything.exe') : '',
    'C:\\Program Files\\Everything\\Everything.exe',
    'C:\\Program Files (x86)\\Everything\\Everything.exe',
  ].filter(Boolean)
  return candidates.find((item) => fs.existsSync(item)) || ''
}

/**
 * 只调用 es.exe 的搜索能力，结果返回给我们的弹窗。
 * 不启动、不唤起 Everything 界面；Everything 需要已经在后台运行。
 */
function searchEverything(query) {
  return new Promise((resolve) => {
    const es = findEs()
    if (!es) {
      resolve({ items: [], error: '未找到 es.exe，可选择 Everything 绿色版目录或指定 es.exe' })
      return
    }
    execFile(es, ['-n', '15', query], { timeout: 3000, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      if (err) {
        const notRunning = /IPC|not running|not found|找不到|failed/i.test(err.message)
        resolve({
          items: [],
          error: notRunning
            ? 'Everything 没在后台运行：请先启动 Everything（建议设为开机自启并最小化到托盘），本窗口只调用 es.exe 查询'
            : `Everything 搜索失败：${err.message}`,
        })
        return
      }
      const items = String(stdout)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 15)
        .map((file) => ({ name: path.basename(file), path: file, group: '文件' }))
      resolve({ items, error: '' })
    })
  })
}

function createQuickWindow() {
  const display = screen.getPrimaryDisplay()
  const width = 680
  const height = 460
  quickWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(display.workArea.x + (display.workArea.width - width) / 2),
    y: Math.round(display.workArea.y + display.workArea.height * 0.22),
    frame: false,
    resizable: false,
    movable: true,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    transparent: true,
    hasShadow: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'quick-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  quickWindow.setAlwaysOnTop(true, 'pop-up-menu')

  quickWindow.on('blur', () => {
    if (quickWindow && !quickWindow.isDestroyed() && !quickWindow.webContents.isDevToolsOpened()) {
      quickWindow.hide()
    }
  })

  if (isDevRef) {
    quickWindow.loadURL('http://127.0.0.1:5173/#/quick')
  } else {
    const index = path.join(appRootRef, 'dist', 'index.html')
    quickWindow.loadURL(`${pathToFileURL(index).toString()}#/quick`)
  }

  quickWindow.on('closed', () => {
    quickWindow = null
  })
}

function showQuick() {
  if (!quickWindow || quickWindow.isDestroyed()) createQuickWindow()
  const display = screen.getPrimaryDisplay()
  quickWindow.setPosition(
    Math.round(display.workArea.x + (display.workArea.width - 680) / 2),
    Math.round(display.workArea.y + display.workArea.height * 0.22),
  )
  quickWindow.show()
  quickWindow.focus()
  quickWindow.webContents.focus()
  quickWindow.moveTop()
  quickWindow.webContents.send('quick:shown')
  // Windows 前台窗口切换有延迟，show/focus 后输入框偶尔拿不到焦点；
  // 再补一次，确保 Alt+Space 唤起后可以直接输入。
  setTimeout(() => {
    if (!quickWindow || quickWindow.isDestroyed() || !quickWindow.isVisible()) return
    quickWindow.focus()
    quickWindow.webContents.focus()
    quickWindow.webContents.send('quick:shown')
  }, 80)
}

function hideQuick() {
  if (quickWindow && !quickWindow.isDestroyed()) quickWindow.hide()
}

function toggleQuick() {
  if (quickWindow && !quickWindow.isDestroyed() && quickWindow.isVisible()) hideQuick()
  else showQuick()
}

function applyAccelerator(value) {
  globalShortcut.unregisterAll()
  if (value === 'Alt+Space') {
    // 底层钩子先截获并吞掉 Alt+Space，压过其他程序的注册；globalShortcut 只作兜底
    const hooked = altSpaceHook.start({
      appRoot: appRootRef,
      onTrigger: () => toggleQuick(),
      onLog: (message) => console.log(`[hotkey] ${message}`),
    })
    let registered = false
    try {
      registered = globalShortcut.register('Alt+Space', toggleQuick)
    } catch {
      /* ignore */
    }
    return { ok: hooked || registered, hooked, registered }
  }
  altSpaceHook.stop()
  try {
    return { ok: globalShortcut.register(value, toggleQuick), hooked: false }
  } catch {
    return { ok: false, hooked: false }
  }
}

function initQuick({ appRoot, isDev, dataDir, desktopDir }) {
  appRootRef = appRoot
  isDevRef = isDev
  desktopDirRef = desktopDir || ''
  dataDirRef = dataDir || ''
  loadConfig(dataDir)
  // 窗口按需创建：首次唤起时才建，避免启动时多一个隐藏页面

  const preferred = config.hotkey || 'Alt+Space'
  const candidates = [...new Set([preferred, 'Alt+Space', 'Control+Alt+Space', 'Control+Shift+Space'])]
  let accelerator = ''
  let hooked = false
  for (const item of candidates) {
    const result = applyAccelerator(item)
    if (result.ok) {
      accelerator = item
      hooked = Boolean(result.hooked)
      break
    }
  }
  currentAccelerator = accelerator
  return { registered: Boolean(accelerator), accelerator, hooked }
}

function getQuickAccelerator() {
  return currentAccelerator
}

/** 手动设置热键；返回是否注册成功 */
function setQuickHotkey(accelerator) {
  const value = String(accelerator || '').trim()
  if (!value) return { ok: false, error: '热键不能为空' }
  const previous = currentAccelerator
  const result = applyAccelerator(value)
  if (!result.ok) {
    if (previous) applyAccelerator(previous)
    return { ok: false, error: '该组合已被系统或其他程序占用（Alt+Space 走底层钩子，一般可抢占）' }
  }
  currentAccelerator = value
  if (dataDirRef) saveConfig(dataDirRef, { hotkey: value })
  return { ok: true, accelerator: value, hooked: Boolean(result.hooked) }
}

function disposeQuick() {
  altSpaceHook.stop()
  globalShortcut.unregisterAll()
  if (quickWindow && !quickWindow.isDestroyed()) quickWindow.destroy()
}

module.exports = {
  initQuick,
  getQuickAccelerator,
  setQuickHotkey,
  disposeQuick,
  toggleQuick,
  showQuick,
  hideQuick,
  listShortcuts,
  searchEverything,
  findEs,
  findEverythingExe,
  loadConfig,
  saveConfig,
  getConfig: () => config,
}
