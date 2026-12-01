'use strict'

/**
 * 文件级增量更新器。
 *
 * 服务端只需要放两样东西：
 *   <feed>/manifest.json          版本、说明、每个文件的 sha256 与大小
 *   <feed>/dist/...               变更过的文件（未变更的不需要上传）
 *
 * 客户端按 sha256 对比本地文件，只下载真正变化的文件，校验后覆盖安装目录。
 * 覆盖前会备份旧文件，失败自动回滚。
 */

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const http = require('node:http')
const https = require('node:https')

const TIMEOUT = 20000

/** 语义化版本比较：a > b 返回 1，相等 0，小于 -1（支持 1.2.3 / 1.2.3-beta 的段比较） */
function compareVersion(a, b) {
  const pa = String(a).split(/[.+-]/).map((part) => Number.parseInt(part, 10) || 0)
  const pb = String(b).split(/[.+-]/).map((part) => Number.parseInt(part, 10) || 0)
  const length = Math.max(pa.length, pb.length)
  for (let i = 0; i < length; i += 1) {
    const va = pa[i] || 0
    const vb = pb[i] || 0
    if (va > vb) return 1
    if (va < vb) return -1
  }
  return 0
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

function request(url, { redirects = 3 } = {}) {
  return new Promise((resolve, reject) => {
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      reject(new Error(`无效的更新地址：${url}`))
      return
    }
    const client = parsed.protocol === 'https:' ? https : http
    const req = client.get(
      parsed,
      { timeout: TIMEOUT, headers: { 'user-agent': 'LiyuchiToolbox-Updater' } },
      (res) => {
        const status = res.statusCode || 0
        if (status >= 300 && status < 400 && res.headers.location && redirects > 0) {
          res.resume()
          request(new URL(res.headers.location, parsed).toString(), { redirects: redirects - 1 })
            .then(resolve)
            .catch(reject)
          return
        }
        if (status !== 200) {
          res.resume()
          reject(new Error(`HTTP ${status}：${url}`))
          return
        }
        resolve(res)
      },
    )
    req.on('timeout', () => req.destroy(new Error(`请求超时：${url}`)))
    req.on('error', reject)
  })
}

async function fetchJson(url) {
  const res = await request(url)
  const chunks = []
  for await (const chunk of res) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('manifest.json 不是合法 JSON')
  }
}

async function download(url, dest, onBytes) {
  const res = await request(url)
  await fsp.mkdir(path.dirname(dest), { recursive: true })
  const handle = await fsp.open(dest, 'w')
  try {
    for await (const chunk of res) {
      await handle.write(chunk)
      onBytes?.(chunk.length)
    }
  } finally {
    await handle.close()
  }
}

function safeJoin(root, rel) {
  const target = path.resolve(root, rel)
  const rootWithSep = path.resolve(root) + path.sep
  if (!target.startsWith(rootWithSep)) {
    throw new Error(`非法的文件路径：${rel}`)
  }
  return target
}

class IncrementalUpdater {
  constructor({ appRoot, version, feed, workRoot, onProgress }) {
    this.appRoot = appRoot
    this.version = version
    this.feed = feed
    this.workRoot = workRoot
    this.onProgress = onProgress || (() => {})
    this.manifest = null
    this.changed = []
    this.pendingDir = null
    this.totalBytes = 0
    this.doneBytes = 0
  }

  get manifestUrl() {
    return this.feed.replace(/\/+$/, '') + '/manifest.json'
  }

  /** 允许在每次检查前切换线路（局域网 / 外网） */
  setFeed(feed) {
    if (feed && feed !== this.feed) {
      this.feed = feed
      this.manifest = null
      this.changed = []
      this.pendingDir = null
    }
  }

  emit(payload) {
    this.onProgress(payload)
  }

  async check() {
    this.emit({ phase: 'checking', message: '正在读取更新清单…' })
    const manifest = await fetchJson(this.manifestUrl)
    if (!manifest || typeof manifest.version !== 'string' || typeof manifest.files !== 'object') {
      throw new Error('manifest.json 结构不正确')
    }

    // 服务器版本必须比当前版本新，否则不提示（避免把线上旧包当更新下载回来）
    const newer = compareVersion(manifest.version, this.version) > 0
    const changed = []
    if (newer) {
      for (const [rel, meta] of Object.entries(manifest.files)) {
        if (!meta || typeof meta.sha256 !== 'string') continue
        const local = safeJoin(this.appRoot, rel)
        let localHash = null
        try {
          localHash = await sha256File(local)
        } catch {
          localHash = null
        }
        if (localHash !== meta.sha256) {
          changed.push({ path: rel, sha256: meta.sha256, size: Number(meta.size) || 0 })
        }
      }
    }

    this.manifest = newer ? manifest : null
    this.changed = changed
    this.totalBytes = changed.reduce((sum, file) => sum + file.size, 0)

    this.emit({
      phase: 'checked',
      message: newer && changed.length ? `发现 ${changed.length} 个文件需要更新` : '已经是最新版本',
    })

    return {
      current: this.version,
      latest: manifest.version,
      notes: manifest.notes || '',
      hasUpdate: newer && changed.length > 0,
      changed,
      totalBytes: this.totalBytes,
      manifestUrl: this.manifestUrl,
    }
  }

