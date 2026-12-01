/**
 * 脚本启动器自测：分别用 .mjs 和 .ps1 走一遍 script 执行器。
 */
import fsp from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const require = createRequire(import.meta.url)
const { Orchestrator } = require(path.join(projectRoot, 'electron', 'orchestrator.cjs'))

const work = path.join(projectRoot, '.cache', 'script-test')
await fsp.rm(work, { recursive: true, force: true })
await fsp.mkdir(work, { recursive: true })

const mjs = path.join(work, 'hello.mjs')
await fsp.writeFile(
  mjs,
  [
    "console.log('hello from mjs')",
    "process.stdout.write('PROGRESS {\"percent\":50,\"message\":\"half way\"}\\n')",
    "process.stdout.write('RESULT {\"ok\":true,\"shell\":\"mjs\"}\\n')",
    '',
  ].join('\n'),
  'utf8',
)

const ps1 = path.join(work, 'hello.ps1')
await fsp.writeFile(
  ps1,
  ['Write-Output "hello from ps1"', "Write-Output 'RESULT {\"ok\":true,\"shell\":\"ps1\"}'", 'exit 0', ''].join('\r\n'),
  'utf8',
)

const orchestrator = new Orchestrator({ appRoot: projectRoot, maxConcurrent: 1 })

const runOne = async (title, scriptPath, extra = {}) => {
  const submitted = orchestrator.submit({
    componentId: 'script-runner',
    title,
    input: { path: scriptPath, ...extra },
  })
  const deadline = Date.now() + 30000
  let job = orchestrator.listJobs().find((item) => item.id === submitted.id)
  while (job && !['succeeded', 'failed', 'canceled'].includes(job.status) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    job = orchestrator.listJobs().find((item) => item.id === submitted.id)
  }
  return {
    title,
    status: job?.status,
    error: job?.error,
    result: job?.result,
    logs: orchestrator.getLogs(submitted.id).lines.map((entry) => entry.line),
  }
}

const results = [
  await runOne('运行 mjs 脚本', mjs),
  await runOne('运行 ps1 脚本', ps1),
  await runOne('新窗口运行 ps1', ps1, { window: true }),
]
console.log(JSON.stringify(results, null, 2))

if (results.some((item) => item.status !== 'succeeded')) process.exit(1)
