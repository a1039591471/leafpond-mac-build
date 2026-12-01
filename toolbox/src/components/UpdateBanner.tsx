import { useEffect, useState } from 'react'
import { IS_EXT, checkUpdate, reloadExtension } from '../lib/ext'

/**
 * 扩展专用：顶部一条「有新版本」提示 + 一键重载（2026-11-29）。
 *
 * <p>为什么需要它：用「加载已解压的扩展」装的时候 Edge/Chrome 不会自动更新，
 * 用户得自己进 edge://extensions 点刷新。这里把这件事变成面板里点一下 ——
 * `chrome.runtime.reload()` 就是从扩展内部重载自己。</p>
 *
 * <p>新版本从哪来：后台 SW 每 6 小时拉一次 `plugin/latest.json`，
 * 版本号比 `manifest.version` 大就写进 `chrome.storage.local.update`，图标也会亮「↑」。</p>
 */
export function UpdateBanner() {
  const [info, setInfo] = useState<{ version: string; update: { version: string; notes?: string } | null } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!IS_EXT) return
    let alive = true
    checkUpdate().then((r) => { if (alive && r) setInfo(r) })
    return () => { alive = false }
  }, [])

  if (!IS_EXT || !info || !info.update) return null

  return (
    <div className="ext-update">
      <span className="ext-update-ic">↑</span>
      <span className="ext-update-tx">
        有新版本 <b>v{info.update.version}</b>
        {info.update.notes ? <em> · {info.update.notes}</em> : null}
        <span className="ext-update-cur">（当前 v{info.version}）</span>
      </span>
      <button
        className="ext-update-btn"
        disabled={busy}
        onClick={() => { setBusy(true); reloadExtension() }}
      >
        {busy ? '重载中…' : '立即重载'}
      </button>
    </div>
  )
}
