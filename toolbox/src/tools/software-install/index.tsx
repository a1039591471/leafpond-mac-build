import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import { bridge, type SoftwareCustom, type SoftwareItem, type SoftwareProgress } from '../../lib/desktop'
import { toast } from '../../lib/toast'
import { usePersistentState } from '../../lib/persist'

function formatSize(bytes: number) {
  if (!bytes) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[index]}`
}

export function SoftwareInstallTool() {
  const [items, setItems] = useState<SoftwareItem[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState<Record<string, SoftwareProgress>>({})
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const [customs, setCustoms] = usePersistentState<SoftwareCustom[]>('software-install:custom', [])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<SoftwareCustom | null>(null)

  const refresh = async () => {
    setLoading(true)
    const list = (await bridge?.software.list()) || []
    setItems(list)
    setLoading(false)
  }

  useEffect(() => {
    void (async () => {
      const result = await bridge?.software.customLoad()
      if (result?.ok) {
        if (result.items.length) {
          setCustoms(result.items)
        } else if (customs.length) {
          await bridge?.software.customSave(customs)
        }
      }
      await refresh()
    })()
    const off = bridge?.software.onProgress((item) => {
      setProgress((prev) => ({ ...prev, [item.id]: item }))
      if (item.done) {
        setBusy((prev) => ({ ...prev, [item.id]: false }))
        setItems((prev) => prev.map((entry) => (entry.id === item.id ? { ...entry, downloaded: true } : entry)))
      }
    })
    return () => off?.()
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter((item) =>
      [item.name, item.publisher, item.category, ...(item.aliases || [])].join(' ').toLowerCase().includes(q),
    )
  }, [items, query])

  const download = async (item: SoftwareItem) => {
    setError('')
    setBusy((prev) => ({ ...prev, [item.id]: true }))
    const result = await bridge!.software.download(item.id)
    if (!result.ok) {
      setBusy((prev) => ({ ...prev, [item.id]: false }))
      if (result.error) setError(result.error)
      return
    }
    toast(`${item.name} 下载完成`, 'accent')
  }

  const cancel = async (item: SoftwareItem) => {
    await bridge?.software.cancel(item.id)
    setBusy((prev) => ({ ...prev, [item.id]: false }))
  }

  const install = async (item: SoftwareItem) => {
    const result = await bridge!.software.install(item.id)
    if (!result.ok) {
      setError(result.error || '启动安装程序失败')
      return
    }
    toast(`已启动 ${item.name} 安装程序`, 'accent')
  }

  const openNew = () => {
    const item: SoftwareCustom = {
      id: `custom-${Date.now()}`,
      name: '',
      aliases: [],
      category: '自定义',
      publisher: '',
      page: '',
      url: '',
      fileName: '',
      note: '',
      match: '',
    }
    setEditingId(null)
    setDraft(item)
  }

  const openEdit = (item: SoftwareItem) => {
    setEditingId(item.id)
    setDraft({
      id: item.id,
      name: item.name,
      aliases: item.aliases || [],
      category: item.category,
      publisher: item.publisher,
      page: item.page,
      url: item.url || '',
      fileName: item.fileName || '',
      note: item.note || '',
      match: '',
    })
  }

  const saveCustom = async () => {
    if (!draft) return
    if (!draft.name.trim()) {
      setError('软件名称不能为空')
      return
    }
    if (!draft.page.trim() && !draft.url.trim()) {
      setError('至少填官网地址或下载直链')
      return
    }
    const item: SoftwareCustom = {
      ...draft,
      name: draft.name.trim(),
      aliases: draft.aliases.map((alias) => alias.trim()).filter(Boolean),
      category: draft.category.trim() || '自定义',
      publisher: draft.publisher.trim() || '自定义',
      page: draft.page.trim(),
      url: draft.url.trim(),
      fileName: draft.fileName.trim() || `${draft.id}.exe`,
      note: draft.note.trim(),
      match: draft.match.trim(),
    }
    const list = customs.some((entry) => entry.id === item.id)
      ? customs.map((entry) => (entry.id === item.id ? item : entry))
      : [...customs, item]
    setCustoms(list)
    const result = await bridge?.software.customSave(list)
    if (result?.items) setCustoms(result.items)
    if (result && !result.ok) {
      setError(result.needsLogin ? '已保存到本地，登录后同步到账号' : result.error || '账号同步失败，已本地保存')
    } else {
      setError('')
    }
    setEditingId(null)
    setDraft(null)
    await refresh()
    toast('软件目录已保存', 'accent')
  }

  const removeCustom = async (item: SoftwareItem) => {
    if (!window.confirm(`删除自定义软件「${item.name}」？`)) return
    const list = customs.filter((entry) => entry.id !== item.id)
    setCustoms(list)
    const result = await bridge?.software.customSave(list)
    if (result?.items) setCustoms(result.items)
    await refresh()
    toast('已删除', 'accent')
  }

  return (
    <div className="sw-tool">
      <div className="panel sw-toolbar">
        <div className="notes-search">
          <Search size={14} className="dim" />
          <input
            className="notes-search-input"
            value={query}
            placeholder="搜索软件名，例如 酷狗 / 微信 / Chrome"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <span className="dim" style={{ fontSize: 11 }}>{filtered.length} 个软件</span>
        <Button size="sm" variant="ghost" onClick={openNew}>
          <Plus size={13} /> 新增软件
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void refresh()} style={{ marginLeft: 'auto' }}>
          <RefreshCw size={13} /> 刷新状态
        </Button>
      </div>

      {error && <div className="vc-error">{error}</div>}
      {loading && <div className="empty-hint"><Loader2 size={14} className="spin" /> 读取软件目录…</div>}

      <div className="sw-grid">
        {filtered.map((item) => {
          const p = progress[item.id]
          const downloading = busy[item.id] && p && !p.done
          return (
            <div className="sw-card" key={item.id}>
              <div className="sw-head">
                <span className="sw-icon"><Package size={18} /></span>
                <div className="sw-title-wrap">
                  <div className="sw-name">{item.name}</div>
                  <div className="sw-publisher">{item.publisher} · {item.category}</div>
                </div>
                {item.installed && (
                  <span className="sw-badge installed">
                    <CheckCircle2 size={11} /> 已安装
                  </span>
                )}
                {item.custom && <span className="sw-badge custom">自定义</span>}
              </div>

              <div className="sw-note">{item.note || '官方来源'}</div>
              {item.installed && item.installedVersion && (
                <div className="sw-meta">已安装版本 {item.installedVersion}</div>
              )}

              {p && (p.percent > 0 || downloading) && (
                <div className="sw-progress">
                  <div className="exp-progress-bar">
                    <span
                      className={p.total ? '' : 'indeterminate'}
                      style={{ width: `${p.total ? Math.min(100, p.percent) : 0}%` }}
                    />
                  </div>
                  <div className="sw-progress-text">
                    {p.total
                      ? `${p.percent.toFixed(1)}% · ${formatSize(p.received)} / ${formatSize(p.total)}`
                      : `下载中 · ${formatSize(p.received)}`}
                  </div>
                </div>
              )}

              <div className="sw-actions">
                {item.url ? (
                  downloading ? (
                    <Button size="sm" variant="ghost" onClick={() => void cancel(item)}>取消</Button>
                  ) : (
                    <Button size="sm" variant="primary" onClick={() => void download(item)}>
                      <Download size={13} /> {item.downloaded ? '重新下载' : '下载'}
                    </Button>
                  )
                ) : (
                  <Button size="sm" variant="primary" onClick={() => void bridge?.software.openPage(item.id)}>
                    <ExternalLink size={13} /> 官网下载
                  </Button>
                )}

                {item.downloaded && item.url && (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => void install(item)}>安装</Button>
                    <Button size="sm" variant="ghost" onClick={() => void bridge?.software.openFolder(item.id)}>
                      <FolderOpen size={12} />
                    </Button>
                  </>
                )}
                {item.custom && (
                  <span className="sw-custom-actions">
                    <button type="button" className="link-btn" onClick={() => openEdit(item)}>
                      <Pencil size={11} /> 编辑
                    </button>
                    <button type="button" className="link-btn danger" onClick={() => void removeCustom(item)}>
                      <Trash2 size={11} /> 删除
                    </button>
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {!loading && filtered.length === 0 && <div className="empty-hint">没有匹配的软件</div>}

      <div className="panel sw-hint">
        内置目录只使用厂商官方直链或官网下载页；直连安装包未做哈希校验，下载后建议核对数字签名。
        国内软件官网常有反爬，客户端会打开官网下载页而不是硬编码直链。
      </div>

      {draft && createPortal(
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDraft(null)
          }}
        >
          <div className="modal sw-modal">
            <div className="modal-head">
              <div>
                <div className="modal-title">{editingId ? '编辑软件' : '新增软件'}</div>
                <div className="modal-sub">直链填了就能客户端内下载；只填官网地址则打开官网下载页</div>
              </div>
              <button type="button" className="icon-btn" onClick={() => setDraft(null)}>
                <X size={15} />
              </button>
            </div>
            <div className="modal-body sw-form">
              <div className="sw-form-row">
                <label className="sw-field">
                  <span>名称 *</span>
                  <input className="input" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="例如 酷狗音乐" />
                </label>
                <label className="sw-field">
                  <span>分类</span>
                  <input className="input" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} placeholder="影音 / 工具" />
                </label>
              </div>
              <div className="sw-form-row">
                <label className="sw-field">
                  <span>发布者</span>
                  <input className="input" value={draft.publisher} onChange={(event) => setDraft({ ...draft, publisher: event.target.value })} placeholder="厂商名" />
                </label>
                <label className="sw-field">
                  <span>别名（逗号分隔）</span>
                  <input
                    className="input"
                    value={draft.aliases.join(', ')}
                    onChange={(event) => setDraft({ ...draft, aliases: event.target.value.split(/[,，]/) })}
                    placeholder="kugou, 酷狗"
                  />
                </label>
              </div>
              <label className="sw-field">
                <span>官网地址</span>
                <input className="input mono" value={draft.page} onChange={(event) => setDraft({ ...draft, page: event.target.value })} placeholder="https://..." />
              </label>
              <label className="sw-field">
                <span>下载直链（可空）</span>
                <input className="input mono" value={draft.url} onChange={(event) => setDraft({ ...draft, url: event.target.value })} placeholder="https://.../setup.exe" />
              </label>
              <div className="sw-form-row">
                <label className="sw-field">
                  <span>保存文件名</span>
                  <input className="input mono" value={draft.fileName} onChange={(event) => setDraft({ ...draft, fileName: event.target.value })} placeholder="setup.exe" />
                </label>
                <label className="sw-field">
                  <span>已安装匹配正则</span>
                  <input className="input mono" value={draft.match} onChange={(event) => setDraft({ ...draft, match: event.target.value })} placeholder="可选，例如 ^酷狗" />
                </label>
              </div>
              <label className="sw-field">
                <span>备注</span>
                <input className="input" value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} placeholder="官方来源说明" />
              </label>
            </div>
            <div className="modal-foot">
              <Button variant="ghost" onClick={() => setDraft(null)}>取消</Button>
              <Button variant="primary" onClick={() => void saveCustom()}>保存</Button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

const tool: ToolModule = {
  id: 'software-install',
  name: '软件安装',
  description: '内置常用软件目录，搜索后从官方直链下载或打开官网下载页，下载完成可直接启动安装。',
  category: 'util',
  icon: Package,
  tags: ['软件', '安装', '下载'],
  keywords: ['软件', '安装', '下载', '酷狗', '微信', 'chrome', '工具'],
  component: SoftwareInstallTool,
}

export default tool
