'use strict'

/** 硬盘速度测试：内置 CrystalDiskMark 8 + DiskSpd 引擎，可在工具箱页面内按 CDM 规格测速。 */

const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const DRIVE_TYPES = { 2: '可移动', 3: '本地磁盘', 4: '网络', 5: '光驱', 6: '内存盘' }

/** CrystalDiskMark 8 的四种默认测试项 */
const TEST_MODES = {
  'seq-q8t1': { label: 'SEQ1M Q8T1', block: '1M', o: 8, t: 1 },
  'seq-q1t1': { label: 'SEQ1M Q1T1', block: '1M', o: 1, t: 1 },
  'rnd-q32t16': { label: 'RND4K Q32T16', block: '4K', o: 32, t: 16 },
  'rnd-q1t1': { label: 'RND4K Q1T1', block: '4K', o: 1, t: 1 },
}

function parseTotals(output) {
  const regex = /^total:\s+(\d+)\s+\|\s+(\d+)\s+\|\s+([\d.]+)\s+\|\s+([\d.]+)\s+\|\s+([\d.]+)/gm
  const rows = []
  let match
  while ((match = regex.exec(output))) {
    rows.push({
      bytes: Number(match[1]) || 0,
      mbps: Number(match[3]) || 0,
      iops: Number(match[4]) || 0,
      latency: Number(match[5]) || 0,
    })
  }
  return rows.find((row) => row.bytes > 0) || rows[0] || null
}

class DiskService {
  constructor({ appRoot, onLog }) {
    this.dir = path.join(appRoot, 'diskmark')
    this.exe = path.join(this.dir, 'DiskMark64.exe')
    this.spd = path.join(this.dir, 'CdmResource', 'DiskSpd', 'DiskSpd64.exe')
    this.onLog = onLog || (() => {})
    this.child = null
    this.canceled = false
  }

  status() {
    const exists = fs.existsSync(this.exe)
    let version = ''
    try {
      const readme = fs.readFileSync(path.join(this.dir, 'ReadMe.txt'), 'utf8')
      const match = /CrystalDiskMark\s*(\d+)/i.exec(readme)
      version = match ? `CrystalDiskMark ${match[1]}` : ''
    } catch {
      /* ignore */
    }
    return {
      found: exists,
      path: this.exe,
      dir: this.dir,
      version,
      engine: fs.existsSync(this.spd) ? 'DiskSpd64' : '',
      modes: Object.entries(TEST_MODES).map(([id, item]) => ({ id, label: item.label })),
    }
  }

  list() {
    return new Promise((resolve) => {
      const script = [
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;',
        '$OutputEncoding = [System.Text.Encoding]::UTF8;',
        'Get-CimInstance Win32_LogicalDisk |',
        'Select-Object DeviceID,VolumeName,FileSystem,Size,FreeSpace,DriveType |',
        'ConvertTo-Json -Compress',
      ].join(' ')
      execFile(
        'powershell.exe',
        ['-NoProfile', '-Command', script],
        { windowsHide: true, timeout: 8000 },
        (err, stdout) => {
          if (err) return resolve([])
          try {
            const raw = JSON.parse(String(stdout || '[]'))
            const rows = Array.isArray(raw) ? raw : [raw]
            resolve(
              rows
                .filter((row) => row && row.DeviceID)
                .map((row) => ({
                  letter: String(row.DeviceID).replace(':', ''),
                  name: row.VolumeName || '',
                  fs: row.FileSystem || '',
                  total: Number(row.Size) || 0,
                  free: Number(row.FreeSpace) || 0,
                  type: DRIVE_TYPES[row.DriveType] || '磁盘',
                }))
                .sort((a, b) => a.letter.localeCompare(b.letter)),
            )
          } catch {
            resolve([])
          }
        },
      )
    })
  }

