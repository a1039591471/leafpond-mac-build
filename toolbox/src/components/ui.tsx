import { useEffect, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { copyText } from '../lib/clipboard'

/* ---------------------------------- Button --------------------------------- */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'ghost' | 'danger'
  size?: 'default' | 'sm'
}

export function Button({
  variant = 'default',
  size = 'default',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const classes = ['btn', variant !== 'default' ? variant : '', size === 'sm' ? 'sm' : '', className]
    .filter(Boolean)
    .join(' ')
  return (
    <button className={classes} {...rest}>
      {children}
    </button>
  )
}

/* --------------------------------- CopyButton ------------------------------- */

export function CopyButton({
  value,
  label = '复制',
  className = '',
}: {
  value: string
  label?: string
  className?: string
}) {
  const [done, setDone] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  return (
    <button
      type="button"
      className={`copy-btn ${done ? 'done' : ''} ${className}`}
      onClick={async () => {
        const ok = await copyText(value)
        if (!ok) return
        setDone(true)
        timer.current = window.setTimeout(() => setDone(false), 1400)
      }}
      title={label}
    >
      {done ? <Check size={12} /> : <Copy size={12} />}
      {done ? '已复制' : label}
    </button>
  )
}

/* --------------------------------- Segmented -------------------------------- */

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={option.value === value}
          className={option.value === value ? 'on' : ''}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/* ----------------------------------- Field ---------------------------------- */

export function Field({
  label,
  hint,
  children,
  className = '',
  style,
}: {
  label: ReactNode
  hint?: ReactNode
  children: ReactNode
  className?: string
  style?: CSSProperties
}) {
  return (
    <label className={`field ${className}`} style={style}>
      <span className="field-label">
        {label}
        {hint ? <span className="hint">{hint}</span> : null}
      </span>
      {children}
    </label>
  )
}

/* ----------------------------------- Stat ----------------------------------- */

export function Stat({
  label,
  value,
  unit,
}: {
  label: ReactNode
  value: ReactNode
  unit?: string
}) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
    </div>
  )
}

/* ----------------------------------- Kbd ------------------------------------ */

export function Kbd({ children }: { children: ReactNode }) {
  return <span className="kbd">{children}</span>
}
