/**
 * 脚本启动器截图：带一次内部运行的日志。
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
const child = spawn(exe, ['--remote-debugging-port=9346'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9346', defaultViewport: null })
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

await page.evaluate(() => {
  const button = [...document.querySelectorAll('.script-row button')].find((item) => item.textContent?.includes('运行'))
  button?.click()
})

await sleep(3000)
const shot = path.join(projectRoot, 'release', 'script-runner-live.png')
await page.screenshot({ path: shot })
console.log(shot)

await browser.close()
child.kill()
