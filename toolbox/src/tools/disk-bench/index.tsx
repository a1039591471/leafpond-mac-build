import { useEffect, useState } from 'react'
import {
  ExternalLink,
  FolderOpen,
  Gauge,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Shield,
  X,
} from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import { usePersistentState } from '../../lib/persist'
import {
  bridge,
  type DiskBenchResult,
  type DiskInfo,
  type DiskStatus,
} from '../../lib/desktop'

const MODES = [
  { id: 'seq-q8t1', label: 'SEQ1M Q8T1' },
  { id: 'seq-q1t1', label: 'SEQ1M Q1T1' },
  { id: 'rnd-q32t16', label: 'RND4K Q32T16' },
  { id: 'rnd-q1t1', label: 'RND4K Q1T1' },
]

const PROFILES: Record<string, { label: string; modes: string[]; sizeMB: number; passes: number }> = {
  default: {
    label: '默认（CrystalDiskMark Default）',
    modes: MODES.map((item) => item.id),
    sizeMB: 1024,
    passes: 1,
  },
  peak: { label: '峰值性能（大文件顺序 + 高队列随机）', modes: ['seq-q8t1', 'rnd-q32t16'], sizeMB: 1024, passes: 1 },
  real: { label: '真实世界（Q1T1 日常负载）', modes: ['seq-q1t1', 'rnd-q1t1'], sizeMB: 1024, passes: 1 },
  custom: { label: '自定义', modes: MODES.map((item) => item.id), sizeMB: 1024, passes: 1 },
}

const SIZES = [256, 1024, 2048, 4096]
const PASSES = [1, 3, 5]

interface BenchState {
  running: boolean
  letter: string
  label: string
  index: number
  total: number
  results: DiskBenchResult[]
  error: string
}

function formatIops(value: number) {
  if (value >= 1000000) return `${(value / 1000000).toFixed(2)}M`
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`
  return String(Math.round(value))
}

function formatSize(bytes: number) {
  if (!bytes) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[index]}`
}

function ResultCell({ result, active }: { result?: DiskBenchResult; active?: boolean }) {
  if (!result) {
    return (
      <div className="bench-cell-value">
        {active ? <Loader2 size={16} className="spin" /> : <span className="dim">—</span>}
        {active && <span className="dim">测试中…</span>}
      </div>
    )
  }
  return (
    <div className="bench-cell-value">
      <strong>{result.mbps.toFixed(1)}</strong>
      <span>MB/s</span>
      <div className="bench-cell-meta">
        {formatIops(result.iops)} IOPS · {result.latency.toFixed(2)} ms
      </div>
    </div>
  )
}

