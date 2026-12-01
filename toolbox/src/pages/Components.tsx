import { useEffect, useState } from 'react'
import { Boxes, Cpu, FolderOpen, Globe, Keyboard, PlugZap, Settings2, TerminalSquare } from 'lucide-react'
import { bridge, isDesktop, type AppInfo, type AppSettings, type ComponentInfo, type ProbeResult } from '../lib/desktop'
import { Button } from '../components/ui'

const kindLabel: Record<ComponentInfo['kind'], string> = {
  inline: '前端内置',
  node: 'Node Worker',
  cli: '命令行',
  http: 'HTTP 服务',
  script: '脚本',
}

const kindIcon: Record<ComponentInfo['kind'], typeof Cpu> = {
  inline: Cpu,
  node: TerminalSquare,
  cli: TerminalSquare,
  http: Globe,
  script: TerminalSquare,
}

export function Components() {
  const [components, setComponents] = useState<ComponentInfo[]>([])
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [probes, setProbes] = useState<Record<string, { loading: boolean; result?: ProbeResult }>>({})
  const [hotkey, setHotkey] = useState('')
  const [hotkeyMsg, setHotkeyMsg] = useState('')

  useEffect(() => {
    if (!bridge) return
    void bridge.tasks.components().then(setComponents)
    void bridge.info().then(setInfo)
    void bridge.settings.get().then(setSettings)
    void bridge.quick.getHotkey().then((result) => setHotkey(result.accelerator))
    return bridge.settings.onChanged(setSettings)
  }, [])

  const applyHotkey = async () => {
    if (!bridge) return
    const result = await bridge.quick.setHotkey(hotkey)
    if (result.ok) {
      setHotkey(result.accelerator)
      setHotkeyMsg(`已生效：${result.accelerator}`)
    } else {
      setHotkeyMsg(result.error || '注册失败，已保留原热键')
    }
  }

  const probe = async (id: string) => {
    if (!bridge) return
    setProbes((prev) => ({ ...prev, [id]: { loading: true } }))
    const result = await bridge.tasks.probe(id)
    setProbes((prev) => ({ ...prev, [id]: { loading: false, result } }))
  }

  return (
    <div className="tool-page">
      <header className="tool-head">
        <div className="tool-icon lg" style={{ ['--tint' as string]: 'var(--c-util)' }}>
          <Boxes size={24} strokeWidth={1.7} />
        </div>
        <div className="tool-head-text">
          <h1 className="tool-title">组件</h1>
          <p className="tool-desc">
            工具箱自己只做轻活；重活按能力交给这些组件执行。可以在应用目录放 <code className="mono">components.json</code>{' '}
            追加命令行组件。
          </p>
          <div className="tool-card-meta" style={{ marginTop: 10 }}>
            <span className="tag tint" style={{ ['--tint' as string]: 'var(--c-util)' }}>编排</span>
            <span className="tag">{components.length} 个组件</span>
          </div>
        </div>
      </header>

      {!isDesktop && (
        <div className="empty-hint" style={{ marginBottom: 16 }}>
          组件列表来自桌面端主进程；浏览器模式下为空。请用 <code className="mono">LiyuchiToolbox.exe</code> 打开。
        </div>
      )}

      <div className="component-grid">
        {components.map((component) => {
          const Icon = kindIcon[component.kind]
          const state = probes[component.id]
          return (
            <div className="component-card" key={component.id}>
              <div className="component-head">
                <div className="tool-icon" style={{ ['--tint' as string]: component.heavy ? 'var(--c-dev)' : 'var(--c-text)' }}>
                  <Icon size={17} strokeWidth={1.8} />
                </div>
                <div className="grow">
                  <div className="component-name">{component.name}</div>
                  <div className="component-kind">
                    {kindLabel[component.kind]} · {component.heavy ? '重活' : '轻活'}
                  </div>
                </div>
                <span className={`status-chip ${component.heavy ? 'running' : 'succeeded'}`}>
                  {component.heavy ? '调度' : '本地'}
                </span>
              </div>

              <div className="tool-card-desc" style={{ minHeight: 36 }}>{component.description}</div>

              <div className="tool-card-meta">
                {component.capabilities.slice(0, 4).map((cap) => (
                  <span className="tag" key={cap}>{cap}</span>
                ))}
                {component.jobs > 0 && <span className="tag">{component.jobs} 次任务</span>}
              </div>

              <div className="component-foot">
                <Button size="sm" variant="ghost" onClick={() => probe(component.id)} disabled={!isDesktop || state?.loading}>
                  <PlugZap size={12} />
                  {state?.loading ? '探活中…' : '探活'}
                </Button>
                {state?.result && (
                  <span className={state.result.ok ? 'ok-text' : 'error-text'} style={{ fontSize: 11 }}>
                    {state.result.ok ? state.result.detail ?? '在线' : state.result.error}
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="panel" style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="row">
          <FolderOpen size={15} style={{ color: 'var(--c-util)', flex: 'none' }} />
          <span style={{ fontSize: 13, fontWeight: 560 }}>数据目录</span>
          <span
            className="mono dim"
            style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {info?.dataDir ?? (isDesktop ? '读取中…' : '桌面端才有')}
          </span>
          <Button
            size="sm"
            variant="ghost"
            style={{ marginLeft: 'auto' }}
            disabled={!isDesktop}
            onClick={() => bridge?.openDataDir()}
          >
            打开目录
          </Button>
        </div>
        <div className="dim" style={{ fontSize: 11.5 }}>
          收藏、主题、脚本列表（localStorage）、更新缓存和日志都写在安装目录的 <code className="mono">data\</code>{' '}
          下，整个目录拷走就带着这些数据。
        </div>
      </div>

      <div className="panel" style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row">
          <Settings2 size={15} style={{ color: 'var(--c-util)', flex: 'none' }} />
          <span style={{ fontSize: 13, fontWeight: 560 }}>启动与通知栏</span>
        </div>

        <label className="setting-row">
          <span>开机自启</span>
          <span className="dim">登录系统后自动启动，并最小化到通知栏</span>
          <input
            type="checkbox"
            className="switch"
            checked={Boolean(settings?.openAtLogin)}
            disabled={!isDesktop}
            onChange={(event) =>
              void bridge?.settings.set({ openAtLogin: event.target.checked }).then(setSettings)
            }
          />
        </label>

        <label className="setting-row">
          <span>最小化到通知栏</span>
          <span className="dim">点最小化时隐藏窗口，托盘图标或双击可恢复</span>
          <input
            type="checkbox"
            className="switch"
            checked={Boolean(settings?.minimizeToTray)}
            disabled={!isDesktop}
            onChange={(event) =>
              void bridge?.settings.set({ minimizeToTray: event.target.checked }).then(setSettings)
            }
          />
        </label>

        <div className="dim" style={{ fontSize: 11.5 }}>
          设置存在数据目录 <code className="mono">app-config.json</code>；托盘右键菜单也能切换这两个开关。
        </div>
      </div>

      <div className="panel" style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row">
          <Keyboard size={15} style={{ color: 'var(--c-util)', flex: 'none' }} />
          <span style={{ fontSize: 13, fontWeight: 560 }}>快捷搜索热键</span>
        </div>

        <div className="row" style={{ gap: 8 }}>
          <input
            className="input"
            style={{ width: 220 }}
            value={hotkey}
            placeholder="Alt+Space"
            onChange={(event) => {
              setHotkey(event.target.value)
              setHotkeyMsg('')
            }}
          />
          <Button size="sm" variant="primary" disabled={!isDesktop} onClick={applyHotkey}>
            应用
          </Button>
          <span className="dim" style={{ fontSize: 11.5 }}>
            {hotkeyMsg || (hotkey ? `当前生效：${hotkey}` : '当前没有注册热键')}
          </span>
        </div>

        <div className="dim" style={{ fontSize: 11.5 }}>
          <code className="mono">Alt+Space</code> 走 Windows 底层键盘钩子，会**抢占并吞掉**按键（其他程序、
          窗口系统菜单都收不到）；其他组合走系统注册。注册失败会保留原热键并提示。
        </div>
      </div>
    </div>
  )
}
