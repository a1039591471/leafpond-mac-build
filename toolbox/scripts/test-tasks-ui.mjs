/**
 * 桌面端任务中心 UI 验证：
 *   1. 启动 exe（远程调试端口）
 *   2. 打开 #/tasks，提交一个批量哈希任务
 *   3. 等待状态变为「已完成」，截图
 *   4. 打开 #/components 截图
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
const child = spawn(exe, ['--remote-debugging-port=9334'], { env, stdio: 'ignore' })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9334', defaultViewport: null })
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
  location.hash = '#/tasks'
})
await page.waitForSelector('.task-layout', { timeout: 15000 })
await sleep(600)

// 点「提交任务」
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find((item) => item.textContent.includes('提交任务'))
  button?.click()
})

await page.waitForSelector('.task-item', { timeout: 15000 })
await page.waitForFunction(
  () => [...document.querySelectorAll('.status-chip')].some((node) => node.textContent?.includes('已完成')),
  { timeout: 60000 },
)
await sleep(800)

const info = await page.evaluate(() => ({
  jobs: document.querySelectorAll('.task-item').length,
  status: [...document.querySelectorAll('.status-chip')].map((node) => node.textContent),
  logs: [...document.querySelectorAll('.log-line')].slice(-4).map((node) => node.textContent),
  progress: document.querySelector('.progress-meta')?.textContent,
}))

await page.screenshot({ path: path.join(projectRoot, 'release', 'tasks-ui.png') })

await page.evaluate(() => {
  location.hash = '#/components'
})
await page.waitForSelector('.component-card', { timeout: 15000 })
await sleep(600)
await page.screenshot({ path: path.join(projectRoot, 'release', 'components-ui.png') })

console.log(JSON.stringify({ info }, null, 2))

await browser.close()
child.kill()
