'use strict'

/** 软件安装：内置常用软件目录，官方直链下载 / 打开官网下载页 / 启动安装。 */

const fsp = require('node:fs/promises')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFile } = require('node:child_process')

const CATALOG = [
  {
    id: 'chrome',
    name: 'Google Chrome',
    aliases: ['chrome', '谷歌浏览器', '浏览器'],
    category: '浏览器',
    publisher: 'Google',
    page: 'https://www.google.cn/chrome/',
    url: 'https://dl.google.com/chrome/install/latest/chrome_installer.exe',
    fileName: 'ChromeSetup.exe',
    note: '官方在线安装器',
  },
  {
    id: 'vscode',
    name: 'Visual Studio Code',
    aliases: ['vscode', 'vs code', '代码编辑器'],
    category: '开发',
    publisher: 'Microsoft',
    page: 'https://code.visualstudio.com/',
    url: 'https://update.code.visualstudio.com/latest/win32-x64-user/stable',
    fileName: 'VSCodeUserSetup-x64.exe',
    note: '官方用户版安装包',
  },
  {
    id: 'wechat',
    name: '微信',
    aliases: ['wechat', 'weixin', '微信电脑版'],
    category: '通讯',
    publisher: '腾讯',
    page: 'https://weixin.qq.com/',
    url: 'https://dldir1.qq.com/weixin/Windows/WeChatSetup.exe',
    fileName: 'WeChatSetup.exe',
    note: '腾讯官方直链',
    match: '^微信$',
  },
  {
    id: 'kugou',
    name: '酷狗音乐',
    aliases: ['kugou', '酷狗', '酷狗音乐'],
    category: '影音',
    publisher: '酷狗',
    page: 'https://www.kugou.com/download/',
    note: '官网下载页（有反爬，不在客户端直连）',
    match: '酷狗',
  },
  {
    id: 'qq',
    name: 'QQ',
    aliases: ['qq', '腾讯qq'],
    category: '通讯',
    publisher: '腾讯',
    page: 'https://im.qq.com/pcqq/index.shtml',
    note: '官网下载页',
    match: '^QQ$',
  },
  {
    id: 'wps',
    name: 'WPS Office',
    aliases: ['wps', 'wps office', '办公软件'],
    category: '办公',
    publisher: '金山',
    page: 'https://www.wps.cn/',
    note: '官网下载页',
    match: 'WPS',
  },
  {
    id: 'dingtalk',
    name: '钉钉',
    aliases: ['dingtalk', '钉钉'],
    category: '办公',
    publisher: '阿里巴巴',
    page: 'https://www.dingtalk.com/download',
    note: '官网下载页',
    match: '钉钉',
  },
  {
    id: '7zip',
    name: '7-Zip',
    aliases: ['7zip', '7-zip', '解压'],
    category: '工具',
    publisher: 'Igor Pavlov',
    page: 'https://www.7-zip.org/download.html',
    note: '官网下载页',
    match: '7-Zip',
  },
  {
    id: 'vlc',
    name: 'VLC media player',
    aliases: ['vlc', '播放器'],
    category: '影音',
    publisher: 'VideoLAN',
    page: 'https://www.videolan.org/vlc/download-windows.html',
    note: '官网下载页',
    match: 'VLC',
  },
  {
    id: 'everything',
    name: 'Everything',
    aliases: ['everything', '文件搜索'],
    category: '工具',
    publisher: 'voidtools',
    page: 'https://www.voidtools.com/zh-cn/downloads/',
    note: '官网下载页',
    match: 'Everything',
  },
  {
    id: 'potplayer',
    name: 'PotPlayer',
    aliases: ['potplayer', '播放器'],
    category: '影音',
    publisher: 'Kakao',
    page: 'https://potplayer.daum.net/',
    note: '官网下载页',
    match: 'PotPlayer',
  },
  {
    id: 'neteasemusic',
    name: '网易云音乐',
    aliases: ['网易云', 'netease', '网易云音乐'],
    category: '影音',
    publisher: '网易',
    page: 'https://music.163.com/#/download',
    note: '官网下载页',
    match: '网易云音乐',
  },
]

