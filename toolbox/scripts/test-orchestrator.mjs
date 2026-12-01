/**
 * 编排器自测：提交一个重活（批量哈希），验证排队 → 运行 → 进度 → 日志 → 完成。
 */
import path from 'node:path'
import { createRequire } from 'node:module'
import { projectRoot } from './electron-path.mjs'

const require = createRequire(import.meta.url)
const { Orchestrator } = require(path.join(projectRoot, 'electron', 'orchestrator.cjs'))

const orchestrator = new Orchestrator({ appRoot: projectRoot, maxConcurrent: 1 })

const target = path.join(projectRoot, 'src')
const submitted = orchestrator.submit({
  componentId: 'node-worker',
  title: '批量文件哈希',
  input: { path: target },
})

const deadline = Date.now() + 60000
let job = orchestrator.listJobs().find((item) => item.id === submitted.id)
while (job && job.status !== 'succeeded' && job.status !== 'failed' && Date.now() < deadline) {
  await new Promise((resolve) => setTimeout(resolve, 300))
  job = orchestrator.listJobs().find((item) => item.id === submitted.id)
}

const logs = orchestrator.getLogs(submitted.id)
const result = orchestrator.jobs.get(submitted.id)?.result

console.log(
  JSON.stringify(
    {
      job: job && {
        id: job.id,
        status: job.status,
        progress: job.progress,
        logs: logs.total,
        error: job.error,
      },
      result,
      tail: logs.lines.slice(-3).map((entry) => entry.line),
    },
    null,
    2,
  ),
)

if (!job || job.status !== 'succeeded') process.exit(1)
