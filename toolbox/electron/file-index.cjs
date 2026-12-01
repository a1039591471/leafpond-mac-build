'use strict'

/**
 * 全盘文件索引（内置，不依赖 Everything）。
 *
 * - 按盘符调用系统 dir 枚举文件，过滤系统/缓存目录
 * - 每个盘一个文本索引 data/search-index/<盘符>.txt，一行一个完整路径
 * - 索引常驻内存缓存，搜索按子串匹配，只返回前 N 条
 * - 首次使用需要手动触发一次「建立索引」
 */

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { spawn } = require('node:child_process')

const SKIP = [
  '\\windows\\',
  '\\$recycle.bin\\',
  '\\system volume information\\',
  '\\node_modules\\',
  '\\.git\\',
  '\\appdata\\local\\temp\\',
  '\\appdata\\local\\packages\\',
]

function shouldSkip(lower) {
  return SKIP.some((part) => lower.includes(part))
}

class FileIndex {
  constructor({ dataDir, onLog }) {
    this.dir = path.join(dataDir, 'search-index')
    this.metaFile = path.join(this.dir, 'meta.json')
    this.onLog = onLog || (() => {})
    this.cache = new Map()
    this.building = false
    this.currentDrive = ''
    this.currentFiles = 0
    this.currentDirs = 0
    this.currentPhase = ''
    this.startedAt = null
    this.finishedAt = null
    this.currentStartedAt = null
    this.cancelled = false
    this.builtDrives = []
    this.meta = this.readMeta()
  }

  readMeta() {
    try {
      return JSON.parse(fs.readFileSync(this.metaFile, 'utf8'))
    } catch {
      return { drives: {} }
    }
  }

