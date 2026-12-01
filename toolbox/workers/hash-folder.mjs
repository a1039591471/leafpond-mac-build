/**
 * 重活 Worker：批量计算目录内文件哈希。
 * 由主进程以 ELECTRON_RUN_AS_NODE=1 启动：
 *   electron.exe workers/hash-folder.mjs '{"path":"E:\\某目录"}'
 *
 * 协议：
 *   PROGRESS {"percent":12,"message":"..."}
 *   RESULT   {"files":123,"bytes":456,"sample":[...]}
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'

const input = JSON.parse(process.argv[2] || '{}')
const root = input.path

if (!root) {
  console.error('缺少 path 参数')
  process.exit(2)
}

const progress = (percent, message) => {
  process.stdout.write(`PROGRESS ${JSON.stringify({ percent, message })}\n`)
}

async function collect(dir, list) {
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      await collect(full, list)
    } else if (entry.isFile()) {
      list.push(full)
    }
  }
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    let size = 0
    const stream = fs.createReadStream(file)
    stream.on('data', (chunk) => {
      size += chunk.length
      hash.update(chunk)
    })
    stream.on('end', () => resolve({ hash: hash.digest('hex'), size }))
    stream.on('error', reject)
  })
}

const started = Date.now()
const files = []
progress(1, '扫描目录…')
await collect(root, files)

const total = files.length
const sample = []
let totalBytes = 0

for (let index = 0; index < files.length; index += 1) {
  const file = files[index]
  try {
    const { hash, size } = await hashFile(file)
    totalBytes += size
    if (sample.length < 10) {
      sample.push({ path: path.relative(root, file), size, sha256: hash })
    }
  } catch (err) {
    console.error(`跳过 ${file}：${err.message}`)
  }

  if (index % 5 === 0 || index === total - 1) {
    progress(Math.round(((index + 1) / Math.max(1, total)) * 100), `${index + 1}/${total} 个文件`)
  }
}

process.stdout.write(
  `RESULT ${JSON.stringify({
    root,
    files: total,
    bytes: totalBytes,
    elapsedMs: Date.now() - started,
    sample,
  })}\n`,
)
