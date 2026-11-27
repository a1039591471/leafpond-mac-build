const { contextBridge, ipcRenderer } = require('electron');

// 给渲染进程(H5)暴露一个极简 OCR 接口:传 dataURL(base64 图),返回识别文本。
// H5 的 config/ocr.js 会优先用它(Windows 系统 OCR),否则回退 Tesseract.js。
contextBridge.exposeInMainWorld('electronOCR', {
  recognize: (dataUrl) => ipcRenderer.invoke('ocr:recognize', dataUrl)
});

// 桌面便签桥 —— 主窗用:打开某来源便签 / 开机自启开关 / 接收"点便签卡片"跳转事件。
contextBridge.exposeInMainWorld('leafpondDesktop', {
  isElectron: true,
  openWidget: (source) => ipcRenderer.invoke('widget:open', source),       // source: 'library' | 'walk'
  getAutoStart: () => ipcRenderer.invoke('widget:getAutoStart'),
  setAutoStart: (on) => ipcRenderer.invoke('widget:setAutoStart', on),
  onOpenContent: (cb) => {
    const h = (_e, it) => { try { cb(it); } catch (e) {} };
    ipcRenderer.on('widget:open-content', h);
    return () => ipcRenderer.removeListener('widget:open-content', h);
  }
});

// 桌面便签桥 —— 便签窗自身用:回主程序打开内容 / 关闭本便签 / 开机自启。
contextBridge.exposeInMainWorld('widgetBridge', {
  openContent: (it) => ipcRenderer.invoke('widget:openContent', it),
  close: (source) => ipcRenderer.invoke('widget:close', source),
  getAutoStart: () => ipcRenderer.invoke('widget:getAutoStart'),
  setAutoStart: (on) => ipcRenderer.invoke('widget:setAutoStart', on)
});

// 专注锁定桥：番茄钟"锁定专注"开/关时调用。开启→拦截可拦全局热键 + kiosk 置顶 + 失焦夺回。
contextBridge.exposeInMainWorld('leafpondFocusLock', {
  set: (on) => ipcRenderer.invoke('focuslock:set', !!on)
});

// 自更新桥：渲染层(设置页"检测更新")调 check()，用 onStatus() 收事件，downloaded 后 install()。
contextBridge.exposeInMainWorld('electronUpdate', {
  check: () => ipcRenderer.invoke('update:check'),
  install: () => ipcRenderer.invoke('update:install'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  onStatus: (cb) => {
    const h = (_e, data) => { try { cb(data); } catch (e) {} };
    ipcRenderer.on('update:status', h);
    return () => ipcRenderer.removeListener('update:status', h);
  }
});
