/**
 * 扩展环境的判定与桥接（2026-11-29）。
 *
 * <p>桌面端（Electron）有 `window.nebula` 那套原生桥；扩展里没有，也不可能有。
 * 所以工具要分两类：纯前端的（两边都能跑）、依赖原生桥的（扩展里隐藏）。</p>
 *
 * <p>判定方式：构建时 `vite.config.extension.ts` 注入了 `import.meta.env.VITE_TARGET = 'extension'`；
 * 运行时再看一眼 `chrome.runtime.id` 是否存在（防止有人把 dist 直接丢浏览器里打开）。</p>
 */

export const IS_EXT: boolean = (() => {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) return true
  } catch (e) { /* 忽略 */ }
  try {
    return String((import.meta as any).env?.VITE_TARGET || '') === 'extension'
  } catch (e) { return false }
})()

/** 扩展里不可用的工具（依赖 Electron 主进程的文件/命令/系统能力） */
export const NATIVE_ONLY_TOOLS = new Set<string>([
  'explorer',
  'file-search',
  'command-runner',
  'script-runner',
  'disk-bench',
  'video-convert',
])

/** `chrome.runtime.sendMessage` 的 Promise 包装（MV3 在部分版本要自己包） */
export function extSend<T = any>(msg: Record<string, unknown>): Promise<T> {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (r) => resolve(r as T))
    } catch (e) { resolve(null as unknown as T) }
  })
}

/** 自更新：有没有新版本（后台每 6 小时检查一次，这里读缓存） */
export async function checkUpdate(): Promise<{ version: string; update: { version: string; notes?: string } | null }> {
  if (!IS_EXT) return { version: '', update: null }
  return await extSend({ type: 'ext:check' })
}

/** 让扩展自己重载（等价于去 edge://extensions 点刷新） */
export function reloadExtension() {
  if (!IS_EXT) return
  try { chrome.runtime.reload() } catch (e) { /* 忽略 */ }
}

/** 扩展里的键值存储（把 localStorage 的用法搬过来，SW 里没有 localStorage） */
export async function extGet<T>(keys: Record<string, unknown>): Promise<T> {
  return new Promise((resolve) => {
    try { chrome.storage.local.get(keys, (v) => resolve(v as T)) } catch (e) { resolve(keys as unknown as T) }
  })
}

export async function extSet(obj: Record<string, unknown>): Promise<void> {
  return new Promise((resolve) => {
    try { chrome.storage.local.set(obj, () => resolve()) } catch (e) { resolve() }
  })
}

/* ---------------- 窗口（替代 Electron 的 BrowserWindow） ---------------- */

/**
 * 开一个无地址栏的独立窗口 —— 对应桌面的 `bridge.openAppWindow()`。
 * 已经开着同一地址就聚焦它，避免点一次多一个窗口。
 */
export async function extOpenWindow(url: string, width = 460, height = 900): Promise<boolean> {
  // 没有 chrome.windows（普通网页里调试、或打包物被直接丢浏览器打开）→ 退回 window.open
  const hasWin = IS_EXT && typeof chrome !== 'undefined' && !!(chrome as any).windows
  if (!hasWin) {
    try { window.open(url, '_blank', `width=${width},height=${height}`); return true } catch (e) { return false }
  }
  try {
    const all = await chrome.windows.getAll({ populate: true })
    for (const w of all) {
      for (const t of w.tabs || []) {
        if (t.url && t.url.split('#')[0] === url.split('#')[0]) {
          await chrome.windows.update(w.id as number, { focused: true })
          return true
        }
      }
    }
    await chrome.windows.create({ url, type: 'popup', width, height })
    return true
  } catch (e) {
    try { window.open(url, '_blank', `width=${width},height=${height}`); return true } catch (e2) { return false }
  }
}

/** 站点地址（鲤鱼池 App）—— 从设置里的 webUrl 取，没配就从后端地址推 */
export async function extWebUrl(): Promise<string> {
  const v = await extGet<{ webUrl?: string; baseUrl?: string }>({ webUrl: '', baseUrl: 'http://192.168.2.165/prod-api' })
  if (v.webUrl) return String(v.webUrl)
  const base = String(v.baseUrl || '')
  return base.replace(/\/prod-api\/?$/, '/')
}

/** 扩展自带的静态页（打包进 dist-ext 的资源） */
export function extAssetUrl(path: string): string {
  if (!IS_EXT) return path
  try { return chrome.runtime.getURL(path) } catch (e) { return path }
}