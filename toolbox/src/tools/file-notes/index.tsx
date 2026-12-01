import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ExternalLink,
  File as FileIcon,
  Folder,
  MapPin,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import { bridge, type FileNote } from '../../lib/desktop'
import { toast } from '../../lib/toast'
import { usePersistentState } from '../../lib/persist'

function formatSize(bytes: number) {
  if (!bytes) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[index]}`
}

function iconFor(note: FileNote) {
  return note.isDir ? Folder : FileIcon
}

export function FileNotesTool() {
  const [notes, setNotes] = useState<FileNote[]>([])
  const [query, setQuery] = usePersistentState('file-notes:query', '')
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<FileNote | null>(null)
  const [draft, setDraft] = useState({ title: '', note: '', group: '' })
  const [saving, setSaving] = useState(false)

  const refresh = useCallback(async () => {
    const list = (await bridge?.filenotes.list()) || []
    setNotes(list)
    setLoading(false)
  }, [])

  useEffect(() => {
    void refresh()
    const off = bridge?.filenotes.onChanged(() => void refresh())
    return () => off?.()
  }, [refresh])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return notes
    return notes.filter((note) =>
      `${note.title} ${note.path} ${note.note} ${note.group}`.toLowerCase().includes(q),
    )
  }, [notes, query])

  const addFiles = async () => {
    const paths = await bridge?.filenotes.pickFiles()
    if (!paths || !paths.length) return
    const result = await bridge?.filenotes.add(paths)
    if (result?.items) setNotes(result.items)
    toast(result?.added ? `已固定 ${result.added} 个文件` : '这些文件已经在便签里')
  }

  const addFolder = async () => {
    const dir = await bridge?.filenotes.pickFolder()
    if (!dir) return
    const result = await bridge?.filenotes.add([dir])
    if (result?.items) setNotes(result.items)
    toast(result?.added ? '已固定文件夹' : '这个文件夹已经在便签里')
  }

  const open = async (note: FileNote) => {
    if (!note.exists) {
      toast('文件已不存在，请重新添加', 'error')
      return
    }
    const result = await bridge?.filenotes.open(note.id)
    if (result && !result.ok) toast(result.error || '打开失败', 'error')
    else void refresh()
  }

  const reveal = async (note: FileNote) => {
    await bridge?.filenotes.reveal(note.id)
  }

  const edit = (note: FileNote) => {
    setEditing(note)
    setDraft({ title: note.title, note: note.note || '', group: note.group || '默认' })
  }

  const saveEdit = async () => {
    if (!editing) return
    setSaving(true)
    const result = await bridge?.filenotes.update(editing.id, draft)
    setSaving(false)
    if (!result?.ok) {
      toast(result?.error || '保存失败', 'error')
      return
    }
    if (result.items) setNotes(result.items)
    setEditing(null)
    toast('便签已保存')
  }

  const remove = async (note: FileNote) => {
    if (!window.confirm(`从便签里移除「${note.title}」？\n只删除便签，不会删除文件。`)) return
    const result = await bridge?.filenotes.remove(note.id)
    if (result?.items) setNotes(result.items)
  }

  return (
    <div className="org-tool">
      <div className="panel notes-toolbar">
        <div className="notes-search">
          <Search size={14} className="dim" />
          <input
            className="notes-search-input"
            value={query}
            placeholder="搜索标题、路径或备注…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <span className="dim" style={{ fontSize: 11 }}>
          共 {notes.length} 个便签
        </span>
        <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
          <Button size="sm" variant="ghost" onClick={() => void refresh()}>
            <RefreshCw size={13} />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void addFolder()}>
            <Folder size={13} /> 固定文件夹
          </Button>
          <Button size="sm" variant="primary" onClick={() => void addFiles()}>
            <Plus size={13} /> 固定文件
          </Button>
        </div>
      </div>

      {loading && <div className="empty-hint">读取便签…</div>}

      {!loading && notes.length === 0 && (
        <div className="panel notes-empty">
          <Pin size={26} style={{ color: 'var(--accent)' }} />
          <div style={{ fontSize: 13, fontWeight: 560 }}>还没有文件便签</div>
          <div className="dim" style={{ fontSize: 11.5, lineHeight: 1.8 }}>
            把常用的文件或文件夹固定在这里，点一下就能打开。
            <br />
            也可以在资源管理器里选中文件，点「固定」。
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Button variant="primary" onClick={() => void addFiles()}>
              <Plus size={14} /> 固定文件
            </Button>
            <Button variant="ghost" onClick={() => void addFolder()}>
              <Folder size={14} /> 固定文件夹
            </Button>
          </div>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="notes-grid">
          {filtered.map((note) => {
            const Icon = iconFor(note)
            return (
              <div className={`note-card ${note.exists ? '' : 'missing'}`} key={note.id}>
                <div className="note-head">
                  <span className="note-icon">
                    <Icon size={18} />
                  </span>
                  <div className="note-title-wrap">
                    <div className="note-title" title={note.title}>{note.title}</div>
                    <div className="note-group">{note.group || '默认'}</div>
                  </div>
                  {!note.exists && <span className="note-badge">已失效</span>}
                </div>

                <button type="button" className="note-path mono" title={note.path} onClick={() => void reveal(note)}>
                  <MapPin size={11} /> {note.path}
                </button>

                {note.note && <div className="note-memo">{note.note}</div>}

                <div className="note-meta">
                  {note.exists ? (
                    <span>{note.isDir ? '文件夹' : formatSize(note.size)}</span>
                  ) : (
                    <span className="note-missing-text">文件已被移动或删除</span>
                  )}
                  {note.lastOpenedAt ? (
                    <span>最近打开 {new Date(note.lastOpenedAt).toLocaleDateString('zh-CN')}</span>
                  ) : null}
                </div>

                <div className="note-actions">
                  <Button size="sm" variant="primary" onClick={() => void open(note)} disabled={!note.exists}>
                    <ExternalLink size={12} /> 打开
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void reveal(note)}>
                    定位
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void edit(note)} title="编辑标题和备注">
                    <Pencil size={12} />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void remove(note)} title="移除便签">
                    <Trash2 size={12} />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {!loading && notes.length > 0 && filtered.length === 0 && (
        <div className="empty-hint">没有匹配的便签</div>
      )}

      {editing && createPortal(
        <div className="note-edit-backdrop" onClick={() => !saving && setEditing(null)}>
          <div className="note-edit-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="note-edit-head">
              <div className="note-edit-title">
                <Pin size={14} /> 编辑便签
              </div>
              <button type="button" className="vc-link" onClick={() => setEditing(null)} disabled={saving}>
                <X size={15} />
              </button>
            </div>
            <div className="note-edit-sub">修改便签的显示信息，不会改动文件本身</div>
            <div className="note-edit-path mono" title={editing.path}>{editing.path}</div>

            <label className="note-edit-field">
              <span>标题</span>
              <input
                className="input"
                value={draft.title}
                autoFocus
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              />
            </label>
            <label className="note-edit-field">
              <span>分组</span>
              <input
                className="input"
                value={draft.group}
                placeholder="默认"
                onChange={(event) => setDraft({ ...draft, group: event.target.value })}
              />
            </label>
            <label className="note-edit-field">
              <span>备注</span>
              <textarea
                className="input note-edit-textarea"
                value={draft.note}
                rows={3}
                placeholder="可留空"
                onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              />
            </label>

            <div className="note-edit-actions">
              <Button size="sm" variant="ghost" onClick={() => setEditing(null)} disabled={saving}>
                取消
              </Button>
              <Button size="sm" variant="primary" onClick={() => void saveEdit()} disabled={saving}>
                {saving ? '保存中…' : '保存'}
              </Button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

const tool: ToolModule = {
  id: 'file-notes',
  name: '文件便签',
  description: '把常用文件或文件夹固定成便签，一键打开；支持搜索、备注、失效检测，并接入 Alt+Space 快捷搜索。',
  category: 'util',
  icon: Pin,
  tags: ['文件', '便签', '快捷'],
  keywords: ['文件', '便签', '固定', '快捷打开', '收藏', '常用文件'],
  component: FileNotesTool,
}

export default tool
