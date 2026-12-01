import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  AppWindow,
  ArrowDownWideNarrow,
  ExternalLink,
  File as FileIcon,
  Folder,
  FolderOpen,
  Loader2,
  Pin,
  RotateCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import {
  bridge,
  type FileIndexStatus,
  type FileNote,
  type FilePreview,
  type FileSearchItem,
  type FileSearchResult,
} from '../../lib/desktop'
import { toast } from '../../lib/toast'
import { usePersistentState } from '../../lib/persist'

const CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'folder', label: '文件夹' },
  { id: 'image', label: '图片' },
  { id: 'doc', label: '文档' },
  { id: 'sheet', label: '表格' },
  { id: 'slide', label: '演示' },
  { id: 'pdf', label: 'PDF' },
  { id: 'video', label: '视频' },
  { id: 'audio', label: '音频' },
  { id: 'archive', label: '压缩文件' },
  { id: 'code', label: '代码' },
]

const EXT_COLOR: Record<string, string> = {
  folder: '#a78bfa',
  image: '#34d399',
  doc: '#60a5fa',
  sheet: '#22c55e',
  slide: '#f97316',
  pdf: '#ef4444',
  video: '#a78bfa',
  audio: '#fbbf24',
  archive: '#f472b6',
  code: '#2dd4bf',
}

function categoryOfExt(ext: string): string {
  const map: Record<string, string[]> = {
    image: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico', 'heic'],
    doc: ['doc', 'docx', 'txt', 'md', 'rtf', 'odt', 'wps', 'log'],
    sheet: ['xls', 'xlsx', 'csv', 'et', 'ods'],
    slide: ['ppt', 'pptx', 'dps', 'odp'],
    pdf: ['pdf'],
    video: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v'],
    audio: ['mp3', 'flac', 'wav', 'aac', 'ogg', 'm4a', 'wma'],
    archive: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'],
    code: ['js', 'ts', 'tsx', 'jsx', 'json', 'java', 'py', 'c', 'cpp', 'h', 'cs', 'go', 'rs', 'html', 'css', 'scss', 'vue', 'sql', 'sh', 'ps1', 'bat', 'cmd'],
  }
  for (const [key, list] of Object.entries(map)) if (list.includes(ext)) return key
  return 'other'
}

