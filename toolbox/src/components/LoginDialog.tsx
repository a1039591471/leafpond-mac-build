import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { LogIn, LogOut, UserRound, X } from 'lucide-react'
import { Button, Field } from './ui'
import { bridge, type AuthStatus } from '../lib/desktop'
import { toast } from '../lib/toast'

export function LoginDialog({
  open,
  onClose,
  onChanged,
}: {
  open: boolean
  onClose: () => void
  onChanged?: (status: AuthStatus) => void
}) {
  const [status, setStatus] = useState<AuthStatus | null>(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !bridge) return
    setError('')
    setPassword('')
    void bridge.auth.status().then((value) => {
      setStatus(value)
      if (value.username) setUsername(value.username)
    })
  }, [open])

  const submit = async () => {
    if (!bridge || busy) return
    setBusy(true)
    setError('')
    const result = await bridge.auth.login({ username: username.trim(), password })
    setBusy(false)
    if (!result.ok) {
      setError(result.error ?? '登录失败')
      return
    }
    setStatus(result)
    setPassword('')
    toast(`已登录：${result.username}`, 'accent')
    onChanged?.(result)
  }

  const logout = async () => {
    if (!bridge) return
    await bridge.auth.logout()
    const next = await bridge.auth.status()
    setStatus(next)
    onChanged?.(next)
    toast('已退出登录')
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose()
          }}
        >
          <motion.div
            className="modal"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={{ width: 420 }}
          >
            <header className="modal-head">
              <div>
                <div className="modal-title">{status?.loggedIn ? '已登录' : '登录鲤鱼池'}</div>
                <div className="modal-sub">使用现有账号体系 · 只在需要时登录</div>
              </div>
              <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
                <X size={15} />
              </button>
            </header>

            <div className="modal-body">
              {status?.loggedIn ? (
                <div className="col" style={{ gap: 14 }}>
                  <div className="row" style={{ gap: 10 }}>
                    <span className="account-avatar">
                      <UserRound size={16} />
                    </span>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{status.username}</div>
                      <div className="dim mono" style={{ fontSize: 11 }}>
                        {status.base}
                      </div>
                    </div>
                  </div>
                  <div className="dim" style={{ fontSize: 11.5 }}>
                    token 保存在数据目录的 <code className="mono">auth.json</code>，内嵌的「鲤鱼池 App」使用独立分区，
                    需要登录时会由站点自己处理。
                  </div>
                  <Button variant="ghost" onClick={logout}>
                    <LogOut size={13} /> 退出登录
                  </Button>
                </div>
              ) : (
                <div className="col" style={{ gap: 12 }}>
                  <Field label="账号">
                    <input
                      className="input"
                      value={username}
                      autoFocus
                      placeholder="手机号 / 用户名"
                      onChange={(event) => setUsername(event.target.value)}
                    />
                  </Field>
                  <Field label="密码">
                    <input
                      className="input"
                      type="password"
                      value={password}
                      placeholder="密码"
                      onChange={(event) => setPassword(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void submit()
                      }}
                    />
                  </Field>
                  {error && <div className="error-text">{error}</div>}
                  <div className="row">
                    <Button variant="primary" onClick={submit} disabled={busy}>
                      <LogIn size={13} /> {busy ? '登录中…' : '登录'}
                    </Button>
                    <span className="dim" style={{ fontSize: 11 }}>
                      局域网优先，失败自动走公网
                    </span>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
