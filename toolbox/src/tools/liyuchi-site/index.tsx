import { useEffect, useRef, useState } from 'react'
import { AppWindow, ExternalLink, Globe, LogIn } from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import { bridge, isDesktop } from '../../lib/desktop'
import { IS_EXT, extOpenWindow, extWebUrl } from '../../lib/ext'
import { toast } from '../../lib/toast'

function LiyuchiAppTool() {
  const [opened, setOpened] = useState(false)
  const [error, setError] = useState('')
  const launched = useRef(false)

  const open = async () => {
    // ★ 2026-11-29：扩展里没有 Electron 主进程 —— 改成开「部署好的 web 版」独立窗口。
    //   桌面版加载的是本地 app-web（liyuchi:// 协议），扩展加载不到本地文件。
    if (IS_EXT) {
      const ok = await extOpenWindow(await extWebUrl(), 460, 900)
      if (!ok) { setError('打开失败'); toast('打开失败', 'error'); return }
      setOpened(true)
      return
    }
    if (!bridge) return
    const result = await bridge.openAppWindow()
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
            <Globe size={18} />
          </span>
          <div className="grow">
            <div style={{ fontSize: 15, fontWeight: 600 }}>鲤鱼池 App · 独立窗口</div>
            <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
              {IS_EXT
                ? '扩展里打开的是「部署好的 web 版」：独立小窗口，账号与浏览器里站点共用同一份登录。'
                : '加载的是 app 源码构建产物（app-web），不是网页内嵌；每个 App 只占一个独立窗口。'}
            </div>
          </div>
          <Button variant="primary" onClick={open} disabled={!isDesktop && !IS_EXT}>
            <AppWindow size={14} /> {opened ? '聚焦窗口' : '打开 App 窗口'}
          </Button>
        </div>

        {error && <div className="error-text">{error}</div>}

        <div className="list-clean">
          <div className="list-row">
            <AppWindow size={14} style={{ color: 'var(--c-util)' }} />
            <span className="grow" style={{ fontSize: 12.5 }}>
              运行方式
            </span>
            <span className="dim" style={{ fontSize: 11.5 }}>
              独立 BrowserWindow（460 × 900，可缩放）
            </span>
          </div>
          <div className="list-row">
            <LogIn size={14} style={{ color: 'var(--c-util)' }} />
            <span className="grow" style={{ fontSize: 12.5 }}>
              登录
            </span>
            <span className="dim" style={{ fontSize: 11.5 }}>
              App 自己的登录页，按需登录，会话持久保存
            </span>
          </div>
          <div className="list-row">
            <ExternalLink size={14} style={{ color: 'var(--c-util)' }} />
            <span className="grow" style={{ fontSize: 12.5 }}>
              源码构建
            </span>
            <span className="dim mono" style={{ fontSize: 11 }}>
              clients/liyuchi-app/unpackage/dist/build/web
            </span>
          </div>
        </div>

        <div className="dim" style={{ fontSize: 11.5, lineHeight: 1.7 }}>
          构建产物会在打包时复制到 <code className="mono">resources/app/app-web</code>，通过自定义协议{' '}
          <code className="mono">liyuchi://app/index.html</code> 加载，所以不依赖站点是否在线；
          接口仍按 App 自己的「局域网优先、公网兜底」选择线路。
        </div>
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'liyuchi-site',
  name: '鲤鱼池 App',
  description: '把 app 源码构建产物嵌进工具箱，单独开一个 App 窗口；登录按需，账号与会话复用。',
  category: 'util',
  icon: Globe,
  tags: ['App', '独立窗口', '账号'],
  keywords: ['鲤鱼池', 'app', '独立窗口', '登录', '笔记'],
  component: LiyuchiAppTool,
}

export default tool
