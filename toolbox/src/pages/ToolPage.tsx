import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AppWindow, ArrowLeft, Star } from 'lucide-react'
import { categoryOf } from '../categories'
import { getTool } from '../tools/registry'
import { useApp } from '../store'
import { Button } from '../components/ui'

export function ToolPage({ standalone = false }: { standalone?: boolean }) {
  const { id } = useParams()
  const tool = getTool(id)
  const { favorites, toggleFavorite, markRecent } = useApp()

  useEffect(() => {
    if (tool) {
      markRecent(tool.id)
      document.title = `${tool.name} · 鲤鱼池工具箱`
    }
    return () => {
      document.title = '鲤鱼池 · 工具箱'
    }
  }, [tool, markRecent])

  if (!tool) {
    return (
      <div className="tool-page">
        <div className="empty" style={{ padding: '72px 24px' }}>
          <div style={{ fontSize: 15, color: 'var(--text)', marginBottom: 6 }}>没有这个工具</div>
          <div style={{ marginBottom: 18 }}>链接可能已失效，或者工具文件被移除了。</div>
          <Link to="/">
            <Button>返回全部工具</Button>
          </Link>
        </div>
      </div>
    )
  }

  const Icon = tool.icon
  const category = categoryOf(tool.category)
  const favorited = favorites.includes(tool.id)
  const Component = tool.component

  if (tool.fullBleed) {
    return (
      <div className="tool-fullbleed">
        <Component />
      </div>
    )
  }

  return (
    <div className="tool-page" style={{ ['--tint' as string]: category.tint }}>
      <header className="tool-head">
        <div className="tool-icon lg" style={{ ['--tint' as string]: category.tint }}>
          <Icon size={24} strokeWidth={1.7} />
        </div>
        <div className="tool-head-text">
          <h1 className="tool-title">{tool.name}</h1>
          <p className="tool-desc">{tool.description}</p>
          <div className="tool-card-meta" style={{ marginTop: 10 }}>
            <span className="tag tint" style={{ ['--tint' as string]: category.tint }}>
              {category.name}
            </span>
            {(tool.tags ?? []).map((tag) => (
              <span className="tag" key={tag}>
                {tag}
              </span>
            ))}
          </div>
        </div>
        <div className="tool-head-actions">
          {!standalone && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void window.nebula?.tool.openWindow(tool.id, tool.name)}
                title="在独立窗口打开"
              >
                <AppWindow size={13} /> 独立窗口
              </Button>
              <button
                type="button"
                className={`icon-btn ${favorited ? 'on' : ''}`}
                onClick={() => toggleFavorite(tool.id)}
                title={favorited ? '取消收藏' : '收藏'}
                style={favorited ? { color: 'var(--warn)', borderColor: 'rgba(251,191,36,.35)' } : undefined}
              >
                <Star size={15} fill={favorited ? 'currentColor' : 'none'} />
              </button>
              <Link to="/">
                <Button variant="ghost" size="sm">
                  <ArrowLeft size={13} />
                  返回
                </Button>
              </Link>
            </>
          )}
        </div>
      </header>

      <Component />
    </div>
  )
}
