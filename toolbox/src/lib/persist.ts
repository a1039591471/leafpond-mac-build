import { useEffect, useState } from 'react'

const PREFIX = 'nebula:tool:'

export function loadPersisted<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (raw !== null) return JSON.parse(raw) as T
  } catch {
    /* 损坏或不可用就用默认值 */
  }
  return fallback
}

export function savePersisted<T>(key: string, value: T) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    /* 超出配额时忽略，不影响使用 */
  }
}

/** 和 useState 一样，但会自动写入 localStorage，下次打开恢复；多个窗口之间实时同步 */
export function usePersistentState<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    const fallback = typeof initial === 'function' ? (initial as () => T)() : initial
    return loadPersisted(key, fallback)
  })

  useEffect(() => {
    savePersisted(key, value)
  }, [key, value])

  useEffect(() => {
    const fullKey = PREFIX + key
    const onStorage = (event: StorageEvent) => {
      if (event.key !== fullKey || event.newValue === null) return
      try {
        setValue(JSON.parse(event.newValue) as T)
      } catch {
        /* 忽略无法解析的跨窗口状态 */
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [key])

  return [value, setValue] as const
}
