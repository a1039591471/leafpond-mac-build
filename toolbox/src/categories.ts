import { Braces, Image, Type, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { CategoryId } from './types'

export interface Category {
  id: CategoryId
  name: string
  tint: string
  icon: LucideIcon
}

export const CATEGORIES: Category[] = [
  { id: 'text', name: '文本', tint: 'var(--c-text)', icon: Type },
  { id: 'dev', name: '开发', tint: 'var(--c-dev)', icon: Braces },
  { id: 'image', name: '图像', tint: 'var(--c-image)', icon: Image },
  { id: 'util', name: '实用', tint: 'var(--c-util)', icon: Wrench },
]

export const categoryOf = (id: CategoryId): Category =>
  CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[0]
