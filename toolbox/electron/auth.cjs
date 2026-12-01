'use strict'

/**
 * 账号登录（复用鲤鱼池现有账号体系）。
 *
 * - 只做「按需登录」：不在启动时登录、不主动弹窗
 * - 线路与业务接口一致：局域网优先，外网兜底
 * - token 存在数据目录的 auth.json，供后续需要鉴权的插件读取
 */

const fs = require('node:fs')
const path = require('node:path')

const LAN_HOST = process.env.LEAFPOND_SITE_LAN || 'http://192.168.2.165'
const WAN_HOST = process.env.LEAFPOND_SITE_WAN || 'http://free.yhl.zone'

class AuthStore {
  constructor({ dataDir, onLog }) {
    this.dataDir = dataDir
    this.file = path.join(dataDir, 'auth.json')
    this.onLog = onLog || (() => {})
    this.onChange = null
    this.state = this.read()
  }

  currentToken() {
    return this.state?.token || null
  }

  decodeExp(token) {
    try {
      const payload = String(token).split('.')[1]
      const json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
      return Number(json.exp) || 0
    } catch {
      return 0
    }
  }

  read() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8')
      const data = JSON.parse(raw)
      return data && data.token ? data : null
    } catch {
      return null
    }
  }

  write(state) {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true })
      fs.writeFileSync(this.file, JSON.stringify(state, null, 2), 'utf8')
    } catch (err) {
      this.onLog(`保存登录状态失败：${err.message}`)
    }
    this.state = state
  }

  async probe(host) {
    try {
      const response = await fetch(host, { signal: AbortSignal.timeout(1500), redirect: 'manual' })
      return response.status > 0
    } catch {
      return false
    }
  }

  async resolveBase() {
    if (await this.probe(LAN_HOST)) return { base: LAN_HOST, kind: 'lan' }
    return { base: WAN_HOST, kind: 'wan' }
  }

  status() {
    const state = this.state
    return {
      loggedIn: Boolean(state && state.token),
      username: state?.username || null,
      base: state?.base || null,
      loginAt: state?.loginAt || null,
    }
  }

  clear() {
    this.state = null
    try {
      fs.rmSync(this.file, { force: true })
    } catch {
      /* ignore */
    }
    this.onChange?.(this.status())
  }

  /** 从 App 窗口同步登录态（App 自己的登录页登录后调用） */
  async adopt(token) {
    if (!token || this.state?.token === token) return this.status()
    const exp = this.decodeExp(token)
    if (exp && exp * 1000 < Date.now()) return this.status()

    let base = this.state?.base
    let kind = this.state?.kind
    if (!base) {
      const route = await this.resolveBase()
      base = route.base
      kind = route.kind
    }

    let username = '已登录'
    let valid = false
    try {
      const response = await fetch(`${base}/prod-api/auth/userInfo`, {
        headers: { Authorization: token },
        signal: AbortSignal.timeout(6000),
      })
      const payload = await response.json()
      if (payload.code === 200) {
        username = payload.data?.userName || payload.data?.user?.nickName || username
        valid = true
      }
    } catch {
      /* 网络失败时不采纳，避免把无效 token 当成已登录 */
    }
    if (!valid) return this.status()

    this.write({
      username,
      token,
      base,
      kind: kind || 'lan',
      loginAt: new Date().toISOString(),
      source: 'app',
    })
    this.onLog(`已同步 App 登录：${username}`)
    this.onChange?.(this.status())
    return this.status()
  }

  /** 以当前 token 调用后端接口（自动带 Authorization） */
  async request(path, { method = 'GET', body } = {}) {
    const state = this.state
    if (!state?.token) {
      const error = new Error('未登录')
      error.status = 401
      throw error
    }
    const headers = { Authorization: state.token }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await fetch(`${state.base}/prod-api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    })
    const text = await response.text()
    let payload = null
    try {
      payload = JSON.parse(text)
    } catch {
      throw new Error(`HTTP ${response.status}`)
    }
    if (payload.code === 401) {
      this.clear()
      const error = new Error('登录已过期，请重新登录')
      error.status = 401
      throw error
    }
    if (payload.code !== 200) {
      const detail = payload.msg || payload.message || `HTTP ${response.status}`
      throw new Error(`请求失败（${payload.code ?? response.status}）：${detail}`)
    }
    return payload
  }

  async login(username, password) {
    if (!username || !password) throw new Error('请输入账号和密码')
    const { base, kind } = await this.resolveBase()
    const response = await fetch(`${base}/prod-api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
      signal: AbortSignal.timeout(12000),
    })
    const text = await response.text()
    let payload = null
    try {
      payload = JSON.parse(text)
    } catch {
      throw new Error(`登录失败：服务器返回了非 JSON（HTTP ${response.status}）`)
    }
    if (payload.code !== 200 || !payload.data?.access_token) {
      throw new Error(payload.msg || `登录失败（HTTP ${response.status}）`)
    }
    const state = {
      username,
      token: payload.data.access_token,
      base,
      kind,
      loginAt: new Date().toISOString(),
    }
    this.write(state)
    this.onLog(`登录成功：${username}（${kind}）`)
    this.onChange?.(this.status())
    return { ok: true, ...this.status() }
  }

  async logout() {
    const state = this.state
    this.clear()
    if (state?.token) {
      try {
        await fetch(`${state.base}/prod-api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: state.token },
          signal: AbortSignal.timeout(4000),
        })
      } catch {
        /* 退出登录失败不影响本地清理 */
      }
    }
    this.onLog('已退出登录')
    return { ok: true }
  }
}

module.exports = { AuthStore, LAN_HOST, WAN_HOST }
