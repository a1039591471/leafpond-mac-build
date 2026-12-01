import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { projectRoot } from './electron-path.mjs'

const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback
}

const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
const version = arg('version', pkg.version)
const notes = arg('notes', '')
const previousPath = arg('previous', '')
const outDir = path.resolve(projectRoot, arg('out', 'release/update'))
const distArg = arg('dist', 'dist')
const distDir = path.resolve(projectRoot, distArg)

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error(`缺少 ${distArg}/index.html，请先执行：pnpm build`)
  process.exit(1)
}

async function walk(dir, prefix, base = dir, filter = null) {
  const result = []
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) result.push(...(await walk(full, prefix, base, filter)))
    else {
      const rel = path.relative(base, full).split(path.sep).join('/')
      if (filter && !filter(rel)) continue
      const content = await fsp.readFile(full)
      result.push({
        // 清单里的路径相对于应用根目录（resources/app）
        path: `${prefix}/${rel}`,
        size: content.length,
        sha256: crypto.createHash('sha256').update(content).digest('hex'),
        source: full,
      })
    }
  }
  return result
}

const files = await walk(distDir, 'dist')

// ★ 2026-11-12：package.json 必须进清单。
//   客户端的"当前版本"是 `require(resources/app/package.json).version`（见 main.cjs），
//   它不在清单里的话，更新即使成功，版本号还是旧的 —— 客户端每次都会再提示一次"有新版本"。
if (distArg === 'dist') {
  const pkgPath = path.join(projectRoot, 'package.json')
  if (fs.existsSync(pkgPath)) {
    const buf = await fsp.readFile(pkgPath)
    files.push({
      path: 'package.json',
      size: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      source: pkgPath,
    })
  }
}

// 主进程代码、worker、以及 App 的 H5 构建产物也纳入更新清单
if (distArg === 'dist') {
  const extras = [    { dir: path.join(projectRoot, 'electron'), prefix: 'electron' },
    { dir: path.join(projectRoot, 'ffmpeg'), prefix: 'ffmpeg' },
    { dir: path.join(projectRoot, 'diskmark'), prefix: 'diskmark' },
    { dir: path.join(projectRoot, 'workers'), prefix: 'workers' },
    { dir: path.join(projectRoot, 'node_modules', 'better-sqlite3'), prefix: 'node_modules/better-sqlite3',
      filter: (rel) => rel === 'package.json' || rel.startsWith('lib/') || rel === 'build/Release/better_sqlite3.node' },
    { dir: path.join(projectRoot, 'node_modules', 'bindings'), prefix: 'node_modules/bindings' },
    { dir: path.join(projectRoot, 'node_modules', 'file-uri-to-path'), prefix: 'node_modules/file-uri-to-path' },
    { dir: (fs.existsSync(path.resolve(projectRoot, '..', '..', 'clients', 'liyuchi-web', 'dist', 'index.html')) ? path.resolve(projectRoot, '..', '..', 'clients', 'liyuchi-web', 'dist') : path.resolve(projectRoot, '..', '..', 'clients', 'liyuchi-app', 'unpackage', 'dist', 'build', 'web')), prefix: 'app-web' },
  ]
  for (const item of extras) {
    if (fs.existsSync(item.dir)) files.push(...(await walk(item.dir, item.prefix, item.dir, item.filter)))
  }
}

// ★ 2026-11-12：默认把原生二进制（node_modules/**）排除在增量更新之外。
//   起因：0.18.4 的清单里带了 better_sqlite3.node，客户端应用更新时它**正被进程占用**，
//   copyFile 报 EBUSY，把整次更新判失败 —— 而这一步根本没必要：原生模块版本没变，
//   随包替换它只会踩文件锁。真要换原生模块版本，请重新装一次安装包，
//   或者显式传 --include-native。
const includeNative = args.includes('--include-native')
if (!includeNative) {
  const before = files.length
  const kept = files.filter((f) => !f.path.startsWith('node_modules/'))
  files.length = 0
  files.push(...kept)
  if (before !== kept.length) {
    console.log(`[update] 跳过 ${before - kept.length} 个原生依赖文件（不参与增量更新）`)
  }
}

const previous = previousPath && fs.existsSync(previousPath)
  ? JSON.parse(await fsp.readFile(previousPath, 'utf8'))
  : null

const changed = files.filter((file) => {
  const old = previous?.files?.[file.path]
  return !old || old.sha256 !== file.sha256
})

// 只把变化的文件放进更新包，客户端按 sha256 判断要不要下载
await fsp.rm(outDir, { recursive: true, force: true })
await fsp.mkdir(outDir, { recursive: true })

for (const file of changed) {
  const source = file.source
  const dest = path.join(outDir, file.path)
  await fsp.mkdir(path.dirname(dest), { recursive: true })
  await fsp.copyFile(source, dest)
}

const manifest = {
  version,
  notes,
  generatedAt: new Date().toISOString(),
  files: Object.fromEntries(files.map((file) => [file.path, { sha256: file.sha256, size: file.size }])),
}
await fsp.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')

const totalBytes = files.reduce((sum, file) => sum + file.size, 0)
const changedBytes = changed.reduce((sum, file) => sum + file.size, 0)
const saved = totalBytes > 0 ? (1 - changedBytes / totalBytes) * 100 : 0

console.log(`[update] 版本 ${version}`)
console.log(`[update] 全量 ${files.length} 个文件 / ${(totalBytes / 1024).toFixed(1)} KB`)
console.log(
  `[update] 本次变更 ${changed.length} 个文件 / ${(changedBytes / 1024).toFixed(1)} KB，节省 ${saved.toFixed(1)}%`,
)
console.log(`[update] 输出: ${outDir}`)
if (changed.length && changed.length <= 20) {
  for (const file of changed) console.log(`  · ${file.path}`)
}
