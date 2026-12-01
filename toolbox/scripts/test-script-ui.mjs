/**
 * 桌面端「脚本启动器」UI 验证：注入一个 hello 脚本，点运行，再去任务中心看结果。
 */
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const qaRequire = createRequire(path.join(projectRoot, '.cache', 'qa', 'package.json'))
const puppeteer = qaRequire('puppeteer-core')

const hello = path.join(projectRoot, '.cache', 'script-test', 'hello.mjs')
const exe = path.join(projectRoot, 'release', 'LiyuchiToolbox-win-x64', 'LiyuchiToolbox.exe')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(exe, ['--remote-debugging-port=9336'], { env, stdio: 'ignore' })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9336', defaultViewport: null })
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

await page.evaluate((scriptPath) => {
  localStorage.setItem(
    'nebula:scripts',
    JSON.stringify([{ id: 'hello', name: 'hello 脚本', path: scriptPath, args: '' }]),
  )
}, hello)

await page.reload({ waitUntil: 'networkidle0' })
await page.evaluate(() => {
  location.hash = '#/t/script-runner'
})
await page.waitForSelector('.script-row', { timeout: 15000 })
await sleep(500)
await page.screenshot({ path: path.join(projectRoot, 'release', 'script-runner.png') })

// 点第一个「运行」
await page.evaluate(() => {
  const button = [...document.querySelectorAll('.script-row button')].find((item) =>
    item.textContent?.includes('运行'),
  )
  button?.click()
})

await sleep(1500)
await page.evaluate(() => {
  location.hash = '#/tasks'
})
await page.waitForSelector('.task-item', { timeout: 15000 })
await page.waitForFunction(
  () => [...document.querySelectorAll('.status-chip')].some((node) => node.textContent?.includes('已完成')),
  { timeout: 30000 },
)
await sleep(500)
await page.screenshot({ path: path.join(projectRoot, 'release', 'script-runner-task.png') })

const info = await page.evaluate(() => ({
  jobs: [...document.querySelectorAll('.task-item .task-item-title')].map((node) => node.textContent),
  logs: [...document.querySelectorAll('.log-line')].slice(-3).map((node) => node.textContent),
}))
console.log(JSON.stringify(info, null, 2))

await browser.close()
child.kill()
