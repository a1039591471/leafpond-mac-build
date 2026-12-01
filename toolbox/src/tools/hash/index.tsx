import { useEffect, useRef, useState } from 'react'
import { Fingerprint, FileUp, ShieldCheck, ShieldX } from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button, CopyButton, Field, Segmented } from '../../components/ui'
import { usePersistentState } from '../../lib/persist'

type Algo = 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512'

const ALGOS: { value: Algo; label: string }[] = [
  { value: 'SHA-256', label: 'SHA-256' },
  { value: 'SHA-1', label: 'SHA-1' },
  { value: 'SHA-384', label: 'SHA-384' },
  { value: 'SHA-512', label: 'SHA-512' },
]

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function HashTool() {
  const [mode, setMode] = usePersistentState<'text' | 'file'>('hash:mode', 'text')
  const [algo, setAlgo] = usePersistentState<Algo>('hash:algo', 'SHA-256')
  const [text, setText] = usePersistentState('hash:text', '鲤鱼池工具箱')
  const [hash, setHash] = useState('')
  const [busy, setBusy] = useState(false)
  const [upper, setUpper] = usePersistentState('hash:upper', false)
  const [expect, setExpect] = usePersistentState('hash:expect', '')
  const [fileName, setFileName] = useState('')
  const [fileSize, setFileSize] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    if (mode !== 'text' || !text) {
      if (mode === 'text') setHash('')
      return
    }
    setBusy(true)
    crypto.subtle
      .digest(algo, new TextEncoder().encode(text))
      .then((buffer) => {
        if (!cancelled) setHash(toHex(buffer))
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [text, algo, mode])

  const digestFile = async (file: File) => {
    setFileName(file.name)
    setFileSize(file.size)
    setBusy(true)
    try {
      const buffer = await file.arrayBuffer()
      const digest = await crypto.subtle.digest(algo, buffer)
      setHash(toHex(digest))
    } finally {
      setBusy(false)
    }
  }

  const shown = upper ? hash.toUpperCase() : hash
  const matched = expect.trim()
    ? shown.toLowerCase() === expect.trim().toLowerCase()
    : null

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="toolbar">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'text', label: '文本' },
            { value: 'file', label: '文件' },
          ]}
        />
        <Segmented value={algo} onChange={setAlgo} options={ALGOS} />
        <button
          type="button"
          className={`chip-btn ${upper ? 'active' : ''}`}
          onClick={() => setUpper((prev) => !prev)}
        >
          大写
        </button>
        <div style={{ flex: 1 }} />
        <span className="badge">{busy ? '计算中…' : 'Web Crypto · 本机计算'}</span>
      </div>

      {mode === 'text' ? (
        <Field label="输入文本" hint={`${new TextEncoder().encode(text).length} bytes`}>
          <textarea
            className="textarea"
            style={{ minHeight: 160 }}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="输入要计算哈希的文本"
          />
        </Field>
      ) : (
        <Field label="选择文件" hint="大文件也只在本机读取">
          <div
            className="output"
            style={{ minHeight: 120, display: 'grid', placeItems: 'center', borderStyle: 'dashed', cursor: 'pointer' }}
            onClick={() => fileRef.current?.click()}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault()
              const file = event.dataTransfer.files?.[0]
              if (file) void digestFile(file)
            }}
          >
            {fileName ? (
              <div className="mono" style={{ fontSize: 12 }}>
                {fileName} · {(fileSize / 1024).toFixed(1)} KB
              </div>
            ) : (
              <div style={{ color: 'var(--muted)', textAlign: 'center' }}>
                <FileUp size={22} style={{ color: 'var(--accent)' }} />
                <div style={{ marginTop: 6 }}>点击或拖入文件</div>
              </div>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void digestFile(file)
            }}
          />
        </Field>
      )}

      <div className="field">
        <span className="field-label">
          {algo} 摘要
          <span style={{ marginLeft: 'auto' }}>{shown && <CopyButton value={shown} />}</span>
        </span>
        <div className="output mono" style={{ minHeight: 58, wordBreak: 'break-all' }}>
          {shown || <span className="dim">等待输入…</span>}
        </div>
      </div>

      <div className="field">
        <span className="field-label">
          校验 <span className="hint">粘贴expected摘要对比</span>
        </span>
        <div className="row">
          <input
            className="input mono"
            value={expect}
            onChange={(event) => setExpect(event.target.value)}
            placeholder="粘贴期望的哈希值"
            spellCheck={false}
          />
          {matched === true && (
            <span className="badge ok">
              <ShieldCheck size={12} /> 一致
            </span>
          )}
          {matched === false && (
            <span className="badge err">
              <ShieldX size={12} /> 不一致
            </span>
          )}
        </div>
      </div>

      <div className="row">
        <Button
          variant="ghost"
          onClick={() => {
            setExpect('')
            setText('')
            setHash('')
            setFileName('')
          }}
        >
          <Fingerprint size={14} />
          重置
        </Button>
        <span className="dim" style={{ fontSize: 11 }}>
          SHA-1 仅用于兼容老系统，新场景请用 SHA-256
        </span>
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'hash',
  name: '哈希计算',
  description: 'SHA-1 / SHA-256 / SHA-384 / SHA-512，文本与文件都支持，可粘贴对比校验。',
  category: 'dev',
  icon: Fingerprint,
  tags: ['SHA-256', '校验'],
  keywords: ['hash', 'sha', 'md5', '摘要', '校验'],
  component: HashTool,
}

export default tool
