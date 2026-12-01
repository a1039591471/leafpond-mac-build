import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { AppWindow, Search, Sparkles, SquareStack, StickyNote, TerminalSquare } from 'lucide-react'
import { TOOLS } from '../tools/registry'
import { loadTheme } from '../lib/storage'

interface QuickResult {
  shortcuts: { name: string; path: string; icon?: string; group?: string }[]
  fileNotes?: { id: string; title: string; path: string; note?: string; isDir?: boolean; exists?: boolean }[]
}

interface Row {
  key: string
  kind: 'tool' | 'action' | 'shortcut' | 'fileNote'
  name: string
  desc?: string
  path?: string
  id?: string
  action?: string
  icon?: string
}

declare global {
  interface Window {
    quickApi?: {
      search(query: string): Promise<QuickResult>
      open(item: Record<string, unknown>): Promise<{ ok: boolean; error?: string }>
      hide(): Promise<{ ok: boolean }>
      getConfig(): Promise<{ hotkey?: string }>
      onShown(callback: () => void): () => void
    }
  }
}

const ACTIONS: Row[] = [
  { key: 'action:main', kind: 'action', name: '打开工具箱主窗口', desc: '显示并聚焦主界面', action: 'main' },
  { key: 'action:app', kind: 'action', name: '打开鲤鱼池 App', desc: '独立 App 窗口', action: 'app' },
  { key: 'action:site-note', kind: 'action', name: '打开网站便签', desc: '独立便签窗口', action: 'site-note' },
  { key: 'action:files', kind: 'action', name: '全盘搜索', desc: '文件搜索插件', action: 'navigate', path: '/t/file-search' },
  { key: 'action:tasks', kind: 'action', name: '任务中心', desc: '查看任务编排与日志', action: 'navigate', path: '/tasks' },
  { key: 'action:components', kind: 'action', name: '组件与设置', desc: '组件、数据目录、启动项', action: 'navigate', path: '/components' },
  { key: 'action:data', kind: 'action', name: '打开数据目录', desc: '设置、日志、登录状态', action: 'data-dir' },
]

function iconFor(row: Row) {
  if (row.kind === 'tool') return Sparkles
  if (row.kind === 'fileNote') return StickyNote
  if (row.kind === 'shortcut') return SquareStack
  if (row.action === 'app') return AppWindow
  if (row.action === 'site-note') return StickyNote
  return TerminalSquare
}

