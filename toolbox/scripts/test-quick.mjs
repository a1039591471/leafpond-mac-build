/**
 * Alt+Space 快捷搜索窗：打开、输入、截图。
 */
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const qaRequire = createRequire(path.join(projectRoot, '.cache', 'qa', 'package.json'))
const puppeteer = qaRequire('puppeteer-core')

const exe = path.join(projectRoot, 'release', 'LiyuchiToolbox-win-x64', 'LiyuchiToolbox.exe')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(exe, ['--remote-debugging-port=9355'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9355', defaultViewport: null })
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
const main = pages.find((item) => item.url().startsWith('file://')) || pages[0]
await main.waitForSelector('.tool-card', { timeout: 15000 })
const toggled = await main.evaluate(() => window.nebula.quick.toggle())

await sleep(1500)
const target = (await browser.targets()).find((item) => item.url().includes('#/quick'))
const quickPage = target ? await target.page() : null
let info = null
if (quickPage) {
  await quickPage.waitForSelector('.quick-input', { timeout: 10000 })
  await quickPage.type('.quick-input', 'Chrome')
  await sleep(900)
  info = await quickPage.evaluate(() => ({
    groups: [...document.querySelectorAll('.quick-group-title')].map((node) => node.textContent),
    rows: [...document.querySelectorAll('.quick-row-name')].map((node) => node.textContent).slice(0, 12),
    icons: document.querySelectorAll('.quick-row-icon-img').length,
    everythingChip: document.querySelector('.quick-chip')?.textContent,
    status: document.querySelector('.quick-status')?.textContent,
    index: null,
  }))
  info.index = await quickPage.evaluate(() => window.quickApi.indexStatus())
  await quickPage.screenshot({ path: path.join(projectRoot, 'release', 'quick-search.png') })
}

console.log(JSON.stringify({ toggled, found: Boolean(target), info }, null, 2))

await browser.close()
child.kill()
