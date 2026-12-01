/**
 * 侧栏收起/展开截图。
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
const child = spawn(exe, ['--remote-debugging-port=9352'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9352', defaultViewport: null })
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

await page.evaluate(() => localStorage.setItem('nebula:sidebarCollapsed', '1'))
await page.reload({ waitUntil: 'networkidle0' })
await page.waitForSelector('.tool-card', { timeout: 15000 })
await sleep(700)
await page.screenshot({ path: path.join(projectRoot, 'release', 'sidebar-collapsed.png') })

const collapsed = await page.evaluate(() => ({
  hasClass: document.querySelector('.shell')?.classList.contains('collapsed'),
  sidebarWidth: document.querySelector('.sidebar')?.getBoundingClientRect().width,
  brandTextVisible: Boolean(document.querySelector('.brand-text')?.offsetParent),
}))

await page.evaluate(() => localStorage.setItem('nebula:sidebarCollapsed', '0'))
await page.reload({ waitUntil: 'networkidle0' })
await page.waitForSelector('.tool-card', { timeout: 15000 })
await sleep(600)
await page.screenshot({ path: path.join(projectRoot, 'release', 'sidebar-expanded.png') })

const expanded = await page.evaluate(() => ({
  hasClass: document.querySelector('.shell')?.classList.contains('collapsed'),
  sidebarWidth: document.querySelector('.sidebar')?.getBoundingClientRect().width,
}))

console.log(JSON.stringify({ collapsed, expanded }, null, 2))

await browser.close()
child.kill()
