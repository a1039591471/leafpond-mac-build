import { useMemo } from 'react'
import { Type } from 'lucide-react'
import type { ToolModule } from '../../types'
import { CopyButton, Stat } from '../../components/ui'
import { usePersistentState } from '../../lib/persist'

const DEFAULT_TEXT =
  '鲤鱼池工具箱是一个本地运行的小工具集合。\n所有处理都在浏览器里完成，不会上传任何内容。\n\n把常用的琐碎操作收进一个页面，省下切窗口的时间。'

function TextStatsTool() {
  const [text, setText] = usePersistentState('text-stats:text', DEFAULT_TEXT)

  const stats = useMemo(() => {
    const chars = [...text].length
    const noSpace = [...text.replace(/\s/g, '')].length
    const lines = text ? text.split(/\r?\n/).length : 0
    const paragraphs = text.split(/\n\s*\n/).filter((block) => block.trim()).length
    const words = text.trim() ? text.trim().split(/\s+/).length : 0
    const bytes = new TextEncoder().encode(text).length
    const minutes = Math.max(0.1, chars / 400)
    const han = (text.match(/[\u4e00-\u9fa5]/g) ?? []).length
    return { chars, noSpace, lines, paragraphs, words, bytes, minutes, han }
  }, [text])

  const frequency = useMemo(() => {
    const map = new Map<string, number>()
    for (const char of text) {
      if (/\s/.test(char)) continue
      map.set(char, (map.get(char) ?? 0) + 1)
    }
    const sorted = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
    const max = sorted[0]?.[1] ?? 1
    return { sorted, max }
  }, [text])

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="stat-grid">
        <Stat label="字符数" value={stats.chars} />
        <Stat label="不含空格" value={stats.noSpace} />
        <Stat label="汉字" value={stats.han} />
        <Stat label="词数" value={stats.words} />
        <Stat label="行数" value={stats.lines} />
        <Stat label="段落" value={stats.paragraphs} />
        <Stat label="UTF-8 字节" value={stats.bytes} />
        <Stat label="阅读时长" value={stats.minutes.toFixed(1)} unit="分钟" />
      </div>

      <div className="split">
        <div className="field">
          <span className="field-label">
            文本
            <span style={{ marginLeft: 'auto' }}>{text && <CopyButton value={text} />}</span>
          </span>
          <textarea
            className="textarea"
            style={{ minHeight: 300, fontFamily: 'var(--font-sans)', fontSize: 13.5 }}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="把文本粘贴到这里…"
          />
        </div>

        <div className="field">
          <span className="field-label">
            字符频率
            <span className="hint">Top 10（忽略空白）</span>
          </span>
          <div className="bars" style={{ paddingTop: 4 }}>
            {frequency.sorted.length === 0 ? (
              <div className="empty-hint">输入文本后统计</div>
            ) : (
              frequency.sorted.map(([char, count]) => (
                <div className="bar-row" key={char}>
                  <span className="mono" style={{ textAlign: 'center', color: 'var(--text)' }}>
                    {char}
                  </span>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{ width: `${Math.max(4, (count / frequency.max) * 100)}%` }}
                    />
                  </div>
                  <span className="mono" style={{ textAlign: 'right' }}>
                    {count}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="empty-hint" style={{ marginTop: 14, textAlign: 'left' }}>
            <div className="row" style={{ gap: 6 }}>
              <Type size={12} />
              预计阅读 {stats.minutes.toFixed(1)} 分钟 · 约 {Math.ceil(stats.chars / 400)} 屏
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'text-stats',
  name: '文本统计',
  description: '字符、汉字、词数、行数、字节数与阅读时长，附字符频率 Top 10。',
  category: 'text',
  icon: Type,
  tags: ['统计', '字数'],
  keywords: ['字数', '统计', '文本', '字符', '阅读'],
  component: TextStatsTool,
}

export default tool
