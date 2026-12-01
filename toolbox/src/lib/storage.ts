const FAV_KEY = 'nebula:favs'
const RECENT_KEY = 'nebula:recent'
const THEME_KEY = 'nebula:theme'

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 隐身模式 / 配额满时忽略 */
  }
}

export const loadFavorites = (): string[] => readJSON<string[]>(FAV_KEY, [])
export const saveFavorites = (ids: string[]) => writeJSON(FAV_KEY, ids)

export interface RecentEntry {
  id: string
  at: number
}

export const loadRecent = (): RecentEntry[] => readJSON<RecentEntry[]>(RECENT_KEY, [])
export const saveRecent = (entries: RecentEntry[]) => writeJSON(RECENT_KEY, entries)

export const loadTheme = (): 'dark' | 'light' => {
  const saved = readJSON<string>(THEME_KEY, '')
  if (saved === 'light' || saved === 'dark') return saved
  return 'dark'
}

export const saveTheme = (theme: 'dark' | 'light') => writeJSON(THEME_KEY, theme)
