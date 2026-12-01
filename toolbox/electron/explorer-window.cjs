'use strict'

/** 资源管理器独立窗口。 */

const { BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')

let explorerWindow = null

function openExplorerWindow({ appRoot, isDev }) {
  const icon = path.join(appRoot, 'electron', 'icon.png')

  if (explorerWindow && !explorerWindow.isDestroyed()) {
    if (explorerWindow.isMinimized()) explorerWindow.restore()
    explorerWindow.show()
    explorerWindow.focus()
    return { ok: true, focused: true }
  }

  explorerWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1000,
    minHeight: 660,
    title: '资源管理器',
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

  explorerWindow.on('closed', () => {
    explorerWindow = null
  })

  explorerWindow.on('page-title-updated', (event) => {
    event.preventDefault()
    explorerWindow.setTitle('资源管理器')
  })

  if (isDev) {
    explorerWindow.loadURL('http://127.0.0.1:5173/#/explorer-window')
  } else {
    explorerWindow.loadURL(`${pathToFileURL(path.join(appRoot, 'dist', 'index.html')).toString()}#/explorer-window`)
  }

  return { ok: true, focused: false }
}

module.exports = { openExplorerWindow }
