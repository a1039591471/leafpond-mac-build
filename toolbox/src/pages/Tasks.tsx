import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Ban, CheckCircle2, FolderTree, ListChecks, Play, RotateCcw, Trash2, Terminal } from 'lucide-react'
import {
  bridge,
  isDesktop,
  type ComponentInfo,
  type ExploreFullIndexStatus,
  type LogEntry,
  type TaskJob,
} from '../lib/desktop'
import { Button, Field } from '../components/ui'
import { toast } from '../lib/toast'

const statusLabel: Record<TaskJob['status'], string> = {
  queued: '排队中',
  running: '运行中',
  succeeded: '已完成',
  failed: '失败',
  canceled: '已取消',
}

const time = (value: string | null) => {
  if (!value) return '—'
  return new Date(value).toLocaleTimeString('zh-CN', { hour12: false })
}

const duration = (job: TaskJob) => {
  if (!job.startedAt) return '—'
  const end = job.endedAt ? new Date(job.endedAt).getTime() : Date.now()
  const seconds = Math.max(0, (end - new Date(job.startedAt).getTime()) / 1000)
  return seconds < 60 ? `${seconds.toFixed(1)}s` : `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`
}

const shortPath = (value: string) => value.split(/[\\/]/).filter(Boolean).pop() ?? value

