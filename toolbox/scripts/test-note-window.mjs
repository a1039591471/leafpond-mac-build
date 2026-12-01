/**
 * 验证网站便签独立窗口：打开工具页后自动开窗，加载 site-note://app。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const qaRequire = createRequire(path.join(projectRoot, '.cache', 'qa', 'package.json'))
const puppeteer = qaRequire('puppeteer-core')

const exe = path.join(projectRoot, 'release', 'LiyuchiToolbox-win-x64', 'LiyuchiToolbox.exe')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(exe, ['--remote-debugging-port=9351'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9351', defaultViewport: null })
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
await main.evaluate(() => {
  location.hash = '#/t/site-note'
})

await sleep(4000)
const targets = await browser.targets()
const noteTarget = targets.find((target) => target.url().startsWith('site-note://app'))
const notePage = noteTarget ? await noteTarget.page() : null
let info = null
if (notePage) {
  await sleep(1000)
  await notePage.screenshot({ path: path.join(projectRoot, 'release', 'note-window.png') })
  info = await notePage.evaluate(() => ({
    url: location.href,
    title: document.title,
    cards: document.querySelectorAll('.card').length,
    heading: document.querySelector('h1')?.textContent,
  }))
}

console.log(JSON.stringify({ found: Boolean(noteTarget), info }, null, 2))

await browser.close()
child.kill()
