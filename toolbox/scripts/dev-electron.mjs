import { spawn } from 'node:child_process'
import { projectRoot, resolveElectronDist } from './electron-path.mjs'

const { exe } = resolveElectronDist()

console.log(`[electron] ${exe}`)
console.log('[electron] 开发模式：加载 http://127.0.0.1:5173（请先运行 pnpm dev）')

const child = spawn(exe, [projectRoot], {
  cwd: projectRoot,
  env: (() => {
    const env = { ...process.env, NEBULA_DEV: '1' }
    // 某些终端/宿主会设置它，导致 Electron 以纯 Node 模式启动、进不了 GUI
    delete env.ELECTRON_RUN_AS_NODE
    return env
  })(),
  stdio: 'inherit',
})

child.on('exit', (code) => process.exit(code ?? 0))
