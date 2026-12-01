import { toast } from './toast'

/** 复制到剪贴板，失败时回退到 textarea + execCommand。 */
export async function copyText(text: string, label = '已复制'): Promise<boolean> {
  if (!text) {
    toast('没有可复制的内容')
    return false
  }
  try {
    await navigator.clipboard.writeText(text)
    toast(label, 'accent')
    return true
  } catch {
    try {
      const el = document.createElement('textarea')
      el.value = text
      el.setAttribute('readonly', '')
      el.style.position = 'fixed'
      el.style.opacity = '0'
      document.body.appendChild(el)
      el.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(el)
      toast(ok ? label : '复制失败，请手动选择', ok ? 'accent' : 'error')
      return ok
    } catch {
      toast('复制失败，请手动选择', 'error')
      return false
    }
  }
}