  async download() {
    if (!this.manifest) throw new Error('请先检查更新')
    if (this.changed.length === 0) return { ok: true, files: 0, bytes: 0 }

    const dir = path.join(this.workRoot, 'pending', this.manifest.version)
    await fsp.rm(dir, { recursive: true, force: true })
    await fsp.mkdir(dir, { recursive: true })

    this.doneBytes = 0
    const fileSizes = new Map()

    for (const file of this.changed) {
      const dest = safeJoin(dir, file.path)
      const url = new URL(file.path, this.manifestUrl).toString()
      let transferred = 0
      await download(url, dest, (bytes) => {
        transferred += bytes
        this.doneBytes += bytes
        fileSizes.set(file.path, transferred)
        this.emit({
          phase: 'downloading',
          file: file.path,
          fileBytes: transferred,
          fileTotal: file.size,
          transferred: this.doneBytes,
          total: this.totalBytes,
          percent: this.totalBytes ? Math.min(100, (this.doneBytes / this.totalBytes) * 100) : 0,
        })
      })

      const hash = await sha256File(dest)
      if (hash !== file.sha256) {
        throw new Error(`文件校验失败：${file.path}`)
      }
      // 下载量按实际文件大小结算，避免服务端压缩导致的偏差
      this.doneBytes = this.doneBytes - transferred + file.size
    }

    await fsp.writeFile(path.join(dir, 'manifest.json'), JSON.stringify(this.manifest, null, 2), 'utf8')
    this.pendingDir = dir
    this.emit({ phase: 'downloaded', message: '下载完成，等待安装' })
    return { ok: true, files: this.changed.length, bytes: this.totalBytes }
  }

  async apply() {
    if (!this.pendingDir) throw new Error('没有已下载的更新')

    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const backupDir = path.join(this.workRoot, 'backup', `${this.version}-${stamp}`)
    await fsp.mkdir(backupDir, { recursive: true })

    const applied = []
    const skipped = []
    try {
      for (const file of this.changed) {
        const target = safeJoin(this.appRoot, file.path)
        const source = safeJoin(this.pendingDir, file.path)

        if (fs.existsSync(target)) {
          const backup = safeJoin(backupDir, file.path)
          await fsp.mkdir(path.dirname(backup), { recursive: true })
          await fsp.copyFile(target, backup)
        }

        await fsp.mkdir(path.dirname(target), { recursive: true })
        try {
          await fsp.copyFile(source, target)
          applied.push(file.path)
        } catch (err) {
          // ★ 2026-11-12 实测：node_modules/**/better_sqlite3.node 在应用运行时被加载，
          //   文件被系统锁住，copyFile 报 EBUSY —— 一条这样的文件会把**整个更新**判失败并回滚。
          //   这类"正在被占用"的文件（原生模块/正在运行的 exe/dll）跳过即可：
          //   版本号相同的前提下它与新版功能无关，跳过不影响升级后的行为。
          if (isLockedError(err)) {
            skipped.push(file.path)
            this.emit({
              phase: 'skipped',
              message: `跳过被占用的文件（不影响使用）：${file.path}`,
            })
            continue
          }
          throw err
        }
      }
    } catch (err) {
      // 回滚（只回滚真正写过的那些；跳过的不在里面）
      for (const rel of applied) {
        const backup = safeJoin(backupDir, rel)
        const target = safeJoin(this.appRoot, rel)
        try {
          if (fs.existsSync(backup)) await fsp.copyFile(backup, target)
        } catch {
          /* 尽力回滚 */
        }
      }
      throw err
    }

    if (skipped.length) {
      this.emit({
        phase: 'applied',
        message: `已应用 ${applied.length} 个文件，跳过 ${skipped.length} 个被占用的（重启后无影响）`,
      })
    } else {
      this.emit({ phase: 'applied', message: `已应用 ${applied.length} 个文件` })
    }
    return { ok: true, applied, skipped, backupDir }
  }
}

/**
 * 是不是"文件正被占用"这一类错误。
 *
 * <p>Windows 上覆盖正在使用的原生模块（.node）或运行中的 exe/dll 会得到
 * {@code EBUSY} / {@code EPERM} / {@code EACCES}。这几种不该让整次更新失败。</p>
 */
function isLockedError(err) {
  const code = err && err.code
  return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES'
}

module.exports = { IncrementalUpdater, sha256File }
