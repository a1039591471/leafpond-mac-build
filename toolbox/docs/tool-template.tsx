import { Wrench } from 'lucide-react'
import type { ToolModule } from '../types'

/**
 * 这是工具模板，复制到 src/tools/<你的工具 id>/index.tsx 后改一改即可。
 * 注意：模板放在 docs/ 下，不会进入 src/tools 的自动注册。
 */
function TemplateTool() {
  return (
    <div className="panel">
      <div className="row">
        <Wrench size={16} style={{ color: 'var(--accent)' }} />
        <strong>我的工具</strong>
      </div>
      <p className="muted" style={{ marginTop: 8 }}>
        把 UI 写在 component 里，需要使用 Button / CopyButton / Segmented / Field / Stat
        时从 components/ui 引入。
      </p>
    </div>
  )
}

const tool: ToolModule = {
  id: 'template',
  name: '工具名称',
  description: '一句话说明这个工具做什么，会显示在卡片上。',
  category: 'util', // text | dev | image | util
  icon: Wrench,
  tags: ['标签1', '标签2'],
  keywords: ['搜索关键词', '拼音', 'alias'],
  component: TemplateTool,
}

export default tool
