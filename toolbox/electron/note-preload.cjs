'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('leafpondNotes', {
  status: () => ipcRenderer.invoke('notes:status'),
  load: () => ipcRenderer.invoke('notes:load'),
  save: (links) => ipcRenderer.invoke('notes:save', links),
  login: () => ipcRenderer.invoke('notes:login'),
  onAuthChanged: (callback) => {
    const handler = (_event, status) => callback(status)
    ipcRenderer.on('notes:auth-changed', handler)
    return () => ipcRenderer.removeListener('notes:auth-changed', handler)
  },
})
