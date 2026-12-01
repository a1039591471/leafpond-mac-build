'use strict'

/** 全量索引的 SQLite 存储：按目录主键查询，避免把几十万条全部读进内存。 */

const path = require('node:path')
const fs = require('node:fs')

let Database = null
try {
  Database = require('better-sqlite3')
} catch (err) {
  // 原生模块不可用时由调用方回退到 JSON 索引
  Database = null
}

function normalize(target) {
  try {
    return path.resolve(target)
  } catch {
    return target
  }
}

function parentOf(dir) {
  const resolved = normalize(dir)
  const root = path.parse(resolved).root
  if (resolved.toLowerCase() === root.toLowerCase()) return ''
  return path.dirname(resolved)
}

class IndexDb {
  constructor(file) {
    if (!Database) throw new Error('better-sqlite3 不可用')
    this.file = file
    fs.mkdirSync(path.dirname(file), { recursive: true })
    this.db = new Database(file)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('synchronous = NORMAL')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS dirs (
        path TEXT PRIMARY KEY,
        parent TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        files INTEGER NOT NULL,
        dirs INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS idx_dirs_parent ON dirs(parent);
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT
      );
    `)
    this.upsertStmt = this.db.prepare(`
      INSERT INTO dirs (path, parent, bytes, files, dirs, updated_at)
      VALUES (@path, @parent, @bytes, @files, @dirs, @updated_at)
      ON CONFLICT(path) DO UPDATE SET
        parent = excluded.parent,
        bytes = excluded.bytes,
        files = excluded.files,
        dirs = excluded.dirs,
        updated_at = excluded.updated_at
    `)
    this.getStmt = this.db.prepare('SELECT bytes, files, dirs, updated_at FROM dirs WHERE path = ?')
    this.childrenStmt = this.db.prepare('SELECT path, bytes FROM dirs WHERE parent = ?')
    this.deleteStmt = this.db.prepare('DELETE FROM dirs WHERE path = ?')
    this.countStmt = this.db.prepare('SELECT COUNT(*) AS count FROM dirs')
    this.metaGetStmt = this.db.prepare('SELECT value FROM meta WHERE key = ?')
    this.metaSetStmt = this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    this.inBatch = false
    this.pending = 0
  }

  count() {
    return this.countStmt.get().count
  }

  getMeta(key, fallback = '') {
    const row = this.metaGetStmt.get(key)
    return row ? row.value : fallback
  }

  setMeta(key, value) {
    this.metaSetStmt.run(key, String(value))
  }

  get(dir) {
    return this.getStmt.get(normalize(dir)) || null
  }

  children(dir) {
    return this.childrenStmt.all(normalize(dir))
  }

  upsert(dir, stats) {
    if (!this.inBatch) {
      this.db.exec('BEGIN')
      this.inBatch = true
      this.pending = 0
    }
    this.upsertStmt.run({
      path: normalize(dir),
      parent: parentOf(dir),
      bytes: stats.bytes,
      files: stats.files,
      dirs: stats.dirs,
      updated_at: stats.updatedAt || Date.now(),
    })
    this.pending += 1
    if (this.pending >= 2000) {
      this.db.exec('COMMIT')
      this.inBatch = false
    }
  }

  commit() {
    if (this.inBatch) {
      this.db.exec('COMMIT')
      this.inBatch = false
      this.pending = 0
    }
  }

  clear() {
    this.db.exec('DELETE FROM dirs')
    this.db.exec('DELETE FROM meta')
  }

  remove(dir) {
    this.deleteStmt.run(normalize(dir))
  }

  close() {
    try {
      this.commit()
      this.db.close()
    } catch {
      /* ignore */
    }
  }
}

module.exports = { IndexDb, sqliteAvailable: Boolean(Database) }
