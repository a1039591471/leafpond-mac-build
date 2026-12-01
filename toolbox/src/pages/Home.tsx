import { useMemo, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Search, Sparkles, Zap } from 'lucide-react'
import { CATEGORIES, categoryOf } from '../categories'
import type { CategoryId } from '../types'
import { TOOLS, getTool, searchTools } from '../tools/registry'
import { useApp } from '../store'
import { ToolCard } from '../components/ToolCard'
import { Kbd } from '../components/ui'

function greeting(): string {
  const hour = new Date().getHours()
  if (hour < 6) return '凌晨好'
  if (hour < 12) return '早上好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

/**
 * 首页（2026-11-12 改版）。
 *
 * <p>用户口径：「工具箱进去的第一页是我手动添加的哪些我的板块，没添加的在全部模块里」。</p>
 *
 * <p>所以首页分两屏：</p>
 * <ul>
 *   <li><b>我的板块</b>（默认，路由 {@code /}）—— 只放自己手动加进来的工具，
 *       顺序就是加进来的顺序（= {@code favorites} 数组的顺序）；卡片右上角「－」移出。</li>
 *   <li><b>全部模块</b>（路由 {@code /all}）—— 其余全部，按分类分组；
 *       卡片右上角「＋」加进第一页、已加的显示「✓」。</li>
 * </ul>
 *
 * <p>★ 没有另起一套"添加"存储：就是原来的收藏（{@code nebula:favs}），
 * 只是把它当"我的板块"用 —— 老用户之前星标过的东西，升级后直接出现在第一页。</p>
 */
export function Home() {
  const { favorites, toggleFavorite, recent } = useApp()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')

  const allView = location.pathname === '/all'
  const cat = (params.get('cat') as CategoryId | null) ?? null
  // （category 只在分类筛选里用到；现在分组渲染不需要它，留着会触发 TS6133）

  /** 我的板块：按加进来的顺序排；目录里已经没有的 id 自动忽略（工具下线不留空卡） */
  const mineTools = useMemo(
    () =>
      favorites
        .map((id) => getTool(id))
        .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool)),
    [favorites],
  )

  /** 全部模块：按分类分组；搜索/分类筛选仍然生效 */
  const groups = useMemo(() => {
    let next = query.trim() ? searchTools(query) : TOOLS
    if (cat) next = next.filter((tool) => tool.category === cat)
    return CATEGORIES.map((item) => ({
      category: item,
      tools: next.filter((tool) => tool.category === item.id),
    })).filter((group) => group.tools.length > 0)
  }, [query, cat])

  const allCount = useMemo(() => groups.reduce((n, g) => n + g.tools.length, 0), [groups])

  const recentTools = useMemo(
    () =>
      recent
        .map((entry) => getTool(entry.id))
        .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool))
        .slice(0, 3),
    [recent],
  )

  return (
    <div>
      {/* ===== 顶部 ===== */}
      <section className="hero" style={{ paddingBottom: allView ? 6 : 10 }}>
        <div className="eyebrow">{greeting()}</div>
        <h1 className="hero-title">
          把琐碎的事，<span className="grad">一次做完</span>
        </h1>
        <p className="hero-sub">
          {allView
            ? '这些都是还没放进第一页的。点卡片右上角「＋」加进「我的板块」。'
            : '第一页只放你自己加进来的模块。想要更多，去「全部模块」里挑。'}
        </p>

        <div className="chips" style={{ marginTop: 16 }}>
          <Link className={`chip-btn ${!allView ? 'active' : ''}`} to="/">
            我的板块
            <span className="theme-toggle-count" style={{ marginLeft: 6 }}>{mineTools.length}</span>
          </Link>
          <Link className={`chip-btn ${allView ? 'active' : ''}`} to="/all">
            全部模块
            <span className="theme-toggle-count" style={{ marginLeft: 6 }}>{TOOLS.length}</span>
          </Link>
        </div>

        {allView && (
          <>
            <div className="search-hero" style={{ marginTop: 16 }}>
              <Search size={17} style={{ color: 'var(--dim)', flex: 'none' }} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="试试搜索「json」「哈希」「时间」…"
              />
              {query ? (
                <button type="button" className="btn ghost sm" onClick={() => setQuery('')}>
                  清空
                </button>
              ) : (
                <Kbd>/</Kbd>
              )}
            </div>

            <div className="stats-row">
              <span>
                <b>{allCount}</b> 个模块
              </span>
              <span>
                <b>{CATEGORIES.length}</b> 个分类
              </span>
              <span>
                <Zap size={11} style={{ verticalAlign: '-1px', color: 'var(--accent-2)' }} />{' '}
                {import.meta.env.DEV ? '保存即热更新' : '桌面端 · 增量更新'}
              </span>
              <span>
                <Sparkles size={11} style={{ verticalAlign: '-1px', color: 'var(--accent)' }} /> 全部离线运行
              </span>
            </div>
          </>
        )}
      </section>

      {/* ===== 我的板块 ===== */}
      {!allView && (
        <>
          <section className="section">
            <div className="section-head">
              <span className="section-title">我的板块</span>
              <span className="section-note">{mineTools.length} 个</span>
            </div>
            {mineTools.length === 0 ? (
              <div className="empty">
                第一页还是空的。去{' '}
                <Link className="link" to="/all">
                  全部模块
                </Link>{' '}
                里点「＋」把常用的加进来 —— 加过的东西以后就只出现在这一页。
              </div>
            ) : (
              <div className="tool-grid">
                {mineTools.map((tool, index) => (
                  <ToolCard
                    key={tool.id}
                    tool={tool}
                    index={index}
                    favorited
                    variant="mine"
                    onToggleFavorite={toggleFavorite}
                  />
                ))}
              </div>
            )}
          </section>

          {recentTools.length > 0 && (
            <section className="section" style={{ marginTop: 26 }}>
              <div className="section-head">
                <span className="section-title">最近打开</span>
                <span className="section-note">{recentTools.length} 个</span>
              </div>
              <div className="recent-row">
                {recentTools.map((tool) => {
                  const Icon = tool.icon
                  return (
                    <Link className="recent-pill" key={tool.id} to={`/t/${tool.id}`}>
                      <Icon size={14} style={{ color: categoryOf(tool.category).tint }} />
                      {tool.name}
                    </Link>
                  )
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* ===== 全部模块 ===== */}
      {allView && (
        <>
          {!query && (
            <div className="chips" style={{ margin: '0 0 6px' }}>
              <button
                type="button"
                className={`chip-btn ${!cat ? 'active' : ''}`}
                onClick={() => {
                  params.delete('cat')
                  setParams(params, { replace: true })
                }}
              >
                全部
              </button>
              {CATEGORIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`chip-btn ${cat === item.id ? 'active' : ''}`}
                  onClick={() => setParams({ cat: item.id }, { replace: true })}
                >
                  <span className="nav-dot" style={{ color: item.tint, background: item.tint }} />
                  {item.name}
                </button>
              ))}
            </div>
          )}

          {groups.length === 0 ? (
            <div className="empty">没有匹配的工具，换个关键词试试。</div>
          ) : (
            groups.map((group) => (
              <section className="section" key={group.category.id} style={{ marginTop: 22 }}>
                <div className="section-head">
                  <span className="section-title">{group.category.name}</span>
                  <span className="section-note">{group.tools.length} 个</span>
                </div>
                <div className="tool-grid">
                  {group.tools.map((tool, index) => (
                    <ToolCard
                      key={tool.id}
                      tool={tool}
                      index={index}
                      favorited={favorites.includes(tool.id)}
                      variant="add"
                      onToggleFavorite={toggleFavorite}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
        </>
      )}

      <div className="hint-line" style={{ marginTop: 36 }}>
        新建工具：在 <code className="mono" style={{ fontSize: 11 }}>src/tools/&lt;id&gt;/index.tsx</code> 丢一个文件，
        默认导出 ToolModule 即可自动注册 · 保存后 Vite 热更新
      </div>
    </div>
  )
}
