import { useCallback, useEffect, useState } from 'react'
import { Copy, Fingerprint, RefreshCw } from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button, CopyButton, Field } from '../../components/ui'
import { copyText } from '../../lib/clipboard'
import { usePersistentState } from '../../lib/persist'

function uuidv4(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function UuidTool() {
  const [count, setCount] = usePersistentState('uuid:count', 5)
  const [upper, setUpper] = usePersistentState('uuid:upper', false)
  const [hyphens, setHyphens] = usePersistentState('uuid:hyphens', true)
  const [items, setItems] = useState<string[]>([])

  const generate = useCallback(() => {
    const list = Array.from({ length: Math.min(50, Math.max(1, count)) }, () => {
      let id = uuidv4()
      if (!hyphens) id = id.replace(/-/g, '')
      if (upper) id = id.toUpperCase()
      return id
    })
    setItems(list)
  }, [count, upper, hyphens])

  useEffect(() => {
    generate()
  }, [generate])

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="toolbar">
        <Field label="数量" className="grow" style={{ maxWidth: 160 }}>
          <input
            type="number"
            min={1}
            max={50}
            className="input mono"
            value={count}
            onChange={(event) => setCount(Number(event.target.value) || 1)}
          />
        </Field>

        <button
          type="button"
          className={`chip-btn ${upper ? 'active' : ''}`}
          onClick={() => setUpper((prev) => !prev)}
        >
          大写
        </button>
        <button
          type="button"
          className={`chip-btn ${hyphens ? 'active' : ''}`}
          onClick={() => setHyphens((prev) => !prev)}
        >
          带连字符
        </button>

        <div style={{ flex: 1 }} />

        <Button variant="primary" onClick={generate}>
          <RefreshCw size={14} />
          重新生成
        </Button>
        <Button onClick={() => copyText(items.join('\n'), `已复制 ${items.length} 个 UUID`)}>
          <Copy size={14} />
          复制全部
        </Button>
      </div>

      <div className="list-clean">
        {items.map((id, index) => (
          <div className="list-row" key={`${id}-${index}`}>
            <span className="dim mono" style={{ width: 26, fontSize: 11 }}>
              {String(index + 1).padStart(2, '0')}
            </span>
            <span className="mono" style={{ fontSize: 12.5, wordBreak: 'break-all' }}>
              {id}
            </span>
            <span style={{ marginLeft: 'auto' }}>
              <CopyButton value={id} label="" />
            </span>
          </div>
        ))}
      </div>

      <div className="hint-line" style={{ paddingLeft: 0 }}>
        <Fingerprint size={11} />
        v4 随机 UUID，由 crypto.getRandomValues 生成，约 2^122 种可能
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'uuid',
  name: 'UUID 生成器',
  description: '批量生成 v4 UUID，可切换大写与连字符，一键复制全部。',
  category: 'util',
  icon: Fingerprint,
  tags: ['UUID', '随机'],
  keywords: ['uuid', 'guid', '随机', 'id'],
  component: UuidTool,
}

export default tool
