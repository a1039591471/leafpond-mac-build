import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { projectRoot, resolveElectronDist } from './electron-path.mjs'

const execFileAsync = promisify(execFile)

if (process.versions.electron) {
  console.error('[package] 当前用的是 Electron 内置 Node（带 asar 拦截），复制运行时会失败。')
  console.error('          请改用真实 Node 运行，例如：node scripts/package.mjs')
  process.exit(1)
}

const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
const args = process.argv.slice(2)
const withZip = args.includes('--zip')
const outIndex = args.indexOf('--out')
const outRoot = path.resolve(projectRoot, outIndex >= 0 ? args[outIndex + 1] : 'release')

const appName = 'LiyuchiToolbox'
const target = path.join(outRoot, `${appName}-win-x64`)
const distDir = path.join(projectRoot, 'dist')

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('缺少 dist/index.html，请先执行：pnpm build')
  process.exit(1)
}

const { dir: electronDist, exe: electronExe } = resolveElectronDist()
console.log(`[package] Electron: ${electronExe}`)
console.log(`[package] 输出目录: ${target}`)

await fsp.rm(target, { recursive: true, force: true })
await fsp.mkdir(target, { recursive: true })

// 1. Electron 运行时
await fsp.cp(electronDist, target, { recursive: true })
await fsp.rename(path.join(target, 'electron.exe'), path.join(target, `${appName}.exe`))

// 2. 应用代码
const appDir = path.join(target, 'resources', 'app')
await fsp.mkdir(path.join(appDir, 'electron'), { recursive: true })

for (const file of await fsp.readdir(path.join(projectRoot, 'electron'))) {
  if (!file.endsWith('.cjs') && !file.endsWith('.ps1')) continue
  await fsp.copyFile(path.join(projectRoot, 'electron', file), path.join(appDir, 'electron', file))
}

const iconSource = path.join(projectRoot, 'electron', 'icon.png')
if (fs.existsSync(iconSource)) {
  await fsp.copyFile(iconSource, path.join(appDir, 'electron', 'icon.png'))
}

const workersDir = path.join(projectRoot, 'workers')
if (fs.existsSync(workersDir)) {
  await fsp.cp(workersDir, path.join(appDir, 'workers'), { recursive: true })
}

// 内置 FFmpeg（视频转换引擎）
const ffmpegDir = path.join(projectRoot, 'ffmpeg')
if (fs.existsSync(ffmpegDir)) {
  await fsp.cp(ffmpegDir, path.join(appDir, 'ffmpeg'), { recursive: true })
  console.log('[package] 已内置 FFmpeg')
}

// 内置 CrystalDiskMark（硬盘速度测试）
const diskmarkDir = path.join(projectRoot, 'diskmark')
if (fs.existsSync(diskmarkDir)) {
  await fsp.cp(diskmarkDir, path.join(appDir, 'diskmark'), { recursive: true })
  console.log('[package] 已内置 CrystalDiskMark')
}

await fsp.cp(distDir, path.join(appDir, 'dist'), { recursive: true })

// 原生 SQLite 索引模块（Electron 预编译 + 运行时依赖）
const sqliteSource = path.join(projectRoot, 'node_modules', 'better-sqlite3')
if (fs.existsSync(sqliteSource)) {
  const sqliteTarget = path.join(appDir, 'node_modules', 'better-sqlite3')
  await fsp.mkdir(path.join(sqliteTarget, 'build', 'Release'), { recursive: true })
  await fsp.cp(path.join(sqliteSource, 'lib'), path.join(sqliteTarget, 'lib'), { recursive: true })
  await fsp.copyFile(path.join(sqliteSource, 'package.json'), path.join(sqliteTarget, 'package.json'))
  const nativeBinary = path.join(sqliteSource, 'build', 'Release', 'better_sqlite3.node')
  if (fs.existsSync(nativeBinary)) {
    await fsp.copyFile(nativeBinary, path.join(sqliteTarget, 'build', 'Release', 'better_sqlite3.node'))
  }
  for (const dep of ['bindings', 'file-uri-to-path']) {
    const source = path.join(projectRoot, 'node_modules', dep)
    if (fs.existsSync(source)) {
      await fsp.cp(source, path.join(appDir, 'node_modules', dep), { recursive: true })
    }
  }
  console.log('[package] 已内置 better-sqlite3')
}

// 2b. 鲤鱼池 App 的 H5 构建产物（源码嵌入，独立窗口运行；不是远端网页）
// ★ 2026-11-14：线上站点已切到新线（Vite + Vue3，clients/liyuchi-web/dist），
//   工具箱内置的那份 H5 也跟过去；新线没构建时才回退老线（HBuilderX / uni-app）。
const newWeb = path.resolve(projectRoot, '..', '..', 'clients', 'liyuchi-web', 'dist')
const oldWeb = path.resolve(projectRoot, '..', '..', 'clients', 'liyuchi-app', 'unpackage', 'dist', 'build', 'web')
const appWebSource =
  process.env.LEAFPOND_APP_WEB ||
  (fs.existsSync(path.join(newWeb, 'index.html')) ? newWeb : oldWeb)
if (!fs.existsSync(path.join(appWebSource, 'index.html'))) {
  console.error(`[package] 找不到 App H5 构建产物：${appWebSource}`)
  console.error('[package] 请先运行 scripts\\1-打包\\打包H5网页.ps1')
  process.exit(1)
}
await fsp.cp(appWebSource, path.join(appDir, 'app-web'), { recursive: true })
console.log(`[package] 已嵌入 App 页面：${appWebSource}`)

const appPkg = {
  name: 'nebula-toolbox',
  productName: '鲤鱼池工具箱',
  version: pkg.version,
  description: pkg.description,
  main: 'electron/main.cjs',
  updateFeed: 'http://free.yhl.zone/app/toolbox/',
}
await fsp.writeFile(path.join(appDir, 'package.json'), JSON.stringify(appPkg, null, 2), 'utf8')

// 3. 构建信息（方便排查线上版本）
const buildInfo = {
  version: pkg.version,
  builtAt: new Date().toISOString(),
  electron: JSON.parse(fs.readFileSync(path.join(electronDist, '..', 'package.json'), 'utf8')).version,
}
await fsp.writeFile(path.join(target, 'BUILD_INFO.json'), JSON.stringify(buildInfo, null, 2), 'utf8')

// 4. 统计
async function dirSize(dir) {
  let total = 0
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) total += await dirSize(full)
    else total += (await fsp.stat(full)).size
  }
  return total
}

const size = await dirSize(target)
console.log(`[package] 版本 ${pkg.version}，体积 ${(size / 1024 / 1024).toFixed(1)} MB`)
console.log(`[package] 可执行文件: ${path.join(target, `${appName}.exe`)}`)

if (withZip) {
  const zipPath = path.join(outRoot, `${appName}-${pkg.version}-win-x64.zip`)
  await fsp.rm(zipPath, { force: true })
  console.log('[package] 压缩中…')
  await execFileAsync('powershell', [
    '-NoProfile',
    '-Command',
    `Compress-Archive -Path '${target}\\*' -DestinationPath '${zipPath}' -CompressionLevel Optimal`,
  ])
  const zipSize = (await fsp.stat(zipPath)).size
  console.log(`[package] zip: ${zipPath} (${(zipSize / 1024 / 1024).toFixed(1)} MB)`)
}
