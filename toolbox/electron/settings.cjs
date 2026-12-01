'use strict'

/** 应用级设置：开机自启、最小化到通知栏。存数据目录 app-config.json。 */

const fs = require('node:fs')
const path = require('node:path')

const DEFAULTS = {
  openAtLogin: false,
  minimizeToTray: false,
}

class Settings {
  constructor({ dataDir, onChange }) {
    this.file = path.join(dataDir, 'app-config.json')
    this.onChange = onChange || (() => {})
    this.data = { ...DEFAULTS }
    try {
      const raw = fs.readFileSync(this.file, 'utf8')
      this.data = { ...DEFAULTS, ...JSON.parse(raw) }
    } catch {
      /* 首次运行 */
    }
  }

  get() {
    return { ...this.data }
  }

  set(patch) {
    this.data = { ...this.data, ...patch }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), 'utf8')
    } catch {
      /* ignore */
    }
    this.onChange(this.get())
    return this.get()
  }
}

module.exports = { Settings, DEFAULTS }
