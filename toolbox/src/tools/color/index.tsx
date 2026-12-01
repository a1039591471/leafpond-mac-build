import { useMemo } from 'react'
import { Palette } from 'lucide-react'
import type { ToolModule } from '../../types'
import { CopyButton, Field } from '../../components/ui'
import { toast } from '../../lib/toast'
import { usePersistentState } from '../../lib/persist'

interface RGB {
  r: number
  g: number
  b: number
}

const clamp = (value: number) => Math.min(255, Math.max(0, Math.round(value)))
const hex2 = (value: number) => clamp(value).toString(16).padStart(2, '0')

function parseHex(input: string): RGB | null {
  const value = input.trim().replace(/^#/, '')
  const full =
    value.length === 3
      ? value
          .split('')
          .map((char) => char + char)
          .join('')
      : value
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  }
}

const toHex = ({ r, g, b }: RGB) => `#${hex2(r)}${hex2(g)}${hex2(b)}`

function rgbToHsl({ r, g, b }: RGB) {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const delta = max - min
  let h = 0
  if (delta !== 0) {
    if (max === rn) h = ((gn - bn) / delta) % 6
    else if (max === gn) h = (bn - rn) / delta + 2
    else h = (rn - gn) / delta + 4
    h *= 60
    if (h < 0) h += 360
  }
  const l = (max + min) / 2
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1))
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) }
}

function luminance({ r, g, b }: RGB) {
  const channel = (value: number) => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(a: RGB, b: RGB) {
  const l1 = luminance(a)
  const l2 = luminance(b)
  const light = Math.max(l1, l2)
  const dark = Math.min(l1, l2)
  return (light + 0.05) / (dark + 0.05)
}

function mix(rgb: RGB, target: RGB, amount: number): RGB {
  return {
    r: rgb.r + (target.r - rgb.r) * amount,
    g: rgb.g + (target.g - rgb.g) * amount,
    b: rgb.b + (target.b - rgb.b) * amount,
  }
}

function ColorTool() {
  const [hex, setHex] = usePersistentState('color:hex', '#7c5cff')
  const rgb = useMemo(() => parseHex(hex) ?? { r: 124, g: 92, b: 255 }, [hex])
  const hsl = useMemo(() => rgbToHsl(rgb), [rgb])
  const currentHex = toHex(rgb)

  const shades = useMemo(() => {
    const list: { hex: string; label: string }[] = []
    for (let i = 1; i <= 5; i += 1) {
      const amount = i / 6
      list.push({ hex: toHex(mix(rgb, { r: 0, g: 0, b: 0 }, amount)), label: `${Math.round(amount * 100)}` })
    }
    list.push({ hex: currentHex, label: '500' })
    for (let i = 5; i >= 1; i -= 1) {
      const amount = i / 6
      list.push({ hex: toHex(mix(rgb, { r: 255, g: 255, b: 255 }, amount)), label: `${Math.round(amount * 100)}↑` })
    }
    return list
  }, [rgb, currentHex])

  const onWhite = contrast(rgb, { r: 255, g: 255, b: 255 })
  const onBlack = contrast(rgb, { r: 0, g: 0, b: 0 })

  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="split" style={{ gridTemplateColumns: '1.2fr 1fr' }}>
        <div className="col">
          <div
            style={{
              height: 170,
              borderRadius: 16,
              border: '1px solid var(--line)',
              background: currentHex,
              boxShadow: `0 24px 60px -30px ${currentHex}`,
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'linear-gradient(120deg, rgba(255,255,255,.16), transparent 60%)',
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: 16,
                bottom: 12,
                fontFamily: 'var(--font-mono)',
                fontSize: 18,
                color: onWhite > onBlack ? '#fff' : '#111',
                letterSpacing: '0.02em',
              }}
            >
              {currentHex.toUpperCase()}
            </div>
          </div>

          <div className="row">
            <input
              type="color"
              value={currentHex}
              onChange={(event) => setHex(event.target.value)}
              style={{
                width: 44,
                height: 36,
                padding: 2,
                borderRadius: 10,
                border: '1px solid var(--line)',
                background: 'transparent',
                cursor: 'pointer',
              }}
            />
            <Field label="HEX" className="grow">
              <input
                className="input mono"
                value={hex}
                onChange={(event) => {
                  setHex(event.target.value)
                  if (!parseHex(event.target.value)) {
                    /* 输入过程中允许不完整 */
                  }
                }}
                onBlur={(event) => {
                  if (!parseHex(event.target.value)) {
                    toast('HEX 颜色格式不正确', 'error')
                    setHex(currentHex)
                  }
                }}
                spellCheck={false}
              />
            </Field>
            <CopyButton value={currentHex} label="复制" />
          </div>

          <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <div className="stat">
              <div className="stat-label">RGB</div>
              <div className="stat-value" style={{ fontSize: 13 }}>
                {rgb.r}, {rgb.g}, {rgb.b}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">HSL</div>
              <div className="stat-value" style={{ fontSize: 13 }}>
                {hsl.h}°, {hsl.s}%, {hsl.l}%
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">黑底对比度</div>
              <div className="stat-value" style={{ fontSize: 13 }}>
                {onBlack.toFixed(1)} : 1
              </div>
            </div>
          </div>
        </div>

        <div className="col">
          <div className="field">
            <span className="field-label">色阶</span>
            <div className="swatch-grid">
              {shades.map((shade) => (
                <button
                  key={shade.label + shade.hex}
                  type="button"
                  className="swatch"
                  style={{ background: shade.hex }}
                  onClick={() => setHex(shade.hex)}
                  title={shade.hex}
                >
                  {shade.hex.replace('#', '')}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">可读性</span>
            <div className="list-clean">
              <div className="list-row">
                <span style={{ width: 78, color: 'var(--dim)', fontSize: 11 }}>此色 / 黑底</span>
                <span className="mono">{onBlack.toFixed(2)} : 1</span>
                <span className="badge ok" style={{ marginLeft: 'auto' }}>
                  {onBlack >= 7 ? 'AAA' : onBlack >= 4.5 ? 'AA' : '不足'}
                </span>
              </div>
              <div className="list-row">
                <span style={{ width: 78, color: 'var(--dim)', fontSize: 11 }}>此色 / 白底</span>
                <span className="mono">{onWhite.toFixed(2)} : 1</span>
                <span className="badge ok" style={{ marginLeft: 'auto' }}>
                  {onWhite >= 7 ? 'AAA' : onWhite >= 4.5 ? 'AA' : '不足'}
                </span>
              </div>
            </div>
          </div>

          <div className="hint-line" style={{ paddingLeft: 0 }}>
            <Palette size={11} />
            点击色块可直接取色，复制 HEX 用于 CSS
          </div>
        </div>
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'color',
  name: '颜色工具',
  description: 'HEX / RGB / HSL 互转，自动生成色阶并检查对比度（AA / AAA）。',
  category: 'image',
  icon: Palette,
  tags: ['HEX', '对比度'],
  keywords: ['颜色', 'color', 'hex', 'rgb', 'hsl', '对比度', '色阶'],
  component: ColorTool,
}

export default tool
