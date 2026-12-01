/**
 * 验证用户安装副本：用内部方式跑他列表里的第一个脚本，等待完成/失败。
 */
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const qaRequire = createRequire(path.join(projectRoot, '.cache', 'qa', 'package.json'))
const puppeteer = qaRequire('puppeteer-core')

const exe = 'D:\\leafpond-toolbox\\LiyuchiToolbox\\LiyuchiToolbox.exe'
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(exe, ['--remote-debugging-port=9339'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9339', defaultViewport: null })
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

await page.evaluate(() => {
  localStorage.setItem('nebula:runMode', 'internal')
})
await page.reload({ waitUntil: 'networkidle0' })
await page.evaluate(() => {
  location.hash = '#/t/script-runner'
})
await page.waitForSelector('.script-row', { timeout: 15000 })

const scripts = await page.evaluate(() => JSON.parse(localStorage.getItem('nebula:scripts') || '[]'))
console.log('scripts=', JSON.stringify(scripts, null, 2))

await page.evaluate(() => {
  const button = [...document.querySelectorAll('.script-row button')].find((item) => item.textContent?.includes('运行'))
  button?.click()
})

await sleep(1200)
await page.evaluate(() => {
  location.hash = '#/tasks'
})
await page.waitForSelector('.task-item', { timeout: 15000 })

const deadline = Date.now() + 180000
let done = false
while (Date.now() < deadline) {
  done = await page.evaluate(() =>
    [...document.querySelectorAll('.status-chip')].some((n) => ['已完成', '失败'].includes(n.textContent?.trim() || '')),
  )
  if (done) break
  await sleep(1000)
}

const info = await page.evaluate(() => ({
  statuses: [...document.querySelectorAll('.status-chip')].map((n) => n.textContent),
  error: document.querySelector('.error-text')?.textContent,
  logs: [...document.querySelectorAll('.log-line')].map((n) => n.textContent).slice(-12),
  progress: document.querySelector('.progress-meta')?.textContent,
}))

console.log(JSON.stringify({ done, info }, null, 2))

await browser.close()
child.kill()
