/**
 * 设置：开机自启 / 最小化到通知栏 的读写与界面截图。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const qaRequire = createRequire(path.join(projectRoot, '.cache', 'qa', 'package.json'))
const puppeteer = qaRequire('puppeteer-core')

const exe = path.join(projectRoot, 'release', 'LiyuchiToolbox-win-x64', 'LiyuchiToolbox.exe')
const dataDir = path.join(path.dirname(exe), 'data')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(exe, ['--remote-debugging-port=9356'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9356', defaultViewport: null })
    break
  } catch {
    await sleep(500)
  }
}
if (!browser) {
  child.kill()
  throw new Error('无法连接')
}

const pages = await browser.pages()
const main = pages.find((item) => item.url().startsWith('file://') && !item.url().includes('#/quick')) || pages[0]
await main.waitForSelector('.tool-card', { timeout: 15000 })

const initial = await main.evaluate(() => window.nebula.settings.get())
const changed = await main.evaluate(() => window.nebula.settings.set({ openAtLogin: true, minimizeToTray: true }))
await sleep(400)
const file = path.join(dataDir, 'app-config.json')
const fileContent = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
const reverted = await main.evaluate(() => window.nebula.settings.set({ openAtLogin: false, minimizeToTray: false }))

await main.evaluate(() => {
  location.hash = '#/components'
})
await main.waitForSelector('.setting-row', { timeout: 10000 })
await sleep(500)
await main.screenshot({ path: path.join(projectRoot, 'release', 'settings-panel.png') })

console.log(JSON.stringify({ initial, changed, fileContent, reverted }, null, 2))

await browser.close()
child.kill()
