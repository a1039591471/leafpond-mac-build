import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Braces, CheckCircle2, Eraser, FileJson, Minimize2, Wand2 } from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button, CopyButton } from '../../components/ui'
import { usePersistentState } from '../../lib/persist'

const SAMPLE = `{
  "project": "liyuchi-toolbox",
  "version": "0.3.1",
  "tools": ["json", "hash", "regex"],
  "meta": { "author": "yuan", "stars": 128, "openSource": true },
  "tags": null
}`

function renderJson(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern =
    /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g
  let last = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    if (match[1]) {
      nodes.push(
        <span key={key++} className={match[2] ? 'tok-key' : 'tok-str'}>
          {match[1]}
        </span>,
      )
      if (match[2]) nodes.push(match[2])
    } else if (match[3]) {
      nodes.push(
        <span key={key++} className={match[3] === 'null' ? 'tok-null' : 'tok-bool'}>
          {match[3]}
        </span>,
      )
    } else if (match[4]) {
      nodes.push(
        <span key={key++} className="tok-num">
          {match[4]}
        </span>,
      )
    }
    last = pattern.lastIndex
  }
  nodes.push(text.slice(last))
  return nodes
}

function JsonTool() {
  const [input, setInput] = usePersistentState('json:input', SAMPLE)
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState<'idle' | 'ok'>('idle')

  const run = (mode: 'format' | 'minify' | 'validate') => {
    try {
      const parsed = JSON.parse(input)
      setError('')
      setStatus('ok')
      if (mode === 'validate') {
        setOutput('')
        return
      }
      setOutput(mode === 'format' ? JSON.stringify(parsed, null, 2) : JSON.stringify(parsed))
    } catch (err) {
      setStatus('idle')
      setOutput('')
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const highlighted = useMemo(() => (output ? renderJson(output) : null), [output])

  // 首次进入自动格式化示例，打开即有内容
  useEffect(() => {
    run('format')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="toolbar">
        <Button variant="primary" onClick={() => run('format')}>
          <Wand2 size={14} />
          格式化
        </Button>
        <Button onClick={() => run('minify')}>
          <Minimize2 size={14} />
          压缩
        </Button>
        <Button onClick={() => run('validate')}>
          <CheckCircle2 size={14} />
          校验
        </Button>
        <Button variant="ghost" onClick={() => setInput(SAMPLE)}>
          <FileJson size={14} />
          示例
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setInput('')
            setOutput('')
            setError('')
            setStatus('idle')
          }}
        >
          <Eraser size={14} />
          清空
        </Button>
        <div style={{ flex: 1 }} />
        {status === 'ok' && <span className="badge ok">JSON 合法</span>}
        {error && <span className="badge err">解析失败</span>}
      </div>

      <div className="split">
        <div className="field">
          <span className="field-label">
            输入 <span className="hint">粘贴 JSON，Ctrl+Enter 格式化</span>
          </span>
          <textarea
            className="textarea"
            style={{ minHeight: 420 }}
            value={input}
            spellCheck={false}
            placeholder='{ "hello": "world" }'
            onChange={(event) => {
              setInput(event.target.value)
              setStatus('idle')
            }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                run('format')
              }
            }}
          />
        </div>

        <div className="field">
          <span className="field-label">
            结果 <span className="hint">语法高亮 · 只读</span>
            <span style={{ marginLeft: 'auto' }}>
              {output && <CopyButton value={output} />}
            </span>
          </span>
          <div className="output" style={{ minHeight: 420, maxHeight: 420 }}>
            {error ? (
              <span className="error-text">{error}</span>
            ) : output ? (
              highlighted
            ) : (
              <span className="dim">格式化结果会出现在这里</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'json',
  name: 'JSON 工具',
  description: '格式化、压缩、校验 JSON，支持语法高亮与错误定位。',
  category: 'dev',
  icon: Braces,
  tags: ['JSON', '格式化'],
  keywords: ['json', '格式化', '压缩', '校验'],
  component: JsonTool,
}

export default tool
