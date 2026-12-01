/**
 * 品牌截图：首页 / 任务中心 / 脚本启动器 / 更新弹窗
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
const child = spawn(exe, ['--remote-debugging-port=9337'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9337', defaultViewport: null })
    break
  } catch {
    await sleep(500)
  }
}
if (!browser) {
  child.kill()
  throw new Error('无法连接调试端口')
}

const pages = await browser.pages()
const page = pages.find((item) => item.url().startsWith('file://')) || pages[0]
const out = (name) => path.join(projectRoot, 'release', name)

await page.waitForSelector('.tool-card', { timeout: 15000 })
await sleep(800)
await page.screenshot({ path: out('brand-home.png') })

await page.evaluate(() => {
  location.hash = '#/tasks'
})
await page.waitForSelector('.task-layout', { timeout: 15000 })
await sleep(600)
await page.screenshot({ path: out('brand-tasks.png') })

await page.evaluate(() => {
  localStorage.removeItem('nebula:scripts')
})
await page.reload({ waitUntil: 'networkidle0' })
await page.evaluate(() => {
  location.hash = '#/t/script-runner'
})
await page.waitForSelector('.script-row', { timeout: 15000 })
await sleep(600)
await page.screenshot({ path: out('brand-script.png') })

await page.evaluate(() => {
  location.hash = '#/components'
})
await page.waitForSelector('.component-card', { timeout: 15000 })
await sleep(600)
await page.screenshot({ path: out('brand-components.png') })

await page.evaluate(() => {
  location.hash = '#/'
})
await page.waitForSelector('.update-entry', { timeout: 15000 })
await page.click('.update-entry')
await page.waitForSelector('.modal-title', { timeout: 15000 })
await sleep(2000)
await page.screenshot({ path: out('brand-update.png') })

const title = await page.evaluate(() => document.title)
console.log(JSON.stringify({ title, files: ['brand-home.png', 'brand-tasks.png', 'brand-script.png', 'brand-components.png', 'brand-update.png'] }, null, 2))

await browser.close()
child.kill()
