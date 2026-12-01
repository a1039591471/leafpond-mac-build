/**
 * 验证：独立 App 窗口能打开，且加载的是本地 liyuchi://app 构建产物。
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const qaRequire = createRequire(path.join(projectRoot, '.cache', 'qa', 'package.json'))
const puppeteer = qaRequire('puppeteer-core')

const exe = path.join(projectRoot, 'release', 'LiyuchiToolbox-win-x64', 'LiyuchiToolbox.exe')
const shot = path.join(projectRoot, 'release', 'app-window.png')
if (fs.existsSync(shot)) fs.rmSync(shot)

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
delete env.NEBULA_APP_SHOT
const child = spawn(exe, ['--remote-debugging-port=9349'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9349', defaultViewport: null })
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
const result = await page.evaluate(() => window.nebula.openAppWindow())

await sleep(5000)
const targets = await browser.targets()
const appTarget = targets.find((target) => target.url().startsWith('liyuchi://app'))
const appPage = appTarget ? await appTarget.page() : null
const title = appPage ? await appPage.title() : null

if (appPage) {
  await new Promise((resolve) => setTimeout(resolve, 1500))
  await appPage.screenshot({ path: path.join(projectRoot, 'release', 'app-window.png') })
}

console.log(
  JSON.stringify(
    { result, url: appTarget?.url(), title, shot: fs.existsSync(path.join(projectRoot, 'release', 'app-window.png')) },
    null,
    2,
  ),
)

await browser.close()
child.kill()
