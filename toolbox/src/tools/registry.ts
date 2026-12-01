import type { ToolModule } from '../types'
import { IS_EXT, NATIVE_ONLY_TOOLS } from '../lib/ext'

/**
 * 工具自动注册：
 * 只要在 src/tools/<id>/index.tsx 里默认导出一个 ToolModule，
 * 保存后 Vite HMR 会立刻把它挂到列表里，不用改任何注册表。
 */
const modules = import.meta.glob<{ default: ToolModule }>('./*/index.tsx', {
  eager: true,
})

export const TOOLS: ToolModule[] = Object.values(modules)
  .map((m) => m.default)
  .filter(Boolean)
  // ★ 2026-11-29：浏览器扩展里没有 Electron 主进程 → 文件/命令/磁盘/视频类工具直接不出现
  //   （不是隐藏按钮，是根本不注册 —— 免得有人从地址栏手输 /t/explorer 进到半个空壳）
  .filter((t) => !(IS_EXT && NATIVE_ONLY_TOOLS.has(t.id)))
  .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))

export function getTool(id: string | undefined): ToolModule | undefined {
  if (!id) return undefined
  return TOOLS.find((t) => t.id === id)
}

export function searchTools(query: string): ToolModule[] {
  const q = query.trim().toLowerCase()
  if (!q) return TOOLS
  return TOOLS.filter((t) => {
    const haystack = [t.name, t.description, t.id, ...(t.tags ?? []), ...(t.keywords ?? [])]
      .join(' ')
      .toLowerCase()
    return q.split(/\s+/).every((part) => haystack.includes(part))
  })
}

export const countByCategory = () => {
  const map = new Map<string, number>()
  for (const tool of TOOLS) map.set(tool.category, (map.get(tool.category) ?? 0) + 1)
  return map
}
