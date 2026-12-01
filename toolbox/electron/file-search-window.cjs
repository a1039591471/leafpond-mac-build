'use strict'

/** 全盘搜索独立窗口。 */

const { BrowserWindow } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL } = require('node:url')

let searchWindow = null

function openFileSearchWindow({ appRoot, isDev }) {
  const icon = path.join(appRoot, 'electron', 'icon.png')

  if (searchWindow && !searchWindow.isDestroyed()) {
    if (searchWindow.isMinimized()) searchWindow.restore()
    searchWindow.show()
    searchWindow.focus()
    return { ok: true, focused: true }
  }

  searchWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: '全盘搜索',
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

  searchWindow.on('closed', () => {
    searchWindow = null
  })

  searchWindow.on('page-title-updated', (event) => {
    event.preventDefault()
    searchWindow.setTitle('全盘搜索')
  })

  if (isDev) {
    searchWindow.loadURL('http://127.0.0.1:5173/#/file-search-window')
  } else {
    searchWindow.loadURL(`${pathToFileURL(path.join(appRoot, 'dist', 'index.html')).toString()}#/file-search-window`)
  }

  return { ok: true, focused: false }
}

module.exports = { openFileSearchWindow }
