/**
 * 新插件截图与线路验证：网站便签 / 鲤鱼池 App。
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
const child = spawn(exe, ['--remote-debugging-port=9347'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9347', defaultViewport: null })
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
const page = pages.find((item) => item.url().startsWith('file://')) || pages[0]
await page.waitForSelector('.tool-card', { timeout: 15000 })

const resolved = await page.evaluate(() => window.nebula.site.resolve())
const auth = await page.evaluate(() => window.nebula.auth.status())

await page.evaluate(() => { location.hash = '#/t/site-note' })
await page.waitForSelector('iframe[title="网站便签"]', { timeout: 15000 })
await sleep(1200)
await page.screenshot({ path: path.join(projectRoot, 'release', 'site-note-tool.png') })

await page.evaluate(() => { location.hash = '#/t/liyuchi-site' })
await page.waitForSelector('webview', { timeout: 15000 })
await sleep(5000)
await page.screenshot({ path: path.join(projectRoot, 'release', 'liyuchi-site-tool.png') })

console.log(JSON.stringify({ resolved, auth }, null, 2))

await browser.close()
child.kill()