export function Tasks() {
  const navigate = useNavigate()
  const [components, setComponents] = useState<ComponentInfo[]>([])
  const [jobs, setJobs] = useState<TaskJob[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [componentId, setComponentId] = useState('node-worker')
  const [target, setTarget] = useState('D:\\workspace\\leafpond\\tools\\nebula-toolbox\\src')
  const [error, setError] = useState('')
  const [indexStatus, setIndexStatus] = useState<ExploreFullIndexStatus>({
    builtAt: 0,
    count: 0,
    building: false,
  })
  const logRef = useRef<HTMLDivElement>(null)

  const heavyComponents = useMemo(() => components.filter((item) => item.kind !== 'inline'), [components])
  const selected = jobs.find((job) => job.id === selectedId) ?? null
  const runningCount = jobs.filter((job) => job.status === 'running').length + (indexStatus.building ? 1 : 0)
  const queuedCount = jobs.filter((job) => job.status === 'queued').length
  const indexProgress = indexStatus.progress
  const indexPercent = indexStatus.building
    ? indexProgress?.drivePercent ?? indexProgress?.percent ?? 0
    : indexStatus.builtAt
      ? 100
      : 0

  useEffect(() => {
    if (!bridge) return
    void bridge.tasks.components().then(setComponents)
    void bridge.tasks.list().then((list) => {
      setJobs(list)
      if (list[0]) setSelectedId(list[0].id)
    })
    return bridge.tasks.onChanged((list) => setJobs(list))
  }, [])

  useEffect(() => {
    if (!bridge) return
    void bridge.explore.fullIndexStatus().then(setIndexStatus)
    const offProgress = bridge.explore.onFullIndexProgress((progress) =>
      setIndexStatus((prev) => ({ ...prev, building: true, progress })),
    )
    const offDone = bridge.explore.onFullIndexDone((result) =>
      setIndexStatus((prev) => ({
        ...prev,
        building: false,
        progress: null,
        builtAt: result.ok ? Date.now() : prev.builtAt,
        count: result.ok && typeof result.dirs === 'number' ? result.dirs : prev.count,
      })),
    )
    return () => {
      offProgress()
      offDone()
    }
  }, [])

  useEffect(() => {
    if (!bridge || !selectedId) return
    void bridge.tasks.logs(selectedId).then((result) => setLogs(result.lines))
    return bridge.tasks.onLog((payload) => {
      if (payload.jobId !== selectedId) return
      setLogs((prev) => [...prev.slice(-999), { t: Date.now(), stream: payload.stream, line: payload.line }])
    })
  }, [selectedId])

  useEffect(() => {
    const node = logRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [logs])

  const submit = async () => {
    if (!bridge) return
    setError('')
    const component = components.find((item) => item.id === componentId)
    const result = await bridge.tasks.submit({
      componentId,
      title: component?.kind === 'node' ? `批量哈希 · ${shortPath(target)}` : (component?.name ?? '新任务'),
      input: component?.kind === 'node' ? { path: target } : {},
    })
    if (!result.ok) {
      setError(result.error ?? '提交失败')
      return
    }
    if (result.job) setSelectedId(result.job.id)
    toast('任务已提交', 'accent')
  }

  return (
    <div className="tool-page">
      <header className="tool-head">
        <div className="tool-icon lg" style={{ ['--tint' as string]: 'var(--c-dev)' }}>
          <ListChecks size={24} strokeWidth={1.7} />
        </div>
        <div className="tool-head-text">
          <h1 className="tool-title">任务中心</h1>
          <p className="tool-desc">
            轻活由页面里的工具直接完成；重活提交给组件执行，这里负责排队、进度、日志和取消。
          </p>
          <div className="tool-card-meta" style={{ marginTop: 10 }}>
            <span className="tag tint" style={{ ['--tint' as string]: 'var(--c-dev)' }}>调度</span>
            <span className="tag">{runningCount} 运行中</span>
            <span className="tag">{queuedCount} 排队</span>
          </div>
        </div>
      </header>

      {!isDesktop && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="empty-hint" style={{ textAlign: 'left' }}>
            任务编排只在桌面端可用：浏览器里没有主进程，无法启动外部组件。运行
            <code className="mono"> LiyuchiToolbox.exe </code>或在桌面端开发模式（
            <code className="mono">pnpm electron:dev</code>）下使用。
          </div>
        </div>
      )}

      <div className="panel task-system">
        <div className="task-system-head">
          <FolderTree size={15} style={{ color: 'var(--accent)' }} />
          <span className="task-system-title">全量索引</span>
          <span
            className={`status-chip ${indexStatus.building ? 'running' : indexStatus.builtAt ? 'succeeded' : 'idle'}`}
          >
            {indexStatus.building ? '建立中' : indexStatus.builtAt ? '已建立' : '未建立'}
          </span>
          <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
            {indexStatus.building ? (
              <Button size="sm" variant="ghost" onClick={() => bridge?.explore.cancelFullIndex()}>
                <Ban size={13} /> 停止
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => navigate('/t/explorer')}>
                打开资源管理器
              </Button>
            )}
          </div>
        </div>

        <div className="progress" style={{ marginTop: 8 }}>
          <div className="progress-fill" style={{ width: `${Math.min(100, indexPercent)}%` }} />
        </div>
        <div className="task-item-meta" style={{ marginTop: 4 }}>
          {indexStatus.building && indexProgress ? (
            <>
              <span>{indexProgress.dirs.toLocaleString()} 目录</span>
              <span>{indexProgress.files.toLocaleString()} 文件</span>
              {indexProgress.rootTotal ? (
                <span>
                  第 {Math.min(indexProgress.rootIndex + 1, indexProgress.rootTotal)}/{indexProgress.rootTotal} 个盘 · 本盘{' '}
                  {(indexProgress.drivePercent ?? indexProgress.percent).toFixed(1)}%
                </span>
              ) : null}
            </>
          ) : indexStatus.builtAt ? (
            <>
              <span>{indexStatus.count.toLocaleString()} 个目录</span>
              <span>建立于 {new Date(indexStatus.builtAt).toLocaleString('zh-CN', { hour12: false })}</span>
            </>
          ) : (
            <span>尚未建立全量索引，去资源管理器首页建立</span>
          )}
        </div>
        {indexStatus.building && indexProgress?.current && (
          <div className="task-system-path mono" title={indexProgress.current}>
            {indexProgress.current}
          </div>
        )}
        {indexStatus.error && <div className="error-text" style={{ marginTop: 6 }}>{indexStatus.error}</div>}
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="row wrap" style={{ gap: 12 }}>
          <Field label="执行组件" style={{ width: 240 }}>
            <select
              className="select"
              value={componentId}
              disabled={!isDesktop}
              onChange={(event) => setComponentId(event.target.value)}
            >
              {heavyComponents.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="目标路径（Node Worker 用）" className="grow">
            <input
              className="input mono"
              value={target}
              disabled={!isDesktop}
              onChange={(event) => setTarget(event.target.value)}
              placeholder="D:\某个目录"
            />
          </Field>

          <div style={{ alignSelf: 'flex-end' }}>
            <Button variant="primary" onClick={submit} disabled={!isDesktop}>
              <Play size={14} />
              提交任务
            </Button>
          </div>
        </div>
        {error && <div className="error-text" style={{ marginTop: 10 }}>{error}</div>}
      </div>

      <div className="task-layout">
        <div className="task-list">
          <div className="task-list-head">
            <span>任务记录</span>
            <button
              type="button"
              className="copy-btn"
              disabled={!isDesktop}
              onClick={() => bridge?.tasks.clear()}
              title="清理已结束的任务"
            >
              <Trash2 size={11} /> 清理
            </button>
          </div>

          {jobs.length === 0 && <div className="empty-hint">还没有任务，提交一个试试。</div>}

          {jobs.map((job) => (
            <button
              key={job.id}
              type="button"
              className={`task-item ${job.id === selectedId ? 'active' : ''}`}
              onClick={() => setSelectedId(job.id)}
            >
              <div className="task-item-top">
                <span className={`status-dot ${job.status}`} />
                <span className="task-item-title">{job.title}</span>
                <span className={`status-chip ${job.status}`}>{statusLabel[job.status]}</span>
              </div>
              <div className="task-item-meta">
                <span>{job.componentId}</span>
                <span>{time(job.createdAt)}</span>
                <span>{duration(job)}</span>
              </div>
              <div className="progress" style={{ height: 4 }}>
                <div
                  className={`progress-fill ${job.status === 'failed' ? 'bad' : ''}`}
                  style={{ width: `${job.status === 'succeeded' ? 100 : job.progress.percent}%` }}
                />
              </div>
            </button>
          ))}
        </div>

        <div className="task-detail panel">
          {!selected ? (
            <div className="empty-hint">选择左侧任务查看详情与日志</div>
          ) : (
            <>
              <div className="task-detail-head">
                <div>
                  <div className="task-detail-title">{selected.title}</div>
                  <div className="task-item-meta">
                    <span>{selected.componentId}</span>
                    <span>{statusLabel[selected.status]}</span>
                    <span>{duration(selected)}</span>
                  </div>
                </div>
                <div className="row" style={{ marginLeft: 'auto' }}>
                  {selected.status === 'running' && (
                    <Button size="sm" variant="danger" onClick={() => bridge?.tasks.cancel(selected.id)}>
                      <Ban size={13} /> 取消
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setSelectedId(selected.id)}>
                    <RotateCcw size={13} /> 刷新
                  </Button>
                </div>
              </div>

              <div className="progress-wrap" style={{ marginTop: 12 }}>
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

              {selected.error && <div className="error-text" style={{ marginTop: 10 }}>{selected.error}</div>}

              {selected.result ? (
                <>
                  <div className="log-head">
                    <CheckCircle2 size={12} /> 结果
                  </div>
                  <pre className="output" style={{ maxHeight: 180 }}>
                    {JSON.stringify(selected.result, null, 2)}
                  </pre>
                </>
              ) : null}

              <div className="log-head">
                <Terminal size={12} /> 运行日志
              </div>
              <div className="log-view" ref={logRef}>
                {logs.length === 0 && <div className="dim">暂无日志</div>}
                {logs.map((entry, index) => (
                  <div className={`log-line ${entry.stream}`} key={index}>
                    <span className="log-time">{new Date(entry.t).toLocaleTimeString('zh-CN', { hour12: false })}</span>
                    {entry.line}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