export function QuickSearch() {
  const [query, setQuery] = useState('')
  const [shortcuts, setShortcuts] = useState<QuickResult['shortcuts']>([])
  const [fileNotes, setFileNotes] = useState<NonNullable<QuickResult['fileNotes']>>([])
  const [selected, setSelected] = useState(0)
  const [hotkey, setHotkey] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const seq = useRef(0)

  useEffect(() => {
    document.body.classList.add('quick-mode')
    document.documentElement.dataset.theme = loadTheme()
    const focusInput = () => {
      requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true })
        inputRef.current?.select()
      })
    }
    focusInput()
    const timer = window.setTimeout(focusInput, 120)
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === 'nebula:theme') {
        document.documentElement.dataset.theme = loadTheme()
      }
    }
    const onWindowFocus = () => focusInput()
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', onWindowFocus)
    void window.quickApi?.getConfig().then((config) => setHotkey(config.hotkey || ''))
    const off = window.quickApi?.onShown(() => {
      document.documentElement.dataset.theme = loadTheme()
      setQuery('')
      setShortcuts([])
      setFileNotes([])
      setSelected(0)
      window.setTimeout(focusInput, 50)
    })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', onWindowFocus)
      document.body.classList.remove('quick-mode')
      off?.()
    }
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (!trimmed) {
      setShortcuts([])
      setFileNotes([])
      return
    }
    const id = ++seq.current
    const timer = setTimeout(async () => {
      try {
        const result = await window.quickApi?.search(trimmed)
        if (seq.current === id && result) {
          setShortcuts(result.shortcuts || [])
          setFileNotes(result.fileNotes || [])
        }
      } catch {
        /* ignore */
      }
    }, 120)
    return () => clearTimeout(timer)
  }, [query])

  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase()
    const toolRows: Row[] = TOOLS.filter((tool) => {
      if (!q) return true
      return [tool.name, tool.description, ...(tool.tags || []), ...(tool.keywords || [])]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
      .slice(0, 8)
      .map((tool) => ({ key: `tool:${tool.id}`, kind: 'tool', name: tool.name, desc: tool.description, id: tool.id }))

    const fileNoteRows: Row[] = fileNotes.map((item) => ({
      key: `fileNote:${item.id}`,
      kind: 'fileNote',
      name: item.title,
      desc: item.path,
      path: item.path,
    }))

    const actionRows = ACTIONS.filter(
      (action) => !q || action.name.toLowerCase().includes(q) || (action.desc || '').toLowerCase().includes(q),
    )
    const fileSearchRow: Row[] = q
      ? [
          {
            key: 'action:file-search-q',
            kind: 'action',
            name: `在全盘搜索中查找 “${query.trim()}”`,
            desc: '文件搜索插件（Alt+Space 不搜文件）',
            action: 'navigate',
            path: `/t/file-search?q=${encodeURIComponent(query.trim())}`,
          },
        ]
      : []
    const shortcutRows: Row[] = shortcuts.map((item) => ({
      key: `shortcut:${item.path}`,
      kind: 'shortcut',
      name: item.name,
      desc: item.path,
      path: item.path,
      icon: item.icon,
    }))
    return [...toolRows, ...fileNoteRows, ...fileSearchRow, ...actionRows, ...shortcutRows]
  }, [query, shortcuts, fileNotes])

  useEffect(() => {
    setSelected(0)
  }, [query, shortcuts, fileNotes])

  const open = useCallback(async (row: Row) => {
    const api = window.quickApi
    if (!api) return
    if (row.kind === 'tool') {
      await api.open({ kind: 'tool', id: row.id, name: row.name })
      return
    }
    if (row.kind === 'action') {
      await api.open(row.action === 'navigate' ? { kind: 'navigate', path: row.path } : { kind: row.action })
      return
    }
    if (row.kind === 'fileNote') {
      await api.open({ kind: 'file', path: row.path })
      return
    }
    await api.open({ kind: 'shortcut', path: row.path })
  }, [])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      void window.quickApi?.hide()
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelected((value) => Math.min(rows.length - 1, value + 1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelected((value) => Math.max(0, value - 1))
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const row = rows[selected]
      if (row) void open(row)
    }
  }

  let index = -1
  const groups: { title: string; rows: Row[] }[] = []
  for (const [title, kind] of [
    ['工具', 'tool'],
    ['文件便签', 'fileNote'],
    ['设置 / 功能', 'action'],
    ['快捷方式', 'shortcut'],
  ] as const) {
    const items = rows.filter((row) => row.kind === kind)
    if (items.length) groups.push({ title, rows: items })
  }

  return (
    <div className="quick">
      <div className="quick-head">
        <Search size={18} className="quick-search-icon" />
        <input
          ref={inputRef}
          className="quick-input"
          value={query}
          placeholder="搜索工具、设置、快捷方式…"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          autoFocus
        />
        <kbd className="quick-kbd">Esc</kbd>
      </div>

      <div className="quick-results">
        {rows.length === 0 && (
          <div className="quick-empty">{query ? '没有匹配结果' : '输入关键词搜索工具、设置或快捷方式'}</div>
        )}
        {groups.map((group) => (
          <div className="quick-group" key={group.title}>
            <div className="quick-group-title">{group.title}</div>
            <div className="quick-group-rows">
              {group.rows.map((row) => {
                index += 1
                const current = index
                const Icon = iconFor(row)
                return (
                  <button
                    type="button"
                    key={row.key}
                    className={`quick-row ${selected === current ? 'active' : ''}`}
                    onMouseEnter={() => setSelected(current)}
                    onClick={() => void open(row)}
                  >
                    {row.icon ? (
                      <img className="quick-row-icon-img" src={row.icon} alt="" />
                    ) : (
                      <Icon size={18} className="quick-row-icon" />
                    )}
                    <span className="quick-row-text">
                      <span className="quick-row-name">{row.name}</span>
                      {row.desc && <span className="quick-row-desc">{row.desc}</span>}
                    </span>
                    <span className="quick-row-kind">
                      {row.kind === 'shortcut' ? '快捷方式' : row.kind === 'tool' ? '工具' : '设置'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="quick-foot">
        <span>↑↓ 选择 · Enter 打开 · Esc 关闭</span>
        <span>{hotkey ? `${hotkey} 唤起` : 'Alt + Space 唤起'} · 文件搜索见「全盘搜索」</span>
      </div>
    </div>
  )
}
