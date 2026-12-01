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
const child = spawn(exe, ['--remote-debugging-port=9350'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9350', defaultViewport: null })
    break
  } catch {
    await sleep(500)
  }
}
const pages = await browser.pages()
const main = pages.find((item) => item.url().startsWith('file://')) || pages[0]
await main.waitForSelector('.tool-card', { timeout: 15000 })
await main.evaluate(() => window.nebula.openAppWindow())
await sleep(4000)

const target = (await browser.targets()).find((item) => item.url().startsWith('liyuchi://app'))
if (!target) {
  console.log('no target')
} else {
  const app = await target.page()
  const info = await app.evaluate(() => ({
    url: location.href,
    ready: document.readyState,
    title: document.title,
    body: document.body ? document.body.innerText.slice(0, 300) : null,
    scripts: [...document.scripts].map((s) => s.src),
    styles: [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => l.href),
  }))
  console.log(JSON.stringify(info, null, 2))
}

await browser.close()
child.kill()
