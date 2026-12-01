import { useEffect, useState } from 'react'
import { extGet, extSet, IS_EXT } from '../lib/ext'
import { toast } from '../lib/toast'

/**
 * 扩展设置（2026-11-29）：后端地址 + 登录 token。
 *
 * <p>为什么需要单独一屏：桌面版的凭据在主进程里（`auth.cjs` + 安全存储），
 * 扩展里没有主进程，右键「存到鲤鱼池笔记」要自己拿 token，只能让用户贴一次。</p>
 *
 * <p>token 放 `chrome.storage.local`（扩展自己的存储，跟浏览器里的站点登录互不影响）。</p>
 */
export function ExtSettings() {
  const [baseUrl, setBaseUrl] = useState('http://192.168.2.165/prod-api')
  const [token, setToken] = useState('')
  const [webUrl, setWebUrl] = useState('http://192.168.2.165/')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    extGet<{ baseUrl?: string; token?: string; webUrl?: string }>({ baseUrl: '', token: '', webUrl: '' }).then((v) => {
      if (v.baseUrl) setBaseUrl(v.baseUrl)
      if (v.token) setToken(v.token)
      if (v.webUrl) setWebUrl(v.webUrl)
    })
  }, [])

  const save = async () => {
    await extSet({ baseUrl: baseUrl.trim(), token: token.trim(), webUrl: webUrl.trim() })
    setSaved(true)
    toast('已保存', 'accent')
    setTimeout(() => setSaved(false), 1500)
  }

  return (
    <div style={{ padding: '28px 32px', maxWidth: 720 }}>
      <h2 style={{ margin: '0 0 6px' }}>扩展设置</h2>
      <p style={{ opacity: 0.65, marginTop: 0, fontSize: 13 }}>
        右键「存到鲤鱼池笔记」要用这里的配置。改完立刻生效。
      </p>

      <label style={{ display: 'block', margin: '18px 0 6px', fontSize: 13, opacity: 0.8 }}>后端地址</label>
      <input
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
        placeholder="http://192.168.2.165/prod-api"
        style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,.14)', background: 'rgba(255,255,255,.04)', color: 'inherit' }}
      />

      <label style={{ display: 'block', margin: '16px 0 6px', fontSize: 13, opacity: 0.8 }}>站点地址（「鲤鱼池 App」工具打开的页面）</label>
      <input
        value={webUrl}
        onChange={(e) => setWebUrl(e.target.value)}
        placeholder="http://192.168.2.165/"
        style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,.14)', background: 'rgba(255,255,255,.04)', color: 'inherit' }}
      />

      <label style={{ display: 'block', margin: '16px 0 6px', fontSize: 13, opacity: 0.8 }}>登录 token</label>
      <textarea
        value={token}
        onChange={(e) => setToken(e.target.value)}
        rows={3}
        placeholder="贴你浏览器里 localStorage 的 userToken（或面板里登录后复制的那个）"
        style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,.14)', background: 'rgba(255,255,255,.04)', color: 'inherit', fontFamily: 'ui-monospace, monospace', fontSize: 12 }}
      />

      <div style={{ marginTop: 18, display: 'flex', gap: 10, alignItems: 'center' }}>
        <button
          onClick={save}
          style={{ padding: '9px 18px', borderRadius: 999, border: 0, background: '#2f86ff', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
        >
          {saved ? '已保存 ✓' : '保存'}
        </button>
        <span style={{ fontSize: 12, opacity: 0.55 }}>
          {IS_EXT ? '扩展模式' : '浏览器里直接打开（非扩展环境，配置不会用于右键菜单）'}
        </span>
      </div>
    </div>
  )
}
