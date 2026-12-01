/**
 * 验证更新线路选择：局域网可达 → lan；把 LAN 指到死地址 → 自动落 wan。
 */
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const qaRequire = createRequire(path.join(projectRoot, '.cache', 'qa', 'package.json'))
const puppeteer = qaRequire('puppeteer-core')

const exe = path.join(projectRoot, 'release', 'LiyuchiToolbox-win-x64', 'LiyuchiToolbox.exe')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function checkWith(envPatch, port) {
  const env = { ...process.env, ...envPatch }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(exe, [`--remote-debugging-port=${port}`], { env, stdio: 'ignore' })

  let browser
  for (let i = 0; i < 40; i += 1) {
    try {
      browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null })
      break
    } catch {
      await sleep(500)
    }
  }
  if (!browser) {
    child.kill()
    return { error: 'connect failed' }
  }

  const pages = await browser.pages()
  const page = pages.find((item) => item.url().startsWith('file://')) || pages[0]
  await page.waitForFunction(() => Boolean(window.nebula), { timeout: 15000 })
  const result = await page.evaluate(async () => {
    const info = await window.nebula.info()
    const checked = await window.nebula.checkUpdate()
    return {
      feeds: info.updateFeeds,
      route: checked.route,
      feed: checked.feed,
      latest: checked.latest,
      error: checked.error,
    }
  })
  await browser.close()
  child.kill()
  return result
}

const lan = await checkWith({}, 9340)
const fallback = await checkWith({ NEBULA_UPDATE_LAN: 'http://127.0.0.1:9/app/toolbox/' }, 9341)

console.log(JSON.stringify({ lan, fallback }, null, 2))
