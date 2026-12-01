import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Boxes,
  ChevronRight,
  Command,
  LayoutGrid,
  ListChecks,
  Moon,
  PanelLeft,
  RefreshCw,
  Search,
  Star,
  Sun,
  UserRound,
  Zap,
} from 'lucide-react'
import { CATEGORIES, categoryOf } from '../categories'
import { TOOLS, getTool } from '../tools/registry'
import { useApp } from '../store'
import { bridge } from '../lib/desktop'
import { IS_EXT } from '../lib/ext'
import type { AuthStatus, UpdateCheckResult } from '../lib/desktop'
import { Kbd } from './ui'
import { UpdateDialog } from './UpdateDialog'
import { LoginDialog } from './LoginDialog'

function LogoMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <defs>
        <linearGradient id="logo-g" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop stopColor="#a78bfa" />
          <stop offset="0.55" stopColor="#7c5cff" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="8.2" stroke="url(#logo-g)" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="34 18" />
      <circle cx="12" cy="12" r="3.1" fill="url(#logo-g)" />
      <circle cx="19.4" cy="6.2" r="1.25" fill="#22d3ee" />
    </svg>
  )
}

export function Shell() {
  const { favorites, theme, toggleTheme, setPaletteOpen, recent } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  /** ★ 2026-11-29 扩展里「账号」那行改成进设置页（没有主进程登录） */
  const goSettings = () => navigate('/settings')
  const [booted, setBooted] = useState(false)
  const [version, setVersion] = useState('0.1.0')
  const [updateOpen, setUpdateOpen] = useState(false)
  const [autoUpdate, setAutoUpdate] = useState<UpdateCheckResult | null>(null)
  const [loginOpen, setLoginOpen] = useState(false)
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('nebula:sidebarCollapsed') === '1')

  useEffect(() => {
    localStorage.setItem('nebula:sidebarCollapsed', collapsed ? '1' : '0')
  }, [collapsed])

  useEffect(() => {
    bridge?.info().then((info) => setVersion(info.version)).catch(() => {})
    // ★ 2026-11-29：扩展里没有主进程，版本取 manifest.version（自更新比对的就是它）
    if (IS_EXT) {
      try { setVersion(chrome.runtime.getManifest().version) } catch (e) { /* 忽略 */ }
    }
    bridge?.auth.status().then(setAuthStatus).catch(() => {})
  }, [])

  useEffect(() => {
    if (!bridge) return
    const offAuth = bridge.auth.onChanged(setAuthStatus)
    const offLogin = bridge.onOpenLogin(() => setLoginOpen(true))
    const offQuick = bridge.onQuickNavigate((path) => navigate(path))
    return () => {
      offAuth()
      offLogin()
      offQuick()
    }
  }, [navigate])

  useEffect(() => {
    if (!bridge) return
    return bridge.onUpdateAvailable((result) => {
      setAutoUpdate(result)
      setUpdateOpen(true)
    })
  }, [])

  useEffect(() => {
    setBooted(true)
  }, [])

  const activeTool = useMemo(() => {
    const match = location.pathname.match(/^\/t\/([^/]+)/)
    return getTool(match?.[1])
  }, [location.pathname])

  const recentTools = recent
    .map((entry) => getTool(entry.id))
    .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool))
    .slice(0, 4)

  const isHome = location.pathname === '/'
  // ★ 2026-11-12：「全部模块」是 /all（老收藏夹 /favorites 保留为别名）
  const allView = location.pathname === '/all' || location.pathname === '/favorites'

  return (
    <div className={`shell ${collapsed ? 'collapsed' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <LogoMark />
          </div>
          <div className="brand-text">
            <span className="brand-name">鲤鱼池</span>
            <span className="brand-sub">工具箱</span>
          </div>
        </div>

        <button type="button" className="sidebar-search" onClick={() => setPaletteOpen(true)}>
          <Search size={14} />
          <span>搜索工具…</span>
          <Kbd>⌘K</Kbd>
        </button>

        <nav className="nav">
          <div className="nav-label">浏览</div>
          {/* ★ 2026-11-12 用户：「第一页是我手动添加的我的板块，没添加的在全部模块里」——
              两颗导航对调：第一颗进「我的板块」（也就是首页），第二颗进「全部模块」。 */}
          <NavLink to="/" end className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title="我的板块">
            <Star size={16} />
            我的板块
            <span className="nav-count">{favorites.length}</span>
          </NavLink>
          <NavLink
            to="/all"
            title="全部模块"
            className={({ isActive }) => `nav-item ${allView ? 'active' : isActive ? 'active' : ''}`}
          >
            <LayoutGrid size={16} />
            全部模块
            <span className="nav-count">{TOOLS.length}</span>
          </NavLink>
          <NavLink to="/tasks" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title="任务中心">
            <ListChecks size={16} />
            任务中心
          </NavLink>
          <NavLink to="/components" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title="组件">
            <Boxes size={16} />
            组件
          </NavLink>

          <div className="nav-label">分类</div>
          {CATEGORIES.map((category) => {
            const Icon = category.icon
            const count = TOOLS.filter((tool) => tool.category === category.id).length
            return (
              <button
                key={category.id}
                type="button"
                className={`nav-item ${isHome && location.search.includes(`cat=${category.id}`) ? 'active' : ''}`}
                onClick={() => navigate(`/?cat=${category.id}`)}
                title={category.name}
              >
                <Icon size={16} style={{ color: category.tint }} />
                {category.name}
                <span className="nav-count">{count}</span>
              </button>
            )
          })}

          {recentTools.length > 0 && (
            <>
              <div className="nav-label">最近使用</div>
              {recentTools.map((tool) => {
                const Icon = tool.icon
                return (
                  <NavLink
                    key={tool.id}
                    to={`/t/${tool.id}`}
                    title={tool.name}
                    className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  >
                    <Icon size={16} style={{ color: categoryOf(tool.category).tint }} />
                    {tool.name}
                  </NavLink>
                )
              })}
            </>
          )}
        </nav>

        <div className="sidebar-footer">
          <div className="hint-line">
            <span className="dot" style={booted ? undefined : { background: 'var(--dim)', boxShadow: 'none' }} />
            {import.meta.env.DEV ? 'HMR 已连接 · 保存即生效' : '生产构建'}
          </div>
          <button type="button" className="hint-line quick-entry" onClick={() => bridge?.quick.toggle()} title="快捷搜索（默认 Alt+Space）">
            <Search size={11} />
            快捷搜索
          </button>
          {/* ★ 2026-11-29：扩展里没有主进程登录，改成进「扩展设置」贴 token */}
        <button
          type="button"
          className="hint-line account-entry"
          onClick={() => (IS_EXT ? goSettings() : setLoginOpen(true))}
          title={IS_EXT ? '扩展设置（后端地址 / token）' : '账号 / 登录'}
        >
            <UserRound size={11} />
            {authStatus?.loggedIn ? authStatus.username : '未登录 · 登录'}
          </button>
          <button type="button" className="hint-line update-entry" onClick={() => setUpdateOpen(true)} title="检查更新">
            <RefreshCw size={11} />
            v{version} · 检查更新
          </button>
          <div className="hint-line">
            <Zap size={11} />
            {TOOLS.length} 个工具 · 全部本地运行
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setCollapsed((value) => !value)}
            title={collapsed ? '展开侧栏' : '收起侧栏'}
          >
            <PanelLeft size={15} />
          </button>
          <div className="crumb">
            <span>工具箱</span>
            <ChevronRight size={13} />
            <b>
              {activeTool?.name ??
                (allView
                  ? '全部模块'
                  : location.pathname.startsWith('/tasks')
                    ? '任务中心'
                    : location.pathname.startsWith('/components')
                      ? '组件'
                      : '我的板块')}
            </b>
          </div>

          <div className="topbar-actions">
            {import.meta.env.DEV && (
              <span className="chip dev">
                <span className="dot" />
                HMR
              </span>
            )}
            <button type="button" className="icon-btn" onClick={() => setPaletteOpen(true)} title="搜索（⌘K）">
              <Command size={15} />
            </button>
            <button type="button" className="icon-btn" onClick={toggleTheme} title="切换主题">
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </div>
        </header>

        <main className="content">
          <Outlet />
        </main>
      </div>

      <UpdateDialog
        open={updateOpen}
        initialResult={autoUpdate}
        onClose={() => {
          setUpdateOpen(false)
          setAutoUpdate(null)
        }}
      />
      <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} onChanged={setAuthStatus} />
    </div>
  )
}
