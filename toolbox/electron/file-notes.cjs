'use strict'

/** 文件便签：把常用文件/文件夹固定成卡片，本地持久化。 */

const fs = require('node:fs')
const path = require('node:path')

class FileNotesService {
  constructor({ dataDir, onLog, onChange }) {
    this.file = path.join(dataDir, 'file-notes.json')
    this.onLog = onLog || (() => {})
    this.onChange = onChange || (() => {})
    this.items = this.load()
  }

  load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      return Array.isArray(data.items) ? data.items : []
    } catch {
      return []
    }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file, JSON.stringify({ items: this.items }, null, 2), 'utf8')
    } catch {
      /* ignore */
    }
  }

  annotate(item) {
    const info = { ...item, exists: false, size: 0, mtime: 0, isDir: false }
    try {
      const stat = fs.statSync(item.path)
      info.exists = true
      info.size = stat.size
      info.mtime = stat.mtimeMs
      info.isDir = stat.isDirectory()
    } catch {
      /* 文件已移动或删除 */
    }
    return info
  }

  list() {
    return this.items
      .map((item) => this.annotate(item))
      .sort(
        (a, b) =>
          (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0) ||
          String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      )
  }

  add(paths) {
    const list = Array.isArray(paths) ? paths : [paths]
    let added = 0
    for (const raw of list) {
      const target = String(raw || '').trim()
      if (!target || !fs.existsSync(target)) continue
      if (this.items.some((item) => item.path.toLowerCase() === target.toLowerCase())) continue
      this.items.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        path: target,
        title: path.basename(target) || target,
        note: '',
        group: '默认',
        createdAt: new Date().toISOString(),
        lastOpenedAt: 0,
      })
      added += 1
    }
    if (added) {
      this.save()
      this.onChange()
    }
    return { ok: true, added, items: this.list() }
  }

  remove(id) {
    const before = this.items.length
    this.items = this.items.filter((item) => item.id !== id)
    if (this.items.length !== before) {
      this.save()
      this.onChange()
    }
    return { ok: true, items: this.list() }
  }

  update(id, patch) {
    const item = this.items.find((entry) => entry.id === id)
    if (!item) return { ok: false, error: '便签不存在' }
    if (typeof patch?.title === 'string') item.title = patch.title.slice(0, 120) || path.basename(item.path)
    if (typeof patch?.note === 'string') item.note = patch.note.slice(0, 500)
    if (typeof patch?.group === 'string') item.group = patch.group.slice(0, 40) || '默认'
    this.save()
    this.onChange()
    return { ok: true, items: this.list() }
  }

  touch(id) {
    const item = this.items.find((entry) => entry.id === id)
    if (!item) return null
    item.lastOpenedAt = Date.now()
    this.save()
    this.onChange()
    return item
  }

  get(id) {
    return this.items.find((entry) => entry.id === id) || null
  }

  search(query, limit = 8) {
    const q = String(query || '').trim().toLowerCase()
    if (!q) return []
    return this.list()
      .filter((item) => `${item.title} ${item.path} ${item.note} ${item.group}`.toLowerCase().includes(q))
      .slice(0, limit)
  }
}

module.exports = { FileNotesService }
