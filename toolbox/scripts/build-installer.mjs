/**
 * 打 NSIS 安装包（NebulaToolbox-Setup-<version>.exe）
 *
 * 复用仓库 electron-desktop 里的 Electron 运行时，不重新下载；
 * NSIS 工具链从 npmmirror 拉（GitHub 在这台机器上不通）。
 *
 * electron-builder 的查找顺序：
 *   1. ELECTRON_BUILDER_CLI 环境变量
 *   2. 本项目 node_modules/electron-builder/cli.js
 *   3. 本项目 .cache/eb/node_modules/electron-builder/cli.js（本机用 npm 单独装的）
 *   4. 仓库 electron-desktop/node_modules/electron-builder/cli.js
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { projectRoot, resolveElectronDist } from './electron-path.mjs'

if (process.versions.electron) {
  console.error('[installer] 当前是 Electron 内置 Node，请改用真实 Node 运行：')
  console.error('            "C:\\Program Files\\nodejs\\node.exe" scripts/build-installer.mjs')
  process.exit(1)
}

const cliCandidates = [
  process.env.ELECTRON_BUILDER_CLI,
  path.join(projectRoot, 'node_modules', 'electron-builder', 'cli.js'),
  path.join(projectRoot, '.cache', 'eb', 'node_modules', 'electron-builder', 'cli.js'),
  path.join(projectRoot, '..', '..', 'electron-desktop', 'node_modules', 'electron-builder', 'cli.js'),
].filter(Boolean)

const cli = cliCandidates.find((candidate) => fs.existsSync(candidate))
if (!cli) {
  console.error('[installer] 找不到 electron-builder。请任选一种：')
  console.error('  1) npm i -D electron-builder@24.13.3')
  console.error('  2) 设置 ELECTRON_BUILDER_CLI 指向 electron-builder/cli.js')
  process.exit(1)
}

if (!fs.existsSync(path.join(projectRoot, 'dist', 'index.html'))) {
  console.error('[installer] 缺少 dist/index.html，请先执行 pnpm build')
  process.exit(1)
}

const { dir: electronDist } = resolveElectronDist()
const electronPkg = JSON.parse(fs.readFileSync(path.join(electronDist, '..', 'package.json'), 'utf8'))
const electronVersion = electronPkg.version

console.log(`[installer] electron-builder: ${cli}`)
console.log(`[installer] Electron: ${electronVersion} (${electronDist})`)

const env = {
  ...process.env,
  ELECTRON_BUILDER_BINARIES_MIRROR:
    process.env.ELECTRON_BUILDER_BINARIES_MIRROR ||
    'https://npmmirror.com/mirrors/electron-builder-binaries/',
}
delete env.ELECTRON_RUN_AS_NODE

const args = [
  cli,
  '--projectDir',
  projectRoot,
  '--win',
  'nsis',
  '--config',
  path.join(projectRoot, 'electron-builder.yml'),
  `--config.electronDist=${electronDist}`,
  `--config.electronVersion=${electronVersion}`,
]

const child = spawn(process.execPath, args, { cwd: projectRoot, env, stdio: 'inherit' })

child.on('exit', (code) => {
  if (code === 0) {
    const dir = path.join(projectRoot, 'release', 'installer')
    const setup = fs
      .readdirSync(dir)
      .filter((name) => /^LiyuchiToolbox-Setup-.*\.exe$/.test(name))
      .map((name) => path.join(dir, name))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
    if (setup) {
      const size = (fs.statSync(setup).size / 1024 / 1024).toFixed(1)
      console.log(`\n[installer] 完成：${setup} (${size} MB)`)
    }
  }
  process.exit(code ?? 1)
})
