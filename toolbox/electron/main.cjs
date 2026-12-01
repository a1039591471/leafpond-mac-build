'use strict'

const { app, BrowserWindow, ipcMain, Menu, shell, dialog, Tray, nativeImage } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { IncrementalUpdater } = require('./updater.cjs')
const { Orchestrator } = require('./orchestrator.cjs')
const { ScriptRunner } = require('./script-runner.cjs')
const { AuthStore } = require('./auth.cjs')
const { setWebRoot, initProtocol, openAppWindow, getAppContents, reloadAppWindow } = require('./app-window.cjs')
const { setNoteRoot, initNoteProtocol, openNoteWindow, getNoteContents } = require('./note-window.cjs')
const {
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
  getConfig: getQuickConfig,
  saveConfig: saveQuickConfig,
} = require('./quick-window.cjs')
const { Settings } = require('./settings.cjs')
const { FileIndex } = require('./file-index.cjs')
const { FileSearch } = require('./file-search.cjs')
const { VideoService } = require('./video.cjs')
const { DiskService } = require('./disk.cjs')
const { ExplorerService } = require('./explore.cjs')
const { OrganizerService } = require('./organizer.cjs')
const { FileNotesService } = require('./file-notes.cjs')
const { CommandRunner } = require('./command-runner.cjs')
const { SoftwareService } = require('./software.cjs')
const { openExplorerWindow } = require('./explorer-window.cjs')
const { openFileSearchWindow } = require('./file-search-window.cjs')
const { openToolWindow } = require('./tool-window.cjs')

const isDev = !app.isPackaged && process.env.NEBULA_DEV === '1'
const appRoot = app.isPackaged ? path.join(process.resourcesPath, 'app') : path.join(__dirname, '..')

// 鲤鱼池 App 的 H5 构建产物：打包时复制到 resources/app/app-web；开发态用源码目录
const bundledWeb = path.join(appRoot, 'app-web')
const devWeb = path.resolve(appRoot, '..', '..', 'clients', 'liyuchi-app', 'unpackage', 'dist', 'build', 'web')
setWebRoot(fs.existsSync(path.join(bundledWeb, 'index.html')) ? bundledWeb : devWeb)

// 网站便签：打包后在 dist/site-note，开发态读 public/site-note
const bundledNote = path.join(appRoot, 'dist', 'site-note')
const devNote = path.join(appRoot, 'public', 'site-note')
setNoteRoot(fs.existsSync(path.join(bundledNote, 'index.html')) ? bundledNote : devNote)

/* ---------------------------------------------------------------------------
 * 数据目录：默认放在安装目录下的 data\，随安装目录一起搬走/备份。
 * 收藏、主题、脚本列表（localStorage）、更新缓存、日志都在这里。
 * 如果安装目录不可写（例如装进了 Program Files 且没有权限），回退到
 * Electron 默认的用户数据目录，保证应用仍能启动。
 * ------------------------------------------------------------------------- */
const installDir = app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..')
const dataDir = path.join(installDir, 'data')
const defaultUserData = app.getPath('userData')
const dataDirExisted = fs.existsSync(dataDir)
let portableData = false

try {
  fs.mkdirSync(dataDir, { recursive: true })
  fs.accessSync(dataDir, fs.constants.W_OK)
  app.setPath('userData', dataDir)
  app.setPath('sessionData', dataDir)
  portableData = true
  // 目录是新建的：把旧版 %APPDATA% 里的收藏/主题/脚本迁过来
  migrateLegacyData(!dataDirExisted)
} catch (err) {
  console.error('[data] 安装目录不可写，回退到用户数据目录：', defaultUserData, err)
}

/** 日志固定写到 <数据目录>\logs\app.log */
function log(message) {
  try {
    const dir = path.join(app.getPath('userData'), 'logs')
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'app.log'), `[${new Date().toISOString()}] ${message}\n`, 'utf8')
  } catch {
    /* 日志失败不影响主流程 */
  }
}

/** 首次启用安装目录数据时，把旧版 %APPDATA% 里的收藏/脚本迁移过来 */
function migrateLegacyData(force = false) {
  if (!portableData || defaultUserData === dataDir) return
  try {
    if (!fs.existsSync(defaultUserData)) return
    if (!force && fs.readdirSync(dataDir).length > 0) return
    const skip = /(cache|Cache|Crashpad|blob_storage|Code Cache|GPUCache|DawnCache|ShaderCache)/i
    fs.cpSync(defaultUserData, dataDir, {
      recursive: true,
      filter: (src) => !skip.test(src),
    })
    log(`已从旧目录迁移数据：${defaultUserData} -> ${dataDir}`)
  } catch (err) {
    log(`旧数据迁移失败：${err.message}`)
  }
}


let pkg = { version: '0.0.0', updateFeed: '' }
try {
  pkg = require(path.join(appRoot, 'package.json'))
} catch {
  /* 打包环境缺失时退回默认值 */
}

const DEFAULT_LAN_FEED = 'http://192.168.2.165/app/toolbox/'
const DEFAULT_WAN_FEED = 'http://free.yhl.zone/app/toolbox/'

// 强制单线路（调试用）；正常情况走「局域网优先、外网兜底」
const forcedFeed = process.env.NEBULA_UPDATE_BASE || ''
const lanFeed = process.env.NEBULA_UPDATE_LAN || pkg.updateFeedLan || DEFAULT_LAN_FEED
const wanFeed = process.env.NEBULA_UPDATE_WAN || pkg.updateFeedWan || pkg.updateFeed || DEFAULT_WAN_FEED

let activeRoute = null // { url, kind: 'lan' | 'wan' | 'forced' }

async function probeFeed(url, timeoutMs = 1500) {
  try {
    const response = await fetch(`${url.replace(/\/+$/, '')}/manifest.json`, {
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    })
    return response.ok
  } catch {
    return false
  }
}

