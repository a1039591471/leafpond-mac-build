export type ToastTone = 'default' | 'accent' | 'error'

export interface ToastMessage {
  id: number
  text: string
  tone: ToastTone
}

type Listener = (message: ToastMessage) => void

const listeners = new Set<Listener>()
let seq = 0

export function toast(text: string, tone: ToastTone = 'default') {
  const message: ToastMessage = { id: ++seq, text, tone }
  for (const listener of listeners) listener(message)
}

export function subscribeToast(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
