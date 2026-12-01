'use strict'

/** 资源管理器：列目录、递归统计文件夹大小（带缓存、后台定时刷新、进度/取消）。 */

const fsp = require('node:fs/promises')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFile, spawn } = require('node:child_process')

const CACHE_TTL = 10 * 60 * 1000
const MAX_ENTRIES = 5000
const MAX_CHILDREN = 200
const REFRESH_INTERVAL = 10 * 60 * 1000

function driveLetters() {
  const list = []
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    try {
      if (fs.existsSync(`${letter}:\\`)) list.push(letter)
    } catch {
      /* ignore */
    }
  }
  return list
}

class ExplorerService {
  constructor({ appRoot, onLog, desktop, dataDir, onUpdate, onFsChange, onIndexChanged }) {
    this.appRoot = appRoot
    this.desktop = desktop || path.join(os.homedir(), 'Desktop')
    this.dataDir = dataDir || ''
    this.onLog = onLog || (() => {})
    this.onUpdate = onUpdate || (() => {})
    this.onFsChange = onFsChange || (() => {})
    this.onIndexChanged = onIndexChanged || (() => {})
    this.watchers = new Map()
    this.fsTimers = new Map()
    this.analysisId = 0
    this.indexScanId = 0
    this.cancelAnalysis = false
    this.cancelIndex = false
    this.refreshing = new Set()
    this.indexBuilding = false
    this.indexProgress = null
    this.openWithCache = new Map()
    this.fullIndexFile = dataDir ? path.join(dataDir, 'explorer-index.json') : ''
    this.fullMetaFile = dataDir ? path.join(dataDir, 'explorer-index-meta.json') : ''
    this.fullEntries = null
    this.fullLoaded = false
    this.fullLoading = null
    this.fullBuiltAt = 0
    this.fullCount = 0
    this.fullBuilding = false
    this.fullCanceled = false
    this.fullProgress = null
    this.fullError = ''
    this.fullMeta = this.readFullMeta()
    this.indexDb = null
    if (dataDir) {
      try {
        const { IndexDb } = require('./index-db.cjs')
        this.indexDb = new IndexDb(path.join(dataDir, 'explorer-index.db'))
        this.fullBuiltAt = Number(this.indexDb.getMeta('builtAt', '0')) || 0
        this.fullCount = Number(this.indexDb.getMeta('count', '0')) || 0
        const rows = this.indexDb.count()
        if (rows > 0 && !this.fullCount) {
          // 上次迁移中断留下的半成品
          this.indexDb.clear()
        }
        if (!this.fullCount) {
          setTimeout(() => {
            void this.importLegacyIndex()
          }, 1500).unref?.()
        }
      } catch (err) {
        this.onLog(`SQLite 索引不可用，回退 JSON：${err.message || err}`)
        this.indexDb = null
      }
    }
    this.cacheFile = dataDir ? path.join(dataDir, 'explorer-cache.json') : ''
    this.cache = this.loadCache()
    this.saveTimer = null
    this.timer = setInterval(() => this.refreshStale(), REFRESH_INTERVAL)
    if (this.timer.unref) this.timer.unref()
  }

  loadCache() {
    if (!this.cacheFile) return { entries: {} }
    try {
      const data = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'))
      return { entries: data.entries && typeof data.entries === 'object' ? data.entries : {} }
    } catch {
      return { entries: {} }
    }
  }

