import { useEffect, useMemo, useRef, useState } from 'react'
import { Ban, FolderOpen, Pencil, Play, Plus, TerminalSquare, Trash2, Trash } from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button, Field, Segmented } from '../../components/ui'
import {
  bridge,
  isDesktop,
  type AppInfo,
  type ScriptJob,
  type ScriptLogEntry,
} from '../../lib/desktop'
import { toast } from '../../lib/toast'
import { usePersistentState } from '../../lib/persist'

type RunMode = 'internal' | 'window'

interface ScriptEntry {
  id: string
  name: string
  path: string
  args: string
  cwd?: string
}

const STORAGE_KEY = 'nebula:scripts'
const MODE_KEY = 'nebula:runMode'

const DEFAULTS: ScriptEntry[] = [
  {
    id: 'pkg-toolbox',
    name: '打包工具箱',
    path: 'D:\\workspace\\leafpond\\tools\\package-liyuchi-toolbox.ps1',
    args: '',
  },
  {
    id: 'deploy-toolbox',
    name: '发布更新到服务器',
    path: 'D:\\workspace\\leafpond\\tools\\deploy-liyuchi-toolbox-update.ps1',
    args: '',
  },
]

const migratePath = (value: string) =>
  value
    .replace(/package-nebula-toolbox\.ps1$/i, 'package-liyuchi-toolbox.ps1')
    .replace(/deploy-nebula-toolbox-update\.ps1$/i, 'deploy-liyuchi-toolbox-update.ps1')

const loadScripts = (): ScriptEntry[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const list = JSON.parse(raw) as ScriptEntry[]
      return list.map((item) => ({ ...item, path: migratePath(item.path) }))
    }
  } catch {
    /* 忽略损坏的本地数据 */
  }
  return DEFAULTS
}

const loadMode = (): RunMode => {
  try {
    const saved = localStorage.getItem(MODE_KEY)
    if (saved === 'window' || saved === 'internal') return saved
  } catch {
    /* 忽略 */
  }
  return 'internal'
}

