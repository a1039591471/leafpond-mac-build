/**
 * 诊断脚本启动器：读取已存脚本、用内部方式跑第一个，输出任务错误。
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
const child = spawn(exe, ['--remote-debugging-port=9338'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9338', defaultViewport: null })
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
await page.evaluate(() => {
  location.hash = '#/t/script-runner'
})
await page.waitForSelector('.script-row', { timeout: 15000 })

const scripts = await page.evaluate(() => JSON.parse(localStorage.getItem('nebula:scripts') || '[]'))
console.log('scripts=', JSON.stringify(scripts, null, 2))

// 把第一个脚本改成内部运行
await page.evaluate(() => {
  const list = JSON.parse(localStorage.getItem('nebula:scripts') || '[]')
  if (list[0]) list[0].mode = 'internal'
  localStorage.setItem('nebula:scripts', JSON.stringify(list))
})
await page.reload({ waitUntil: 'networkidle0' })
await page.evaluate(() => {
  location.hash = '#/t/script-runner'
})
await page.waitForSelector('.script-row', { timeout: 15000 })

await page.evaluate(() => {
  const button = [...document.querySelectorAll('.script-row button')].find((item) => item.textContent?.includes('运行'))
  button?.click()
})

await sleep(2500)
await page.evaluate(() => {
  location.hash = '#/tasks'
})
await page.waitForSelector('.task-item', { timeout: 15000 })
await sleep(1500)

const info = await page.evaluate(() => ({
  status: [...document.querySelectorAll('.status-chip')].map((n) => n.textContent),
  error: document.querySelector('.error-text')?.textContent,
  logs: [...document.querySelectorAll('.log-line')].map((n) => n.textContent).slice(-8),
}))
console.log(JSON.stringify(info, null, 2))

await browser.close()
child.kill()
