import { Route, Routes } from 'react-router-dom'
import { Shell } from './components/Shell'
import { CommandPalette } from './components/CommandPalette'
import { Toaster } from './components/Toaster'
import { UpdateBanner } from './components/UpdateBanner'
import { Home } from './pages/Home'
import { ToolPage } from './pages/ToolPage'
import { Tasks } from './pages/Tasks'
import { Components } from './pages/Components'
import { QuickSearch } from './pages/QuickSearch'
import { FileSearchTool } from './tools/file-search'
import { ExplorerTool } from './tools/explorer'
import { IS_EXT } from './lib/ext'
import { ExtSettings } from './pages/ExtSettings'

export default function App() {
  return (
    <>
      <UpdateBanner />
      <Routes>
        <Route path="quick" element={<QuickSearch />} />
        {/* ★ 2026-11-29：这两个是窗口入口，依赖 Electron 主进程；扩展里没有，不注册 */}
        {!IS_EXT && (
          <Route
            path="file-search-window"
            element={
              <div className="tool-fullbleed">
                <FileSearchTool />
              </div>
            }
          />
        )}
        {!IS_EXT && (
          <Route
            path="explorer-window"
            element={
              <div className="explorer-window">
                <ExplorerTool />
              </div>
            }
          />
        )}
        <Route
          path="tool-window/:id"
          element={
            <div className="tool-window">
              <ToolPage standalone />
            </div>
          }
        />
        <Route element={<Shell />}>
          <Route index element={<Home />} />
          {/* ★ 2026-11-12：「全部模块」独立成一条路由（首页默认是「我的板块」）。
              老收藏夹页 /favorites 保留别名，指向同一页。 */}
          <Route path="all" element={<Home />} />
          <Route path="favorites" element={<Home />} />
          <Route path="tasks" element={<Tasks />} />
          <Route path="components" element={<Components />} />
          <Route path="settings" element={<ExtSettings />} />
          <Route path="t/:id" element={<ToolPage />} />
          <Route path="*" element={<ToolPage />} />
        </Route>
      </Routes>
      <CommandPalette />
      <Toaster />
    </>
  )
}
