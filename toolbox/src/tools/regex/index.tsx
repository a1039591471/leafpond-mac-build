import { useMemo } from 'react'
import { Regex, Replace, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ToolModule } from '../../types'
import { CopyButton, Field } from '../../components/ui'
import { usePersistentState } from '../../lib/persist'

const FLAGS = ['g', 'i', 'm', 's', 'u'] as const
type Flag = (typeof FLAGS)[number]

interface MatchInfo {
  value: string
  index: number
  groups: string[]
}

function RegexTool() {
  const [pattern, setPattern] = usePersistentState('regex:pattern', '(\\w+)@(\\w+\\.\\w+)')
  const [flags, setFlags] = usePersistentState<Flag[]>('regex:flags', ['g'])
  const [text, setText] = usePersistentState(
    'regex:text',
    '联系 alice@example.com 或 bob@test.org，无效的 foo@bar 也可以匹配。',
  )
  const [replacement, setReplacement] = usePersistentState('regex:replacement', '[$1]')

  const { regex, error } = useMemo(() => {
    try {
      return { regex: new RegExp(pattern, flags.join('')), error: '' }
    } catch (err) {
      return { regex: null, error: err instanceof Error ? err.message : String(err) }
    }
  }, [pattern, flags])

  const matches = useMemo<MatchInfo[]>(() => {
    if (!regex || !text) return []
    const effective = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`)
    const found: MatchInfo[] = []
    let match: RegExpExecArray | null
    let guard = 0
    while ((match = effective.exec(text)) && guard < 2000) {
      found.push({
        value: match[0],
        index: match.index,
        groups: match.slice(1).map((group) => group ?? ''),
      })
      if (match[0] === '') effective.lastIndex += 1
      guard += 1
    }
    return found
  }, [regex, text])

  const highlighted = useMemo<ReactNode[]>(() => {
    if (!regex || !text) return [text]
    if (matches.length === 0) return [text]
    const nodes: ReactNode[] = []
    let cursor = 0
    matches.forEach((match, i) => {
      if (match.index > cursor) nodes.push(text.slice(cursor, match.index))
      nodes.push(
        <mark className="hl" key={i}>
          {match.value}
        </mark>,
      )
      cursor = match.index + match.value.length
    })
    nodes.push(text.slice(cursor))
    return nodes
  }, [regex, text, matches])

  const replaced = useMemo(() => {
    if (!regex || !text) return ''
    try {
      return text.replace(new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`), replacement)
    } catch {
      return ''
    }
  }, [regex, text, replacement])

  const toggleFlag = (flag: Flag) => {
    setFlags((prev) => (prev.includes(flag) ? prev.filter((item) => item !== flag) : [...prev, flag]))
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="field">
        <span className="field-label">
          正则表达式
          <span className="hint">JavaScript 语法</span>
        </span>
        <div className="row">
          <span className="mono dim" style={{ fontSize: 16 }}>
            /
          </span>
          <input
            className="input mono"
            value={pattern}
            onChange={(event) => setPattern(event.target.value)}
            placeholder="(\\w+)@(\\w+\\.\\w+)"
            spellCheck={false}
            style={{ fontSize: 13 }}
          />
          <span className="mono dim" style={{ fontSize: 16 }}>
            /
          </span>
          <div className="row" style={{ gap: 4 }}>
            {FLAGS.map((flag) => (
              <button
                key={flag}
                type="button"
                className={`chip-btn ${flags.includes(flag) ? 'active' : ''}`}
                style={{ width: 30, padding: 0, justifyContent: 'center', fontFamily: 'var(--font-mono)' }}
                onClick={() => toggleFlag(flag)}
                title={flag}
              >
                {flag}
              </button>
            ))}
          </div>
        </div>
        {error && <span className="error-text">{error}</span>}
      </div>

      <div className="split">
        <Field label="测试文本" hint={`${matches.length} 处匹配`}>
          <textarea
            className="textarea"
            style={{ minHeight: 220 }}
            value={text}
            onChange={(event) => setText(event.target.value)}
            spellCheck={false}
          />
        </Field>

        <div className="field">
          <span className="field-label">
            高亮预览
            <span className="hint">命中的片段会标出来</span>
          </span>
          <div className="output" style={{ minHeight: 220, maxHeight: 220 }}>
            {highlighted}
          </div>
        </div>
      </div>

      <div className="split">
        <div className="field">
          <span className="field-label">
            匹配详情
            <span className="hint">支持捕获组 $1…</span>
          </span>
          <div className="match-list">
            {matches.length === 0 ? (
              <div className="empty-hint">没有匹配</div>
            ) : (
              matches.slice(0, 100).map((match, index) => (
                <div className="match-item" key={index}>
                  <span className="idx">#{index + 1}</span>
                  <span>{match.value}</span>
                  {match.groups.length > 0 && (
                    <span className="dim" style={{ marginLeft: 'auto' }}>
                      {match.groups.map((group, i) => `$${i + 1}=${group}`).join('  ')}
                    </span>
                  )}
                  <span className="idx">@{match.index}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="field">
          <span className="field-label">
            替换
            <span style={{ marginLeft: 'auto' }}>{replaced && <CopyButton value={replaced} />}</span>
          </span>
          <input
            className="input mono"
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
            placeholder="[$1]"
          />
          <div className="output" style={{ minHeight: 120 }}>
            {replaced || <span className="dim">替换结果</span>}
          </div>
        </div>
      </div>

      <div className="hint-line" style={{ paddingLeft: 0 }}>
        <Sparkles size={11} />
        常用：<code className="mono">\d</code> 数字 · <code className="mono">\w</code> 单词字符 ·{' '}
        <code className="mono">(?&lt;name&gt;…)</code> 命名捕获组
        <span style={{ marginLeft: 'auto' }} />
        <Replace size={11} /> 全局替换需勾选 g
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'regex',
  name: '正则测试',
  description: '实时高亮匹配、查看捕获组、预览替换结果，支持 g i m s u 标志。',
  category: 'text',
  icon: Regex,
  tags: ['RegExp', '匹配'],
  keywords: ['正则', 'regex', '匹配', '替换'],
  component: RegexTool,
}

export default tool
