import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

export const projectRoot = path.resolve(here, '..')
export const repoRoot = path.resolve(projectRoot, '..', '..')

/**
 * Electron 运行时来源（按优先级）：
 *   1. 环境变量 ELECTRON_DIST
 *   2. 本项目的 node_modules/electron/dist（pnpm add -D electron 之后）
 *   3. 仓库里 electron-desktop 已安装的 Electron（离线环境复用）
 */
export function resolveElectronDist() {
  const candidates = [
    process.env.ELECTRON_DIST,
    path.join(projectRoot, 'node_modules', 'electron', 'dist'),
    path.join(repoRoot, 'electron-desktop', 'node_modules', 'electron', 'dist'),
  ].filter(Boolean)

  for (const dir of candidates) {
    const exe = path.join(dir, 'electron.exe')
    if (fs.existsSync(exe)) return { dir, exe }
  }

  throw new Error(
    '找不到 Electron 运行时。请执行 `pnpm add -D electron`，或设置 ELECTRON_DIST 指向 electron/dist 目录。',
  )
}