  writeCache() {
    if (!this.cacheFile) return
    try {
      const entries = Object.entries(this.cache.entries)
        .sort((a, b) => (b[1].lastAccess || 0) - (a[1].lastAccess || 0))
        .slice(0, MAX_ENTRIES)
      this.cache.entries = Object.fromEntries(entries)
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true })
      fs.writeFileSync(this.cacheFile, JSON.stringify(this.cache), 'utf8')
    } catch {
      /* ignore */
    }
  }

  saveCacheSoon() {
    if (!this.cacheFile || this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.writeCache()
    }, 800)
    if (this.saveTimer.unref) this.saveTimer.unref()
  }

  dispose() {
    if (this.timer) clearInterval(this.timer)
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close()
      } catch {
        /* ignore */
      }
    }
    this.watchers.clear()
    for (const timer of this.fsTimers.values()) clearTimeout(timer)
    this.fsTimers.clear()
    if (this.indexDb) {
      this.indexDb.close()
      this.indexDb = null
    }
    this.writeCache()
  }

  /** 实时监控某个目录（Windows 下递归） */
  watch(root) {
    if (!root || this.watchers.has(root)) return { ok: true }
    try {
      const watcher = fs.watch(root, { recursive: true }, (eventType, filename) => {
        const relative = filename ? String(filename) : ''
        const changed = relative ? path.join(root, relative) : root
        this.invalidatePath(changed)
        const existing = this.fsTimers.get(root)
        if (existing) clearTimeout(existing)
        const timer = setTimeout(() => {
          this.fsTimers.delete(root)
          try {
            this.onFsChange({ root, path: changed, event: eventType, at: Date.now() })
          } catch {
            /* ignore */
          }
        }, 250)
        if (timer.unref) timer.unref()
        this.fsTimers.set(root, timer)
      })
      watcher.on('error', () => {
        this.unwatch(root)
      })
      this.watchers.set(root, watcher)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  unwatch(root) {
    const watcher = this.watchers.get(root)
    if (watcher) {
      try {
        watcher.close()
      } catch {
        /* ignore */
      }
      this.watchers.delete(root)
    }
    const timer = this.fsTimers.get(root)
    if (timer) clearTimeout(timer)
    this.fsTimers.delete(root)
    return { ok: true }
  }

  unwatchAll() {
    for (const root of [...this.watchers.keys()]) this.unwatch(root)
    return { ok: true }
  }

  /** 文件变化后让相关目录缓存失效，下次读取会重新统计 */
  invalidatePath(target) {
    let dir = target
    try {
      if (!fs.statSync(target).isDirectory()) dir = path.dirname(target)
    } catch {
      dir = path.extname(target) ? path.dirname(target) : target
    }
    let guard = 0
    while (dir && guard < 64) {
      delete this.cache.entries[dir]
      if (this.indexDb) this.indexDb.remove(dir)
      if (this.fullEntries) this.fullEntries.delete(path.resolve(dir))
      const parent = path.dirname(dir)
      if (parent === dir) break
      dir = parent
      guard += 1
    }
    this.saveCacheSoon()
  }

  drives() {
    return driveLetters().map((letter) => {
      try {
        const stat = fs.statfsSync(`${letter}:\\`)
        return {
          letter,
          path: `${letter}:\\`,
          total: Number(stat.blocks) * Number(stat.bsize),
          free: Number(stat.bavail) * Number(stat.bsize),
        }
      } catch {
        return { letter, path: `${letter}:\\`, total: 0, free: 0 }
      }
    })
  }

  async list(dir) {
    const target = dir || os.homedir()
    const entries = await fsp.readdir(target, { withFileTypes: true })
    const rows = []
    for (const entry of entries) {
      const full = path.join(target, entry.name)
      let stat = null
      try {
        stat = await fsp.lstat(full)
      } catch {
        continue
      }
      if (stat.isSymbolicLink()) continue
      rows.push({
        name: entry.name,
        path: full,
        isDir: entry.isDirectory(),
        size: entry.isFile() ? stat.size : 0,
        mtime: stat.mtimeMs,
        ext: entry.isFile() ? path.extname(entry.name).replace('.', '').toLowerCase() : '',
      })
    }
    rows.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
      return a.name.localeCompare(b.name, 'zh-CN')
    })
    return { path: target, entries: rows }
  }

  /** 只读缓存：切换目录不触发重建；force=true 才重新扫描 */
  async fullEntry(dir) {
    if (this.indexDb) return this.indexDb.get(dir)
    await this.ensureFullIndex()
    return this.fullEntries ? this.fullEntries.get(path.resolve(dir)) : null
  }

  async childrenFromFull(root) {
    let list = []
    try {
      list = await fsp.readdir(root, { withFileTypes: true })
    } catch {
      return []
    }
    if (this.indexDb) {
      const sizes = new Map(this.indexDb.children(root).map((row) => [row.path, row.bytes]))
      const children = []
      for (const entry of list) {
        if (entry.isSymbolicLink()) continue
        const full = path.join(root, entry.name)
        if (entry.isDirectory()) {
          children.push({ name: entry.name, path: full, isDir: true, bytes: sizes.get(full) || 0 })
        } else if (entry.isFile()) {
          try {
            const stat = await fsp.stat(full)
            children.push({ name: entry.name, path: full, isDir: false, bytes: stat.size })
          } catch {
            children.push({ name: entry.name, path: full, isDir: false, bytes: 0 })
          }
        }
      }
      return children.sort((a, b) => b.bytes - a.bytes).slice(0, MAX_CHILDREN)
    }
    await this.ensureFullIndex()
    if (!this.fullEntries) return []
    const children = []
    for (const entry of list) {
      if (entry.isSymbolicLink()) continue
      const full = path.join(root, entry.name)
      if (entry.isDirectory()) {
        const item = this.fullEntries.get(full)
        children.push({ name: entry.name, path: full, isDir: true, bytes: item ? item.bytes : 0 })
      } else if (entry.isFile()) {
        try {
          const stat = await fsp.stat(full)
          children.push({ name: entry.name, path: full, isDir: false, bytes: stat.size })
        } catch {
          children.push({ name: entry.name, path: full, isDir: false, bytes: 0 })
        }
      }
    }
    return children.sort((a, b) => b.bytes - a.bytes).slice(0, MAX_CHILDREN)
  }

  async analyze(root, onProgress, { force = false } = {}) {
    if (!force) {
      const full = await this.fullEntry(root)
      if (full) {
        const children = await this.childrenFromFull(root)
        return {
          ...full,
          ok: true,
          path: root,
          cached: true,
          indexed: true,
          full: true,
          children,
          scanned: full.files + full.dirs,
          elapsed: 0,
        }
      }
    }
    const cached = this.cache.entries[root]
    if (!force && cached) {
      cached.lastAccess = Date.now()
      this.saveCacheSoon()
      return { ...cached, ok: true, path: root, cached: true, indexed: true }
    }
    if (!force) {
      return {
        ok: true,
        path: root,
        indexed: false,
        bytes: 0,
        files: 0,
        dirs: 0,
        scanned: 0,
        children: [],
        updatedAt: 0,
      }
    }
    if (force) {
      this.cancelAnalysis = false
      return this.scan(root, onProgress)
    }
    return this.scan(root, onProgress)
  }

  indexStatus() {
    const entries = Object.values(this.cache.entries)
    const updatedAt = entries.reduce((max, item) => Math.max(max, item.updatedAt || 0), 0)
    return {
      entries: entries.length,
      updatedAt,
      building: this.indexBuilding,
      progress: this.indexProgress || null,
    }
  }

  /** 手动更新全局索引：把已统计过的目录重新扫一遍 */
  async refreshIndex(onProgress) {
    if (this.indexBuilding) return { ok: false, error: '正在更新索引' }
    const targets = Object.keys(this.cache.entries)
    if (!targets.length) return { ok: false, error: '还没有可更新的目录，请先统计几个文件夹' }
    this.indexBuilding = true
    this.cancelIndex = false
    const started = Date.now()
    let done = 0
    const total = targets.length
    try {
      for (const target of targets) {
        if (this.cancelIndex) break
        const estimate = this.estimate(target)
        this.indexProgress = { done, total, current: target, percent: (done / total) * 100, bytes: 0, estimate }
        onProgress?.({ done, total, current: target, percent: (done / total) * 100, bytes: 0, estimate })
        try {
          await this.scan(
            target,
            (progress) => {
              const fraction = estimate ? Math.min(0.999, (progress.bytes || 0) / estimate) : 0
              const percent = ((done + fraction) / total) * 100
              this.indexProgress = {
                done,
                total,
                current: target,
                percent,
                bytes: progress.bytes || 0,
                estimate,
              }
              onProgress?.({
                done,
                total,
                current: target,
                percent,
                bytes: progress.bytes || 0,
                estimate,
              })
            },
            { mode: 'index' },
          )
        } catch {
          /* 单个失败继续 */
        }
        done += 1
      }
      this.indexProgress = { done, total, current: '', percent: 100, bytes: 0, estimate: 0 }
      return { ok: !this.cancelIndex, canceled: this.cancelIndex, done, total, elapsed: Date.now() - started }
    } finally {
      this.indexBuilding = false
      this.saveCacheSoon()
    }
  }

  readFullMeta() {
    if (!this.fullMetaFile) return { builtAt: 0, count: 0 }
    try {
      const data = JSON.parse(fs.readFileSync(this.fullMetaFile, 'utf8'))
      return { builtAt: Number(data.builtAt) || 0, count: Number(data.count) || 0, roots: data.roots || [] }
    } catch {
      return { builtAt: 0, count: 0 }
    }
  }

  async importLegacyIndex() {
    if (!this.indexDb || this.fullCount > 0) return
    if (!this.fullIndexFile || !fs.existsSync(this.fullIndexFile)) return
    if (this.fullMeta.count <= 0) return
    try {
      this.onLog(`发现旧 JSON 索引，开始迁移到 SQLite（${this.fullMeta.count.toLocaleString()} 个目录）`)
      const data = JSON.parse(await fsp.readFile(this.fullIndexFile, 'utf8'))
      const entries = data.entries || {}
      for (const [key, value] of Object.entries(entries)) {
        this.indexDb.upsert(key, {
          bytes: value.bytes || 0,
          files: value.files || 0,
          dirs: value.dirs || 0,
          updatedAt: value.updatedAt || Date.now(),
        })
      }
      this.indexDb.commit()
      this.fullCount = this.indexDb.count()
      this.fullBuiltAt = Number(data.builtAt) || Date.now()
      this.indexDb.setMeta('builtAt', this.fullBuiltAt)
      this.indexDb.setMeta('count', this.fullCount)
      this.indexDb.setMeta('roots', JSON.stringify(data.roots || []))
      this.onLog(`SQLite 索引迁移完成：${this.fullCount.toLocaleString()} 个目录`)
      try {
        this.onIndexChanged({ ok: true, dirs: this.fullCount, migrated: true })
      } catch {
        /* ignore */
      }
    } catch (err) {
      this.onLog(`旧索引迁移失败，请重建：${err.message || err}`)
      try {
        this.indexDb.clear()
        this.fullCount = 0
        this.fullBuiltAt = 0
      } catch {
        /* ignore */
      }
    }
  }

  async ensureFullIndex() {
    if (this.fullLoaded) return
    if (this.fullLoading) return this.fullLoading
    this.fullLoading = this.loadFullIndex()
    return this.fullLoading
  }

  async loadFullIndex() {
    this.fullBuiltAt = this.fullMeta.builtAt || 0
    this.fullCount = this.fullMeta.count || 0
    if (!this.fullIndexFile || !fs.existsSync(this.fullIndexFile)) {
      this.fullLoaded = true
      this.fullLoading = null
      return
    }
    try {
      const data = JSON.parse(await fsp.readFile(this.fullIndexFile, 'utf8'))
      this.fullEntries = new Map(Object.entries(data.entries || {}))
      this.fullBuiltAt = Number(data.builtAt) || this.fullBuiltAt
      this.fullCount = this.fullEntries.size
    } catch (err) {
      this.onLog(`读取全量索引失败：${err.message || err}`)
      this.fullEntries = new Map()
    } finally {
      this.fullLoaded = true
      this.fullLoading = null
    }
  }

  fullStatus() {
    return {
      builtAt: this.fullBuiltAt || this.fullMeta.builtAt || 0,
      count: this.fullCount || this.fullMeta.count || 0,
      building: this.fullBuilding,
      progress: this.fullProgress,
      error: this.fullError || '',
    }
  }

  cancelFullIndex() {
    this.fullCanceled = true
    return { ok: true }
  }

  async localDriveRoots(includeNetwork = false) {
    const all = this.drives().map((item) => item.path)
    try {
      const condition = includeNetwork
        ? '($_.DriveType -eq 2 -or $_.DriveType -eq 3 -or $_.DriveType -eq 4)'
        : '($_.DriveType -eq 3)'
      const script = `Get-CimInstance Win32_LogicalDisk | Where-Object { ${condition} } | ForEach-Object { $_.DeviceID }`
      const encoded = Buffer.from(script, 'utf16le').toString('base64')
      const output = await new Promise((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
          { windowsHide: true, timeout: 12000 },
          (_err, stdout) => resolve(String(stdout || '')),
        )
      })
      const local = output
        .split(/\r?\n/)
        .map((line) => line.trim().toUpperCase())
        .filter(Boolean)
      if (local.length) return all.filter((root) => local.includes(root.slice(0, 2)))
    } catch {
      /* 查询失败则退回全部盘符 */
    }
    return all
  }

  async writeFullIndex(entries, builtAt, roots) {
    await fsp.mkdir(path.dirname(this.fullIndexFile), { recursive: true })
    const tmp = `${this.fullIndexFile}.tmp`
    await new Promise((resolve, reject) => {
      const stream = fs.createWriteStream(tmp, { encoding: 'utf8' })
      let buffer = `{"builtAt":${builtAt},"roots":${JSON.stringify(roots)},"entries":{`
      let first = true
      let count = 0
      const pump = async () => {
        for (const [key, value] of entries) {
          buffer += `${first ? '' : ','}${JSON.stringify(key)}:${JSON.stringify(value)}`
          first = false
          count += 1
          if (buffer.length >= 512 * 1024) {
            if (!stream.write(buffer)) {
              await new Promise((done) => stream.once('drain', done))
            }
            buffer = ''
          }
          if (count % 2000 === 0) await new Promise((done) => setImmediate(done))
        }
        buffer += '}}'
        stream.end(buffer, resolve)
      }
      stream.on('error', reject)
      pump().catch((err) => {
        try {
          stream.destroy()
        } catch {
          /* ignore */
        }
        reject(err)
      })
    })
    await fsp.rename(tmp, this.fullIndexFile)
  }

  /** 全量扫描本地盘，记录每个目录的递归大小 */
  async buildFullIndex(roots, onProgress, { includeNetwork = false } = {}) {
    if (this.fullBuilding) return { ok: false, error: '正在建立全量索引' }
    this.fullBuilding = true
    this.fullCanceled = false
    this.fullError = ''
    const targets = (roots && roots.length ? roots : await this.localDriveRoots(includeNetwork)).map((root) => path.resolve(root))
    const useDb = Boolean(this.indexDb)
    const entries = useDb ? null : new Map()
    const store = (dir, stats) => {
      if (useDb) this.indexDb.upsert(dir, stats)
      else entries.set(dir, stats)
    }
    if (useDb) {
      try {
        this.indexDb.clear()
      } catch (err) {
        this.fullError = `清空索引失败：${err.message || err}`
        this.fullBuilding = false
        return { ok: false, error: this.fullError }
      }
    }
    let dirs = 0
    let files = 0
    let bytes = 0
    let lastEmit = 0
    let totalUsed = 0
    let currentRootUsed = 0
    let currentRootStart = 0
    try {
      const driveStats = this.drives()
      for (const root of targets) {
        const stat = driveStats.find((item) => item.path === root)
        if (stat) totalUsed += Math.max(0, stat.total - stat.free)
      }
      const emit = (current, rootIndex) => {
        const now = Date.now()
        if (now - lastEmit < 350) return
        lastEmit = now
        const percent = totalUsed ? Math.min(99.9, (bytes / totalUsed) * 100) : 0
        const drivePercent = currentRootUsed
          ? Math.min(99.9, ((bytes - currentRootStart) / currentRootUsed) * 100)
          : 0
        this.fullProgress = {
          percent,
          drivePercent,
          dirs,
          files,
          bytes,
          current,
          roots: targets,
          rootIndex,
          rootTotal: targets.length,
          rootUsed: currentRootUsed,
        }
        onProgress?.(this.fullProgress)
      }
      const walk = async (dir, rootIndex) => {
        if (this.fullCanceled) throw new Error('__canceled__')
        let size = 0
        let fileCount = 0
        let dirCount = 0
        let list = []
        try {
          list = await fsp.readdir(dir, { withFileTypes: true })
        } catch {
          store(dir, { bytes: 0, files: 0, dirs: 0, updatedAt: Date.now() })
          return { bytes: 0, files: 0, dirs: 0 }
        }
        for (const entry of list) {
          if (this.fullCanceled) throw new Error('__canceled__')
          if (entry.isSymbolicLink()) continue
          const full = path.join(dir, entry.name)
          if (entry.isDirectory()) {
            const sub = await walk(full, rootIndex)
            size += sub.bytes
            fileCount += sub.files
            dirCount += sub.dirs + 1
          } else if (entry.isFile()) {
            try {
              const stat = await fsp.stat(full)
              size += stat.size
              fileCount += 1
              files += 1
              bytes += stat.size
            } catch {
              /* 权限或占用 */
            }
          }
        }
        store(dir, { bytes: size, files: fileCount, dirs: dirCount, updatedAt: Date.now() })
        dirs += 1
        files += 0
        emit(dir, rootIndex)
        return { bytes: size, files: fileCount, dirs: dirCount }
      }

      for (let index = 0; index < targets.length; index += 1) {
        const drive = driveStats.find((item) => item.path === targets[index])
        currentRootUsed = drive ? Math.max(0, drive.total - drive.free) : 0
        currentRootStart = bytes
        await walk(targets[index], index)
      }

      if (useDb) {
        this.indexDb.commit()
        this.fullBuiltAt = Date.now()
        this.indexDb.setMeta('builtAt', this.fullBuiltAt)
        this.fullCount = this.indexDb.count()
        this.indexDb.setMeta('count', this.fullCount)
        this.indexDb.setMeta('roots', JSON.stringify(targets))
        this.fullEntries = null
        this.fullLoaded = true
      } else {
        this.fullEntries = entries
        this.fullLoaded = true
        this.fullBuiltAt = Date.now()
        this.fullCount = entries.size
      }
      this.fullProgress = {
        percent: 100,
        drivePercent: 100,
        dirs,
        files,
        bytes,
        current: '',
        roots: targets,
        rootIndex: targets.length,
        rootTotal: targets.length,
        rootUsed: 0,
      }
      if (!useDb && this.fullIndexFile) {
        await this.writeFullIndex(entries, this.fullBuiltAt, targets)
        await fsp.writeFile(
          this.fullMetaFile,
          JSON.stringify({ builtAt: this.fullBuiltAt, count: entries.size, roots: targets }),
          'utf8',
        )
      }
      const total = useDb ? this.fullCount : entries.size
      this.onLog(`全量索引完成：${total.toLocaleString()} 个目录`)
      return { ok: true, dirs: total, bytes, roots: targets }
    } catch (err) {
      const canceled = String(err.message) === '__canceled__'
      this.fullError = canceled ? '' : String(err.message || err)
      if (useDb) {
        try {
          this.indexDb.clear()
          this.indexDb.setMeta('count', '0')
          this.fullCount = 0
          this.fullBuiltAt = 0
        } catch {
          /* ignore */
        }
      }
      this.onLog(canceled ? '全量索引已取消' : `全量索引失败：${err.message || err}`)
      return { ok: false, canceled, error: canceled ? '' : String(err.message || err) }
    } finally {
      this.fullBuilding = false
      this.fullCanceled = false
    }
  }
  estimate(root) {
    const cached = this.cache.entries[root]
    if (cached && cached.bytes > 0) return cached.bytes
    try {
      const parent = this.cache.entries[path.dirname(root)]
      const child = parent?.children?.find((item) => item.path === root)
      if (child && child.bytes > 0) return child.bytes
    } catch {
      /* ignore */
    }
    if (/^[A-Za-z]:\\?$/.test(root)) {
      try {
        const stat = fs.statfsSync(root)
        return (Number(stat.blocks) - Number(stat.bavail)) * Number(stat.bsize)
      } catch {
        return 0
      }
    }
    return 0
  }

  async scan(root, onProgress, { mode = 'analysis' } = {}) {
    const id = mode === 'index' ? ++this.indexScanId : ++this.analysisId
    const started = Date.now()
    const totalEstimate = this.estimate(root)
    let bytes = 0
    let files = 0
    let dirs = 0
    let scanned = 0
    const childBytes = new Map()
    const stack = [{ dir: root, top: '' }]
    let lastEmit = 0

    const canceled = () =>
      mode === 'index'
        ? this.cancelIndex || id !== this.indexScanId
        : this.cancelAnalysis || id !== this.analysisId

    while (stack.length) {
      const item = stack.pop()
      let entries
      try {
        entries = await fsp.readdir(item.dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (canceled()) {
          return { ok: false, canceled: true, path: root, id, bytes, files, dirs, scanned }
        }
        const full = path.join(item.dir, entry.name)
        const top = item.top || entry.name
        scanned += 1
        if (entry.isDirectory()) {
          dirs += 1
          stack.push({ dir: full, top })
        } else if (entry.isFile()) {
          try {
            const stat = await fsp.stat(full)
            bytes += stat.size
            files += 1
            childBytes.set(top, (childBytes.get(top) || 0) + stat.size)
          } catch {
            /* 权限/占用 */
          }
        }
        const now = Date.now()
        if (now - lastEmit > 200) {
          lastEmit = now
          const percent = totalEstimate ? Math.min(99, Math.round((bytes / totalEstimate) * 100)) : 0
          onProgress?.({ id, path: root, bytes, files, dirs, scanned, total: totalEstimate, percent, current: full })
        }
      }
    }

    let children = []
    try {
      const entries = await fsp.readdir(root, { withFileTypes: true })
      children = entries
        .filter((entry) => !entry.isSymbolicLink())
        .map((entry) => {
          const full = path.join(root, entry.name)
          return {
            name: entry.name,
            path: full,
            isDir: entry.isDirectory(),
            bytes: childBytes.get(entry.name) || 0,
          }
        })
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, MAX_CHILDREN)
    } catch {
      children = []
    }

    const result = {
      ok: true,
      path: root,
      id,
      bytes,
      files,
      dirs,
      scanned,
      elapsed: Date.now() - started,
      children,
      cached: false,
      updatedAt: Date.now(),
      totalEstimate,
    }
    this.cache.entries[root] = {
      bytes,
      files,
      dirs,
      scanned,
      elapsed: result.elapsed,
      children,
      updatedAt: result.updatedAt,
      lastAccess: Date.now(),
    }
    this.saveCacheSoon()
    if (this.fullEntries) {
      this.fullEntries.set(path.resolve(root), {
        bytes,
        files,
        dirs,
        updatedAt: result.updatedAt,
      })
    }
    if (this.indexDb) {
      try {
        this.indexDb.upsert(root, { bytes, files, dirs, updatedAt: result.updatedAt })
        this.indexDb.commit()
      } catch {
        /* ignore */
      }
    }
    try {
      this.onUpdate(result)
    } catch {
      /* ignore */
    }
    return result
  }

  /** 后台刷新：不阻塞当前请求 */
  scheduleRefresh(root) {
    if (!root || this.refreshing.has(root)) return
    this.refreshing.add(root)
    const timer = setTimeout(() => {
      const run = async () => {
        try {
          if (this.canceled) return
          await this.scan(root, () => {})
        } catch (err) {
          this.onLog(`后台统计失败：${root} ${err.message || err}`)
        } finally {
          this.refreshing.delete(root)
        }
      }
      void run()
    }, 400)
    if (timer.unref) timer.unref()
  }

  /** 每 10 分钟刷新最近访问过的、已过期的目录（最多 3 个） */
  refreshStale() {
    const now = Date.now()
    const stale = Object.entries(this.cache.entries)
      .filter(([, item]) => now - (item.updatedAt || 0) > CACHE_TTL)
      .sort((a, b) => (b[1].lastAccess || 0) - (a[1].lastAccess || 0))
      .slice(0, 3)
    for (const [root] of stale) this.scheduleRefresh(root)
  }

  cancel() {
    this.cancelAnalysis = true
    this.analysisId += 1
    return { ok: true }
  }

  cancelIndex() {
    this.cancelIndex = true
    this.indexScanId += 1
    return { ok: true }
  }
  async open(target) {
    const { shell } = require('electron')
    if (!target) return { ok: false }
    const error = await shell.openPath(target)
    return { ok: !error, error }
  }

  reveal(target) {
    const { shell } = require('electron')
    if (target) shell.showItemInFolder(target)
    return { ok: true }
  }

  async openWithList(file) {
    const ext = path.extname(file).toLowerCase()
    if (!ext) return []
    const cached = this.openWithCache.get(ext)
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.items
    const safeExt = ext.replace(/'/g, "''")
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ext = '${safeExt}'
$items = @()
$seen = @{}
function Resolve-Exe($name) {
  if (-not $name) { return $null }
  $name = [Environment]::ExpandEnvironmentVariables($name)
  if (Test-Path -LiteralPath $name) { return (Resolve-Path -LiteralPath $name).Path }
  $app = (Get-ItemProperty "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\$name").'(default)'
  if ($app -and (Test-Path -LiteralPath $app)) { return [Environment]::ExpandEnvironmentVariables($app) }
  $cmd = Get-Command $name -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}
function Exe-From-Command($command) {
  if (-not $command) { return $null }
  if ($command -match '^\\s*"([^"]+)"') { return $matches[1] }
  if ($command -match '^\\s*([^\\s]+)') { return $matches[1] }
  return $null
}
function Add-Item($exe, $default) {
  if (-not $exe) { return }
  $exe = [Environment]::ExpandEnvironmentVariables($exe)
  if (-not (Test-Path -LiteralPath $exe)) { return }
  $key = $exe.ToLower()
  if ($global:seen.ContainsKey($key)) { return }
  $global:seen[$key] = $true
  $name = ''
  try { $name = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).FileDescription } catch {}
  if (-not $name) { $name = [IO.Path]::GetFileNameWithoutExtension($exe) }
  $global:items += [pscustomobject]@{ name = $name; path = $exe; default = [bool]$default }
}
$progid = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\\$ext").'(default)'
if ($progid) {
  $command = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\\$progid\\shell\\open\\command").'(default)'
  Add-Item (Resolve-Exe (Exe-From-Command $command)) $true
}
$owl = "Registry::HKEY_CLASSES_ROOT\\$ext\\OpenWithList"
if (Test-Path $owl) {
  $key = Get-Item $owl
  foreach ($valueName in $key.GetValueNames()) {
    if ($valueName -eq 'MRUList') { continue }
    Add-Item (Resolve-Exe $key.GetValue($valueName)) $false
  }
}
$appsRoot = Get-ChildItem "Registry::HKEY_CLASSES_ROOT\\Applications"
foreach ($appKey in $appsRoot) {
  $types = (Get-ItemProperty "$($appKey.PSPath)\\SupportedTypes").PSObject.Properties | Where-Object { $_.Name -eq $ext }
  if (-not $types) { continue }
  $command = (Get-ItemProperty "$($appKey.PSPath)\\shell\\open\\command").'(default)'
  Add-Item (Resolve-Exe (Exe-From-Command $command)) $false
}
$items | ConvertTo-Json -Compress
`
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    const output = await new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true, timeout: 15000 },
        (_err, stdout) => resolve(String(stdout || '').trim()),
      )
    })
    let items = []
    try {
      const parsed = JSON.parse(output || '[]')
      items = (Array.isArray(parsed) ? parsed : [parsed]).map((item) => ({
        name: item.name || path.basename(item.path || ''),
        path: item.path,
        default: Boolean(item.default),
      }))
    } catch {
      items = []
    }
    items.sort((a, b) => Number(b.default) - Number(a.default) || a.name.localeCompare(b.name, 'zh-CN'))
    this.openWithCache.set(ext, { at: Date.now(), items })
    return items
  }

  openWith(file, exe) {
    if (!file || !exe || !fs.existsSync(exe)) return { ok: false, error: '应用不存在' }
    try {
      const child = spawn(exe, [file], { detached: true, stdio: 'ignore' })
      child.unref()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  openWithDialog(file) {
    if (!file) return { ok: false }
    try {
      const child = spawn('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', file], {
        detached: true,
        stdio: 'ignore',
      })
      child.unref()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  quick() {
    return [
      { label: '主目录', path: os.homedir() },
      { label: '桌面', path: this.desktop },
      { label: '下载', path: path.join(os.homedir(), 'Downloads') },
      { label: '文档', path: path.join(os.homedir(), 'Documents') },
      { label: '工具箱数据', path: this.dataDir },
    ].filter((item) => item.path && fs.existsSync(item.path))
  }
}

module.exports = { ExplorerService }
