'use strict'

/** 文件整理：按规则预览/移动/复制文件，并支持撤销上一次操作。 */

const fsp = require('node:fs/promises')
const fs = require('node:fs')
const path = require('node:path')

const CATEGORY = {
  image: { label: '图片', list: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico', 'heic', 'tif', 'tiff'] },
  video: { label: '视频', list: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', 'ts', 'rmvb'] },
  audio: { label: '音频', list: ['mp3', 'flac', 'wav', 'aac', 'ogg', 'm4a', 'wma', 'ape'] },
  document: { label: '文档', list: ['doc', 'docx', 'pdf', 'txt', 'md', 'rtf', 'odt', 'wps', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'epub'] },
  archive: { label: '压缩包', list: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso'] },
  code: { label: '代码', list: ['js', 'ts', 'tsx', 'jsx', 'json', 'java', 'py', 'c', 'cpp', 'h', 'cs', 'go', 'rs', 'html', 'css', 'scss', 'vue', 'sql', 'sh', 'ps1', 'bat'] },
}

const SKIP_DIRS = ['node_modules', '.git', '$recycle.bin', 'system volume information', 'windows']

function categoryOf(ext) {
  for (const item of Object.values(CATEGORY)) {
    if (item.list.includes(ext)) return item.label
  }
  return '其他'
}

function parseExtensions(value) {
  if (Array.isArray(value)) return value.map((item) => String(item).toLowerCase().replace(/^\./, '')).filter(Boolean)
  return String(value || '')
    .split(/[,，\s]+/)
    .map((item) => item.toLowerCase().replace(/^\./, ''))
    .filter(Boolean)
}

class OrganizerService {
  constructor({ dataDir, onLog }) {
    this.logFile = path.join(dataDir, 'file-organizer-log.json')
    this.onLog = onLog || (() => {})
    this.canceled = false
    this.running = false
  }

  readLogs() {
    try {
      const data = JSON.parse(fs.readFileSync(this.logFile, 'utf8'))
      return Array.isArray(data) ? data : []
    } catch {
      return []
    }
  }

  writeLogs(logs) {
    try {
      fs.mkdirSync(path.dirname(this.logFile), { recursive: true })
      fs.writeFileSync(this.logFile, JSON.stringify(logs.slice(0, 20), null, 2), 'utf8')
    } catch {
      /* ignore */
    }
  }

  normalize(payload) {
    const source = String(payload?.source || '')
    const dest = String(payload?.dest || '')
    if (!source || !dest) throw new Error('请选择源目录和目标目录')
    if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) throw new Error('源目录不存在')
    const rules = payload?.rules || {}
    return {
      source,
      dest,
      move: payload?.move !== false,
      recursive: payload?.recursive !== false,
      conflict: ['skip', 'rename', 'overwrite'].includes(payload?.conflict) ? payload.conflict : 'skip',
      extensions: parseExtensions(rules.extensions),
      keyword: String(rules.keyword || '').trim().toLowerCase(),
      minMB: Math.max(0, Number(rules.minMB) || 0),
      maxMB: Math.max(0, Number(rules.maxMB) || 0),
      days: Math.max(0, Number(rules.days) || 0),
      structure: ['type', 'ext', 'date', 'fixed'].includes(rules.structure) ? rules.structure : 'type',
    }
  }

  async scan(config, onProgress) {
    const files = []
    const stack = [config.source]
    const destResolved = path.resolve(config.dest).toLowerCase()
    while (stack.length) {
      const dir = stack.pop()
      let entries
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (this.canceled) return files
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          if (!config.recursive) continue
          if (SKIP_DIRS.some((name) => entry.name.toLowerCase() === name)) continue
          if (path.resolve(full).toLowerCase() === destResolved) continue
          stack.push(full)
          continue
        }
        if (!entry.isFile()) continue
        let stat
        try {
          stat = await fsp.stat(full)
        } catch {
          continue
        }
        files.push({
          path: full,
          name: entry.name,
          ext: path.extname(entry.name).replace('.', '').toLowerCase(),
          size: stat.size,
          mtime: stat.mtimeMs,
        })
        if (files.length % 200 === 0) onProgress?.({ phase: 'scan', count: files.length, current: full })
      }
    }
    return files
  }

  match(file, config) {
    if (config.extensions.length && !config.extensions.includes(file.ext)) return false
    if (config.keyword && !file.name.toLowerCase().includes(config.keyword)) return false
    if (config.minMB && file.size < config.minMB * 1024 * 1024) return false
    if (config.maxMB && file.size > config.maxMB * 1024 * 1024) return false
    if (config.days && Date.now() - file.mtime > config.days * 24 * 3600 * 1000) return false
    return true
  }

  subfolder(file, config) {
    if (config.structure === 'fixed') return ''
    if (config.structure === 'ext') return (file.ext || '无扩展名').toUpperCase()
    if (config.structure === 'date') {
      const date = new Date(file.mtime)
      return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}`
    }
    return categoryOf(file.ext)
  }

  uniqueTarget(dir, name, conflict) {
    const ext = path.extname(name)
    const base = path.basename(name, ext)
    let target = path.join(dir, name)
    if (!fs.existsSync(target)) return target
    if (conflict === 'skip') return null
    if (conflict === 'overwrite') return target
    let index = 1
    while (fs.existsSync(target)) {
      target = path.join(dir, `${base} (${index})${ext}`)
      index += 1
    }
    return target
  }

  async plan(config, onProgress) {
    this.canceled = false
    const files = await this.scan(config, onProgress)
    if (this.canceled) return { ok: false, canceled: true, items: [], count: 0, bytes: 0, conflicts: 0 }
    const items = []
    let bytes = 0
    let conflicts = 0
    let scanned = 0
    for (const file of files) {
      scanned += 1
      if (!this.match(file, config)) continue
      const sub = this.subfolder(file, config)
      const dir = path.join(config.dest, sub)
      const target = this.uniqueTarget(dir, file.name, config.conflict)
      if (!target) {
        conflicts += 1
        continue
      }
      if (path.resolve(target).toLowerCase() === path.resolve(file.path).toLowerCase()) continue
      items.push({ from: file.path, to: target, name: file.name, ext: file.ext, size: file.size, mtime: file.mtime })
      bytes += file.size
      if (scanned % 200 === 0) onProgress?.({ phase: 'plan', count: items.length, current: file.path })
    }
    return { ok: true, items, count: items.length, bytes, conflicts }
  }

  async moveFile(from, to, move) {
    await fsp.mkdir(path.dirname(to), { recursive: true })
    if (move) {
      try {
        await fsp.rename(from, to)
      } catch (err) {
        if (err.code !== 'EXDEV') throw err
        await fsp.copyFile(from, to)
        await fsp.unlink(from)
      }
    } else {
      await fsp.copyFile(from, to)
    }
  }

  async preview(payload, onProgress) {
    const config = this.normalize(payload)
    const result = await this.plan(config, onProgress)
    return {
      ...result,
      items: result.items.slice(0, 500),
      structure: config.structure,
      move: config.move,
      conflict: config.conflict,
    }
  }

  async execute(payload, onProgress) {
    if (this.running) return { ok: false, error: '正在执行整理' }
    const config = this.normalize(payload)
    this.running = true
    this.canceled = false
    try {
      const planned = await this.plan(config, onProgress)
      if (!planned.ok) return { ok: false, canceled: true, moved: 0, failed: 0 }
      const operations = []
      let failed = 0
      for (let index = 0; index < planned.items.length; index += 1) {
        if (this.canceled) break
        const item = planned.items[index]
        onProgress?.({
          phase: 'execute',
          index: index + 1,
          total: planned.items.length,
          current: item.name,
        })
        try {
          await this.moveFile(item.from, item.to, config.move)
          operations.push({ from: item.from, to: item.to, size: item.size, action: config.move ? 'move' : 'copy' })
        } catch (err) {
          failed += 1
          this.onLog(`整理失败：${item.from} → ${item.to}：${err.message}`)
        }
      }
      if (operations.length) {
        const logs = this.readLogs()
        logs.unshift({
          id: `${Date.now()}`,
          at: new Date().toISOString(),
          source: config.source,
          dest: config.dest,
          mode: config.move ? 'move' : 'copy',
          operations,
        })
        this.writeLogs(logs)
      }
      return {
        ok: !this.canceled,
        canceled: this.canceled,
        moved: operations.length,
        failed,
        total: planned.items.length,
      }
    } finally {
      this.running = false
    }
  }

  cancel() {
    this.canceled = true
    return { ok: true }
  }

  history() {
    return this.readLogs().map((log) => ({
      id: log.id,
      at: log.at,
      source: log.source,
      dest: log.dest,
      mode: log.mode,
      count: log.operations?.length || 0,
    }))
  }

  async undo(id) {
    const logs = this.readLogs()
    const index = id ? logs.findIndex((log) => log.id === id) : 0
    if (index < 0 || !logs[index]) return { ok: false, error: '没有可撤销的记录' }
    const log = logs[index]
    let restored = 0
    let failed = 0
    for (const operation of [...(log.operations || [])].reverse()) {
      try {
        if (!fs.existsSync(operation.to)) {
          failed += 1
          continue
        }
        await fsp.mkdir(path.dirname(operation.from), { recursive: true })
        let target = operation.from
        let seq = 1
        while (fs.existsSync(target)) {
          const ext = path.extname(operation.from)
          target = path.join(path.dirname(operation.from), `${path.basename(operation.from, ext)} (${seq})${ext}`)
          seq += 1
        }
        await fsp.rename(operation.to, target)
        restored += 1
      } catch (err) {
        failed += 1
        this.onLog(`撤销失败：${operation.to}：${err.message}`)
      }
    }
    logs.splice(index, 1)
    this.writeLogs(logs)
    return { ok: true, restored, failed, total: log.operations?.length || 0 }
  }
}

module.exports = { OrganizerService }