function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${bytes} B`
}

function formatDate(ms: number) {
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

export function FileSearchTool() {
  const location = useLocation()
  const initialQuery = new URLSearchParams(location.search).get('q') || ''
  const [query, setQuery] = useState(initialQuery)
  const [searching, setSearching] = useState(false)
  const [category, setCategory] = usePersistentState('file-search:category', 'all')
  const [result, setResult] = useState<FileSearchResult>({ items: [], source: 'index', total: 0 })
  const [selected, setSelected] = useState(0)
  const [preview, setPreview] = useState<FilePreview | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [sort, setSort] = usePersistentState<'mtime' | 'name' | 'size'>('file-search:sort', 'mtime')
  const [desc, setDesc] = usePersistentState('file-search:desc', true)
  const [previewOn, setPreviewOn] = usePersistentState('file-search:preview', true)
  const [status, setStatus] = useState<{ esFound: boolean; index: FileIndexStatus | null } | null>(null)
  const [building, setBuilding] = useState(false)
  const [error, setError] = useState('')
  const [notes, setNotes] = useState<FileNote[]>([])
  const prevBuilding = useRef(false)
  const seq = useRef(0)

  const refreshStatus = useCallback(() => {
    void bridge?.filesearch.status().then((value) => {
      setStatus(value)
      setBuilding(Boolean(value.index?.building))
    })
  }, [])

  useEffect(() => {
    refreshStatus()
  }, [refreshStatus])

  useEffect(() => {
    if (!building) return
    const timer = setInterval(refreshStatus, 700)
    return () => clearInterval(timer)
  }, [building, refreshStatus])

  useEffect(() => {
    if (prevBuilding.current && !building && status?.index) {
      const index = status.index
      if (index.cancelled) toast('索引已取消（已完成的分盘会保留）')
      else toast(`索引完成：${index.indexedFiles.toLocaleString()} 个文件`, 'accent')
    }
    prevBuilding.current = building
  }, [building, status])

  useEffect(() => {
    const q = new URLSearchParams(location.search).get('q')
    if (q) setQuery(q)
  }, [location.search])

  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setResult({ items: [], source: 'index', total: 0 })
      setPreview(null)
      setSearching(false)
      return
    }
    const id = ++seq.current
    setSearching(true)
    const timer = setTimeout(async () => {
      const data = await bridge?.filesearch.search({ query: q, category, limit: 120 })
      if (seq.current !== id || !data) return
      setResult(data)
      setSelected(0)
      setSearching(false)
      if (data.error) setError(data.error)
      else setError('')
    }, 220)
    return () => clearTimeout(timer)
  }, [query, category])

  const items = useMemo(() => {
    const list = [...result.items]
    list.sort((a, b) => {
      let value = 0
      if (sort === 'name') value = a.name.localeCompare(b.name, 'zh-CN')
      else if (sort === 'size') value = a.size - b.size
      else value = a.mtime - b.mtime
      return desc ? -value : value
    })
    return list
  }, [result.items, sort, desc])

  useEffect(() => {
    if (!previewOn) return
    const item = items[selected]
    if (!item || !bridge) {
      setPreview(null)
      return
    }
    let alive = true
    setPreviewLoading(true)
    void bridge.filesearch
      .preview(item.path)
      .then((data) => {
        if (alive) setPreview(data)
      })
      .catch(() => {
        if (alive) setPreview(null)
      })
      .finally(() => alive && setPreviewLoading(false))
    return () => {
      alive = false
    }
  }, [items, selected, previewOn])

  const openItem = (item?: FileSearchItem) => {
    if (!item) return
    void bridge?.filesearch.open(item.path)
  }

  const startBuild = async () => {
    const data = await bridge?.filesearch.build()
    if (data?.ok) {
      setBuilding(true)
      refreshStatus()
    } else if (data?.error) {
      setError(data.error)
    }
  }

  const cancelIndex = async () => {
    await bridge?.filesearch.cancel()
    refreshStatus()
  }

  useEffect(() => {
    void bridge?.filenotes.list().then(setNotes)
  }, [])

  const noteMatches = useMemo(() => {
    const q = query.trim().toLowerCase()
    const matched = q
      ? notes.filter((note) =>
          `${note.title} ${note.path} ${note.note} ${note.group}`.toLowerCase().includes(q),
        )
      : notes
    return matched.slice(0, 6)
  }, [notes, query])

  const index = status?.index || null
  const percent = index && index.totalDrives ? Math.round((index.completedDrives / index.totalDrives) * 100) : 0
  const driveSummary = index?.drives
    .filter((drive) => drive.files)
    .map((drive) => `${drive.letter} ${drive.files.toLocaleString()}`)
    .join(' · ')
  const sourceLabel = result.source === 'everything' ? 'Everything（后台索引）' : '内置全盘索引'
  const indexLabel = index
    ? index.building
      ? `索引中 ${index.currentDrive || ''} · ${index.currentFiles.toLocaleString()} 个文件 · ${formatDuration(index.elapsedMs)}`
      : driveSummary
        ? `内置索引：${driveSummary}`
        : '内置索引未建立'
    : ''

  return (
    <div className="fs">
      <div className="fs-top">
        <Search size={17} className="fs-search-icon" />
        <input
          className="fs-input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="全盘搜索：输入文件名或路径关键词"
          autoFocus
        />
        <span className={`fs-source ${result.source === 'everything' ? 'ok' : ''}`}>{sourceLabel}</span>
        <button
          type="button"
          className="fs-open-window"
          onClick={() => bridge?.filesearch.openWindow()}
          title="在独立窗口打开全盘搜索"
        >
          <AppWindow size={13} /> 独立窗口
        </button>
      </div>

      {building && index && (
        <div className="fs-progress">
          <div className="fs-progress-track">
            <div className={`fs-progress-fill ${percent === 0 ? 'indeterminate' : ''}`} style={{ width: `${Math.max(percent, 0)}%` }} />
          </div>
          <div className="fs-progress-line">
            <Loader2 size={13} className="spin" />
            <span>
              正在索引 <b>{index.currentDrive || '…'}:</b>
            </span>
            <span>
              · {index.currentPhase === 'dirs' ? '文件夹' : '文件'} · 已扫描 {index.currentFiles.toLocaleString()} 文件 /{' '}
              {(index.currentDirs || 0).toLocaleString()} 文件夹
            </span>
            <span>· 已用 {formatDuration(index.elapsedMs)}</span>
            <span>
              · 第 {Math.min(index.completedDrives + 1, index.totalDrives)}/{index.totalDrives} 个盘
            </span>
            <button type="button" className="fs-cancel" onClick={cancelIndex}>
              取消
            </button>
          </div>
          <div className="fs-progress-drives">
            {index.drives.map((drive) => (
              <span key={drive.letter} className={`fs-drive ${drive.files || drive.dirs ? 'ok' : ''}`}>
                {drive.letter}:{' '}
                {drive.files || drive.dirs
                  ? `${drive.files.toLocaleString()} 文件${drive.dirs ? ` · ${drive.dirs.toLocaleString()} 目录` : ''}`
                  : index.building && index.currentDrive === drive.letter
                    ? `${index.currentFiles.toLocaleString()}…`
                    : '未索引'}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="fs-body">
        <aside className="fs-cats">
          {CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`fs-cat ${category === item.id ? 'active' : ''}`}
              onClick={() => setCategory(item.id)}
            >
              {item.label}
            </button>
          ))}
        </aside>

        <section className="fs-list">
          {noteMatches.length > 0 && (
            <div className="fs-notes">
              <div className="fs-notes-title">
                <Pin size={12} /> 文件便签
                <span className="dim">{query.trim() ? '匹配的固定文件' : '固定的常用文件'}</span>
              </div>
              {noteMatches.map((note) => (
                <button
                  type="button"
                  className="fs-note"
                  key={note.id}
                  title={note.path}
                  onClick={() => void bridge?.filesearch.open(note.path)}
                >
                  <span className="fs-note-name">{note.title}</span>
                  <span className="fs-note-path mono">{note.path}</span>
                  {!note.exists && <span className="fs-note-missing">已失效</span>}
                </button>
              ))}
            </div>
          )}

          {error && <div className="fs-error">{error}</div>}
          {!error && items.length === 0 && (
            <div className="fs-empty">
              {searching
                ? '搜索中…'
                : query.trim().length === 0
                  ? '输入关键词开始全盘搜索'
                  : building
                    ? '索引建立中，已完成的盘可以先搜'
                    : category === 'folder' &&
                    !status?.esFound &&
                    index?.drives.some((drive) => drive.files > 0 && (drive.format || 1) < 2)
                  ? '当前索引是旧格式（不含文件夹），点「建立索引」重建后即可搜文件夹'
                  : !status?.esFound && !status?.index?.indexedFiles
                    ? '没有可用索引：点底部「建立索引」，或配置 Everything 的 es.exe'
                    : '没有匹配文件'}
            </div>
          )}
          {items.map((item, index) => {
            const cat = categoryOfExt(item.ext)
            return (
              <button
                type="button"
                key={`${item.path}-${index}`}
                className={`fs-row ${selected === index ? 'active' : ''}`}
                onClick={() => setSelected(index)}
                onDoubleClick={() => openItem(item)}
                title={item.path}
              >
                {item.isDir ? (
                  <span className="fs-ext folder">
                    <Folder size={18} />
                  </span>
                ) : (
                  <span className="fs-ext" style={{ background: EXT_COLOR[cat] || '#64748b' }}>
                    {item.ext ? item.ext.slice(0, 4).toUpperCase() : 'FILE'}
                  </span>
                )}
                <span className="fs-row-main">
                  <span className="fs-row-name">{item.name}</span>
                  <span className="fs-row-dir">{item.dir}</span>
                </span>
                <span className="fs-row-meta">{item.isDir ? '文件夹' : formatSize(item.size)}</span>
                <span className="fs-row-date">{formatDate(item.mtime)}</span>
              </button>
            )
          })}
        </section>

        {previewOn && (
          <aside className="fs-preview">
            {previewLoading && (
              <div className="fs-preview-empty">
                <Loader2 size={20} className="spin" /> 加载中…
              </div>
            )}
            {!previewLoading && !preview && <div className="fs-preview-empty">选中文件预览</div>}
            {!previewLoading && preview && (
              <>
                <div className="fs-preview-art">
                  {preview.kind === 'image' && preview.dataUrl ? (
                    <img src={preview.dataUrl} alt={preview.name} />
                  ) : preview.kind === 'text' ? (
                    <pre>{preview.text || ''}</pre>
                  ) : preview.kind === 'folder' ? (
                    <span className="fs-folder-art">
                      <Folder size={44} />
                    </span>
                  ) : (
                    <span className="fs-ext lg" style={{ background: EXT_COLOR[categoryOfExt(preview.ext)] || '#64748b' }}>
                      {preview.ext ? preview.ext.slice(0, 4).toUpperCase() : 'FILE'}
                    </span>
                  )}
                </div>
                <div className="fs-preview-name">{preview.name}</div>
                <dl className="fs-meta">
                  <dt>大小</dt>
                  <dd>{preview.kind === 'folder' ? '—' : formatSize(preview.size)}</dd>
                  <dt>修改时间</dt>
                  <dd>{formatDate(preview.mtime)}</dd>
                  <dt>所在路径</dt>
                  <dd className="mono">{preview.path}</dd>
                </dl>
                <div className="fs-preview-actions">
                  <Button size="sm" variant="primary" onClick={() => openItem(items[selected])}>
                    <ExternalLink size={12} /> 打开
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => bridge?.filesearch.reveal(preview.path)}>
                    <FolderOpen size={12} /> 所在文件夹
                  </Button>
                </div>
              </>
            )}
          </aside>
        )}
      </div>

      <footer className="fs-bottom">
        <button type="button" className="fs-bottom-btn" onClick={building ? cancelIndex : startBuild}>
          {building ? <Loader2 size={13} className="spin" /> : <RotateCw size={13} />}
          {building ? `索引中 · ${index?.currentFiles.toLocaleString() ?? 0}` : '建立索引'}
        </button>
        <span className="fs-bottom-status">{indexLabel || '数据源：Everything 需在后台运行'}</span>
        <div className="fs-spacer" />
        <label className="fs-control">
          <ArrowDownWideNarrow size={13} />
          <select value={sort} onChange={(event) => setSort(event.target.value as 'mtime' | 'name' | 'size')}>
            <option value="mtime">按修改时间</option>
            <option value="name">按名称</option>
            <option value="size">按大小</option>
          </select>
          <button type="button" className="fs-order" onClick={() => setDesc((value) => !value)}>
            {desc ? '降序' : '升序'}
          </button>
        </label>
        <label className="fs-control">
          <SlidersHorizontal size={13} />
          <input type="checkbox" checked={previewOn} onChange={(event) => setPreviewOn(event.target.checked)} />
          开启文件预览
        </label>
        <span className="fs-count">{searching ? '搜索中…' : `共 ${result.total.toLocaleString()} 条结果`}</span>
      </footer>
    </div>
  )
}

const tool: ToolModule = {
  id: 'file-search',
  name: '全盘搜索',
  description: '按盘符搜索文件名，支持分类过滤、预览、打开与定位；优先用 Everything，未配置时用内置索引。',
  category: 'util',
  icon: FileIcon,
  tags: ['文件', '搜索', 'Everything'],
  keywords: ['文件', '全盘', '搜索', 'everything', '硬盘', '索引'],
  fullBleed: true,
  component: FileSearchTool,
}

export default tool
