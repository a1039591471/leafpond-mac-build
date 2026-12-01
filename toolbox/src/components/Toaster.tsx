import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { subscribeToast, type ToastMessage } from '../lib/toast'

export function Toaster() {
  const [items, setItems] = useState<ToastMessage[]>([])

  useEffect(() => {
    const unsubscribe = subscribeToast((message) => {
      setItems((prev) => [...prev.slice(-2), message])
      window.setTimeout(() => {
        setItems((prev) => prev.filter((item) => item.id !== message.id))
      }, 2200)
    })
    return unsubscribe
  }, [])

  return (
    <div className="toast-wrap">
      <AnimatePresence>
        {items.map((item) => (
          <motion.div
            key={item.id}
            className={`toast ${item.tone === 'accent' ? 'accent' : ''}`}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.2 }}
          >
            <span className="dot" style={item.tone === 'error' ? { background: 'var(--err)' } : undefined} />
            {item.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