  open({ admin } = {}) {
    if (!fs.existsSync(this.exe)) return { ok: false, error: '内置 CrystalDiskMark 不存在' }
    try {
      if (admin) {
        const command = `Start-Process -FilePath '${this.exe}' -WorkingDirectory '${this.dir}' -Verb RunAs`
        spawn('powershell.exe', ['-NoProfile', '-Command', command], { windowsHide: true, stdio: 'ignore' })
      } else {
        const child = spawn(this.exe, [], { cwd: this.dir, detached: true, stdio: 'ignore' })
        child.unref()
      }
      this.onLog(`硬盘测试：启动 CrystalDiskMark${admin ? '（管理员）' : ''}`)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  benchFile(letter) {
    const system = (process.env.SystemDrive || 'C:').slice(0, 2).toUpperCase()
    if (`${letter}:`.toUpperCase() === system) return path.join(os.tmpdir(), 'leafpond-diskbench.dat')
    return `${letter}:\\leafpond-diskbench.dat`
  }

  runSpd(file, sizeMB, seconds, args) {
    return new Promise((resolve) => {
      const params = [`-c${sizeMB}M`, `-d${seconds}`, ...args, '-Sh', '-L', file]
      const child = spawn(this.spd, params, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      this.child = child
      let output = ''
      let errOutput = ''
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', (chunk) => {
        output = (output + chunk).slice(-40000)
      })
      child.stderr.on('data', (chunk) => {
        errOutput = (errOutput + chunk).slice(-4000)
        output = (output + chunk).slice(-40000)
      })
      child.on('error', (err) => resolve({ ok: false, error: err.message }))
      child.on('exit', (code) => {
        this.child = null
        if (this.canceled) return resolve({ ok: false, canceled: true, error: '已取消' })
        const total = parseTotals(output)
        if (!total) {
          const lines = (errOutput || output)
            .split(/\r?\n/)
            .map((item) => item.trim())
            .filter((item) => item && !item.startsWith('WARNING'))
          return resolve({ ok: false, error: lines.slice(-1)[0] || `DiskSpd 退出码 ${code}` })
        }
        resolve({ ok: true, result: total })
      })
    })
  }

  async benchmark({ letter, sizeMB = 1024, seconds = 1, passes = 1, modes }, emit) {
    if (!fs.existsSync(this.spd)) return { ok: false, error: '内置 DiskSpd 引擎不存在' }
    const drive = String(letter || '').replace(':', '').toUpperCase()
    if (!/^[A-Z]$/.test(drive)) return { ok: false, error: '磁盘盘符无效' }

    const selected = (Array.isArray(modes) ? modes : []).filter((id) => TEST_MODES[id])
    const modeIds = selected.length ? selected : Object.keys(TEST_MODES)
    const count = Math.max(1, Math.min(5, Number(passes) || 1))
    const size = Math.max(64, Math.min(65536, Number(sizeMB) || 1024))
    const duration = Math.max(1, Math.min(10, Number(seconds) || 1))
    const file = this.benchFile(drive)
    this.canceled = false
    try {
      fs.rmSync(file, { force: true })
    } catch {
      /* ignore */
    }

    const results = []
    const total = modeIds.length * 2
    const notify = (payload) => {
      try {
        emit?.(payload)
      } catch {
        /* ignore */
      }
    }

    let index = 0
    for (const modeId of modeIds) {
      const mode = TEST_MODES[modeId]
      for (const rw of ['read', 'write']) {
        if (this.canceled) break
        const label = `${mode.label} ${rw === 'read' ? '读' : '写'}`
        notify({ phase: 'start', index, total, mode: modeId, rw, label })
        const samples = []
        for (let pass = 0; pass < count; pass += 1) {
          if (this.canceled) break
          const args = [`-w${rw === 'write' ? 100 : 0}`, `-b${mode.block}`, `-o${mode.o}`, `-t${mode.t}`]
          const outcome = await this.runSpd(file, size, duration, args)
          if (this.canceled) break
          if (!outcome.ok) {
            notify({ phase: 'error', mode: modeId, rw, label, error: outcome.error })
            try {
              fs.rmSync(file, { force: true })
            } catch {
              /* ignore */
            }
            return { ok: false, error: outcome.error, results }
          }
          samples.push(outcome.result)
        }
        if (this.canceled) break
        const avg = (key) => samples.reduce((sum, item) => sum + item[key], 0) / (samples.length || 1)
        const result = {
          mode: modeId,
          label: mode.label,
          rw,
          mbps: avg('mbps'),
          iops: avg('iops'),
          latency: avg('latency'),
        }
        results.push(result)
        notify({ phase: 'result', index, total, result })
        index += 1
      }
      if (this.canceled) break
    }

    try {
      fs.rmSync(file, { force: true })
    } catch {
      /* ignore */
    }
    if (this.canceled) notify({ phase: 'canceled' })
    else notify({ phase: 'done', results })
    return { ok: !this.canceled, canceled: this.canceled, results }
  }

  cancelBench() {
    this.canceled = true
    if (this.child) {
      try {
        this.child.kill()
      } catch {
        /* ignore */
      }
    }
    return { ok: true }
  }
}

module.exports = { DiskService, TEST_MODES }
