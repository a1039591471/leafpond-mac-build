/**
 * 极简的 `chrome.*` 类型声明（2026-11-29）。
 *
 * <p>为什么不用 `@types/chrome`：那是个几百 KB 的全量声明，而这里只用到 8 个 API；
 * 更重要的是**不想为它动 pnpm 依赖**（这个工程是 pnpm 布局，加依赖要重建 node_modules，
 * 还容易踩 better-sqlite3 原生模块的坑）。用到哪写到哪，缺了 TS 会直接报错提醒。</p>
 */
declare namespace chrome {
  namespace runtime {
    const id: string | undefined
    function getManifest(): { version: string; name?: string }
    function getURL(path: string): string
    function reload(): void
    function sendMessage<T = unknown>(msg: unknown, cb?: (r: T) => void): void
    const onMessage: {
      addListener(
        fn: (msg: any, sender: any, reply: (r?: any) => void) => boolean | void,
      ): void
    }
    const onInstalled: { addListener(fn: (d: { reason: string }) => void): void }
    const onStartup: { addListener(fn: () => void): void }
  }
  namespace action {
    function setBadgeText(o: { text: string }): void
    function setBadgeBackgroundColor(o: { color: string }): void
    const onClicked: { addListener(fn: (tab: chrome.tabs.Tab) => void): void }
  }
  namespace storage {
    const local: {
      get<T = Record<string, unknown>>(keys: Record<string, unknown> | string[], cb?: (v: T) => void): void
      set(obj: Record<string, unknown>, cb?: () => void): void
      remove(keys: string | string[], cb?: () => void): void
    }
  }
  namespace contextMenus {
    function create(o: { id?: string; title?: string; contexts?: string[] }): void
    function removeAll(cb?: () => void): void
    const onClicked: { addListener(fn: (info: any, tab: chrome.tabs.Tab) => void): void }
  }
  namespace alarms {
    function create(name: string, o: { periodInMinutes: number }): void
    const onAlarm: { addListener(fn: (a: { name: string }) => void): void }
  }
  namespace windows {
    function create(o: { url: string; type?: string; width?: number; height?: number }): Promise<any>
    function update(id: number, o: { focused: boolean }): Promise<any>
    function getAll(o: { populate: boolean }): Promise<Array<{ id: number; tabs?: chrome.tabs.Tab[] }>>
  }
  namespace tabs {
    interface Tab {
      id?: number
      url?: string
      title?: string
    }
  }
  namespace notifications {
    function create(o: { type: string; iconUrl: string; title?: string; message?: string }): void
  }
}