/** 每次检查更新都重新探测：先局域网，通了就用；不通再走外网 */
async function resolveFeed() {
  if (forcedFeed) {
    activeRoute = { url: forcedFeed, kind: 'forced' }
    return activeRoute
  }
  if (await probeFeed(lanFeed)) {
    activeRoute = { url: lanFeed, kind: 'lan' }
  } else {
    activeRoute = { url: wanFeed, kind: 'wan' }
  }
  log(`更新线路：${activeRoute.kind} · ${activeRoute.url}`)
  return activeRoute
}

let win = null
let updater = null
let orchestrator = null
let scriptRunner = null
let auth = null
let quickHotkey = ''
let settings = null
let tray = null
let hiddenForIndex = false
let isQuitting = false
let trayHintShown = false
let fileIndex = null
let fileSearch = null
let videoService = null
let diskService = null
let explorerService = null
let organizerService = null
let fileNotes = null
let commandRunner = null
let softwareService = null
const iconCache = new Map()

async function fileIcon(file) {
  if (!file) return ''
  if (iconCache.has(file)) return iconCache.get(file)
  let source = file
  try {
    if (/\.lnk$/i.test(file)) {
      const link = shell.readShortcutLink(file)
      const raw = link.icon || link.target || file
      source = String(raw).split(',')[0].replace(/^"|"$/g, '') || file
    } else if (/\.url$/i.test(file)) {
      const text = fs.readFileSync(file, 'utf8')
      const match = text.match(/^IconFile=(.+)$/im)
      if (match) source = match[1].trim()
    }
  } catch {
    source = file
  }
  try {
    const image = await app.getFileIcon(source, { size: 'normal' })
    const url = image.isEmpty() ? '' : image.toDataURL()
    if (iconCache.size < 800) iconCache.set(file, url)
    return url
  } catch {
    return ''
  }
}

/* 鲤鱼池站点：局域网优先，公网兜底（只用于「App 页面」内嵌） */
const SITE_LAN = process.env.LEAFPOND_SITE_LAN || 'http://192.168.2.165'
const SITE_WAN = process.env.LEAFPOND_SITE_WAN || 'http://free.yhl.zone'
let siteRoute = null

async function probeSite(host, timeoutMs = 1500) {
  try {
    const response = await fetch(host, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' })
    return response.status > 0
  } catch {
    return false
  }
}

async function resolveSite() {
  if (await probeSite(SITE_LAN)) siteRoute = { url: SITE_LAN, kind: 'lan' }
  else siteRoute = { url: SITE_WAN, kind: 'wan' }
  log(`App 页面线路：${siteRoute.kind} · ${siteRoute.url}`)
  return siteRoute
}

function noteSiteFile() {
  const candidates = [
    path.join(appRoot, 'dist', 'site-note', 'index.html'),
    path.join(appRoot, 'public', 'site-note', 'index.html'),
  ]
  return candidates.find((item) => fs.existsSync(item)) || null
}

function createUpdater() {
  updater = new IncrementalUpdater({    appRoot,
    version: pkg.version,
    feed: forcedFeed || lanFeed,
    workRoot: path.join(app.getPath('userData'), 'updates'),
    onProgress: (payload) => {
      if (win && !win.isDestroyed()) win.webContents.send('update:progress', payload)
    },
  })
}

/**
 * 启动后自动检查一次更新；有更新就通知渲染进程弹窗。
 * 用 NEBULA_AUTO_UPDATE=0 关闭，NEBULA_SHOT 截图模式跳过。
 */
function scheduleAutoUpdateCheck() {
  if (!app.isPackaged) return
  if (process.env.NEBULA_SHOT) return
  if (process.env.NEBULA_AUTO_UPDATE === '0') return

  win.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      try {
        const route = await resolveFeed()
        updater.setFeed(route.url)
        const result = await updater.check()
        log(`启动自动检查：${result.current} -> ${result.latest}（${route.kind}）`)
        if (result.hasUpdate && win && !win.isDestroyed()) {
          win.webContents.send('update:available', { ...result, route: route.kind, feed: route.url })
        }
      } catch (err) {
        log(`启动自动检查失败：${err.message || err}`)
      }
    }, 2500)
  })
}

function createWindow({ show = true } = {}) {
  const iconFile = path.join(appRoot, 'electron', 'icon.png')
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: '#05060a',
    title: '鲤鱼池工具箱',
    autoHideMenuBar: true,
    ...(fs.existsSync(iconFile) ? { icon: iconFile } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })

  Menu.setApplicationMenu(null)
  win.once('ready-to-show', () => {
    if (show) win.show()
  })

  win.on('minimize', (event) => {
    if (settings?.get().minimizeToTray) {
      event.preventDefault()
      win.hide()
    }
  })

  win.on('close', (event) => {
    if (isQuitting || !tray) return
    event.preventDefault()
    win.hide()
    const building = Boolean(explorerService && explorerService.indexStatus().building)
    hiddenForIndex = building
    tray.setToolTip(building ? '鲤鱼池工具箱 · 全局索引仍在后台进行' : '鲤鱼池工具箱 · 已最小化到托盘')
    if (!trayHintShown) {
      trayHintShown = true
      try {
        tray.displayBalloon({
          title: '鲤鱼池工具箱',
          content: building
            ? '窗口已收起，全局索引继续在后台运行；双击托盘图标可恢复。'
            : '窗口已最小化到托盘，双击图标恢复；右键托盘可退出。',
        })
      } catch {
        /* 部分环境不支持气泡提示 */
      }
    }
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  scheduleAutoUpdateCheck()

  if (isDev) {
    win.loadURL('http://127.0.0.1:5173')
  } else {
    const indexFile = path.join(appRoot, 'dist', 'index.html')
    if (!fs.existsSync(indexFile)) {
      win.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent('<h1 style="font-family:sans-serif">dist/index.html 不存在，请先执行 pnpm build</h1>'),
      )
    } else {
      win.loadFile(indexFile)
    }
  }

  // 用于自动化截图验证：NEBULA_SHOT=<png 路径>
  if (process.env.NEBULA_SHOT) {
    win.webContents.on('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const image = await win.webContents.capturePage()
          fs.writeFileSync(process.env.NEBULA_SHOT, image.toPNG())
        } catch (err) {
          console.error('截图失败', err)
        } finally {
          app.exit(0)
        }
      }, 1500)
    })
  }
}

