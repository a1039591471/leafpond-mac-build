/**
 * 验证启动自动检查：用本地假更新源（0.3.8）启动 exe，等弹窗自动出现。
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

const payload = path.join(projectRoot, 'release', 'update')
const manifest = JSON.parse(fs.readFileSync(path.join(payload, 'manifest.json'), 'utf8'))
manifest.version = '0.3.8'
manifest.notes = '自动检查测试版本'
const first = Object.keys(manifest.files)[0]
manifest.files[first].sha256 = 'deadbeef'.repeat(8)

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

const exe = path.join(projectRoot, 'release', 'LiyuchiToolbox-win-x64', 'LiyuchiToolbox.exe')
const env = { ...process.env, NEBULA_UPDATE_BASE: feed }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(exe, ['--remote-debugging-port=9343'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9343', defaultViewport: null })
    break
  } catch {
    await sleep(500)
  }
}
if (!browser) {
  child.kill()
  server.close()
  throw new Error('无法连接调试端口')
}

const pages = await browser.pages()
const page = pages.find((item) => item.url().startsWith('file://')) || pages[0]
await page.waitForSelector('.modal-title', { timeout: 20000 })
await sleep(800)

const info = await page.evaluate(() => ({
  title: document.querySelector('.modal-title')?.textContent,
  route: document.querySelector('.status-chip')?.textContent,
  versions: [...document.querySelectorAll('.update-versions .stat-value')].map((n) => n.textContent?.trim()),
}))
const shot = path.join(projectRoot, 'release', 'auto-update.png')
await page.screenshot({ path: shot })
console.log(JSON.stringify({ feed, info, shot }, null, 2))

await browser.close()
child.kill()
server.close()
