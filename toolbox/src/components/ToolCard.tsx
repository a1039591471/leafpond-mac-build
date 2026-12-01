import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Check, Minus, Plus } from 'lucide-react'
import { categoryOf } from '../categories'
import type { ToolModule } from '../types'

/**
 * 工具卡片。
 *
 * <p>右上角那颗按钮有两种含义（2026-11-12 用户：「第一页是手动添加的我的板块，
 * 没添加的在全部模块里」）：</p>
 * <ul>
 *   <li>{@code variant="add"}（全部模块）：没加 → 「＋」，已加 → 「✓」，点它加进第一页 / 移出；</li>
 *   <li>{@code variant="mine"}（我的板块）：显示「－」，点了从第一页移出。</li>
 * </ul>
 *
 * <p>★ 底层还是原来那套 favorites（{@code nebula:favs}）—— 以前星标过的工具，升级后
 * 直接出现在「我的板块」里，不会丢。</p>
 */
export function ToolCard({
  tool,
  favorited,
  onToggleFavorite,
  index = 0,
  variant = 'add',
}: {
  tool: ToolModule
  favorited: boolean
  onToggleFavorite: (id: string) => void
  index?: number
  variant?: 'add' | 'mine'
}) {
  const navigate = useNavigate()
  const Icon = tool.icon
  const category = categoryOf(tool.category)

  const mine = variant === 'mine'
  const actionTitle = mine
    ? '从「我的板块」移出'
    : favorited
      ? '已在「我的板块」里，点一下移出'
      : '加进「我的板块」'

  return (
    <motion.div
      className="tool-card"
      role="link"
      tabIndex={0}
      style={{ ['--tint' as string]: category.tint }}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.035, 0.25), ease: [0.22, 1, 0.36, 1] }}
      onClick={() => navigate(`/t/${tool.id}`)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          navigate(`/t/${tool.id}`)
        }
      }}
      onMouseMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        event.currentTarget.style.setProperty('--mx', `${event.clientX - rect.left}px`)
        event.currentTarget.style.setProperty('--my', `${event.clientY - rect.top}px`)
      }}
    >
      <div className="tool-card-top">
        <div className="tool-icon">
          <Icon size={18} strokeWidth={1.8} />
        </div>
        <div className="grow">
          <div className="tool-card-name">{tool.name}</div>
        </div>
        <button
          type="button"
          className={`star ${favorited ? 'on' : ''}`}
          title={actionTitle}
          onClick={(event) => {
            event.stopPropagation()
            onToggleFavorite(tool.id)
          }}
        >
          {mine ? <Minus size={14} /> : favorited ? <Check size={14} /> : <Plus size={14} />}
        </button>
      </div>

      <div className="tool-card-desc">{tool.description}</div>

      <div className="tool-card-meta">
        <span className="tag tint" style={{ ['--tint' as string]: category.tint }}>
          {category.name}
        </span>
        {(tool.tags ?? []).slice(0, 2).map((tag) => (
          <span className="tag" key={tag}>
            {tag}
          </span>
        ))}
      </div>
    </motion.div>
  )
}
