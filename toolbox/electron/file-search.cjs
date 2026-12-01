'use strict'

/**
 * 全盘文件搜索（独立插件用）。
 *
 * 数据源优先级：
 *   1. Everything 的 es.exe（需 Everything 在后台运行，只查询、不启动它）
 *   2. 内置全盘索引（FileIndex）
 * 只返回文件，附带大小 / 修改时间；预览按扩展名决定图片或文本。
 */

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { findEs } = require('./quick-window.cjs')

const CATEGORIES = {
  all: [],
  image: ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg', '.ico', '.heic'],
  doc: ['.doc', '.docx', '.txt', '.md', '.rtf', '.odt', '.wps', '.log'],
  sheet: ['.xls', '.xlsx', '.csv', '.et', '.ods'],
  slide: ['.ppt', '.pptx', '.dps', '.odp'],
  pdf: ['.pdf'],
  video: ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.flv', '.webm', '.m4v'],
  audio: ['.mp3', '.flac', '.wav', '.aac', '.ogg', '.m4a', '.wma'],
  archive: ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz'],
  code: ['.js', '.ts', '.tsx', '.jsx', '.json', '.java', '.py', '.c', '.cpp', '.h', '.cs', '.go', '.rs', '.html', '.css', '.scss', '.vue', '.sql', '.sh', '.ps1', '.bat', '.cmd'],
}

const TEXT_EXT = new Set([
  ...CATEGORIES.doc,
  ...CATEGORIES.code,
  ...CATEGORIES.sheet.filter((ext) => ['.csv'].includes(ext)),
])
const IMAGE_EXT = new Set(CATEGORIES.image)

function extOf(file) {
  return path.extname(file).toLowerCase()
}

function matches(ext, category) {
  if (!category || category === 'all') return true
  const list = CATEGORIES[category]
  return Array.isArray(list) && list.includes(ext)
}

function runEs(es, query, limit) {
  return new Promise((resolve) => {
    execFile(
      es,
      ['-n', String(limit), query],
      { timeout: 5000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve([])
          return
        }
        resolve(
          String(stdout)
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
        )
      },
    )
  })
}

class FileSearch {
  constructor({ fileIndex }) {
    this.fileIndex = fileIndex
    this.iconCache = new Map()
  }

  async search({ query, category = 'all', limit = 80 } = {}) {
    const q = String(query || '').trim()
    const source = findEs() ? 'everything' : 'index'
    if (!q) {
      return { items: [], source, total: 0, esFound: source === 'everything' }
    }
    let entries = []
    if (source === 'everything') {
      entries = (await runEs(findEs(), q, 400)).map((file) => ({ path: file, type: 'file' }))
    } else if (this.fileIndex) {
      if (category === 'folder') {
        entries = this.fileIndex.search(q, 600, 'dir')
      } else if (!category || category === 'all') {
        // 文件/文件夹分开取，避免文件结果把文件夹挤掉
        entries = [
          ...this.fileIndex.search(q, 400, 'file'),
          ...this.fileIndex.search(q, 120, 'dir'),
        ]
      } else {
        entries = this.fileIndex.search(q, 600, 'file')
      }
    }

    const filtered = entries.filter((entry) => {
      if (category === 'folder') return entry.type === 'dir'
      if (!category || category === 'all') return true
      return entry.type === 'file' && matches(extOf(entry.path), category)
    })
    const picked = filtered.slice(0, Math.max(limit * 3, 120))
    const items = []
    await Promise.all(
      picked.map(async (entry) => {
        try {
          const stat = await fsp.stat(entry.path)
          if (entry.type === 'dir' && !stat.isDirectory()) return
          if (entry.type === 'file' && !stat.isFile()) return
          items.push({
            name: path.basename(entry.path) || entry.path,
            path: entry.path,
            dir: path.dirname(entry.path),
            ext: entry.type === 'dir' ? '' : extOf(entry.path).replace('.', ''),
            isDir: entry.type === 'dir',
            size: entry.type === 'dir' ? 0 : stat.size,
            mtime: stat.mtimeMs,
          })
        } catch {
          /* 无权限/已删除 */
        }
      }),
    )
    items.sort((a, b) => b.mtime - a.mtime)
    return { items: items.slice(0, limit), source, total: filtered.length, esFound: source === 'everything' }
  }

  async preview(file) {
    if (!file) throw new Error('缺少文件路径')
    const stat = await fsp.stat(file)
    const ext = extOf(file)
    if (stat.isDirectory()) {
      return {
        name: path.basename(file) || file,
        path: file,
        size: 0,
        mtime: stat.mtimeMs,
        ext: '',
        isDir: true,
        kind: 'folder',
      }
    }
    const base = {
      name: path.basename(file),
      path: file,
      size: stat.size,
      mtime: stat.mtimeMs,
      ext: ext.replace('.', ''),
      kind: 'none',
    }
    if (IMAGE_EXT.has(ext) && stat.size < 8 * 1024 * 1024) {
      const data = await fsp.readFile(file)
      const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.ico' ? 'image/x-icon' : `image/${ext.slice(1).replace('jpg', 'jpeg')}`
      return { ...base, kind: 'image', dataUrl: `data:${mime};base64,${data.toString('base64')}` }
    }
    if ((TEXT_EXT.has(ext) || stat.size < 32 * 1024) && stat.size < 512 * 1024) {
      const text = await fsp.readFile(file, 'utf8')
      return { ...base, kind: 'text', text: text.slice(0, 20000) }
    }
    return base
  }
}

module.exports = { FileSearch, CATEGORIES }
