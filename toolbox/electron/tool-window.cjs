'use strict'

/** 通用工具独立窗口：每个工具一个单例窗口，路由 #/tool-window/<id>。 */

const { BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')

const windows = new Map()

function openToolWindow({ id, name, appRoot, isDev }) {
  if (!id) return { ok: false, error: '缺少工具 ID' }
  const existing = windows.get(id)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    return { ok: true, focused: true }
  }

  const icon = path.join(appRoot, 'electron', 'icon.png')
  const title = name || id
  const window = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 900,
    minHeight: 620,
    title,
    icon: fs.existsSync(icon) ? icon : undefined,
    autoHideMenuBar: true,
    backgroundColor: '#05060a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  windows.set(id, window)
  window.on('closed', () => windows.delete(id))
  window.on('page-title-updated', (event) => {
    event.preventDefault()
    window.setTitle(title)
  })

  if (isDev) {
    window.loadURL(`http://127.0.0.1:5173/#/tool-window/${encodeURIComponent(id)}`)
  } else {
    window.loadURL(
      `${pathToFileURL(path.join(appRoot, 'dist', 'index.html')).toString()}#/tool-window/${encodeURIComponent(id)}`,
    )
  }

  return { ok: true, focused: false }
}

module.exports = { openToolWindow }
