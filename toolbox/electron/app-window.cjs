'use strict'

/**
 * 鲤鱼池 App 独立窗口。
 *
 * 不是 iframe / webview 加载远端网站，而是把 app 源码的 H5 构建产物
 * （clients/liyuchi-app/unpackage/dist/build/web）打进工具箱，通过自定义
 * 协议 liyuchi://app 在**独立 BrowserWindow** 里运行。
 *
 * 这样页面完全来自本地嵌入的源码构建，不依赖站点是否在线；
 * 登录仍然复用 App 自己的登录页与现有账号体系。
 */

const { BrowserWindow, protocol, session, app } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'liyuchi',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
])

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
}

function fileResponse(file) {
  const data = fs.readFileSync(file)
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
  return new Response(data, { status: 200, headers: { 'content-type': type } })
}

const PARTITION = 'persist:liyuchi-app'

// 从原桌面版迁移的默认窗口设置（electron-desktop/main.js：1180×820、全屏、同标题）
const DEFAULT_BOUNDS = { width: 1180, height: 820 }
const WINDOW_TITLE = '鲤鱼池捡落叶'

let appWindow = null
let webRoot = null
let protocolReady = false
let saveTimer = null

function stateFile() {
  return path.join(app.getPath('userData'), 'app-window.json')
}

function readWindowState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
  } catch {
    return null
  }
}

function saveWindowState() {
  if (!appWindow || appWindow.isDestroyed()) return
  try {
    const state = {
      bounds: appWindow.getNormalBounds(),
      fullScreen: appWindow.isFullScreen(),
    }
    fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2), 'utf8')
  } catch {
    /* 保存窗口设置失败不影响使用 */
  }
}

function scheduleSaveWindowState() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveWindowState, 400)
}

function setWebRoot(dir) {
  webRoot = dir
}

function initProtocol() {
  if (protocolReady) return
  protocolReady = true
  // 自定义协议必须注册在 App 窗口实际使用的 session 上（分区不同，默认 session 的 handler 不生效）
  const ses = session.fromPartition(PARTITION)
  ses.protocol.handle('liyuchi', async (request) => {
    try {
      if (!webRoot) return new Response('App 构建产物缺失', { status: 500 })
      const url = new URL(request.url)
      let pathname = decodeURIComponent(url.pathname)
      if (!pathname || pathname === '/') pathname = '/index.html'
      const file = path.normalize(path.join(webRoot, pathname))
      if (!file.startsWith(path.normalize(webRoot))) {
        return new Response('forbidden', { status: 403 })
      }
      if (!fs.existsSync(file)) {
        if (!path.extname(file)) return fileResponse(path.join(webRoot, 'index.html'))
        return new Response('not found', { status: 404 })
      }
      return fileResponse(file)
    } catch (err) {
      return new Response(`加载失败：${err.message}`, { status: 500 })
    }
  })
}

function resolveIcon(appRoot) {
  const icon = path.join(appRoot, 'electron', 'icon.png')
  return fs.existsSync(icon) ? icon : undefined
}

function openAppWindow({ appRoot, onLog }) {
  initProtocol()
  const log = onLog || (() => {})

  if (appWindow && !appWindow.isDestroyed()) {
    if (appWindow.isMinimized()) appWindow.restore()
    appWindow.show()
    appWindow.focus()
    return { ok: true, focused: true }
  }

  const saved = readWindowState()
  const bounds = saved?.bounds?.width ? saved.bounds : DEFAULT_BOUNDS
  appWindow = new BrowserWindow({
    ...bounds,
    minWidth: 960,
    minHeight: 640,
    fullscreen: saved ? Boolean(saved.fullScreen) : false,
    title: WINDOW_TITLE,
    icon: resolveIcon(appRoot),
    autoHideMenuBar: true,
    backgroundColor: '#0b0d12',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: PARTITION,
    },
  })

  appWindow.on('closed', () => {
    saveWindowState()
    appWindow = null
  })
  appWindow.on('resize', scheduleSaveWindowState)
  appWindow.on('move', scheduleSaveWindowState)
  appWindow.on('enter-full-screen', scheduleSaveWindowState)
  appWindow.on('leave-full-screen', scheduleSaveWindowState)

  // 原桌面版用 F11 切换全屏，这里保持同样的习惯
  appWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      appWindow.setFullScreen(!appWindow.isFullScreen())
      event.preventDefault()
    }
  })

  // 页面标题是 App 自己的（"新模板"），窗口标题固定显示原桌面版的标题
  appWindow.on('page-title-updated', (event) => {
    event.preventDefault()
    appWindow.setTitle(WINDOW_TITLE)
  })

  const load = () => {
    log(`App loadURL：liyuchi://app/index.html（root=${webRoot}）`)
    appWindow.loadURL('liyuchi://app/index.html').catch((err) => log(`App loadURL 失败：${err.message}`))
    setTimeout(() => {
      if (appWindow && !appWindow.isDestroyed()) {
        log(`App 当前 URL：${appWindow.webContents.getURL()}`)
      }
    }, 1500)
  }

  // 首次打开可能刚好在写 app-web（更新场景），失败时重试一次
  appWindow.webContents.on('did-finish-load', () => {
    log(`App 页面已加载：${appWindow.webContents.getURL()}`)
  })

  appWindow.webContents.on('render-process-gone', (_event, details) => {
    log(`App 页面进程退出：${details.reason}`)
  })

  appWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    log(`App 页面加载失败：${code} ${description} ${url}`)
    setTimeout(load, 800)
  })
  load()

  return { ok: true, focused: false }
}

function getAppContents() {
  return appWindow && !appWindow.isDestroyed() ? appWindow.webContents : null
}

function reloadAppWindow() {
  const contents = getAppContents()
  if (contents) contents.reload()
}

module.exports = { setWebRoot, initProtocol, openAppWindow, getAppContents, reloadAppWindow }
