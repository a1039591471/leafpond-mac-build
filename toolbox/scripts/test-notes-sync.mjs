/**
 * 验证：便签窗口的登录/同步状态，以及 App 的无效 token 不会被采纳。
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
const child = spawn(exe, ['--remote-debugging-port=9354'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9354', defaultViewport: null })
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
const main = pages.find((item) => item.url().startsWith('file://')) || pages[0]
await main.waitForSelector('.tool-card', { timeout: 15000 })

await main.evaluate(() => {
  location.hash = '#/t/site-note'
})
await sleep(3500)

const noteTarget = (await browser.targets()).find((target) => target.url().startsWith('site-note://app'))
const notePage = noteTarget ? await noteTarget.page() : null
let note = null
if (notePage) {
  note = await notePage.evaluate(async () => {
    const status = await window.leafpondNotes.status()
    const loaded = await window.leafpondNotes.load()
    return {
      status,
      loaded,
      syncText: document.getElementById('syncState')?.textContent,
      syncHidden: document.getElementById('syncState')?.hidden,
    }
  })
  await notePage.screenshot({ path: path.join(projectRoot, 'release', 'note-window-sync.png') })
}

await main.evaluate(() => window.nebula.openAppWindow())
await sleep(3500)
const appTarget = (await browser.targets()).find((target) => target.url().startsWith('liyuchi://app'))
const appPage = appTarget ? await appTarget.page() : null
if (appPage) {
  await appPage.evaluate(() => localStorage.setItem('userToken', 'invalid.token.value'))
}
await sleep(4000)
const authAfterFake = await main.evaluate(() => window.nebula.auth.status())

console.log(JSON.stringify({ note, authAfterFake }, null, 2))

await browser.close()
child.kill()
