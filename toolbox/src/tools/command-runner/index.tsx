import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Copy,
  Loader2,
  Maximize2,
  Play,
  Plus,
  Save,
  SquareTerminal,
  Trash2,
} from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import { bridge, type CommandJob, type CommandLog } from '../../lib/desktop'
import { usePersistentState } from '../../lib/persist'
import { toast } from '../../lib/toast'

type Shell = 'powershell' | 'pwsh' | 'cmd' | 'bash'

interface Snippet {
  id: string
  name: string
  shell: Shell
  cwd: string
  command: string
}

const SHELLS: { id: Shell; label: string }[] = [
  { id: 'powershell', label: 'PowerShell' },
  { id: 'cmd', label: 'CMD' },
  { id: 'pwsh', label: 'PowerShell 7' },
  { id: 'bash', label: 'Bash' },
]

const DEFAULT_SNIPPETS: Snippet[] = [
  {
    id: 'sysinfo',
    name: '系统信息',
    shell: 'cmd',
    cwd: '',
    command: 'systeminfo',
  },
  {
    id: 'ipconfig',
    name: '网络配置',
    shell: 'cmd',
    cwd: '',
    command: 'ipconfig /all',
  },
  {
    id: 'list',
    name: '列出当前目录',
    shell: 'powershell',
    cwd: '',
    command: 'Get-ChildItem | Select-Object Name,Length,LastWriteTime',
  },
  {
    id: 'ping',
    name: '测试连通',
    shell: 'cmd',
    cwd: '',
    command: 'ping 127.0.0.1',
  },
]

const emptySnippet = (): Snippet => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  name: '新命令',
  shell: 'powershell',
  cwd: '',
  command: '',
})

function statusText(status: CommandJob['status'] | 'idle') {
  if (status === 'running') return '运行中'
  if (status === 'succeeded') return '已完成'
  if (status === 'failed') return '失败'
  if (status === 'canceled') return '已取消'
  return '未运行'
}

