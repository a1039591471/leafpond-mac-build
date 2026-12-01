import type { ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'

export type CategoryId = 'text' | 'dev' | 'image' | 'util'

export interface ToolModule {
  /** 全局唯一 id，同时作为路由 /t/:id */
  id: string
  name: string
  description: string
  category: CategoryId
  icon: LucideIcon
  /** 卡片右下角展示的技术标签，如 "JSON"、"SHA-256" */
  tags?: string[]
  /** 额外搜索关键词 */
  keywords?: string[]
  /** 全屏插件：隐藏工具页头部，内容占满内容区 */
  fullBleed?: boolean
  component: ComponentType
}
