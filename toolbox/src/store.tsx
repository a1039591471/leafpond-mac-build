import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import {
  loadFavorites,
  loadRecent,
  loadTheme,
  saveFavorites,
  saveRecent,
  saveTheme,
  type RecentEntry,
} from './lib/storage'

interface AppState {
  favorites: string[]
  toggleFavorite: (id: string) => void
  recent: RecentEntry[]
  markRecent: (id: string) => void
  theme: 'dark' | 'light'
  toggleTheme: () => void
  paletteOpen: boolean
  setPaletteOpen: (open: boolean) => void
}

const AppContext = createContext<AppState | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites())
  const [recent, setRecent] = useState<RecentEntry[]>(() => loadRecent())
  const [theme, setTheme] = useState<'dark' | 'light'>(() => loadTheme())
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    saveTheme(theme)
  }, [theme])

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
      saveFavorites(next)
      return next
    })
  }, [])

  const markRecent = useCallback((id: string) => {
    setRecent((prev) => {
      const next = [{ id, at: Date.now() }, ...prev.filter((x) => x.id !== id)].slice(0, 10)
      saveRecent(next)
      return next
    })
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey
      if (meta && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((prev) => !prev)
      }
      if (event.key === 'Escape') setPaletteOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const value = useMemo<AppState>(
    () => ({
      favorites,
      toggleFavorite,
      recent,
      markRecent,
      theme,
      toggleTheme,
      paletteOpen,
      setPaletteOpen,
    }),
    [favorites, toggleFavorite, recent, markRecent, theme, toggleTheme, paletteOpen],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppState {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用')
  return ctx
}