export function CommandRunnerTool() {
  const [snippets, setSnippets] = usePersistentState<Snippet[]>('command-runner:snippets', DEFAULT_SNIPPETS)
  const [selectedId, setSelectedId] = usePersistentState('command-runner:selected', DEFAULT_SNIPPETS[0].id)
  const [form, setForm] = useState<Snippet>(
    () => snippets.find((item) => item.id === selectedId) || snippets[0] || emptySnippet(),
  )
  const [logs, setLogs] = useState<CommandLog[]>([])
  const [job, setJob] = useState<CommandJob | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [syncState, setSyncState] = useState('本地')
  const activeJob = useRef('')
  const logRef = useRef<HTMLDivElement>(null)
  const snippetsRef = useRef(snippets)
  const skipSave = useRef(true)
  const saveTimer = useRef<number | null>(null)

  const selected = useMemo(
    () => snippets.find((item) => item.id === selectedId) || null,
    [snippets, selectedId],
  )

  useEffect(() => {
    if (selected) setForm({ ...selected })
  }, [selected])

  useEffect(() => {
    snippetsRef.current = snippets
  }, [snippets])

  useEffect(() => {
    if (!bridge) return
    const api = bridge
    let cancelled = false
    const load = async () => {
      setSyncState('同步中')
      const result = await api.commands.snippetsLoad()
      if (cancelled) return
      if (!result.ok) {
        setSyncState(result.needsLogin ? '本地' : '同步失败')
        skipSave.current = false
        return
      }
      if (result.snippets && result.snippets.length) {
        skipSave.current = true
        setSnippets(result.snippets as Snippet[])
        setSelectedId(result.snippets[0].id)
        setForm({ ...(result.snippets[0] as Snippet) })
        setSyncState('已同步')
      } else {
        const saved = await api.commands.snippetsSave(snippetsRef.current)
        if (cancelled) return
        setSyncState(saved.ok ? '已同步' : saved.needsLogin ? '本地' : '同步失败')
        skipSave.current = false
      }
    }
    void load()
    const offAuth = api.auth.onChanged((status) => {
      if (status.loggedIn) void load()
      else setSyncState('本地')
    })
    return () => {
      cancelled = true
      offAuth()
    }
  }, [])

  useEffect(() => {
    if (skipSave.current) {
      skipSave.current = false
      return
    }
    if (!bridge) return
    const api = bridge
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    setSyncState('同步中')
    saveTimer.current = window.setTimeout(() => {
      void api.commands.snippetsSave(snippetsRef.current).then((result) => {
        setSyncState(result.ok ? '已同步' : result.needsLogin ? '本地' : '同步失败')
      })
    }, 800)
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [snippets])

  useEffect(() => {
    if (!bridge) return
    const offLog = bridge.commands.onLog((payload) => {
      if (payload.jobId !== activeJob.current) return
      setLogs((prev) => [...prev.slice(-999), { t: Date.now(), stream: payload.stream, line: payload.line }])
    })
    const offChanged = bridge.commands.onChanged((next) => {
      if (next.id !== activeJob.current) return
      setJob(next)
      if (next.status !== 'running') {
        setRunning(false)
        if (next.error && next.status !== 'succeeded') setError(next.error)
      }
    })
    return () => {
      offLog()
      offChanged()
    }
  }, [])

  useEffect(() => {
    const node = logRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [logs])

  const save = (next?: Snippet) => {
    const value = next || form
    if (!value.command.trim()) {
      toast('命令不能为空', 'error')
      return
    }
    const exists = snippets.some((item) => item.id === value.id)
    const list = exists
      ? snippets.map((item) => (item.id === value.id ? value : item))
      : [...snippets, value]
    setSnippets(list)
    setSelectedId(value.id)
    toast('命令已保存', 'accent')
  }

  const create = () => {
    const item = emptySnippet()
    setSnippets([...snippets, item])
    setSelectedId(item.id)
    setForm(item)
  }

  const remove = () => {
    if (!selected) return
    if (!window.confirm(`删除命令「${selected.name}」？`)) return
    const list = snippets.filter((item) => item.id !== selected.id)
    setSnippets(list)
    const next = list[0] || emptySnippet()
    setSelectedId(next.id)
    setForm(next)
  }

  const run = async (windowMode: boolean) => {
    if (!bridge) return
    if (!form.command.trim()) {
      setError('命令不能为空')
      return
    }
    setError('')
    setRunning(true)
    setLogs([])
    setJob(null)
    const result = await bridge.commands.run({
      name: form.name,
      command: form.command,
      shell: form.shell,
      cwd: form.cwd || undefined,
      window: windowMode,
    })
    if (!result.ok || !result.job) {
      setRunning(false)
      setError(result.error || '启动失败')
      return
    }
    activeJob.current = result.job.id
    setJob(result.job)
    if (result.job.status !== 'running') setRunning(false)
    toast(windowMode ? '已在新窗口启动' : '命令已启动', 'accent')
  }

  const cancel = async () => {
    if (!job) return
    await bridge?.commands.cancel(job.id)
    setRunning(false)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(form.command)
      toast('命令已复制', 'accent')
    } catch {
      toast('复制失败', 'error')
    }
  }

  return (
    <div className="cmd-layout">
      <aside className="panel cmd-side">
        <div className="cmd-side-head">
          <span>命令片段</span>
          <span className="cmd-sync">{syncState}</span>
          <Button size="sm" variant="ghost" onClick={create} title="新建命令">
            <Plus size={13} />
          </Button>
        </div>
        <div className="cmd-list">
          {snippets.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`cmd-item ${item.id === form.id ? 'active' : ''}`}
              onClick={() => {
                setSelectedId(item.id)
                setForm({ ...item })
              }}
            >
              <span className="cmd-item-name">{item.name || '未命名'}</span>
              <span className="cmd-item-meta">
                {SHELLS.find((shell) => shell.id === item.shell)?.label}
              </span>
              <span className="cmd-item-command mono">{item.command.split(/\r?\n/)[0]}</span>
            </button>
          ))}
        </div>
      </aside>

      <section className="cmd-main">
        <div className="panel cmd-editor">
          <div className="cmd-row">
            <label className="cmd-field grow">
              <span>名称</span>
              <input
                className="input"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </label>
            <label className="cmd-field">
              <span>Shell</span>
              <select
                className="input"
                value={form.shell}
                onChange={(event) => setForm({ ...form, shell: event.target.value as Shell })}
              >
                {SHELLS.map((shell) => (
                  <option key={shell.id} value={shell.id}>{shell.label}</option>
                ))}
              </select>
            </label>
            <label className="cmd-field grow">
              <span>工作目录（留空 = 用户目录，CMD 默认启动目录）</span>
              <input
                className="input mono"
                value={form.cwd}
                placeholder="留空即 C:\\Users\\你的用户名"
                onChange={(event) => setForm({ ...form, cwd: event.target.value })}
              />
            </label>
          </div>

          <label className="cmd-field">
            <span>命令</span>
            <textarea
              className="input cmd-textarea mono"
              rows={8}
              spellCheck={false}
              value={form.command}
              placeholder="输入命令，支持多行"
              onChange={(event) => setForm({ ...form, command: event.target.value })}
            />
          </label>

          <div className="cmd-actions">
            <Button variant="primary" onClick={() => void run(false)} disabled={running}>
              {running ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
              运行
            </Button>
            <Button variant="ghost" onClick={() => void run(true)}>
              <Maximize2 size={14} /> 新窗口
            </Button>
            <Button variant="ghost" onClick={() => void copy()}>
              <Copy size={14} /> 复制
            </Button>
            <Button variant="ghost" onClick={() => save()}>
              <Save size={14} /> 保存
            </Button>
            {running && (
              <Button variant="ghost" onClick={() => void cancel()}>
                停止
              </Button>
            )}
            <Button variant="ghost" onClick={remove} style={{ marginLeft: 'auto' }}>
              <Trash2 size={14} /> 删除
            </Button>
          </div>

          {error && <div className="vc-error">{error}</div>}
        </div>

        <div className="panel cmd-output">
          <div className="cmd-output-head">
            <span><SquareTerminal size={13} /> 输出</span>
            <span className={`status-chip ${job?.status || 'idle'}`}>{statusText(job?.status || 'idle')}</span>
            {job?.exitCode !== null && job?.exitCode !== undefined && (
              <span className="dim mono" style={{ fontSize: 10 }}>exit {job.exitCode}</span>
            )}
            {job && (
              <Button size="sm" variant="ghost" onClick={() => setLogs([])} style={{ marginLeft: 'auto' }}>
                清屏
              </Button>
            )}
          </div>
          <div className="cmd-log" ref={logRef}>
            {logs.length === 0 && <div className="dim">运行后这里显示输出</div>}
            {logs.map((entry, index) => (
              <div className={`cmd-log-line ${entry.stream}`} key={index}>
                {entry.line}
              </div>
            ))}
          </div>
          <div className="dim cmd-hint">
            命令以当前用户权限执行；新窗口模式等同在系统终端里手动运行。
          </div>
        </div>
      </section>
    </div>
  )
}

const tool: ToolModule = {
  id: 'command-runner',
  name: '命令执行器',
  description: '编辑命令片段，直接在本机运行或开新窗口执行；支持 PowerShell / CMD / Bash、复制命令和多行编辑。',
  category: 'dev',
  icon: SquareTerminal,
  tags: ['命令', '终端', 'Shell'],
  keywords: ['命令', '终端', 'cmd', 'powershell', 'bash', '执行', 'shell'],
  component: CommandRunnerTool,
}

export default tool