export function DiskBenchTool() {
  const [status, setStatus] = useState<DiskStatus | null>(null)
  const [disks, setDisks] = useState<DiskInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [profile, setProfile] = usePersistentState('disk-bench:profile', 'default')
  const [modes, setModes] = usePersistentState<string[]>('disk-bench:modes', PROFILES.default.modes)
  const [sizeMB, setSizeMB] = usePersistentState('disk-bench:size', PROFILES.default.sizeMB)
  const [passes, setPasses] = usePersistentState('disk-bench:passes', PROFILES.default.passes)
  const [bench, setBench] = useState<BenchState>({
    running: false,
    letter: '',
    label: '',
    index: 0,
    total: modes.length * 2,
    results: [],
    error: '',
  })

  const refresh = async () => {
    setLoading(true)
    const [info, list] = await Promise.all([
      bridge?.disk.status() ?? Promise.resolve(null),
      bridge?.disk.list() ?? Promise.resolve([]),
    ])
    setStatus(info)
    setDisks(list)
    setLoading(false)
  }

  useEffect(() => {
    void refresh()
    const off = bridge?.disk.onBenchProgress((progress) => {
      setBench((prev) => {
        if (progress.phase === 'start') {
          return {
            ...prev,
            running: true,
            index: (progress.index ?? 0) + 1,
            total: progress.total ?? prev.total,
            label: progress.label || '',
            error: '',
          }
        }
        if (progress.phase === 'result' && progress.result) {
          const item = progress.result
          return {
            ...prev,
            results: [...prev.results.filter((entry) => !(entry.mode === item.mode && entry.rw === item.rw)), item],
          }
        }
        if (progress.phase === 'error') return { ...prev, running: false, error: progress.error || '测速失败' }
        if (progress.phase === 'done') return { ...prev, running: false, label: '' }
        if (progress.phase === 'canceled') return { ...prev, running: false, label: '', error: '已取消' }
        return prev
      })
    })
    return () => off?.()
  }, [])

  const applyProfile = (value: string) => {
    setProfile(value)
    if (value === 'custom') return
    const config = PROFILES[value]
    if (!config) return
    setModes(config.modes)
    setSizeMB(config.sizeMB)
    setPasses(config.passes)
  }

  const toggleMode = (id: string) => {
    setProfile('custom')
    setModes((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const startBench = async (disk: DiskInfo) => {
    if (!bridge || bench.running) return
    if (!modes.length) {
      setError('至少选择一个测试项')
      return
    }
    setBench({
      running: true,
      letter: disk.letter,
      label: '准备测试文件…',
      index: 0,
      total: modes.length * 2,
      results: [],
      error: '',
    })
    const result = await bridge.disk.benchmark({
      letter: disk.letter,
      sizeMB,
      passes,
      seconds: 1,
      modes,
    })
    if (!result.ok) {
      setBench((prev) => ({ ...prev, running: false, error: result.error || '测速失败' }))
    } else {
      setBench((prev) => ({ ...prev, running: false, label: '', results: result.results || prev.results }))
    }
  }

  const cancelBench = async () => {
    await bridge?.disk.cancelBench()
  }

  const launch = async (admin = false) => {
    const result = await bridge?.disk.open({ admin })
    if (result && !result.ok) setError(result.error || '启动失败')
    else setError('')
  }

  const selectedModeRows = MODES.filter((item) => modes.includes(item.id))
  const findResult = (mode: string, rw: 'read' | 'write') =>
    bench.results.find((item) => item.mode === mode && item.rw === rw)

  return (
    <div className="video-tool">
      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <span className={`vc-dot ${status?.found ? 'ok' : 'off'}`} />
          <span style={{ fontSize: 12.5, fontWeight: 560 }}>CrystalDiskMark</span>
          <span className="dim" style={{ fontSize: 11 }}>{status?.version || '未找到'}</span>
          <Button size="sm" variant="ghost" style={{ marginLeft: 'auto' }} onClick={() => bridge?.disk.reveal()}>
            <FolderOpen size={13} /> 打开目录
          </Button>
        </div>
        <div className="dim mono" style={{ fontSize: 11, wordBreak: 'break-all' }}>
          {status?.path || '内置工具缺失'}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Button variant="ghost" onClick={() => launch(false)} disabled={!status?.found}>
            <Play size={14} /> 打开 CrystalDiskMark
          </Button>
          <Button variant="ghost" onClick={() => launch(true)} disabled={!status?.found}>
            <Shield size={14} /> 管理员打开
          </Button>
          <Button variant="ghost" onClick={() => void refresh()}>
            <RefreshCw size={13} /> 刷新磁盘
          </Button>
        </div>
        <div className="dim" style={{ fontSize: 11 }}>
          页面内测速：在下方选择测试规格，然后点磁盘行右侧「测速」；上面两个按钮只用于打开 CrystalDiskMark 对照。
        </div>
      </div>

      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row" style={{ gap: 8 }}>
          <Gauge size={15} style={{ color: 'var(--accent)' }} />
          <span style={{ fontSize: 13, fontWeight: 560 }}>测试规格</span>
        </div>

        <div className="bench-settings">
          <label className="bench-field">
            <span>配置档</span>
            <select className="input" value={profile} onChange={(event) => applyProfile(event.target.value)} disabled={bench.running}>
              {Object.entries(PROFILES).map(([id, item]) => (
                <option key={id} value={id}>{item.label}</option>
              ))}
            </select>
          </label>
          <label className="bench-field">
            <span>测试文件</span>
            <select className="input" value={sizeMB} onChange={(event) => setSizeMB(Number(event.target.value))} disabled={bench.running}>
              {SIZES.map((size) => (
                <option key={size} value={size}>{size >= 1024 ? `${size / 1024} GiB` : `${size} MiB`}</option>
              ))}
            </select>
          </label>
          <label className="bench-field">
            <span>测试次数</span>
            <select className="input" value={passes} onChange={(event) => setPasses(Number(event.target.value))} disabled={bench.running}>
              {PASSES.map((count) => (
                <option key={count} value={count}>{count} 次</option>
              ))}
            </select>
          </label>
        </div>

        <div className="bench-modes">
          {MODES.map((item) => (
            <label key={item.id} className={`bench-mode ${modes.includes(item.id) ? 'on' : ''}`}>
              <input
                type="checkbox"
                checked={modes.includes(item.id)}
                onChange={() => toggleMode(item.id)}
                disabled={bench.running}
              />
              {item.label}
            </label>
          ))}
        </div>

        <div className="dim" style={{ fontSize: 11 }}>
          每个测试项都会跑「读 + 写」；测试文件写在目标盘根目录，结束后自动删除。
        </div>
      </div>

      {error && <div className="vc-error">{error}</div>}

      {(bench.running || bench.results.length > 0 || bench.error) && (
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="row" style={{ gap: 8 }}>
            <Gauge size={15} style={{ color: 'var(--accent)' }} />
            <span style={{ fontSize: 13, fontWeight: 560 }}>测速结果</span>
            <span className="dim" style={{ fontSize: 11 }}>{bench.letter}:</span>
            <span className="dim" style={{ fontSize: 11 }}>
              {bench.running ? `${bench.label || '准备中…'} · ${bench.index}/${bench.total}` : '已完成'}
            </span>
            {bench.running && <Loader2 size={14} className="spin" />}
            {bench.running && (
              <Button size="sm" variant="ghost" style={{ marginLeft: 'auto' }} onClick={cancelBench}>
                <X size={13} /> 取消
              </Button>
            )}
          </div>

          {bench.error && <div className="vc-error">{bench.error}</div>}

          <table className="bench-table">
            <thead>
              <tr>
                <th>项目</th>
                <th>读取</th>
                <th>写入</th>
              </tr>
            </thead>
            <tbody>
              {selectedModeRows.map((item) => {
                const read = findResult(item.id, 'read')
                const write = findResult(item.id, 'write')
                const activeRead = bench.running && bench.label.includes(item.label) && bench.label.endsWith('读')
                const activeWrite = bench.running && bench.label.includes(item.label) && bench.label.endsWith('写')
                return (
                  <tr key={item.id}>
                    <td className="bench-mode-name">{item.label}</td>
                    <td><ResultCell result={read} active={activeRead} /></td>
                    <td><ResultCell result={write} active={activeWrite} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <div className="dim" style={{ fontSize: 11 }}>
            DiskSpd 引擎 · {sizeMB >= 1024 ? `${sizeMB / 1024} GiB` : `${sizeMB} MiB`} 文件 · 每项 {passes} 次 · 结果受系统缓存与驱动影响
          </div>
        </div>
      )}

      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <HardDrive size={15} style={{ color: 'var(--accent)' }} />
          <span style={{ fontSize: 13, fontWeight: 560 }}>本机磁盘</span>
          <span className="dim" style={{ fontSize: 11 }}>{disks.length} 个</span>
        </div>

        {loading && (
          <div className="empty-hint">
            <Loader2 size={14} className="spin" /> 读取磁盘…
          </div>
        )}

        {!loading && disks.length === 0 && <div className="empty-hint">没有读取到磁盘信息。</div>}

        <div className="disk-list">
          {disks.map((disk) => {
            const used = disk.total ? disk.total - disk.free : 0
            const percent = disk.total ? Math.round((used / disk.total) * 100) : 0
            return (
              <div className="disk-row" key={disk.letter}>
                <div className="disk-letter">{disk.letter}</div>
                <div className="disk-main">
                  <div className="disk-name">
                    {disk.name || `${disk.letter}:`}
                    <span className="tag" style={{ marginLeft: 8 }}>{disk.type}</span>
                    {disk.fs && <span className="dim" style={{ marginLeft: 6, fontSize: 10.5 }}>{disk.fs}</span>}
                  </div>
                  <div className="disk-bar">
                    <span style={{ width: `${percent}%` }} />
                  </div>
                  <div className="disk-meta">
                    <span>已用 {formatSize(used)} / {formatSize(disk.total)}</span>
                    <span>可用 {formatSize(disk.free)}</span>
                    <span>{percent}%</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="disk-bench-btn"
                  title="在页面内测速"
                  onClick={() => void startBench(disk)}
                  disabled={bench.running}
                >
                  <Gauge size={14} /> 测速
                </button>
              </div>
            )
          })}
        </div>
      </div>

      <div className="panel dim" style={{ fontSize: 11.5, lineHeight: 1.8 }}>
        <div>测试项与 CrystalDiskMark 8 默认一致：SEQ1M Q8T1、SEQ1M Q1T1、RND4K Q32T16、RND4K Q1T1，均为读 + 写。</div>
        <div>测试在页面内完成，结果不回填 CrystalDiskMark；「打开 CrystalDiskMark」仅用于对照。</div>
        <div className="row" style={{ gap: 6, marginTop: 4 }}>
          <ExternalLink size={12} />
          <span>CrystalDiskMark 8 · Crystal Dew World · MIT License</span>
        </div>
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'disk-bench',
  name: '硬盘速度测试',
  description: '内置 CrystalDiskMark 规格：SEQ1M Q8T1/Q1T1、RND4K Q32T16/Q1T1，读+写、文件大小与次数可选，结果直接显示。',
  category: 'util',
  icon: Gauge,
  tags: ['硬盘', '测速', 'CrystalDiskMark'],
  keywords: ['硬盘', '磁盘', '测速', '速度', 'crystaldiskmark', 'diskmark', 'ssd'],
  component: DiskBenchTool,
}

export default tool