function showMain() {
  hiddenForIndex = false
  if (tray) tray.setToolTip('鲤鱼池工具箱')
  if (!win || win.isDestroyed()) {
    createWindow({ show: true })
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function applyLoginItem(data) {
  if (!app.isPackaged) return
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(data.openAtLogin),
      path: process.execPath,
      args: ['--hidden'],
    })
  } catch (err) {
    log(`设置开机自启失败：${err.message}`)
  }
}

function refreshTrayMenu() {
  if (!tray || !settings) return
  const data = settings.get()
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开主窗口', click: showMain },
      { label: '快捷搜索', click: () => showQuick() },
      { type: 'separator' },
      {
        label: '开机自启',
        type: 'checkbox',
        checked: Boolean(data.openAtLogin),
        click: (item) => settings.set({ openAtLogin: item.checked }),
      },
      {
        label: '最小化到通知栏',
        type: 'checkbox',
        checked: Boolean(data.minimizeToTray),
        click: (item) => settings.set({ minimizeToTray: item.checked }),
      },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ]),
  )
}

function createTray() {
  if (tray) return
  const iconFile = path.join(appRoot, 'electron', 'icon.png')
  const image = nativeImage.createFromPath(iconFile)
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 16, height: 16 }))
  tray.setToolTip('鲤鱼池工具箱')
  tray.on('double-click', showMain)
  refreshTrayMenu()
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) {
      showMain()
      return
    }
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    hiddenForIndex = false
    if (tray) tray.setToolTip('鲤鱼池工具箱')
  })

  app.whenReady().then(() => {
    log(`启动 v${pkg.version} · data=${app.getPath('userData')} · portable=${portableData}`)
    initProtocol()
    initNoteProtocol()
    createUpdater()

    settings = new Settings({
      dataDir: app.getPath('userData'),
      onChange: (data) => {
        applyLoginItem(data)
        refreshTrayMenu()
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('settings:changed', data)
        }
      },
    })
    applyLoginItem(settings.get())
    createTray()
    fileIndex = new FileIndex({ dataDir: app.getPath('userData'), onLog: log })
    fileSearch = new FileSearch({ fileIndex })
    videoService = new VideoService({ dataDir: app.getPath('userData'), appRoot, onLog: log })
    diskService = new DiskService({ appRoot, onLog: log })
    explorerService = new ExplorerService({      appRoot,
      onLog: log,
      desktop: app.getPath('desktop'),
      dataDir: app.getPath('userData'),
      onUpdate: (result) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('explore:cache-updated', result)
        }
      },
      onFsChange: (event) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('explore:fs-changed', event)
        }
      },
      onIndexChanged: (event) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('explore:full-index-done', event)
        }
      },
    })

    organizerService = new OrganizerService({ dataDir: app.getPath('userData'), onLog: log })
    fileNotes = new FileNotesService({
      dataDir: app.getPath('userData'),
      onLog: log,
      onChange: () => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('filenotes:changed')
        }
      },
    })
    commandRunner = new CommandRunner({
      dataDir: app.getPath('userData'),
      onLog: log,
      onChanged: (kind, payload) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (window.isDestroyed()) continue
          window.webContents.send(kind === 'log' ? 'commands:log' : 'commands:changed', payload)
        }
      },
    })
    softwareService = new SoftwareService({
      dataDir: app.getPath('userData'),
      onLog: log,
      onProgress: (progress) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send('software:progress', progress)
        }
      },
    })

    createWindow({ show: !process.argv.includes('--hidden') })

    const quick = initQuick({
      appRoot,
      isDev,
      dataDir: app.getPath('userData'),
      desktopDir: app.getPath('desktop'),
    })
    quickHotkey = quick.accelerator || ''
    log(
      `快捷搜索：${quick.registered ? `已注册 ${quick.accelerator}` : '热键注册失败，可从侧栏「快捷搜索」打开'}`,
    )

    orchestrator = new Orchestrator({ appRoot, installDir, maxConcurrent: 2 })
    orchestrator.on('changed', () => {
      const jobs = orchestrator.listJobs()
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send('tasks:changed', jobs)
      }
    })
    orchestrator.on('log', (payload) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send('tasks:log', payload)
      }
    })

    // 脚本启动器：独立运行，不进入任务中心
    scriptRunner = new ScriptRunner({ installDir, appRoot })
    scriptRunner.on('changed', (jobs) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send('scripts:changed', jobs)
      }
    })
    scriptRunner.on('log', (payload) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send('scripts:log', payload)
      }
    })

    auth = new AuthStore({ dataDir: app.getPath('userData'), onLog: log })
    auth.onChange = (status) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send('auth:changed', status)
      }
      const note = getNoteContents()
      if (note) note.send('notes:auth-changed', status)
    }

    // App 窗口登录后，把 token 同步到工具箱（同一个账号体系）；
    // 工具箱已登录时，打开 App 也自动带上登录态。
    let injectedToken = null
    setInterval(async () => {
      const contents = getAppContents()
      if (!contents) return
      try {
        const token = await contents.executeJavaScript('localStorage.getItem("userToken")')
        if (token) {
          await auth.adopt(token)
          return
        }
        const mine = auth.currentToken()
        if (mine && mine !== injectedToken) {
          injectedToken = mine
          await contents.executeJavaScript(`localStorage.setItem('userToken', ${JSON.stringify(mine)})`)
          contents.reload()
        }
      } catch {
        /* 窗口正在导航时忽略 */
      }
    }, 3000)

    ipcMain.handle('app:info', () => ({
      version: pkg.version,
      updateFeeds: {
        lan: lanFeed,
        wan: wanFeed,
        forced: forcedFeed || null,
        active: activeRoute,
      },
      packaged: app.isPackaged,
      appRoot,
      installDir,
      dataDir: app.getPath('userData'),
      portableData,
      quickHotkey,
      platform: process.platform,
      electron: process.versions.electron,
    }))

    ipcMain.handle('app:open-data-dir', () => shell.openPath(app.getPath('userData')))
    ipcMain.handle('app:open-window', () => {
      try {
        return openAppWindow({ appRoot, onLog: log })
      } catch (err) {
        log(`打开 App 窗口失败：${err.message || err}`)
        return { ok: false, error: err.message || String(err) }
      }
    })

    ipcMain.handle('site:open-note-window', () => {
      try {
        return openNoteWindow({ appRoot, onLog: log })
      } catch (err) {
        log(`打开网站便签窗口失败：${err.message || err}`)
        return { ok: false, error: err.message || String(err) }
      }
    })

    ipcMain.handle('app:open-external', (_event, url) => {
      if (typeof url === 'string' && /^https?:/i.test(url)) return shell.openExternal(url)
      return false
    })

    ipcMain.handle('update:check', async () => {
      try {
        const route = await resolveFeed()
        updater.setFeed(route.url)
        const result = await updater.check()
        log(`检查更新：${result.current} -> ${result.latest}，变更 ${result.changed.length} 个文件（${route.kind}）`)
        return { ...result, route: route.kind, feed: route.url }
      } catch (err) {
        log(`检查更新失败：${err.message || err}`)
        return { error: err.message || String(err) }
      }
    })

    ipcMain.handle('update:download', async () => {
      try {
        const result = await updater.download()
        log(`下载更新完成：${result.files} 个文件 / ${result.bytes} 字节`)
        return result
      } catch (err) {
        log(`下载更新失败：${err.message || err}，尝试切换线路重试`)
        try {
          const route = await resolveFeed()
          if (route.url !== updater.feed) {
            updater.setFeed(route.url)
            await updater.check()
            const retry = await updater.download()
            log(`切换线路后下载成功（${route.kind}）`)
            return { ...retry, route: route.kind, feed: route.url }
          }
        } catch (retryError) {
          log(`切换线路重试仍失败：${retryError.message || retryError}`)
        }
        return { error: err.message || String(err) }
      }
    })

    ipcMain.handle('update:apply', async () => {
      try {
        const result = await updater.apply()
        log(`应用更新：${result.applied.length} 个文件，备份 ${result.backupDir}`)
        setTimeout(() => {
          app.relaunch()
          app.exit(0)
        }, 600)
        return result
      } catch (err) {
        log(`应用更新失败：${err.message || err}`)
        return { error: err.message || String(err) }
      }
    })

    ipcMain.handle('tasks:components', () => orchestrator.listComponents())
    ipcMain.handle('tasks:list', () => orchestrator.listJobs())
    ipcMain.handle('tasks:logs', (_event, jobId, offset) => orchestrator.getLogs(jobId, offset))
    ipcMain.handle('tasks:submit', (_event, payload) => {
      try {
        const job = orchestrator.submit(payload || {})
        log(`提交任务：${job.componentId} · ${job.title}`)
        return { ok: true, job }
      } catch (err) {
        log(`提交任务失败：${err.message || err}`)
        return { ok: false, error: err.message || String(err) }
      }
    })
    ipcMain.handle('tasks:cancel', (_event, jobId) => orchestrator.cancel(jobId))
    ipcMain.handle('tasks:clear', () => orchestrator.clearFinished())
    ipcMain.handle('tasks:probe', (_event, componentId) => orchestrator.probe(componentId))

    ipcMain.handle('scripts:list', () => scriptRunner.list())
    ipcMain.handle('scripts:logs', (_event, id, offset) => scriptRunner.getLogs(id, offset))
    ipcMain.handle('scripts:run', (_event, payload) => {
      try {
        const job = scriptRunner.run(payload || {})
        log(`脚本运行：${job.name}（${job.mode === 'window' ? '新窗口' : '内部'}）`)
        return { ok: true, job }
      } catch (err) {
        log(`脚本运行失败：${err.message || err}`)
        return { ok: false, error: err.message || String(err) }
      }
    })
    ipcMain.handle('scripts:cancel', (_event, id) => scriptRunner.cancel(id))
    ipcMain.handle('scripts:clear', () => scriptRunner.clear())

    ipcMain.handle('site:resolve', () => resolveSite())
    ipcMain.handle('site:open-note', async () => {
      const file = noteSiteFile()
      if (!file) return { ok: false, error: '找不到 site-note/index.html' }
      const error = await shell.openPath(file)
      return error ? { ok: false, error } : { ok: true, file }
    })

    ipcMain.handle('auth:status', () => auth.status())
    ipcMain.handle('auth:login', async (_event, payload) => {
      try {
        const result = await auth.login(payload?.username, payload?.password)
        if (result.ok) {
          const token = auth.currentToken()
          const contents = getAppContents()
          if (contents && token) {
            try {
              await contents.executeJavaScript(`localStorage.setItem('userToken', ${JSON.stringify(token)})`)
              reloadAppWindow()
            } catch {
              /* 注入失败时，App 仍可自己登录 */
            }
          }
        }
        return result
      } catch (err) {
        log(`登录失败：${err.message || err}`)
        return { ok: false, error: err.message || String(err) }
      }
    })
    ipcMain.handle('auth:logout', async () => {
      const result = await auth.logout()
      const contents = getAppContents()
      if (contents) {
        try {
          await contents.executeJavaScript('localStorage.removeItem("userToken")')
          contents.reload()
        } catch {
          /* ignore */
        }
      }
      return result
    })

    ipcMain.handle('notes:status', () => auth.status())
    ipcMain.handle('notes:load', async () => {
      if (!auth.status().loggedIn) return { ok: false, needsLogin: true }
      try {
        const payload = await auth.request('/user/setting/all')
        const raw = payload.data?.siteNoteLinks
        let links = []
        if (raw) {
          try {
            links = JSON.parse(raw)
          } catch {
            links = []
          }
        }
        return { ok: true, links: Array.isArray(links) ? links : [] }
      } catch (err) {
        log(`便签同步读取失败：${err.message || err}`)
        return { ok: false, needsLogin: err.status === 401, error: err.message || String(err) }
      }
    })
    ipcMain.handle('notes:save', async (_event, links) => {
      if (!auth.status().loggedIn) return { ok: false, needsLogin: true }
      if (!Array.isArray(links)) return { ok: false, error: '链接格式不对' }
      const clean = links
        .slice(0, 500)
        .map((item) => ({
          id: String(item?.id || ''),
          name: String(item?.name || '').slice(0, 120),
          url: String(item?.url || '').slice(0, 500),
          group: String(item?.group || '常用').slice(0, 60),
          desc: String(item?.desc || '').slice(0, 300),
        }))
        .filter((item) => item.name && item.url)
      try {
        await auth.request('/user/setting', {
          method: 'PUT',
          body: { key: 'siteNoteLinks', value: JSON.stringify(clean) },
        })
        return { ok: true, count: clean.length }
      } catch (err) {
        log(`便签同步保存失败：${err.message || err}`)
        return { ok: false, needsLogin: err.status === 401, error: err.message || String(err) }
      }
    })
    ipcMain.handle('notes:login', () => {
      if (win && !win.isDestroyed()) {
        win.show()
        win.focus()
        win.webContents.send('auth:open-login')
      }
      return { ok: true }
    })

    ipcMain.handle('quick:toggle', () => {      toggleQuick()
      return { ok: true }
    })
    ipcMain.handle('quick:hide', () => {
      hideQuick()
      return { ok: true }
    })
    ipcMain.handle('quick:config', () => ({
      ...getQuickConfig(),
      esFound: Boolean(findEs()),
      everythingExeFound: Boolean(findEverythingExe()),
      hotkey: quickHotkey,
      platform: process.platform,
    }))
    ipcMain.handle('quick:config:set', (_event, patch) => {
      saveQuickConfig(app.getPath('userData'), patch || {})
      return {
        ...getQuickConfig(),
        esFound: Boolean(findEs()),
        everythingExeFound: Boolean(findEverythingExe()),
        platform: process.platform,
      }
    })
    ipcMain.handle('quick:hotkey', () => ({ accelerator: getQuickAccelerator() }))
    ipcMain.handle('quick:hotkey:set', (_event, accelerator) => {
      const result = setQuickHotkey(accelerator)
      if (result.ok) quickHotkey = result.accelerator
      return { ...result, accelerator: getQuickAccelerator() }
    })
    ipcMain.handle('settings:get', () => settings.get())
    ipcMain.handle('settings:set', (_event, patch) => settings.set(patch || {}))

    ipcMain.handle('quick:pick-everything-dir', async () => {
      const result = await dialog.showOpenDialog(win, {
        title: '选择 Everything 绿色版目录（含 es.exe）',
        properties: ['openDirectory'],
      })
      if (result.canceled || !result.filePaths[0]) return { ok: false }
      const dir = result.filePaths[0]
      const candidates = [path.join(dir, 'es.exe'), path.join(dir, 'Everything', 'es.exe')]
      const es = candidates.find((item) => fs.existsSync(item))
      if (!es) return { ok: false, error: '该目录下没有 es.exe（Everything 的命令行工具）' }
      saveQuickConfig(app.getPath('userData'), { everythingDir: dir, esPath: es, everything: true })
      return { ok: true, path: es }
    })

    ipcMain.handle('quick:pick-es', async () => {
      const result = await dialog.showOpenDialog(win, {
        title: '选择 Everything 的 es.exe',
        properties: ['openFile'],
        filters: [{ name: 'Everything CLI', extensions: ['exe'] }],
      })
      if (result.canceled || !result.filePaths[0]) return { ok: false }
      saveQuickConfig(app.getPath('userData'), { esPath: result.filePaths[0], everything: true })
      return { ok: true, path: result.filePaths[0] }
    })

    ipcMain.handle('quick:search', async (_event, payload) => {
      const query = String(payload?.query || '').trim()
      if (!query) return { shortcuts: [], fileNotes: [] }
      const lower = query.toLowerCase()
      const rawShortcuts = listShortcuts()
        .filter((item) => item.name.toLowerCase().includes(lower))
        .slice(0, 12)
      return {
        shortcuts: await Promise.all(
          rawShortcuts.map(async (item) => ({ ...item, icon: await fileIcon(item.path) })),
        ),
        fileNotes: fileNotes ? fileNotes.search(query, 8) : [],
      }
    })

    ipcMain.handle('index:status', () => (fileIndex ? fileIndex.status() : { building: false, drives: [], indexedFiles: 0 }))
    ipcMain.handle('index:build', () => {
      if (!fileIndex) return { ok: false, error: '索引未初始化' }
      if (fileIndex.building) return { ok: false, error: '正在建立索引' }
      void fileIndex.build().catch((err) => log(`建立索引失败：${err.message || err}`))
      return { ok: true }
    })

    ipcMain.handle('filesearch:search', (_event, payload) =>
      fileSearch.search(payload || {}).catch((err) => ({ items: [], source: 'index', total: 0, error: err.message })),
    )
    ipcMain.handle('filesearch:preview', (_event, file) => fileSearch.preview(file))
    ipcMain.handle('filesearch:open', async (_event, file) => {
      if (!file) return { ok: false }
      await shell.openPath(file)
      return { ok: true }
    })
    ipcMain.handle('filesearch:reveal', (_event, file) => {
      if (file) shell.showItemInFolder(file)
      return { ok: true }
    })
    ipcMain.handle('filesearch:status', () => ({
      esFound: Boolean(findEs()),
      index: fileIndex ? fileIndex.status() : null,
    }))
    ipcMain.handle('filesearch:build', () => {
      if (!fileIndex) return { ok: false }
      if (fileIndex.building) return { ok: false, error: '正在建立索引' }
      void fileIndex.build().catch((err) => log(`建立索引失败：${err.message || err}`))
      return { ok: true }
    })
    ipcMain.handle('filesearch:cancel', () => {
      if (!fileIndex) return { ok: false }
      return fileIndex.cancel()
    })
    ipcMain.handle('filesearch:open-window', () => openFileSearchWindow({ appRoot, isDev }))

    ipcMain.handle('video:status', () => (videoService ? videoService.status() : { found: false }))
    ipcMain.handle('video:pick-files', async () => {
      const result = await dialog.showOpenDialog(win, {
        title: '选择要转换的视频',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: '视频/音频', extensions: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'wmv', 'ts', 'm4v', 'mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'] },
          { name: '所有文件', extensions: ['*'] },
        ],
      })
      return result.canceled ? [] : result.filePaths
    })
    ipcMain.handle('video:pick-output', async () => {
      const result = await dialog.showOpenDialog(win, { title: '选择输出目录', properties: ['openDirectory', 'createDirectory'] })
      return result.canceled ? '' : result.filePaths[0] || ''
    })
    ipcMain.handle('video:pick-ffmpeg', async () => {
      const result = await dialog.showOpenDialog(win, {
        title: process.platform === 'win32' ? '选择 ffmpeg.exe' : '选择 ffmpeg',
        properties: ['openFile'],
        filters: [{ name: 'FFmpeg', extensions: ['exe'] }],
      })
      if (result.canceled || !result.filePaths[0]) return { ok: false }
      return videoService ? videoService.setPath(result.filePaths[0]) : { ok: false }
    })
    ipcMain.handle('video:set-ffmpeg', (_event, bin) => (videoService ? videoService.setPath(bin) : { ok: false }))
    ipcMain.handle('video:reveal', (_event, file) => {
      if (file) shell.showItemInFolder(file)
      return { ok: true }
    })
    ipcMain.handle('video:cancel', () => (videoService ? videoService.cancel() : { ok: false }))
    ipcMain.handle('video:convert', async (event, payload) => {
      if (!videoService) return { ok: false, error: '视频服务未初始化' }
      log(`视频转换：开始 ${Array.isArray(payload?.files) ? payload.files.length : 0} 个文件`)
      return videoService.convert(payload || {}, (progress) => {
        if (!event.sender.isDestroyed()) event.sender.send('video:progress', progress)
      })
    })

    ipcMain.handle('disk:status', () => (diskService ? diskService.status() : { found: false }))
    ipcMain.handle('disk:list', () => (diskService ? diskService.list() : []))
    ipcMain.handle('disk:open', (_event, options) => (diskService ? diskService.open(options || {}) : { ok: false }))
    ipcMain.handle('disk:reveal', () => {
      if (diskService) shell.openPath(diskService.dir)
      return { ok: true }
    })
    ipcMain.handle('disk:benchmark', (event, payload) => {
      if (!diskService) return { ok: false, error: '磁盘服务未初始化' }
      return diskService.benchmark(payload || {}, (progress) => {
        if (!event.sender.isDestroyed()) event.sender.send('disk:bench-progress', progress)
      })
    })
    ipcMain.handle('disk:bench-cancel', () => (diskService ? diskService.cancelBench() : { ok: false }))

    ipcMain.handle('explore:drives', () => (explorerService ? explorerService.drives() : []))
    ipcMain.handle('explore:quick', () => (explorerService ? explorerService.quick() : []))
    ipcMain.handle('explore:list', async (_event, target) => {
      if (!explorerService) return { path: target, entries: [] }
      try {
        return await explorerService.list(target)
      } catch (err) {
        return { path: target, entries: [], error: err.message }
      }
    })
    ipcMain.handle('explore:analyze', (event, payload) => {
      if (!explorerService) return { ok: false, error: '资源管理器未初始化' }
      const target = typeof payload === 'string' ? payload : payload?.path
      const force = typeof payload === 'object' && Boolean(payload?.force)
      return explorerService.analyze(
        target,
        (progress) => {
          if (!event.sender.isDestroyed()) event.sender.send('explore:progress', progress)
        },
        { force },
      )
    })
    ipcMain.handle('explore:cancel', () => (explorerService ? explorerService.cancel() : { ok: false }))
    ipcMain.handle('explore:open', (_event, target) => (explorerService ? explorerService.open(target) : { ok: false }))
    ipcMain.handle('explore:reveal', (_event, target) => (explorerService ? explorerService.reveal(target) : { ok: false }))
    ipcMain.handle('explore:open-with-list', (_event, file) => (explorerService ? explorerService.openWithList(file) : []))
    ipcMain.handle('explore:open-with', (_event, file, exe) => (explorerService ? explorerService.openWith(file, exe) : { ok: false }))
    ipcMain.handle('explore:open-with-dialog', (_event, file) => (explorerService ? explorerService.openWithDialog(file) : { ok: false }))

    ipcMain.handle('organizer:pick-folder', async () => {
      const result = await dialog.showOpenDialog(win, { title: '选择文件夹', properties: ['openDirectory', 'createDirectory'] })
      return result.canceled ? '' : result.filePaths[0] || ''
    })
    ipcMain.handle('organizer:preview', (_event, payload) => {
      if (!organizerService) return { ok: false, error: '整理服务未初始化' }
      return organizerService.preview(payload || {}, (progress) => {
        if (!_event.sender.isDestroyed()) _event.sender.send('organizer:progress', progress)
      })
    })
    ipcMain.handle('organizer:execute', (_event, payload) => {
      if (!organizerService) return { ok: false, error: '整理服务未初始化' }
      return organizerService.execute(payload || {}, (progress) => {
        if (!_event.sender.isDestroyed()) _event.sender.send('organizer:progress', progress)
      })
    })
    ipcMain.handle('organizer:cancel', () => (organizerService ? organizerService.cancel() : { ok: false }))
    ipcMain.handle('organizer:undo', (_event, id) => (organizerService ? organizerService.undo(id) : { ok: false }))
    ipcMain.handle('organizer:history', () => (organizerService ? organizerService.history() : []))

    ipcMain.handle('filenotes:list', () => (fileNotes ? fileNotes.list() : []))
    ipcMain.handle('filenotes:add', (_event, paths) => (fileNotes ? fileNotes.add(paths) : { ok: false }))
    ipcMain.handle('filenotes:remove', (_event, id) => (fileNotes ? fileNotes.remove(id) : { ok: false }))
    ipcMain.handle('filenotes:update', (_event, id, patch) => (fileNotes ? fileNotes.update(id, patch || {}) : { ok: false }))
    ipcMain.handle('filenotes:pick-files', async () => {
      const result = await dialog.showOpenDialog(win, {
        title: '选择要固定的文件',
        properties: ['openFile', 'multiSelections'],
      })
      return result.canceled ? [] : result.filePaths
    })
    ipcMain.handle('filenotes:pick-folder', async () => {
      const result = await dialog.showOpenDialog(win, { title: '选择要固定的文件夹', properties: ['openDirectory'] })
      return result.canceled ? '' : result.filePaths[0] || ''
    })
    ipcMain.handle('filenotes:open', async (_event, id) => {
      if (!fileNotes) return { ok: false }
      const item = fileNotes.get(id)
      if (!item) return { ok: false, error: '便签不存在' }
      const error = await shell.openPath(item.path)
      if (!error) fileNotes.touch(id)
      return { ok: !error, error }
    })
    ipcMain.handle('filenotes:reveal', (_event, id) => {
      const item = fileNotes ? fileNotes.get(id) : null
      if (item) shell.showItemInFolder(item.path)
      return { ok: Boolean(item) }
    })

    ipcMain.handle('commands:run', (_event, payload) => {
      try {
        return { ok: true, job: commandRunner.run(payload || {}) }
      } catch (err) {
        return { ok: false, error: err.message || String(err) }
      }
    })
    ipcMain.handle('commands:cancel', (_event, id) => (commandRunner ? commandRunner.cancel(id) : { ok: false }))
    ipcMain.handle('commands:list', () => (commandRunner ? commandRunner.list() : []))
    ipcMain.handle('commands:logs', (_event, id, offset) => (commandRunner ? commandRunner.getLogs(id, offset || 0) : { lines: [], total: 0 }))
    ipcMain.handle('commands:clear', () => (commandRunner ? commandRunner.clear() : { ok: false }))
    ipcMain.handle('commands:snippets-load', async () => {
      if (!auth.status().loggedIn) return { ok: false, needsLogin: true }
      try {
        const payload = await auth.request('/user/setting/all')
        const raw = payload.data?.commandRunnerSnippets
        let snippets = []
        if (raw) {
          try {
            snippets = JSON.parse(raw)
          } catch {
            snippets = []
          }
        }
        return { ok: true, snippets: Array.isArray(snippets) ? snippets : [] }
      } catch (err) {
        return { ok: false, needsLogin: err.status === 401, error: err.message || String(err) }
      }
    })
    ipcMain.handle('commands:snippets-save', async (_event, list) => {      if (!auth.status().loggedIn) return { ok: false, needsLogin: true }
      if (!Array.isArray(list)) return { ok: false, error: '格式不对' }
      const clean = list.slice(0, 200).map((item) => ({
        id: String(item?.id || '').slice(0, 80),
        name: String(item?.name || '').slice(0, 120),
        shell: ['powershell', 'pwsh', 'cmd', 'bash'].includes(item?.shell) ? item.shell : 'powershell',
        cwd: String(item?.cwd || '').slice(0, 500),
        command: String(item?.command || '').slice(0, 8000),
      }))
      if (clean.some((item) => !item.command.trim())) return { ok: false, error: '有空命令' }
      try {
        await auth.request('/user/setting', {
          method: 'PUT',
          body: { key: 'commandRunnerSnippets', value: JSON.stringify(clean) },
        })
        return { ok: true, count: clean.length }
      } catch (err) {
        return { ok: false, needsLogin: err.status === 401, error: err.message || String(err) }
      }
    })
    ipcMain.handle('software:list', () => (softwareService ? softwareService.list() : []))
    ipcMain.handle('software:custom-load', async () => {
      if (!softwareService) return { ok: false, items: [] }
      if (!auth.status().loggedIn) return { ok: false, needsLogin: true, items: softwareService.custom }
      try {
        const payload = await auth.request('/user/setting/all')
        const raw = payload.data?.softwareCatalog
        let items = []
        if (raw) {
          try {
            items = JSON.parse(raw)
          } catch {
            items = []
          }
        }
        softwareService.setCustom(Array.isArray(items) ? items : [])
        return { ok: true, items: softwareService.custom }
      } catch (err) {
        return {
          ok: false,
          needsLogin: err.status === 401,
          error: err.message || String(err),
          items: softwareService.custom,
        }
      }
    })
    ipcMain.handle('software:custom-save', async (_event, list) => {
      if (!softwareService) return { ok: false }
      const clean = softwareService.setCustom(list)
      if (!auth.status().loggedIn) return { ok: true, local: true, items: clean }
      try {
        await auth.request('/user/setting', {
          method: 'PUT',
          body: { key: 'softwareCatalog', value: JSON.stringify(clean) },
        })
        return { ok: true, items: clean }
      } catch (err) {
        return {
          ok: false,
          local: true,
          items: clean,
          needsLogin: err.status === 401,
          error: err.message || String(err),
        }
      }
    })
    ipcMain.handle('software:download', (_event, id) => (softwareService ? softwareService.download(id) : { ok: false }))
    ipcMain.handle('software:cancel', (_event, id) => (softwareService ? softwareService.cancel(id) : { ok: false }))
    ipcMain.handle('software:install', (_event, id) => (softwareService ? softwareService.install(id) : { ok: false }))
    ipcMain.handle('software:open-page', async (_event, id) => {
      const item = softwareService ? softwareService.get(id) : null
      if (!item?.page) return { ok: false, error: '没有官网地址' }
      await shell.openExternal(item.page)
      return { ok: true }
    })
    ipcMain.handle('software:open-folder', async (_event, id) => {
      const item = softwareService ? softwareService.get(id) : null
      if (!item) return { ok: false }
      const dir = path.dirname(softwareService.filePath(item))
      const error = await shell.openPath(dir)
      return { ok: !error, error }
    })
    ipcMain.handle('explore:open-window', () => openExplorerWindow({ appRoot, isDev }))
    ipcMain.handle('tool:open-window', (_event, id, name) => openToolWindow({ id, name, appRoot, isDev }))
    ipcMain.handle('explore:index-status', () => (explorerService ? explorerService.indexStatus() : { entries: 0, updatedAt: 0, building: false }))
    ipcMain.handle('explore:index-refresh', async (event) => {
      if (!explorerService) return { ok: false, error: '资源管理器未初始化' }
      const result = await explorerService.refreshIndex((progress) => {
        if (!event.sender.isDestroyed()) event.sender.send('explore:index-progress', progress)
      })
      if (hiddenForIndex) {
        hiddenForIndex = false
        if (tray) {
          try {
            tray.displayBalloon({ title: '鲤鱼池工具箱', content: '全局索引更新完成' })
          } catch {
            /* 部分环境不支持气泡 */
          }
        }
      }
      return result
    })
    ipcMain.handle('explore:index-cancel', () => (explorerService ? explorerService.cancelIndex() : { ok: false }))
    ipcMain.handle('explore:watch', (_event, target) => (explorerService ? explorerService.watch(target) : { ok: false }))
    ipcMain.handle('explore:unwatch', (_event, target) => (explorerService ? explorerService.unwatch(target) : { ok: false }))
    ipcMain.handle('explore:full-index-status', () => (explorerService ? explorerService.fullStatus() : { builtAt: 0, count: 0, building: false }))
    ipcMain.handle('explore:full-index-build', async (event, includeNetwork, roots) => {
      if (!explorerService) return { ok: false, error: '资源管理器未初始化' }
      const result = await explorerService.buildFullIndex(
        Array.isArray(roots) && roots.length ? roots : null,
        (progress) => {
          if (!event.sender.isDestroyed()) event.sender.send('explore:full-index-progress', progress)
        },
        { includeNetwork: Boolean(includeNetwork) },
      )
      if (!event.sender.isDestroyed()) event.sender.send('explore:full-index-done', result)
      return result
    })
    ipcMain.handle('explore:full-index-cancel', () => (explorerService ? explorerService.cancelFullIndex() : { ok: false }))

    ipcMain.handle('quick:open', async (_event, item) => {
      const kind = item?.kind
      try {
        if (kind === 'shortcut' || kind === 'file') {
          if (item.path) await shell.openPath(item.path)
        } else if (kind === 'note') {
          openAppWindow({ appRoot, onLog: log })
          const contents = getAppContents()
          if (contents) {
            await contents.loadURL(
              `liyuchi://app/index.html#/pages/noteDetail/NoteDetail?id=${encodeURIComponent(item.id || '')}`,
            )
          }
        } else if (kind === 'app') {
          openAppWindow({ appRoot, onLog: log })
        } else if (kind === 'site-note') {
          openNoteWindow({ appRoot, onLog: log })
        } else if (kind === 'data-dir') {
          await shell.openPath(app.getPath('userData'))
        } else if (kind === 'navigate') {
          if (win && !win.isDestroyed()) {
            win.show()
            win.focus()
            win.webContents.send('quick:navigate', item.path)
          }
        } else if (kind === 'tool') {
          if (item?.id) {
            openToolWindow({ id: item.id, name: item.name, appRoot, isDev })
          }
        } else if (kind === 'main') {
          if (win && !win.isDestroyed()) {
            win.show()
            win.focus()
          }
        }
        hideQuick()
        return { ok: true }
      } catch (err) {
        log(`快捷搜索打开失败：${err.message || err}`)
        return { ok: false, error: err.message || String(err) }
      }
    })

    ipcMain.handle('dialog:pick-script', async () => {
      const result = await dialog.showOpenDialog(win, {
        title: '选择脚本',
        properties: ['openFile'],
        filters: [
          { name: '脚本', extensions: ['ps1', 'cmd', 'bat', 'exe', 'mjs', 'js', 'cjs', 'py'] },
          { name: '全部文件', extensions: ['*'] },
        ],
      })
      return result.canceled ? null : result.filePaths[0] ?? null
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('before-quit', () => {
    isQuitting = true
  })

  app.on('window-all-closed', () => {
    // 有托盘时窗口关闭不退出，驻留通知区；退出走托盘菜单（before-quit 会置 isQuitting）
    if (tray) return
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('will-quit', () => {
    disposeQuick()
    if (explorerService) explorerService.dispose()
    if (fileIndex) fileIndex.cancel()
    if (tray) {
      tray.destroy()
      tray = null
    }
  })
}
