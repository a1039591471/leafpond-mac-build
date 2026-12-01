/**
 * 登录弹窗端到端：打开 → 用错误账号提交 → 显示后端错误。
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
const child = spawn(exe, ['--remote-debugging-port=9348'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9348', defaultViewport: null })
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
await page.waitForSelector('.account-entry', { timeout: 15000 })
await page.click('.account-entry')
await page.waitForSelector('.modal-title', { timeout: 10000 })

await page.type('.modal input.input', 'probe')
const inputs = await page.$$('.modal input.input')
await inputs[1].type('probe')
await page.evaluate(() => {
  const button = [...document.querySelectorAll('.modal button')].find((item) => (item.textContent || '').includes('登录'))
  button?.click()
})

await page.waitForSelector('.modal .error-text', { timeout: 20000 })
const error = await page.$eval('.modal .error-text', (node) => node.textContent)
const shot = path.join(projectRoot, 'release', 'login-dialog.png')
await page.screenshot({ path: shot })
console.log(JSON.stringify({ error, shot }, null, 2))

await browser.close()
child.kill()
