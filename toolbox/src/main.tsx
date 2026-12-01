import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import { AppProvider } from './store'
import { toast } from './lib/toast'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider>
      {/* HashRouter：Electron 以 file:// 加载时 history 路由会 404 */}
      <HashRouter>
        <App />
      </HashRouter>
    </AppProvider>
  </StrictMode>,
)

// 热更新提示：修改任意 tsx / css 保存后，右上角会看到状态，底部弹一条提示
if (import.meta.hot) {
  import.meta.hot.on('vite:afterUpdate', () => {
    toast('已热更新 · 页面状态保留', 'accent')
  })
}
