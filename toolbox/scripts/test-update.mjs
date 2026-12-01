/**
 * 增量更新端到端自测（不启动 Electron）：
 *   1. 用 0.1.0 的 dist 模拟一份已安装的旧版本
 *   2. 起一个本地 HTTP 服务托管 release/update（0.1.1 的增量包）
 *   3. 走一遍 check → download → apply
 *   4. 校验：只下载了变化的文件、内容哈希与清单一致、未变化的文件没有被覆盖
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const require = createRequire(import.meta.url)
const { IncrementalUpdater, sha256File } = require(path.join(projectRoot, 'electron', 'updater.cjs'))

// 基线：优先用 release/dist-0.1.1（0.1.2 的上一版），没有就退回 0.1.0
const baselineCandidates = ['dist-0.1.1', 'dist-0.1.0'].map((name) => path.join(projectRoot, 'release', name))
const oldDist = baselineCandidates.find((dir) => fs.existsSync(dir))
if (!oldDist) throw new Error('缺少基线 dist，请先生成 release/dist-0.1.x')
const payload = path.join(projectRoot, 'release', 'update')
const manifest = JSON.parse(fs.readFileSync(path.join(payload, 'manifest.json'), 'utf8'))

const work = path.join(projectRoot, '.cache', 'update-test')
await fsp.rm(work, { recursive: true, force: true })
const install = path.join(work, 'install')
await fsp.mkdir(install, { recursive: true })
await fsp.cp(oldDist, path.join(install, 'dist'), { recursive: true })

const before = new Map()
for (const rel of Object.keys(manifest.files)) {
  const file = path.join(install, 'dist', rel.replace(/^dist\//, ''))
  before.set(rel, fs.existsSync(file) ? await sha256File(file) : null)
}

const contentType = (file) =>
  file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html'

const server = http.createServer(async (req, res) => {
  try {
    const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '')
    const file = path.join(payload, rel)
    const data = await fsp.readFile(file)
    res.writeHead(200, { 'content-type': contentType(file) })
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

let downloadedBytes = 0
const updater = new IncrementalUpdater({
  appRoot: install,
  version: '0.1.0',
  feed: `http://127.0.0.1:${port}/`,
  workRoot: path.join(work, 'updates'),
  onProgress: (event) => {
    if (event.phase === 'downloading') downloadedBytes = event.transferred
  },
})

const checked = await updater.check()
const result = await updater.download()
const applied = await updater.apply()

server.close()

const after = new Map()
for (const rel of Object.keys(manifest.files)) {
  const file = path.join(install, 'dist', rel.replace(/^dist\//, ''))
  after.set(rel, await sha256File(file))
}

const mismatched = Object.entries(manifest.files)
  .filter(([rel, meta]) => after.get(rel) !== meta.sha256)
  .map(([rel]) => rel)

const unchangedOverwritten = manifest.files
  ? [...before.entries()].filter(
      ([rel, hash]) => hash && !checked.changed.some((c) => c.path === rel) && after.get(rel) !== hash,
    )
  : []

const totalBytes = Object.values(manifest.files).reduce((sum, file) => sum + file.size, 0)

console.log(
  JSON.stringify(
    {
      latest: checked.latest,
      changed: checked.changed.map((file) => file.path),
      changedBytes: checked.totalBytes,
      fullBytes: totalBytes,
      savedPercent: Number(((1 - checked.totalBytes / totalBytes) * 100).toFixed(1)),
      downloaded: result,
      applied: applied.applied,
      hashMismatch: mismatched,
      unchangedOverwritten: unchangedOverwritten.map(([rel]) => rel),
      downloadedBytesObserved: downloadedBytes,
    },
    null,
    2,
  ),
)

if (mismatched.length || unchangedOverwritten.length) process.exit(1)
