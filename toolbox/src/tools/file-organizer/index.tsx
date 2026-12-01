import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Eye,
  FolderCog,
  FolderOpen,
  History,
  Play,
  Undo2,
  X,
} from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import { bridge, type OrganizerHistoryEntry, type OrganizerPayload, type OrganizerPreview, type OrganizerProgress, type OrganizerResult, type OrganizerRules } from '../../lib/desktop'
import { loadPersisted, savePersisted } from '../../lib/persist'

function formatSize(bytes: number) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[index]}`
}

function formatTime(value: string) {
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return value
  }
}

const STRUCTURES = [
  { id: 'type', label: '按类型（图片 / 视频 / 文档…）' },
  { id: 'ext', label: '按扩展名（JPG / PNG…）' },
  { id: 'date', label: '按年月（2026/11）' },
  { id: 'fixed', label: '全部放进目标目录' },
]

const EMPTY_RULES: OrganizerRules = {
  extensions: '',
  keyword: '',
  minMB: 0,
  maxMB: 0,
  days: 0,
  structure: 'type',
}

export function FileOrganizerTool() {
  const location = useLocation()
  const querySource = new URLSearchParams(location.search).get('path') || ''
  const saved = useMemo(
    () =>
      loadPersisted('file-organizer:state', {
        source: '',
        dest: '',
        rules: EMPTY_RULES,
        move: true,
        recursive: true,
        conflict: 'skip' as 'skip' | 'rename' | 'overwrite',
      }),
    [],
  )
  const [source, setSource] = useState(saved.source || querySource)
  const [dest, setDest] = useState(saved.dest)
  const [rules, setRules] = useState<OrganizerRules>(saved.rules)
  const [move, setMove] = useState(saved.move)
  const [recursive, setRecursive] = useState(saved.recursive)
  const [conflict, setConflict] = useState<'skip' | 'rename' | 'overwrite'>(saved.conflict)
  const [preview, setPreview] = useState<OrganizerPreview | null>(null)
  const [progress, setProgress] = useState<OrganizerProgress | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<OrganizerResult | null>(null)
  const [history, setHistory] = useState<OrganizerHistoryEntry[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    savePersisted('file-organizer:state', { source, dest, rules, move, recursive, conflict })
  }, [source, dest, rules, move, recursive, conflict])

  useEffect(() => {
    if (querySource) setSource(querySource)
  }, [querySource])

  useEffect(() => {
    void bridge?.organizer.history().then(setHistory)
    const off = bridge?.organizer.onProgress((item) => setProgress(item))
    return () => off?.()
  }, [])

  const payload = (): OrganizerPayload => ({
    source,
    dest,
    rules,
    move,
    recursive,
    conflict,
  })

  const pick = async (target: 'source' | 'dest') => {
    const dir = await bridge?.organizer.pickFolder()
    if (!dir) return
    if (target === 'source') setSource(dir)
    else setDest(dir)
  }

  const doPreview = async () => {
    if (!source || !dest) {
      setError('请先选择源目录和目标目录')
      return
    }
    setBusy(true)
    setError('')
    setMessage('')
    setProgress(null)
    setResult(null)
    const data = await bridge!.organizer.preview(payload())
    setBusy(false)
    setProgress(null)
    if (!data.ok) {
      setError(data.error || '预览失败')
      setPreview(null)
      return
    }
    setPreview(data)
  }

  const doExecute = async () => {
    if (!preview || preview.count === 0) {
      setError('没有可整理的文件，请先预览')
      return
    }
    if (move && !window.confirm(`将移动 ${preview.count} 个文件到目标目录，确定继续？`)) return
    setBusy(true)
    setError('')
    setMessage('')
    setProgress(null)
    const data = await bridge!.organizer.execute(payload())
    setBusy(false)
    setProgress(null)
    setResult(data)
    if (!data.ok) setError(data.error || (data.canceled ? '已取消' : '执行失败'))
    else setMessage(`完成：${data.moved} 个成功${data.failed ? `，${data.failed} 个失败` : ''}`)
    setPreview(null)
    setHistory((await bridge?.organizer.history()) || [])
  }

  const cancel = async () => {
    await bridge?.organizer.cancel()
  }

  const undo = async (id?: string) => {
    const data = await bridge?.organizer.undo(id)
    if (!data?.ok) {
      setError(data?.error || '撤销失败')
      return
    }
    setMessage(`已撤销 ${data.restored} 个文件${data.failed ? `，${data.failed} 个失败` : ''}`)
    setHistory((await bridge?.organizer.history()) || [])
  }

  return (
    <div className="video-tool">
      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <FolderOpen size={15} style={{ color: 'var(--accent)' }} />
          <span style={{ fontSize: 13, fontWeight: 560 }}>目录</span>
        </div>
        <div className="org-path">
          <span className="org-path-label">源目录</span>
          <input
            className="input mono org-path-input"
            value={source}
            placeholder="选择或粘贴源目录"
            onChange={(event) => setSource(event.target.value)}
          />
          <Button size="sm" variant="ghost" onClick={() => void pick('source')}>选择</Button>
        </div>
        <div className="org-path">
          <span className="org-path-label">目标目录</span>
          <input
            className="input mono org-path-input"
            value={dest}
            placeholder="选择或粘贴目标目录"
            onChange={(event) => setDest(event.target.value)}
          />
          <Button size="sm" variant="ghost" onClick={() => void pick('dest')}>选择</Button>
        </div>
      </div>

      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row" style={{ gap: 8 }}>
          <FolderCog size={15} style={{ color: 'var(--accent)' }} />
          <span style={{ fontSize: 13, fontWeight: 560 }}>整理规则</span>
        </div>

        <div className="org-grid">
          <label className="org-field">
            <span>扩展名</span>
            <input
              className="input"
              value={rules.extensions}
              placeholder="jpg,png,mp4（留空 = 全部）"
              onChange={(event) => setRules({ ...rules, extensions: event.target.value })}
            />
          </label>
          <label className="org-field">
            <span>文件名包含</span>
            <input
              className="input"
              value={rules.keyword}
              placeholder="留空 = 不过滤"
              onChange={(event) => setRules({ ...rules, keyword: event.target.value })}
            />
          </label>
          <label className="org-field">
            <span>最小大小（MB）</span>
            <input
              className="input"
              type="number"
              min={0}
              value={rules.minMB || ''}
              onChange={(event) => setRules({ ...rules, minMB: Number(event.target.value) || 0 })}
            />
          </label>
          <label className="org-field">
            <span>最大大小（MB，0 = 不限）</span>
            <input
              className="input"
              type="number"
              min={0}
              value={rules.maxMB || ''}
              onChange={(event) => setRules({ ...rules, maxMB: Number(event.target.value) || 0 })}
            />
          </label>
          <label className="org-field">
            <span>最近多少天（0 = 不限）</span>
            <input
              className="input"
              type="number"
              min={0}
              value={rules.days || ''}
              onChange={(event) => setRules({ ...rules, days: Number(event.target.value) || 0 })}
            />
          </label>
          <label className="org-field">
            <span>目标结构</span>
            <select
              className="input"
              value={rules.structure}
              onChange={(event) => setRules({ ...rules, structure: event.target.value as OrganizerRules['structure'] })}
            >
              {STRUCTURES.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <label className="org-field">
            <span>冲突处理</span>
            <select
              className="input"
              value={conflict}
              onChange={(event) => setConflict(event.target.value as typeof conflict)}
            >
              <option value="skip">跳过</option>
              <option value="rename">自动重命名</option>
              <option value="overwrite">覆盖（危险）</option>
            </select>
          </label>
          <div className="org-field">
            <span>操作与范围</span>
            <div className="row" style={{ gap: 10 }}>
              <label className="org-check">
                <input type="checkbox" checked={move} onChange={(event) => setMove(event.target.checked)} /> 移动
              </label>
              <label className="org-check">
                <input type="checkbox" checked={!move} onChange={(event) => setMove(!event.target.checked)} /> 复制
              </label>
              <label className="org-check">
                <input type="checkbox" checked={recursive} onChange={(event) => setRecursive(event.target.checked)} /> 包含子目录
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <Eye size={15} style={{ color: 'var(--accent)' }} />
          <span style={{ fontSize: 13, fontWeight: 560 }}>预览与执行</span>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <Button variant="primary" onClick={doPreview} disabled={busy}>
            <Eye size={14} /> 预览
          </Button>
          <Button variant="ghost" onClick={doExecute} disabled={busy || !preview || preview.count === 0}>
            <Play size={14} /> 执行整理
          </Button>
          {busy && (
            <Button variant="ghost" onClick={cancel}>
              <X size={14} /> 取消
            </Button>
          )}
          {preview && (
            <span className="dim" style={{ fontSize: 11.5 }}>
              匹配 {preview.count} 个 · {formatSize(preview.bytes)}
              {preview.conflicts ? ` · 冲突跳过 ${preview.conflicts}` : ''}
            </span>
          )}
        </div>

        {progress && (
          <div className="exp-progress">
            <div className="exp-progress-bar">
              <span
                style={{
                  width: `${
                    progress.phase === 'execute' && progress.total
                      ? Math.round(((progress.index || 0) / progress.total) * 100)
                      : 35
                  }%`,
                }}
                className={progress.phase === 'execute' ? '' : 'indeterminate'}
              />
            </div>
            <div className="exp-progress-text">
              {progress.phase === 'execute'
                ? `移动中 ${progress.index}/${progress.total} · ${progress.current || ''}`
                : `扫描/规划中… 已处理 ${progress.count || 0} 项`}
            </div>
          </div>
        )}

        {error && <div className="vc-error">{error}</div>}
        {message && <div className="org-success">{message}</div>}

        {preview && preview.items.length > 0 && (
          <div className="org-preview">
            {preview.items.slice(0, 200).map((item) => (
              <div className="org-preview-row" key={item.from}>
                <span className="org-preview-name" title={item.from}>{item.name}</span>
                <span className="org-preview-arrow">→</span>
                <span className="org-preview-to mono" title={item.to}>{item.to}</span>
              </div>
            ))}
            {preview.count > preview.items.length && (
              <div className="dim" style={{ fontSize: 11 }}>仅展示前 {preview.items.length} 条，共 {preview.count} 条</div>
            )}
          </div>
        )}

        {result && (
          <div className="dim" style={{ fontSize: 11.5 }}>
            执行结果：{result.moved || 0} 个成功，{result.failed || 0} 个失败
          </div>
        )}
      </div>

      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <History size={15} style={{ color: 'var(--accent)' }} />
          <span style={{ fontSize: 13, fontWeight: 560 }}>历史与撤销</span>
          <Button
            size="sm"
            variant="ghost"
            style={{ marginLeft: 'auto' }}
            disabled={!history.length}
            onClick={() => void undo()}
          >
            <Undo2 size={13} /> 撤销上次
          </Button>
        </div>

        {history.length === 0 && <div className="empty-hint">还没有整理记录</div>}

        {history.slice(0, 5).map((entry) => (
          <div className="org-history" key={entry.id}>
            <div className="org-history-main">
              <div className="org-history-title">
                {entry.mode === 'move' ? '移动' : '复制'} {entry.count} 个文件 · {formatTime(entry.at)}
              </div>
              <div className="org-history-path mono">{entry.source} → {entry.dest}</div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void undo(entry.id)}>
              <Undo2 size={12} /> 撤销
            </Button>
          </div>
        ))}

        <div className="dim" style={{ fontSize: 11, lineHeight: 1.8 }}>
          建议先「预览」再执行；移动操作会记录到 `data/file-organizer-log.json`，可撤销最近 20 次。
          覆盖模式不会备份原文件，请谨慎使用。
        </div>
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'file-organizer',
  name: '文件整理',
  description: '按扩展名/关键词/大小/时间筛选文件，按类型、扩展名或年月归档；先预览再执行，支持撤销。',
  category: 'util',
  icon: FolderCog,
  tags: ['文件', '归档', '整理'],
  keywords: ['文件', '整理', '归档', '移动', '复制', '分类', '规则'],
  component: FileOrganizerTool,
}

export default tool
