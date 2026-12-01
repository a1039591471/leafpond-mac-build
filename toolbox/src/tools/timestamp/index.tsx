import { useEffect, useMemo, useState } from 'react'
import { Clock, Copy, RefreshCw } from 'lucide-react'
import type { ToolModule } from '../../types'
import { CopyButton, Field } from '../../components/ui'
import { usePersistentState } from '../../lib/persist'

const pad = (value: number) => String(value).padStart(2, '0')

function formatLocal(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function relative(date: Date): string {
  const diff = Math.round((date.getTime() - Date.now()) / 1000)
  const abs = Math.abs(diff)
  const units: [number, string][] = [
    [60, '秒'],
    [60, '分钟'],
    [24, '小时'],
    [30, '天'],
    [12, '个月'],
    [Number.POSITIVE_INFINITY, '年'],
  ]
  let value = abs
  let unit = '秒'
  for (const [size, label] of units) {
    unit = label
    if (value < size) break
    value = Math.floor(value / size)
  }
  return diff >= 0 ? `${value} ${unit}后` : `${value} ${unit}前`
}

function TimestampTool() {
  const [now, setNow] = useState(() => new Date())
  const [tsInput, setTsInput] = usePersistentState('timestamp:ts', String(Math.floor(Date.now() / 1000)))
  const [dateInput, setDateInput] = usePersistentState('timestamp:date', () => {
    const date = new Date()
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
      date.getHours(),
    )}:${pad(date.getMinutes())}`
  })

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const parsed = useMemo(() => {
    const raw = tsInput.trim()
    if (!raw) return null
    const numeric = Number(raw)
    if (!Number.isFinite(numeric)) return null
    const ms = Math.abs(numeric) >= 1e12 ? numeric : numeric * 1000
    const date = new Date(ms)
    if (Number.isNaN(date.getTime())) return null
    return date
  }, [tsInput])

  const derived = useMemo(() => {
    if (!dateInput) return null
    const date = new Date(dateInput)
    if (Number.isNaN(date.getTime())) return null
    return date
  }, [dateInput])

  const rows = parsed
    ? [
        ['本地时间', formatLocal(parsed)],
        ['UTC', parsed.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')],
        ['ISO 8601', parsed.toISOString()],
        ['相对时间', relative(parsed)],
        ['星期', ['日', '一', '二', '三', '四', '五', '六'][parsed.getDay()] + ' 曜日'],
      ]
    : []

  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="stat-grid">
        <div className="stat" style={{ gridColumn: 'span 2' }}>
          <div className="stat-label">现在</div>
          <div className="stat-value" style={{ fontSize: 30, letterSpacing: '-0.03em' }}>
            {`${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`}
            <small>{`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`}</small>
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Unix（秒）</div>
          <div className="stat-value">{Math.floor(now.getTime() / 1000)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Unix（毫秒）</div>
          <div className="stat-value">{now.getTime()}</div>
        </div>
      </div>

      <div className="split">
        <div className="col">
          <Field label="时间戳 → 日期" hint="自动识别秒 / 毫秒">
            <input
              className="input mono"
              value={tsInput}
              onChange={(event) => setTsInput(event.target.value)}
              placeholder="1730000000"
            />
          </Field>

          {rows.length > 0 ? (
            <div className="list-clean">
              {rows.map(([label, value]) => (
                <div className="list-row" key={label}>
                  <span className="dim" style={{ width: 64, flex: 'none', fontSize: 11 }}>
                    {label}
                  </span>
                  <span className="mono" style={{ fontSize: 12.5, wordBreak: 'break-all' }}>
                    {value}
                  </span>
                  <span style={{ marginLeft: 'auto' }}>
                    <button
                      type="button"
                      className="copy-btn"
                      onClick={() => navigator.clipboard.writeText(value)}
                    >
                      <Copy size={11} />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-hint">输入一个时间戳试试，例如 {Math.floor(Date.now() / 1000)}</div>
          )}
        </div>

        <div className="col">
          <Field label="日期 → 时间戳" hint="本地时区">
            <input
              type="datetime-local"
              className="input mono"
              value={dateInput}
              onChange={(event) => setDateInput(event.target.value)}
            />
          </Field>

          {derived ? (
            <div className="list-clean">
              <div className="list-row">
                <span className="dim" style={{ width: 64, flex: 'none', fontSize: 11 }}>
                  秒
                </span>
                <span className="mono">{Math.floor(derived.getTime() / 1000)}</span>
                <span style={{ marginLeft: 'auto' }}>
                  <CopyButton value={String(Math.floor(derived.getTime() / 1000))} label="" />
                </span>
              </div>
              <div className="list-row">
                <span className="dim" style={{ width: 64, flex: 'none', fontSize: 11 }}>
                  毫秒
                </span>
                <span className="mono">{derived.getTime()}</span>
                <span style={{ marginLeft: 'auto' }}>
                  <CopyButton value={String(derived.getTime())} label="" />
                </span>
              </div>
              <div className="list-row">
                <span className="dim" style={{ width: 64, flex: 'none', fontSize: 11 }}>
                  相对
                </span>
                <span className="mono">{relative(derived)}</span>
              </div>
            </div>
          ) : (
            <div className="empty-hint">选择一个日期时间</div>
          )}

          <div className="row">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setTsInput(String(Math.floor(Date.now() / 1000)))
                setNow(new Date())
              }}
            >
              <RefreshCw size={13} />
              用当前时间戳
            </button>
            <span className="dim" style={{ fontSize: 11 }}>
              本地 {Intl.DateTimeFormat().resolvedOptions().timeZone}
            </span>
          </div>
        </div>
      </div>

      <div className="hint-line" style={{ paddingLeft: 0 }}>
        <Clock size={11} />
        提示：13 位按毫秒解析，10 位按秒解析；负值表示 1970 年之前
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'timestamp',
  name: '时间戳转换',
  description: 'Unix 时间戳与本地 / UTC / ISO 日期互转，带实时时钟与相对时间。',
  category: 'util',
  icon: Clock,
  tags: ['Unix', '日期'],
  keywords: ['时间戳', 'timestamp', 'unix', '日期', '时区'],
  component: TimestampTool,
}

export default tool
