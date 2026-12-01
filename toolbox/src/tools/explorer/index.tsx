import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AppWindow,
  ArrowUp,
  File as FileIcon,
  Folder,
  FolderCog,
  FolderOpen,
  FolderTree,
  HardDrive,
  Loader2,
  Pin,
  RefreshCw,
  RotateCw,
  X,
} from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import { toast } from '../../lib/toast'
import { usePersistentState } from '../../lib/persist'
import {
  bridge,
  type ExploreAnalysis,
  type ExploreChild,
  type ExploreDrive,
  type ExploreEntry,
  type ExploreFullIndexProgress,
  type ExploreFullIndexStatus,
  type ExploreIndexStatus,
  type ExploreQuick,
  type OpenWithApp,
} from '../../lib/desktop'

function formatSize(bytes: number) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[index]}`
}

function formatDate(ms: number) {
  if (!ms) return '—'
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

function parentOf(target: string) {
  const normalized = target.replace(/[\\/]+$/, '')
  const index = normalized.lastIndexOf('\\')
  if (index <= 2) return normalized.slice(0, 3)
  return normalized.slice(0, index)
}

function crumbs(target: string) {
  const parts = target.split('\\').filter(Boolean)
  const list: { name: string; path: string }[] = []
  let acc = ''
  parts.forEach((part, index) => {
    acc = index === 0 ? `${part}\\` : `${acc.replace(/\\$/, '')}\\${part}`
    list.push({ name: part, path: acc })
  })
  return list
}

interface AnalysisState extends ExploreAnalysis {
  running: boolean
}

const EMPTY: AnalysisState = {
  ok: true,
  running: false,
  indexed: true,
  bytes: 0,
  files: 0,
  dirs: 0,
  scanned: 0,
  children: [],
  totalEstimate: 0,
}

export function ExplorerTool() {
  const navigateTool = useNavigate()
  const [drives, setDrives] = useState<ExploreDrive[]>([])
  const [quick, setQuick] = useState<ExploreQuick[]>([])
  const [path, setPath] = useState('')
  const [entries, setEntries] = useState<ExploreEntry[]>([])
  const [selected, setSelected] = useState<ExploreEntry | null>(null)
  const [loading, setLoading] = useState(true)
  const [home, setHome] = useState(false)
  const [lastLocation, setLastLocation] = useState('')
  const [fsUpdatedAt, setFsUpdatedAt] = useState(0)
  const fsTimer = useRef<number | null>(null)
  const [indexStatus, setIndexStatus] = useState<ExploreIndexStatus>({ entries: 0, updatedAt: 0, building: false })
  const [fullStatus, setFullStatus] = useState<ExploreFullIndexStatus>({ builtAt: 0, count: 0, building: false })
  const [fullProgress, setFullProgress] = useState<ExploreFullIndexProgress | null>(null)
  const [includeNetwork, setIncludeNetwork] = usePersistentState('explorer:include-network', false)
  const [openWith, setOpenWith] = useState<{
    file: ExploreEntry
    loading: boolean
    items: OpenWithApp[]
    error: string
  } | null>(null)
  const [analysis, setAnalysis] = useState<AnalysisState>(EMPTY)
  const [error, setError] = useState('')
  const analysisRef = useRef(0)
  const pathRef = useRef('')

  const refreshList = useCallback(async (dir: string) => {
    const result = await bridge?.explore.list(dir)
    if (result && pathRef.current === dir) setEntries(result.entries)
  }, [])

  const startAnalysis = useCallback((dir: string, force = false) => {    if (!bridge) return
    const token = ++analysisRef.current
    setAnalysis({ ...EMPTY, running: true })
    void bridge.explore.analyze(dir, force).then((result) => {
      if (token !== analysisRef.current) return
      setAnalysis({
        running: false,
        ok: result.ok,
        canceled: result.canceled,
        path: result.path || dir,
        bytes: result.bytes || 0,
        files: result.files || 0,
        dirs: result.dirs || 0,
        scanned: result.scanned || 0,
        elapsed: result.elapsed,
        children: result.children || [],
        error: result.error,
        cached: result.cached,
        updatedAt: result.updatedAt,
        totalEstimate: result.totalEstimate,
        indexed: result.indexed !== false,
      })
    })
  }, [])

  const navigate = useCallback(
    async (target: string) => {
      if (!bridge) return
      setHome(false)
      setLoading(true)
      setError('')
      setSelected(null)
      analysisRef.current += 1
      void bridge.explore.cancel()
      const result = await bridge.explore.list(target)
      setLoading(false)
      if (result.error) {
        setError(result.error)
        return
      }
      setPath(result.path)
      pathRef.current = result.path
      setLastLocation(result.path)
      setEntries(result.entries)
      try {
        localStorage.setItem('explorer:last', result.path)
      } catch {
        /* ignore */
      }
      startAnalysis(result.path)
    },
    [startAnalysis],
  )

  useEffect(() => {
    if (!bridge) return
    void Promise.all([bridge.explore.drives(), bridge.explore.quick()]).then(([driveList, quickList]) => {
      setDrives(driveList)
      setQuick(quickList)
      let initial = ''
      try {
        initial = localStorage.getItem('explorer:last') || ''
      } catch {
        /* ignore */
      }
      if (initial) {
        setLastLocation(initial)
      }
      // 每次进入资源管理器都从「此电脑」首页开始；上次位置只作为入口卡片
      setHome(true)
      setLoading(false)
    })
    const off = bridge.explore.onProgress((progress) => {
      setAnalysis((prev) => {
        if (!prev.running) return prev
        return {
          ...prev,
          bytes: progress.bytes,
          files: progress.files,
          dirs: progress.dirs,
          scanned: progress.scanned,
          totalEstimate: progress.total || prev.totalEstimate,
        }
      })
    })
    const offCache = bridge.explore.onCacheUpdated((result) => {
      if (!result.path || result.path !== pathRef.current) return
      setAnalysis({
        running: false,
        ok: true,
        path: result.path,
        bytes: result.bytes || 0,
        files: result.files || 0,
        dirs: result.dirs || 0,
        scanned: result.scanned || 0,
        elapsed: result.elapsed,
        children: result.children || [],
        cached: true,
        updatedAt: result.updatedAt,
        totalEstimate: result.totalEstimate,
        indexed: true,
      })
    })
    const offIndex = bridge.explore.onIndexProgress((progress) => {
      setIndexStatus((prev) => ({ ...prev, building: true, progress }))
    })
    const offFull = bridge.explore.onFullIndexProgress((progress) => {
      setFullProgress(progress)
      setFullStatus((prev) => ({ ...prev, building: true, progress }))
    })
    const offFullDone = bridge.explore.onFullIndexDone((result) => {
      setFullProgress(null)
      setFullStatus((prev) => ({
        ...prev,
        building: false,
        progress: null,
        builtAt: result.ok ? Date.now() : prev.builtAt,
        count: result.ok && typeof result.dirs === 'number' ? result.dirs : prev.count,
      }))
      if (result.ok) toast(`全量索引完成：${(result.dirs || 0).toLocaleString()} 个目录`)
    })
    const offFs = bridge.explore.onFsChanged((event) => {
      if (!event.root || event.root.toLowerCase() !== pathRef.current.toLowerCase()) return
      setFsUpdatedAt(event.at)
      void refreshList(event.root)
      if (fsTimer.current) window.clearTimeout(fsTimer.current)
      fsTimer.current = window.setTimeout(() => {
        fsTimer.current = null
        if (pathRef.current) startAnalysis(pathRef.current, true)
      }, 900)
    })
    void bridge.explore.indexStatus().then(setIndexStatus)
    void bridge.explore.fullIndexStatus().then(setFullStatus)
    return () => {
      off?.()
      offCache?.()
      offIndex?.()
      offFull?.()
      offFullDone?.()
      offFs?.()
      if (fsTimer.current) window.clearTimeout(fsTimer.current)
    }
  }, [navigate, refreshList, startAnalysis])

  const sizeOf = (entry: ExploreEntry): number | null => {
    if (!entry.isDir) return entry.size
    const child = analysis.children?.find((item) => item.name === entry.name)
    if (child) return child.bytes
    return analysis.running ? null : 0
  }

  useEffect(() => {
    if (!bridge || home || !path) return
    const api = bridge
    void api.explore.watch(path)
    return () => {
      void api.explore.unwatch(path)
    }
  }, [path, home])

  const openEntry = (entry: ExploreEntry) => {
    if (entry.isDir) void navigate(entry.path)
    else void bridge?.explore.open(entry.path)
  }

  const showOpenWith = async (entry: ExploreEntry) => {
    if (!bridge) return
    setOpenWith({ file: entry, loading: true, items: [], error: '' })
    const items = await bridge.explore.openWithList(entry.path)
    setOpenWith((prev) =>
      prev && prev.file.path === entry.path
        ? { ...prev, loading: false, items, error: items.length ? '' : '没有找到可用的关联应用' }
        : prev,
    )
  }

  const launchWith = async (app: OpenWithApp) => {
    if (!openWith) return
    const result = await bridge?.explore.openWith(openWith.file.path, app.path)
    if (result && !result.ok) {
      setOpenWith((prev) => (prev ? { ...prev, error: result.error || '启动失败' } : prev))
      return
    }
    setOpenWith(null)
  }

  const pinSelected = async () => {
    if (!selected) return
    const result = await bridge?.filenotes.add([selected.path])
    toast(result?.added ? '已固定为文件便签' : '已经在文件便签里')
  }

  const forceAnalysis = () => {
    if (!path) return
    void bridge?.explore.cancel()
    startAnalysis(path, true)
  }

  const goHome = () => {
    void bridge?.explore.cancel()
    analysisRef.current += 1
    pathRef.current = ''
    setHome(true)
    setPath('')
    setEntries([])
    setSelected(null)
    setLoading(false)
    setAnalysis(EMPTY)
  }

  const goUp = () => {
    if (!path || parentOf(path) === path) goHome()
    else void navigate(parentOf(path))
  }

  const buildFull = async () => {
    if (!bridge) return
    if (fullStatus.building) {
      await bridge.explore.cancelFullIndex()
      return
    }
    setError('')
    const result = await bridge.explore.buildFullIndex(includeNetwork)
    setFullStatus(await bridge.explore.fullIndexStatus())
    setFullProgress(null)
    if (!result.ok && result.error) setError(result.error)
  }

  const selectedSize = selected ? sizeOf(selected) : null
  const topChildren: ExploreChild[] = (analysis.children || []).filter((item) => item.bytes > 0).slice(0, 8)
  const maxChild = topChildren.length ? topChildren[0].bytes : 0
  const driveInfo = drives.find((item) => path.toUpperCase().startsWith(item.letter))
  const drivePercent = driveInfo && driveInfo.total ? Math.round(((driveInfo.total - driveInfo.free) / driveInfo.total) * 100) : 0
  const scanPercent = analysis.totalEstimate
    ? Math.min(99, Math.round((analysis.bytes / analysis.totalEstimate) * 100))
    : 0
  const fullIndexProgress = fullProgress || fullStatus.progress || null

  return (
    <div className="explorer">
      <aside className="explorer-side">
        <div className="exp-side-title">磁盘</div>
        <div className="exp-drives">
          {drives.map((drive) => {
            const used = drive.total ? drive.total - drive.free : 0
            const percent = drive.total ? Math.round((used / drive.total) * 100) : 0
            return (
              <button
                type="button"
                key={drive.letter}
                className={`exp-drive ${path.toUpperCase().startsWith(drive.letter) ? 'active' : ''}`}
                onClick={() => void navigate(drive.path)}
              >
                <HardDrive size={13} />
                <span className="exp-drive-letter">{drive.letter}:</span>
                <span className="exp-drive-bar"><span style={{ width: `${percent}%` }} /></span>
                <span className="exp-drive-pct">{percent}%</span>
              </button>
            )
          })}
        </div>

        <div className="exp-side-title" style={{ marginTop: 14 }}>常用位置</div>
        <div className="exp-quick">
          {quick.map((item) => (
            <button type="button" key={item.path} onClick={() => void navigate(item.path)} title={item.path}>
              <FolderOpen size={13} /> {item.label}
            </button>
          ))}
        </div>
      </aside>

      <section className="explorer-main panel">
        <div className="exp-toolbar">
          <button type="button" className="vc-link" title="上一级" onClick={goUp}>
            <ArrowUp size={15} />
          </button>
          {!home && (
            <>
              <button type="button" className="vc-link" title="刷新列表" onClick={() => void navigate(path)}>
                <RefreshCw size={14} />
              </button>
              <button type="button" className="vc-link" title="重新统计当前文件夹" onClick={forceAnalysis}>
                <RotateCw size={14} />
              </button>
            </>
          )}
          <div className="exp-crumbs">
            <button type="button" onClick={goHome}>此电脑</button>
            {!home && crumbs(path).map((item) => (
              <button type="button" key={item.path} onClick={() => void navigate(item.path)}>
                {item.name}
              </button>
            ))}
          </div>
          {!home && (
            <span
              className="exp-live"
              title={
                fsUpdatedAt
                  ? `实时监控中，最近变化 ${new Date(fsUpdatedAt).toLocaleTimeString('zh-CN', { hour12: false })}`
                  : '实时监控当前文件夹，变化后自动刷新'
              }
            >
              <span className="exp-live-dot" /> 实时
            </span>
          )}
          <button
            type="button"
            className="exp-window-btn"
            title="在独立窗口打开"
            onClick={() => void bridge?.explore.openWindow()}
          >
            <AppWindow size={13} /> 独立窗口
          </button>
          {!home && (
            <button
              type="button"
              className="exp-window-btn"
              title="按规则整理此文件夹"
              onClick={() => navigateTool(`/t/file-organizer?path=${encodeURIComponent(path)}`)}
            >
              <FolderCog size={13} /> 整理
            </button>
          )}
          {analysis.running ? (
            <Button size="sm" variant="ghost" onClick={() => void bridge?.explore.cancel()}>
              <X size={12} /> 停止统计
            </Button>
          ) : (
            <span className="dim" style={{ fontSize: 11 }}>
              {analysis.elapsed ? `统计用时 ${(analysis.elapsed / 1000).toFixed(1)}s` : ''}
            </span>
          )}
        </div>

        <div className={`exp-indexbar ${fullStatus.building ? 'busy' : ''}`}>
          <div className="exp-indexbar-row">
            <FolderTree size={13} style={{ color: 'var(--accent)' }} />
            <span className="exp-indexbar-title">全量索引</span>
            <span className="exp-indexbar-info">
              {fullStatus.building
                ? fullIndexProgress
                  ? `${fullIndexProgress.percent.toFixed(1)}%`
                  : '准备中…'
                : fullStatus.builtAt
                  ? `${fullStatus.count.toLocaleString()} 个目录 · ${new Date(fullStatus.builtAt).toLocaleString('zh-CN', { hour12: false })}`
                  : '未建立 · 建立后任意目录直接读索引'}
            </span>
            <label className="org-check" style={{ marginLeft: 'auto' }}>
              <input
                type="checkbox"
                checked={includeNetwork}
                disabled={fullStatus.building}
                onChange={(event) => setIncludeNetwork(event.target.checked)}
              />
              含网络盘
            </label>
            <Button size="sm" variant="ghost" onClick={buildFull}>
              {fullStatus.building ? '停止' : fullStatus.builtAt ? '重建' : '建立'}
            </Button>
          </div>
          {fullStatus.building && fullIndexProgress && (
            <>
              <div className="exp-progress-bar" style={{ marginTop: 6 }}>
                <span
                  style={{
                    width: `${Math.min(100, fullIndexProgress.drivePercent ?? fullIndexProgress.percent)}%`,
                  }}
                />
              </div>
              <div className="exp-indexbar-meta">
                第 {Math.min(fullIndexProgress.rootIndex + 1, fullIndexProgress.rootTotal)}/{fullIndexProgress.rootTotal} 个盘 · 本盘{' '}
                {(fullIndexProgress.drivePercent ?? fullIndexProgress.percent).toFixed(1)}% ·{' '}
                {fullIndexProgress.dirs.toLocaleString()} 目录 · {fullIndexProgress.files.toLocaleString()} 文件
                {fullIndexProgress.current ? ` · ${fullIndexProgress.current}` : ''}
              </div>
            </>
          )}
          {!fullStatus.building && (
            <div className="exp-indexbar-meta">
              已浏览目录缓存 {indexStatus.entries.toLocaleString()} 个 · 全量索引优先
              {includeNetwork ? ' · 包含网络盘，扫描可能很慢' : ''}
            </div>
          )}
          {fullStatus.error && <div className="vc-error">{fullStatus.error}</div>}
        </div>

        {error && <div className="vc-error">{error}</div>}

        {home ? (
          <div className="exp-home">
            <div className="exp-home-section">设备和驱动器</div>
            <div className="exp-home-grid">
              {drives.map((drive) => {
                const used = drive.total ? drive.total - drive.free : 0
                const percent = drive.total ? Math.round((used / drive.total) * 100) : 0
                return (
                  <button type="button" className="exp-home-card" key={drive.letter} onClick={() => void navigate(drive.path)}>
                    <div className="exp-home-icon"><HardDrive size={22} /></div>
                    <div className="exp-home-name">{drive.letter}:</div>
                    <div className="exp-home-bar"><span style={{ width: `${percent}%` }} /></div>
                    <div className="exp-home-meta">{percent}% 已用 · {formatSize(drive.free)} 可用 / {formatSize(drive.total)}</div>
                  </button>
                )
              })}
            </div>

            <div className="exp-home-section" style={{ marginTop: 18 }}>常用位置</div>
            <div className="exp-home-grid">
              {quick.map((item) => (
                <button type="button" className="exp-home-card small" key={item.path} onClick={() => void navigate(item.path)}>
                  <Folder size={18} className="exp-folder" />
                  <span className="exp-home-name">{item.label}</span>
                  <small className="mono">{item.path}</small>
                </button>
              ))}
            </div>

            {lastLocation && (
              <button type="button" className="exp-last" onClick={() => void navigate(lastLocation)}>
                上次位置：<span className="mono">{lastLocation}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="exp-table">
            <div className="exp-row exp-head">
              <span>名称</span>
              <span className="exp-size">大小</span>
              <span className="exp-date">修改时间</span>
            </div>
            {loading && (
              <div className="empty-hint"><Loader2 size={14} className="spin" /> 读取目录…</div>
            )}
            {!loading &&
              entries.map((entry) => {
                const size = sizeOf(entry)
                return (
                  <button
                    type="button"
                    key={entry.path}
                    className={`exp-row ${selected?.path === entry.path ? 'active' : ''}`}
                    onClick={() => setSelected(entry)}
                    onDoubleClick={() => openEntry(entry)}
                    title={entry.path}
                  >
                    <span className="exp-name">
                      {entry.isDir ? <Folder size={15} className="exp-folder" /> : <FileIcon size={15} className="exp-file" />}
                      {entry.name}
                    </span>
                    <span className="exp-size">
                      {entry.isDir
                        ? size === null
                          ? <Loader2 size={12} className="spin" />
                          : formatSize(size)
                        : formatSize(entry.size)}
                    </span>
                    <span className="exp-date">{formatDate(entry.mtime)}</span>
                  </button>
                )
              })}
            {!loading && entries.length === 0 && <div className="empty-hint">空文件夹</div>}
          </div>
        )}
      </section>

      <aside className="explorer-props panel">
        <div className="exp-props-title">
          <FolderTree size={15} style={{ color: 'var(--accent)' }} />
          <span>{home ? '此电脑' : selected ? (selected.isDir ? '文件夹属性' : '文件属性') : '当前文件夹'}</span>
        </div>

        {home ? (
          <>
            <div className="exp-big">{drives.length} 个磁盘</div>
            <div className="exp-meta">
              总容量 {formatSize(drives.reduce((sum, item) => sum + item.total, 0))} · 可用{' '}
              {formatSize(drives.reduce((sum, item) => sum + item.free, 0))}
            </div>
            <div className="exp-children">
              <div className="exp-children-title">常用位置</div>
              {quick.map((item) => (
                <button type="button" className="exp-child" key={item.path} onClick={() => void navigate(item.path)}>
                  <span className="exp-child-name">{item.label}</span>
                  <span className="exp-child-size mono">{item.path}</span>
                </button>
              ))}
            </div>
          </>
        ) : !selected && !analysis.indexed && !analysis.running ? (
          <>
            <div className="exp-big">未索引</div>
            <div className="exp-meta">切换目录不会自动重建。点「统计此目录」生成一次结果，之后切换回来直接走缓存。</div>
            <div className="row" style={{ marginTop: 8 }}>
              <Button size="sm" variant="primary" onClick={forceAnalysis}>统计此目录</Button>
            </div>
          </>
        ) : selected ? (
          <>
            <div className="exp-big">{selectedSize === null ? '统计中…' : formatSize(selectedSize)}</div>
            <div className="exp-selected-name">{selected.name}</div>
            <div className="exp-meta mono">{selected.path}</div>
            <div className="exp-meta">修改时间：{formatDate(selected.mtime)}</div>
            <div className="exp-meta">类型：{selected.isDir ? '文件夹' : selected.ext ? `${selected.ext.toUpperCase()} 文件` : '文件'}</div>
            <div className="row" style={{ gap: 6, marginTop: 8 }}>
              <Button size="sm" variant="primary" onClick={() => openEntry(selected)}>
                {selected.isDir ? '进入文件夹' : '打开文件'}
              </Button>
              {!selected.isDir && (
                <Button size="sm" variant="ghost" onClick={() => void showOpenWith(selected)}>
                  打开方式
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => bridge?.explore.reveal(selected.path)}>
                定位
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void pinSelected()} title="固定为文件便签">
                <Pin size={12} /> 固定
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="exp-big">{formatSize(analysis.bytes)}</div>
            <div className="exp-selected-name">当前文件夹总大小</div>
            {analysis.running ? (
              <div className="exp-progress">
                <div className="exp-progress-bar">
                  <span
                    className={analysis.totalEstimate ? '' : 'indeterminate'}
                    style={{ width: `${scanPercent}%` }}
                  />
                </div>
                <div className="exp-progress-text">
                  {analysis.totalEstimate ? `${scanPercent}%` : '扫描中'} · {formatSize(analysis.bytes)}
                  {analysis.totalEstimate ? ` / ${formatSize(analysis.totalEstimate)}` : ''} ·{' '}
                  {analysis.scanned.toLocaleString()} 项
                </div>
              </div>
            ) : (
              <div className="exp-meta">
                {(analysis.files || 0).toLocaleString()} 个文件 · {(analysis.dirs || 0).toLocaleString()} 个文件夹
              </div>
            )}
            <div className="exp-meta mono">{path}</div>
            {driveInfo && (
              <div className="exp-meta">
                磁盘已用 {drivePercent}% · 可用 {formatSize(driveInfo.free)} / {formatSize(driveInfo.total)}
              </div>
            )}
            {analysis.updatedAt && (
              <div className="exp-meta">
                {analysis.cached ? '缓存' : '实时'} · 更新于{' '}
                {new Date(analysis.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}
              </div>
            )}
          </>
        )}

        {!home && topChildren.length > 0 && (
          <div className="exp-children">
            <div className="exp-children-title">占用分布</div>
            {topChildren.map((child) => (
              <button
                type="button"
                key={child.path}
                className="exp-child"
                onClick={() => void navigate(child.path)}
                title={child.path}
              >
                <span className="exp-child-name">{child.name}</span>
                <span className="exp-child-size">{formatSize(child.bytes)}</span>
                <span className="exp-child-bar">
                  <span style={{ width: `${maxChild ? Math.max(2, Math.round((child.bytes / maxChild) * 100)) : 0}%` }} />
                </span>
              </button>
            ))}
          </div>
        )}
      </aside>

      {openWith && (
        <div className="openwith-backdrop" onClick={() => setOpenWith(null)}>
          <div className="openwith-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="openwith-head">
              <span>选择打开方式</span>
              <button type="button" className="vc-link" onClick={() => setOpenWith(null)}>
                <X size={15} />
              </button>
            </div>
            <div className="openwith-file">{openWith.file.name}</div>

            {openWith.loading && (
              <div className="empty-hint">
                <Loader2 size={14} className="spin" /> 正在查找可用应用…
              </div>
            )}

            {!openWith.loading &&
              openWith.items.map((app) => (
                <button type="button" className="openwith-item" key={app.path} onClick={() => void launchWith(app)}>
                  <AppWindow size={16} className="exp-folder" />
                  <span className="openwith-item-main">
                    <span className="openwith-item-name">
                      {app.name}
                      {app.default && <span className="tag" style={{ marginLeft: 6 }}>默认</span>}
                    </span>
                    <span className="openwith-item-path mono">{app.path}</span>
                  </span>
                </button>
              ))}

            {openWith.error && <div className="vc-error">{openWith.error}</div>}

            <div className="openwith-actions">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void bridge?.explore.open(openWith.file.path)
                  setOpenWith(null)
                }}
              >
                系统默认
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  void bridge?.explore.openWithDialog(openWith.file.path)
                  setOpenWith(null)
                }}
              >
                更多应用…
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const tool: ToolModule = {
  id: 'explorer',
  name: '资源管理器',
  description: '浏览本机文件与文件夹，递归统计文件夹大小，用占用分布图直观看空间去哪了。',
  category: 'util',
  icon: FolderTree,
  tags: ['文件', '文件夹大小', '磁盘'],
  keywords: ['资源管理器', '文件', '文件夹', '大小', '目录', '磁盘', '空间'],
  component: ExplorerTool,
}

export default tool
