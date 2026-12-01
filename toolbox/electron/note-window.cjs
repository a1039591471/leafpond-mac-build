'use strict'

/**
 * 网站便签独立窗口：加载本地 site-note（可单独部署的同一份静态站），
 * 通过自定义协议 site-note://app 打开，不联网、不依赖站点。
 */

const { BrowserWindow, protocol, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'site-note',
    privileges: { standard: true, secure: true, supportFetchAPI: true },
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
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

let noteWindow = null
let noteRoot = null
let protocolReady = false

function setNoteRoot(dir) {
  noteRoot = dir
}

function initNoteProtocol() {
  if (protocolReady) return
  protocolReady = true
  protocol.handle('site-note', (request) => {
    try {
      if (!noteRoot) return new Response('site-note 缺失', { status: 500 })
      const url = new URL(request.url)
      let pathname = decodeURIComponent(url.pathname)
      if (!pathname || pathname === '/') pathname = '/index.html'
      const file = path.normalize(path.join(noteRoot, pathname))
      if (!file.startsWith(path.normalize(noteRoot))) return new Response('forbidden', { status: 403 })
      if (!fs.existsSync(file)) return new Response('not found', { status: 404 })
      const data = fs.readFileSync(file)
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
      return new Response(data, { status: 200, headers: { 'content-type': type } })
    } catch (err) {
      return new Response(`加载失败：${err.message}`, { status: 500 })
    }
  })
}

function openNoteWindow({ appRoot, onLog }) {
  initNoteProtocol()
  const log = onLog || (() => {})

  if (noteWindow && !noteWindow.isDestroyed()) {
    if (noteWindow.isMinimized()) noteWindow.restore()
    noteWindow.show()
    noteWindow.focus()
    return { ok: true, focused: true }
  }

  noteWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 800,
    minHeight: 600,
    title: '网站便签',
    icon: fs.existsSync(path.join(appRoot, 'electron', 'icon.png'))
      ? path.join(appRoot, 'electron', 'icon.png')
      : undefined,
    autoHideMenuBar: true,
    backgroundColor: '#0b0d12',
    webPreferences: {
      preload: path.join(__dirname, 'note-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  noteWindow.on('closed', () => {
    noteWindow = null
  })

  noteWindow.on('page-title-updated', (event) => {
    event.preventDefault()
    noteWindow.setTitle('网站便签')
  })

  // 便签里的链接一律交给系统浏览器
  noteWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) || /^site-note:/i.test(url)) {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  noteWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    log(`网站便签加载失败：${code} ${description} ${url}`)
  })

  noteWindow.loadURL('site-note://app/index.html').catch((err) => log(`网站便签 loadURL 失败：${err.message}`))
  return { ok: true, focused: false }
}

function getNoteContents() {
  return noteWindow && !noteWindow.isDestroyed() ? noteWindow.webContents : null
}

module.exports = { setNoteRoot, initNoteProtocol, openNoteWindow, getNoteContents }