const splitArgs = (raw: string): string[] => {
  const matches = raw.match(/(?:[^\s"]+|"[^"]*")+/g) ?? []
  return matches.map((item) => item.replace(/^"|"$/g, ''))
}

const baseName = (value: string) => value.split(/[\\/]/).pop() ?? value

const statusText: Record<ScriptJob['status'], string> = {
  running: '运行中',
  succeeded: '已完成',
  failed: '失败',
  canceled: '已取消',
}

export function ScriptRunnerTool() {
  const [scripts, setScripts] = useState<ScriptEntry[]>(loadScripts)
  const [editing, setEditing] = useState<ScriptEntry | null>(null)
  const [form, setForm] = usePersistentState('script-runner:form', { name: '', path: '', args: '', cwd: '' })
  const [runMode, setRunMode] = useState<RunMode>(loadMode)
  const [jobs, setJobs] = useState<ScriptJob[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [logs, setLogs] = useState<ScriptLogEntry[]>([])
  const [info, setInfo] = useState<AppInfo | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  const selected = useMemo(() => jobs.find((job) => job.id === selectedId) ?? null, [jobs, selectedId])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scripts))
  }, [scripts])

  useEffect(() => {
    localStorage.setItem(MODE_KEY, runMode)
  }, [runMode])

  useEffect(() => {
    if (!bridge) return
    const api = bridge
    void api.info().then(setInfo)
    void api.scripts.list().then((list) => {
      setJobs(list)
      if (list[0]) setSelectedId(list[0].id)
    })
    return api.scripts.onChanged((list) => setJobs(list))
  }, [])

  useEffect(() => {
    if (!bridge || !selectedId) return
    void bridge.scripts.logs(selectedId).then((result) => setLogs(result.lines))
    return bridge.scripts.onLog((payload) => {
      if (payload.id !== selectedId) return
      setLogs((prev) => [...prev.slice(-499), { t: Date.now(), stream: payload.stream, line: payload.line }])
    })
  }, [selectedId])

  useEffect(() => {
    const node = logRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [logs])

  const openAdd = () => {
    setEditing({ id: '', name: '', path: '', args: '' })
    setForm({ name: '', path: '', args: '', cwd: '' })
  }

  const openEdit = (script: ScriptEntry) => {
    setEditing(script)
    setForm({ name: script.name, path: script.path, args: script.args, cwd: script.cwd ?? '' })
  }

  const save = () => {
    if (!form.path.trim()) {
      toast('请先选择脚本路径', 'error')
      return
    }
    const entry: ScriptEntry = {
      id: editing?.id || crypto.randomUUID(),
      name: form.name.trim() || baseName(form.path),
      path: form.path.trim(),
      args: form.args.trim(),
      cwd: form.cwd.trim() || undefined,
    }
    setScripts((prev) => {
      const exists = prev.some((item) => item.id === entry.id)
      return exists ? prev.map((item) => (item.id === entry.id ? entry : item)) : [...prev, entry]
    })
    setEditing(null)
    toast('脚本已保存', 'accent')
  }

  const remove = (id: string) => {
    setScripts((prev) => prev.filter((item) => item.id !== id))
    if (editing?.id === id) setEditing(null)
  }

  const run = async (script: ScriptEntry) => {
    if (!bridge) return
    const result = await bridge.scripts.run({
      name: script.name,
      path: script.path,
      args: splitArgs(script.args),
      window: runMode === 'window',
      ...(script.cwd ? { cwd: script.cwd } : {}),
    })
    if (!result.ok || !result.job) {
      toast(result.error ?? '启动失败', 'error')
      return
    }
    setSelectedId(result.job.id)
    setLogs([])
    toast(runMode === 'window' ? `已在新窗口启动：${script.name}` : `已启动（内部运行）：${script.name}`, 'accent')
  }

  const cancel = async () => {
    if (!bridge || !selected) return
    const result = await bridge.scripts.cancel(selected.id)
    if (!result.ok) toast(result.error ?? '取消失败', 'error')
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      {!isDesktop && (
        <div className="empty-hint" style={{ textAlign: 'left' }}>
          脚本只能由桌面端执行。请用 <code className="mono">LiyuchiToolbox.exe</code> 或
          <code className="mono"> pnpm electron:dev </code> 打开。
        </div>
      )}

      <div className="row wrap">
        <Button variant="primary" onClick={openAdd} disabled={!isDesktop}>
          <Plus size={14} /> 添加脚本
        </Button>
        <span className="badge">独立运行 · 不进入任务中心</span>
        <div style={{ flex: 1 }} />
        <span className="field-label" style={{ marginRight: 2 }}>
          运行方式
        </span>
        <Segmented
          value={runMode}
          onChange={setRunMode}
          options={[
            { value: 'internal', label: '内部运行' },
            { value: 'window', label: '新窗口' },
          ]}
        />
      </div>

      {editing && (
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row wrap" style={{ gap: 12 }}>
            <Field label="名称" style={{ width: 200 }}>
              <input
                className="input"
                value={form.name}
                placeholder={form.path ? baseName(form.path) : '打包工具箱'}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </Field>
            <Field label="脚本路径" className="grow">
              <div className="row">
                <input
                  className="input mono grow"
                  value={form.path}
                  placeholder="D:\...\xxx.ps1"
                  onChange={(event) => setForm({ ...form, path: event.target.value })}
                />
                <Button
                  onClick={async () => {
                    const picked = await bridge?.pickScript()
                    if (picked) setForm((prev) => ({ ...prev, path: picked, name: prev.name || baseName(picked) }))
                  }}
                >
                  <FolderOpen size={14} /> 浏览
                </Button>
              </div>
            </Field>
          </div>

          <div className="row wrap" style={{ gap: 12 }}>
            <Field label="参数" className="grow" hint="空格分隔，路径可用双引号">
              <input
                className="input mono"
                value={form.args}
                placeholder="-Build -Notes &quot;修复 xx&quot;"
                onChange={(event) => setForm({ ...form, args: event.target.value })}
              />
            </Field>
            <Field
              label="工作目录"
              className="grow"
              hint={info ? `留空 = 安装目录 ${info.installDir}` : '留空 = 安装目录'}
            >
              <input
                className="input mono"
                value={form.cwd}
                placeholder={info?.installDir ?? '安装目录'}
                onChange={(event) => setForm({ ...form, cwd: event.target.value })}
              />
            </Field>
          </div>

          <div className="row">
            <Button variant="primary" onClick={save}>
              保存
            </Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              取消
            </Button>
          </div>
        </div>
      )}

      <div className="list-clean">
        {scripts.length === 0 && <div className="empty-hint">还没有脚本，点「添加脚本」选一个 .ps1 / .cmd / .exe。</div>}
        {scripts.map((script) => (
          <div className="list-row script-row" key={script.id}>
            <TerminalSquare size={15} style={{ color: 'var(--c-util)', flex: 'none' }} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.8, fontWeight: 560 }}>{script.name}</div>
              <div className="mono dim" style={{ fontSize: 10.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {script.path}
                {script.args ? ` ${script.args}` : ''}
              </div>
            </div>
            <div className="row" style={{ gap: 6, flex: 'none' }}>
              <Button size="sm" variant="primary" onClick={() => run(script)} disabled={!isDesktop}>
                <Play size={12} /> 运行
              </Button>
              <button type="button" className="copy-btn" onClick={() => openEdit(script)} title="编辑">
                <Pencil size={11} />
              </button>
              <button type="button" className="copy-btn" onClick={() => remove(script.id)} title="删除">
                <Trash2 size={11} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="field">
        <span className="field-label">
          运行记录
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            {selected?.status === 'running' && (
              <Button size="sm" variant="danger" onClick={cancel}>
                <Ban size={12} /> 取消
              </Button>
            )}
            <button type="button" className="copy-btn" onClick={() => bridge?.scripts.clear()} disabled={!isDesktop}>
              <Trash size={11} /> 清理
            </button>
          </span>
        </span>

        {jobs.length === 0 ? (
          <div className="empty-hint">还没有运行记录。点上面的「运行」即可。</div>
        ) : (
          <>
            <div className="list-clean">
              {jobs.slice(0, 6).map((job) => (
                <button
                  type="button"
                  className={`list-row script-row ${job.id === selectedId ? 'active' : ''}`}
                  key={job.id}
                  onClick={() => setSelectedId(job.id)}
                  style={{ width: '100%', border: 0, background: job.id === selectedId ? 'var(--accent-soft)' : 'transparent', cursor: 'pointer' }}
                >
                  <span className={`status-dot ${job.status}`} />
                  <span className="grow" style={{ fontSize: 12.5, textAlign: 'left' }}>
                    {job.name}
                    <span className="dim mono" style={{ fontSize: 10, marginLeft: 8 }}>
                      {job.mode === 'window' ? '新窗口' : '内部'}
                    </span>
                  </span>
                  <span className={`status-chip ${job.status}`}>{statusText[job.status]}</span>
                  <span className="dim mono" style={{ fontSize: 10.5 }}>
                    {new Date(job.startedAt).toLocaleTimeString('zh-CN', { hour12: false })}
                  </span>
                </button>
              ))}
            </div>

            {selected && (
              <div className="panel" style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="progress-wrap">
                  <div className="progress">
                    <div
                      className={`progress-fill ${selected.status === 'failed' ? 'bad' : ''}`}
                      style={{ width: `${selected.status === 'succeeded' ? 100 : selected.progress.percent}%` }}
                    />
                  </div>
                  <div className="progress-meta">
                    <span>{selected.progress.message}</span>
                    <span>{selected.status === 'succeeded' ? 100 : selected.progress.percent}%</span>
                  </div>
                </div>

                {selected.error && <div className="error-text">{selected.error}</div>}

                <div className="log-view" ref={logRef} style={{ maxHeight: 260 }}>
                  {logs.length === 0 && <div className="dim">暂无日志</div>}
                  {logs.map((entry, index) => (
                    <div className={`log-line ${entry.stream}`} key={index}>
                      <span className="log-time">
                        {new Date(entry.t).toLocaleTimeString('zh-CN', { hour12: false })}
                      </span>
                      {entry.line}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="hint-line" style={{ paddingLeft: 0 }}>
        <TerminalSquare size={11} />
        运行方式在右上角切换；工作目录留空时用安装目录。脚本运行不进入任务中心。
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'script-runner',
  name: '脚本启动器',
  description: '把常用的 .ps1 / .cmd / .exe / .mjs 收进来，一键运行：内部日志或新窗口双击效果。',
  category: 'util',
  icon: TerminalSquare,
  tags: ['脚本', '自动化'],
  keywords: ['脚本', '运行', 'powershell', 'bat', '自动化', 'launcher'],
  component: ScriptRunnerTool,
}

export default tool