function installedScript(catalog) {
  const matches = catalog
    .filter((item) => item.match)
    .map((item) => ({ id: item.id, match: item.match }))
  return `
$ErrorActionPreference = 'SilentlyContinue'
$items = @()
$keys = @(
  'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
)
foreach ($key in $keys) {
  Get-ItemProperty $key | ForEach-Object {
    if ($_.DisplayName) {
      $items += [pscustomobject]@{ name = [string]$_.DisplayName; version = [string]$_.DisplayVersion }
    }
  }
}
$patterns = @(${matches.map((m) => `[pscustomobject]@{ id = '${m.id}'; pattern = '${m.match.replace(/'/g, "''")}' }`).join(',')})
$result = @()
foreach ($m in $patterns) {
  $hit = $items | Where-Object { $_.name -match $m.pattern } | Select-Object -First 1
  if ($hit) { $result += [pscustomobject]@{ id = $m.id; version = $hit.version; name = $hit.name } }
}
$result | ConvertTo-Json -Compress
`
}

class SoftwareService {
  constructor({ dataDir, onLog, onProgress }) {
    this.dataDir = dataDir
    this.root = path.join(dataDir, 'software')
    this.onLog = onLog || (() => {})
    this.onProgress = onProgress || (() => {})
    this.downloads = new Map()
    this.canceled = new Set()
    this.installedCache = null
    this.installedAt = 0
    this.custom = []
  }

  all() {
    return [...CATALOG, ...this.custom]
  }

  setCustom(list) {
    const ids = new Set(CATALOG.map((item) => item.id))
    const clean = []
    for (const item of Array.isArray(list) ? list : []) {
      const id = String(item?.id || '').trim()
      if (!id || ids.has(id)) continue
      ids.add(id)
      clean.push({
        id,
        name: String(item?.name || '').slice(0, 80),
        aliases: Array.isArray(item?.aliases)
          ? item.aliases.map((alias) => String(alias).slice(0, 40)).filter(Boolean).slice(0, 20)
          : String(item?.aliases || '')
              .split(/[,，\s]+/)
              .map((alias) => alias.trim())
              .filter(Boolean)
              .slice(0, 20),
        category: String(item?.category || '自定义').slice(0, 40),
        publisher: String(item?.publisher || '自定义').slice(0, 80),
        page: String(item?.page || '').slice(0, 500),
        url: String(item?.url || '').slice(0, 1000),
        fileName: String(item?.fileName || `${id}.exe`).slice(0, 120),
        note: String(item?.note || '自定义软件').slice(0, 200),
        match: String(item?.match || '').slice(0, 200),
        custom: true,
      })
    }
    this.custom = clean
    return this.custom
  }

  async detectInstalled() {
    if (this.installedCache && Date.now() - this.installedAt < 5 * 60 * 1000) return this.installedCache
    const script = installedScript(this.all())
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    const output = await new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true, timeout: 20000 },
        (_err, stdout) => resolve(String(stdout || '').trim()),
      )
    })
    const map = new Map()
    try {
      if (output) {
        const parsed = JSON.parse(output)
        for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
          if (item?.id) map.set(item.id, { version: item.version || '', name: item.name || '' })
        }
      }
    } catch {
      /* ignore */
    }
    this.installedCache = map
    this.installedAt = Date.now()
    return map
  }

  async list() {
    const installed = await this.detectInstalled()
    return this.all().map((item) => {
      const hit = installed.get(item.id)
      return {
        ...item,
        installed: Boolean(hit),
        installedVersion: hit?.version || '',
        installedName: hit?.name || '',
        downloaded: this.downloaded(item.id),
      }
    })
  }

  get(id) {
    return this.all().find((item) => item.id === id) || null
  }

  filePath(item) {
    return path.join(this.root, item.id, item.fileName || `${item.id}.exe`)
  }

  downloaded(id) {
    const item = this.get(id)
    if (!item) return false
    try {
      return fs.statSync(this.filePath(item)).size > 0
    } catch {
      return false
    }
  }

  async download(id) {
    const item = this.get(id)
    if (!item) throw new Error('软件不存在')
    if (!item.url) throw new Error('这个软件只提供官网下载页')
    if (this.downloads.has(id)) return { ok: false, error: '正在下载' }
    const target = this.filePath(item)
    await fsp.mkdir(path.dirname(target), { recursive: true })
    const tmp = `${target}.part`
    try {
      await fsp.rm(tmp, { force: true })
    } catch {
      /* ignore */
    }
    this.canceled.delete(id)
    let received = 0
    let last = 0
    let timer = null
    try {
      const curl = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'curl.exe')
      if (!fs.existsSync(curl)) throw new Error('系统缺少 curl.exe')
      const child = spawn(
        curl,
        ['-L', '--fail', '--retry', '2', '--connect-timeout', '20', '--output', tmp, item.url],
        { windowsHide: true, stdio: 'ignore' },
      )
      this.downloads.set(id, child)
      timer = setInterval(() => {
        try {
          const size = fs.statSync(tmp).size
          if (size !== received) {
            received = size
            const now = Date.now()
            if (now - last > 250) {
              last = now
              this.onProgress({ id, received, total: 0, percent: 0, done: false })
            }
          }
        } catch {
          /* 文件还没创建 */
        }
      }, 300)
      const code = await new Promise((resolve, reject) => {
        child.on('error', reject)
        child.on('exit', (exitCode) => resolve(exitCode))
      })
      if (timer) clearInterval(timer)
      timer = null
      if (this.canceled.has(id)) throw new Error('canceled')
      if (code !== 0) throw new Error(`curl 退出码 ${code}`)
      const final = this.filePath(item)
      await fsp.rm(final, { force: true })
      await fsp.rename(tmp, final)
      this.onProgress({ id, received, total: received, percent: 100, done: true })
      this.onLog(`软件下载完成：${item.name}`)
      return { ok: true, size: received }
    } catch (err) {
      if (timer) clearInterval(timer)
      const canceled = this.canceled.has(id) || err.message === 'canceled'
      this.onLog(canceled ? `已取消下载：${item.name}` : `下载失败：${item.name} ${err.message || err}`)
      try {
        await fsp.rm(tmp, { force: true })
      } catch {
        /* ignore */
      }
      return { ok: false, canceled, error: canceled ? '' : err.message || String(err) }
    } finally {
      this.downloads.delete(id)
      this.canceled.delete(id)
    }
  }

  cancel(id) {
    const child = this.downloads.get(id)
    if (!child) return { ok: false, error: '没有正在下载的任务' }
    this.canceled.add(id)
    try {
      child.kill()
    } catch {
      /* ignore */
    }
    return { ok: true }
  }

  async install(id) {
    const item = this.get(id)
    if (!item) return { ok: false, error: '软件不存在' }
    const file = this.filePath(item)
    if (!fs.existsSync(file)) return { ok: false, error: '还没有下载安装包' }
    try {
      const ext = path.extname(file).toLowerCase()
      const child =
        ext === '.msi'
          ? spawn('msiexec.exe', ['/i', file], { detached: true, stdio: 'ignore' })
          : spawn(file, [], { detached: true, stdio: 'ignore', windowsHide: false })
      child.unref()
      this.onLog(`已启动安装程序：${item.name}`)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message || String(err) }
    }
  }
}

module.exports = { SoftwareService, SOFTWARE_CATALOG: CATALOG }
