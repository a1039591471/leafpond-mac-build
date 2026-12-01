/**
 * 用真实后端（http://free.yhl.zone/app/toolbox/）验证一次「检查更新」。
 * 直接启动打包后的 exe，点开左下角更新入口，读取弹窗状态。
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
delete env.NEBULA_UPDATE_BASE

const child = spawn(exe, ['--remote-debugging-port=9335'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9335', defaultViewport: null })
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

await page.waitForSelector('.update-entry', { timeout: 15000 })
await page.click('.update-entry')
await page.waitForSelector('.modal-title', { timeout: 15000 })
await sleep(3000)

const info = await page.evaluate(() => ({
  title: document.querySelector('.modal-title')?.textContent,
  sub: document.querySelector('.modal-sub')?.textContent,
  body: document.querySelector('.modal-body')?.textContent?.slice(0, 300),
}))

await page.screenshot({ path: path.join(projectRoot, 'release', 'backend-update.png') })
console.log(JSON.stringify(info, null, 2))

await browser.close()
child.kill()
