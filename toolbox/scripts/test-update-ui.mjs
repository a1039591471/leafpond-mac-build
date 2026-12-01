/**
 * 验证桌面端的「检查更新」UI 与 IPC：
 * 起一个本地更新服务（假装有 0.1.2），通过 CDP 点开更新弹窗并截图。
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const qaRequire = createRequire(path.join(projectRoot, '.cache', 'qa', 'package.json'))
const puppeteer = qaRequire('puppeteer-core')

const exe = path.join(projectRoot, 'release', 'LiyuchiToolbox-win-x64', 'LiyuchiToolbox.exe')
const payload = path.join(projectRoot, 'release', 'update')
const manifest = JSON.parse(fs.readFileSync(path.join(payload, 'manifest.json'), 'utf8'))
manifest.version = '0.1.3'
manifest.notes = '这是一个用于验证更新弹窗的测试版本'
manifest.files['dist/index.html'].sha256 = 'deadbeef'.repeat(8)

const server = http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0]
  if (url === '/manifest.json') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(manifest))
    return
  }
  try {
    const data = await fsp.readFile(path.join(payload, url.replace(/^\/+/, '')))
    res.writeHead(200)
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end()
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const feed = `http://127.0.0.1:${server.address().port}/`

const env = { ...process.env, NEBULA_UPDATE_BASE: feed }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(exe, ['--remote-debugging-port=9333'], { env, stdio: 'ignore' })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333', defaultViewport: null })
    break
  } catch {
    await sleep(500)
  }
}

if (!browser) {
  child.kill()
  server.close()
  throw new Error('无法连接 Electron 调试端口')
}

const pages = await browser.pages()
const page = pages.find((item) => item.url().startsWith('file://')) || pages[0]
await page.waitForSelector('.update-entry', { timeout: 15000 })
await page.click('.update-entry')
await page.waitForSelector('.modal-title', { timeout: 15000 })
await sleep(1500)

const info = await page.evaluate(() => ({
  title: document.querySelector('.modal-title')?.textContent,
  versions: [...document.querySelectorAll('.update-versions .stat-value')].map((node) => node.textContent?.trim()),
  files: [...document.querySelectorAll('.update-file')].map((node) => node.textContent?.trim()),
}))

const shot = path.join(projectRoot, 'release', 'update-ui.png')
await page.screenshot({ path: shot })
console.log(JSON.stringify({ feed, info, shot }, null, 2))

await browser.close()
child.kill()
server.close()