  writeMeta() {
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      fs.writeFileSync(this.metaFile, JSON.stringify(this.meta, null, 2), 'utf8')
    } catch {
      /* ignore */
    }
  }

  drives() {
    if (process.env.NEBULA_INDEX_DRIVES) {
      return process.env.NEBULA_INDEX_DRIVES.split(',')
        .map((item) => item.trim().toUpperCase())
        .filter(Boolean)
    }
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

  status() {
    const drives = this.drives().map((letter) => {
      const info = this.meta.drives?.[letter] || {}
      return {
        letter,
        files: info.files || 0,
        dirs: info.dirs || 0,
        format: info.format || 1,
        builtAt: info.builtAt || null,
        bytes: info.bytes || 0,
      }
    })
    const totalDrives = drives.length
    return {
      building: this.building,
      cancelled: this.cancelled,
      currentDrive: this.currentDrive,
      currentFiles: this.currentFiles,
      currentDirs: this.currentDirs,
      currentPhase: this.currentPhase,
      currentStartedAt: this.currentStartedAt,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      elapsedMs: this.startedAt ? (this.finishedAt || Date.now()) - this.startedAt : 0,
      completedDrives: this.builtDrives.length,
      totalDrives,
      drives,
      indexedFiles: drives.reduce((sum, item) => sum + item.files, 0),
    }
  }

  /** 跑一次 dir，按行回调；files 与 dirs 分两遍，便于区分类型 */
  scan(letter, dirsOnly, onLine) {
    return new Promise((resolve) => {
      // 注意：cmd 的 dir 里 D: 表示“D 盘当前目录”，不是根；必须写 D:\* 才会枚举整盘
      const command = `dir /s /b ${dirsOnly ? '/ad' : '/a-d'} ${letter}:\\*`
      const child = spawn('cmd.exe', ['/d', '/s', '/c', command], { windowsHide: true })
      this.child = child
      let buffer = ''
      const decoder = new TextDecoder('gbk')
      child.stdout.on('data', (chunk) => {
        buffer += decoder.decode(chunk, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const value = line.trim()
          if (!value) continue
          if (shouldSkip(value.toLowerCase())) continue
          onLine(value)
        }
      })
      child.on('error', () => resolve())
      child.on('exit', () => {
        buffer += decoder.decode()
        if (buffer.trim()) onLine(buffer.trim())
        resolve()
      })
    })
  }

  async buildDrive(letter) {
    fs.mkdirSync(this.dir, { recursive: true })
    const target = path.join(this.dir, `${letter}.txt`)
    const temp = `${target}.tmp`
    const stream = fs.createWriteStream(temp, 'utf8')
    this.currentDrive = letter
    this.currentFiles = 0
    this.currentDirs = 0
    this.currentStartedAt = Date.now()
    this.currentPhase = 'files'

    await this.scan(letter, false, (file) => {
      stream.write(`F\t${file}\n`)
      this.currentFiles += 1
    })
    if (!this.cancelled) {
      this.currentPhase = 'dirs'
      await this.scan(letter, true, (dir) => {
        stream.write(`D\t${dir}\n`)
        this.currentDirs += 1
      })
    }
    await new Promise((resolve) => stream.end(resolve))

    if (this.cancelled) {
      try {
        await fsp.rm(temp, { force: true })
      } catch {
        /* ignore */
      }
      this.onLog(`索引已取消：${letter}`)
      return
    }

    try {
      await fsp.rename(temp, target)
      const stat = await fsp.stat(target)
      const previous = this.meta.drives?.[letter] || {}
      this.meta.drives = {
        ...this.meta.drives,
        [letter]: {
          files: this.currentFiles,
          dirs: this.currentDirs,
          bytes: stat.size,
          builtAt: new Date().toISOString(),
          format: 2,
        },
      }
      this.writeMeta()
      this.cache.delete(letter)
      this.onLog(`索引完成：${letter}: ${this.currentFiles} 个文件 / ${this.currentDirs} 个文件夹`)
      if (previous.files) {
        this.onLog(`上次索引：${previous.files} 个文件`)
      }
    } catch (err) {
      this.onLog(`索引写入失败：${err.message}`)
    }
  }

  async build() {
    if (this.building) return { ok: false, error: '正在建立索引' }
    this.building = true
    this.cancelled = false
    this.builtDrives = []
    this.startedAt = Date.now()
    this.finishedAt = null
    try {
      for (const letter of this.drives()) {
        if (this.cancelled) break
        await this.buildDrive(letter)
        if (!this.cancelled) this.builtDrives.push(letter)
        this.currentDrive = ''
        this.currentFiles = 0
        this.currentStartedAt = null
      }
      return { ok: !this.cancelled, cancelled: this.cancelled }
    } finally {
      this.building = false
      this.finishedAt = Date.now()
      this.currentDrive = ''
      this.currentFiles = 0
      this.currentDirs = 0
      this.currentPhase = ''
      this.currentStartedAt = null
    }
  }

  cancel() {
    this.cancelled = true
    if (this.child && !this.child.killed) {
      try {
        this.child.kill()
      } catch {
        /* ignore */
      }
    }
    this.child = null
    return { ok: true }
  }

  load(letter) {    if (this.cache.has(letter)) return this.cache.get(letter)
    let lines = []
    try {
      lines = fs.readFileSync(path.join(this.dir, `${letter}.txt`), 'utf8').split('\n')
    } catch {
      lines = []
    }
    const items = lines.filter(Boolean).map((line) => {
      const tab = line.indexOf('\t')
      if (tab > 0) {
        const type = line.slice(0, tab) === 'D' ? 'dir' : 'file'
        const value = line.slice(tab + 1)
        return { type, path: value, lower: value.toLowerCase() }
      }
      // 兼容旧格式（只有文件、无前缀）
      return { type: 'file', path: line, lower: line.toLowerCase() }
    })
    this.cache.set(letter, items)
    return items
  }

  search(query, limit = 20, type = '') {
    const q = String(query || '').trim().toLowerCase()
    if (q.length === 0) return []
    const results = []
    for (const letter of this.drives()) {
      if (this.meta.drives?.[letter]?.files === undefined) continue
      for (const item of this.load(letter)) {
        if (type && item.type !== type) continue
        if (item.lower.includes(q)) {
          results.push({
            name: path.basename(item.path) || item.path,
            path: item.path,
            type: item.type,
            group: item.type === 'dir' ? '文件夹' : '文件',
          })
          if (results.length >= limit) return results
        }
      }
    }
    return results
  }
}

module.exports = { FileIndex }
