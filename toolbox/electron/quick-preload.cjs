'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('quickApi', {
  search: (query) => ipcRenderer.invoke('quick:search', { query }),
  open: (item) => ipcRenderer.invoke('quick:open', item),
  hide: () => ipcRenderer.invoke('quick:hide'),
  toggle: () => ipcRenderer.invoke('quick:toggle'),
  getConfig: () => ipcRenderer.invoke('quick:config'),
  setConfig: (patch) => ipcRenderer.invoke('quick:config:set', patch),
  pickEs: () => ipcRenderer.invoke('quick:pick-es'),
  pickEverythingDir: () => ipcRenderer.invoke('quick:pick-everything-dir'),
  indexStatus: () => ipcRenderer.invoke('index:status'),
  buildIndex: () => ipcRenderer.invoke('index:build'),
  onShown: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('quick:shown', handler)
    return () => ipcRenderer.removeListener('quick:shown', handler)
  },
})
