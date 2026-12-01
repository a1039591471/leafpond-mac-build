import { useEffect, useRef, useState } from 'react'
import { ExternalLink, LayoutGrid, StickyNote } from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import { bridge, isDesktop } from '../../lib/desktop'
import { IS_EXT, extOpenWindow, extAssetUrl } from '../../lib/ext'
import { toast } from '../../lib/toast'

function SiteNoteTool() {
  const [opened, setOpened] = useState(false)
  const [error, setError] = useState('')
  const launched = useRef(false)

  const open = async () => {
    // ★ 2026-11-29：桌面版加载 site-note://app（本地打包）；扩展里这份静态页就在扩展包内
    if (IS_EXT) {
      const ok = await extOpenWindow(extAssetUrl('site-note/index.html'), 1200, 820)
      if (!ok) { setError('打开失败'); toast('打开失败', 'error'); return }
      setOpened(true)
      return
    }
    if (!bridge) return
    const result = await bridge.openNoteWindow()
    if (!result.ok) {
      setError(result.error ?? '打开失败')
      toast(result.error ?? '打开失败', 'error')
      return
    }
    setOpened(true)
  }

  useEffect(() => {
    if ((!isDesktop && !IS_EXT) || launched.current) return
    launched.current = true
    void open()
  }, [])

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="row" style={{ gap: 12 }}>
          <span className="account-avatar" style={{ width: 40, height: 40 }}>
            <LayoutGrid size={18} />
          </span>
          <div className="grow">
            <div style={{ fontSize: 15, fontWeight: 600 }}>网站便签 · 独立窗口</div>
            <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
              导航站运行在单独窗口里；同一份文件也可以单独部署成网站。
            </div>
          </div>
          <Button variant="primary" onClick={open} disabled={!isDesktop && !IS_EXT}>
            <StickyNote size={14} /> {opened ? '聚焦窗口' : '打开便签窗口'}
          </Button>
        </div>

        {error && <div className="error-text">{error}</div>}

        <div className="list-clean">
          <div className="list-row">
            <StickyNote size={14} style={{ color: 'var(--c-util)' }} />
            <span className="grow" style={{ fontSize: 12.5 }}>
              运行方式
            </span>
            <span className="dim" style={{ fontSize: 11.5 }}>
              独立 BrowserWindow（1200 × 820，可缩放）
            </span>
          </div>
          <div className="list-row">
            <ExternalLink size={14} style={{ color: 'var(--c-util)' }} />
            <span className="grow" style={{ fontSize: 12.5 }}>
              单独部署
            </span>
            <span className="dim mono" style={{ fontSize: 11 }}>
              dist/site-note/ → 任意静态服务器
            </span>
          </div>
          <div className="list-row">
            <LayoutGrid size={14} style={{ color: 'var(--c-util)' }} />
            <span className="grow" style={{ fontSize: 12.5 }}>
              数据
            </span>
            <span className="dim" style={{ fontSize: 11.5 }}>
              链接存浏览器 localStorage，可导出 / 导入 JSON
            </span>
          </div>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <Button
            size="sm"
            variant="ghost"
            disabled={!isDesktop}
            onClick={async () => {
              const result = await bridge?.site.openNote()
              if (result && !result.ok) toast(result.error ?? '打开失败', 'error')
            }}
          >
            <ExternalLink size={13} /> 用系统浏览器打开
          </Button>
        </div>

        <div className="dim" style={{ fontSize: 11.5, lineHeight: 1.7 }}>
          窗口加载 <code className="mono">site-note://app/index.html</code>，内容就是{' '}
          <code className="mono">public/site-note/index.html</code>；构建后整个{' '}
          <code className="mono">dist/site-note/</code> 目录可以直接上传到 nginx / GitHub Pages /
          对象存储，作为独立网站使用。
        </div>
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'site-note',
  name: '网站便签',
  description: '把常去的网站钉在一张便签上：独立窗口运行，也可单独部署成导航站。',
  category: 'util',
  icon: StickyNote,
  tags: ['导航', '书签', '独立站点'],
  keywords: ['网站', '便签', '导航', '书签', 'bookmark', '链接'],
  component: SiteNoteTool,
}

export default tool
