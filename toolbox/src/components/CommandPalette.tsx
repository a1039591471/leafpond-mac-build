import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CornerDownLeft, Search, Star } from 'lucide-react'
import { categoryOf } from '../categories'
import { useApp } from '../store'
import { searchTools, TOOLS } from '../tools/registry'

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, favorites } = useApp()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const results = useMemo(() => {
    const found = searchTools(query)
    if (!query.trim()) {
      return [...found].sort((a, b) => {
        const fa = favorites.includes(a.id) ? 0 : 1
        const fb = favorites.includes(b.id) ? 0 : 1
        return fa - fb
      })
    }
    return found
  }, [query, favorites])

  useEffect(() => {
    if (!paletteOpen) return
    setQuery('')
    setCursor(0)
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30)
    return () => window.clearTimeout(timer)
  }, [paletteOpen])

  useEffect(() => {
    setCursor(0)
  }, [query])

  useEffect(() => {
    if (!paletteOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setCursor((prev) => Math.min(prev + 1, results.length - 1))
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setCursor((prev) => Math.max(prev - 1, 0))
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        const target = results[cursor]
        if (target) {
          setPaletteOpen(false)
          navigate(`/t/${target.id}`)
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [paletteOpen, results, cursor, navigate, setPaletteOpen])

  useEffect(() => {
    const active = listRef.current?.querySelector('.palette-item.active')
    active?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  return (
    <AnimatePresence>
      {paletteOpen && (
        <motion.div
          className="palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPaletteOpen(false)
          }}
        >
          <motion.div
            className="palette"
            initial={{ opacity: 0, y: -10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="palette-input">
              <Search size={16} style={{ color: 'var(--dim)' }} />
              <input
                ref={inputRef}
                value={query}
                placeholder="搜索工具、标签或关键词…"
                onChange={(event) => setQuery(event.target.value)}
              />
              <span className="kbd">ESC</span>
            </div>

            <div className="palette-list" ref={listRef}>
              {results.length === 0 && <div className="empty-hint">没有找到匹配的工具</div>}
              {results.map((tool, index) => {
                const Icon = tool.icon
                const category = categoryOf(tool.category)
                return (
                  <div
                    key={tool.id}
                    className={`palette-item ${index === cursor ? 'active' : ''}`}
                    onMouseEnter={() => setCursor(index)}
                    onMouseDown={(event) => {
                      event.preventDefault()
                      setPaletteOpen(false)
                      navigate(`/t/${tool.id}`)
                    }}
                  >
                    <Icon size={16} style={{ color: category.tint }} />
                    <span className="pi-name">{tool.name}</span>
                    {favorites.includes(tool.id) && <Star size={11} fill="currentColor" style={{ color: 'var(--warn)' }} />}
                    <span className="pi-desc">
                      {category.name} · {tool.description}
                    </span>
                  </div>
                )
              })}
            </div>

            <div className="palette-foot">
              <span>↑↓ 选择</span>
              <span>
                <CornerDownLeft size={10} style={{ verticalAlign: '-1px' }} /> 打开
              </span>
              <span>{TOOLS.length} 个工具</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
