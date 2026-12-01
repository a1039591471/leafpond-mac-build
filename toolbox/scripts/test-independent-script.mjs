/**
 * 验证脚本启动器独立：运行脚本后，记录只出现在 scripts，不出现在 tasks。
 */
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const qaRequire = createRequire(path.join(projectRoot, '.cache', 'qa', 'package.json'))
const puppeteer = qaRequire('puppeteer-core')

const script = path.join(projectRoot, '.cache', 'script-test', 'hello.ps1')
const exe = path.join(projectRoot, 'release', 'LiyuchiToolbox-win-x64', 'LiyuchiToolbox.exe')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(exe, ['--remote-debugging-port=9344'], { env, stdio: 'ignore' })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let browser
for (let i = 0; i < 40; i += 1) {
  try {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9344', defaultViewport: null })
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
if (!page) {
  browser.close()
  child.kill()
  throw new Error('没有可用页面')
}
await page.waitForFunction(() => Boolean(window.nebula), { timeout: 15000 })

const result = await page.evaluate(async (scriptPath) => {
  const run = await window.nebula.scripts.run({ name: '独立运行测试', path: scriptPath })
  await new Promise((resolve) => setTimeout(resolve, 2500))
  const jobs = await window.nebula.scripts.list()
  const job = jobs.find((item) => item.id === run.job?.id)
  const logs = await window.nebula.scripts.logs(job.id)
  const tasks = await window.nebula.tasks.list()
  const components = await window.nebula.tasks.components()
  return {
    runOk: run.ok,
    jobStatus: job?.status,
    jobMode: job?.mode,
    logLines: logs.lines.map((line) => line.line),
    taskCount: tasks.length,
    scriptJobsInTasks: tasks.filter((task) => task.componentId === 'script-runner').length,
    scriptComponentInTasks: components.some((item) => item.id === 'script-runner'),
  }
}, script)

console.log(JSON.stringify(result, null, 2))

await browser.close()
child.kill()
