import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDownToLine, CheckCircle2, DownloadCloud, RefreshCw, RotateCcw, X } from 'lucide-react'
import { bridge, isDesktop, type UpdateCheckResult, type UpdateProgress } from '../lib/desktop'
import { Button } from './ui'

type Phase = 'idle' | 'checking' | 'ready' | 'downloading' | 'downloaded' | 'applying' | 'uptodate' | 'error'

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

export function UpdateDialog({
  open,
  onClose,
  initialResult,
}: {
  open: boolean
  onClose: () => void
  initialResult?: UpdateCheckResult | null
}) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [result, setResult] = useState<UpdateCheckResult | null>(null)
  const [progress, setProgress] = useState<UpdateProgress | null>(null)
  const [message, setMessage] = useState('')

  const check = useCallback(async () => {
    if (!bridge) return
    setPhase('checking')
    setMessage('')
    const checked = await bridge.checkUpdate()
    if (checked.error) {
      setPhase('error')
      setMessage(checked.error)
      return
    }
    setResult(checked)
    setPhase(checked.hasUpdate ? 'ready' : 'uptodate')
  }, [])

  useEffect(() => {
    if (!open) return
    setProgress(null)
    setMessage('')
    if (initialResult) {
      // 启动时自动检查已有结果，直接展示，不重复请求
      setResult(initialResult)
      setPhase(initialResult.hasUpdate ? 'ready' : 'uptodate')
    } else {
      setPhase('idle')
      setResult(null)
      if (isDesktop) void check()
    }
    return bridge?.onUpdateProgress((payload) => {
      setProgress(payload)
      if (payload.phase === 'downloaded') setPhase('downloaded')
      if (payload.phase === 'applying') setPhase('applying')
    })
  }, [open, check, initialResult])

  const download = async () => {
    if (!bridge) return
    setPhase('downloading')
    setProgress(null)
    const res = await bridge.downloadUpdate()
    if (res.error) {
      setPhase('error')
      setMessage(res.error)
      return
    }
    setPhase('downloaded')
  }

  const apply = async () => {
    if (!bridge) return
    setPhase('applying')
    setMessage('正在替换文件，应用即将重启…')
    const res = await bridge.applyUpdate()
    if (res.error) {
      setPhase('error')
      setMessage(res.error)
    }
  }

  const percent = progress?.percent ?? (phase === 'downloaded' ? 100 : 0)
  const title = useMemo(() => {
    if (!isDesktop) return '浏览器模式'
    if (phase === 'checking') return '正在检查更新…'
    if (phase === 'ready') return `发现新版本 ${result?.latest}`
    if (phase === 'downloading') return '正在下载增量包'
    if (phase === 'downloaded') return '更新已就绪'
    if (phase === 'applying') return '正在应用更新'
    if (phase === 'uptodate') return '已经是最新版本'
    if (phase === 'error') return '更新失败'
    return '应用更新'
  }, [phase, result, isDesktop])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose()
          }}
        >
          <motion.div
            className="modal"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <header className="modal-head">
              <div>
                <div className="modal-title">{title}</div>
                <div className="modal-sub">
                  {isDesktop && bridge ? '桌面端 · 增量更新 · 局域网优先' : '请从桌面端应用内检查更新'}
                </div>
              </div>
              <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
                <X size={15} />
              </button>
            </header>

            <div className="modal-body">
              {!isDesktop && (
                <div className="empty-hint" style={{ textAlign: 'left', lineHeight: 1.8 }}>
                  当前页面运行在浏览器里，没有更新通道。安装版（<code className="mono">LiyuchiToolbox.exe</code>）会读取
                  <code className="mono"> manifest.json</code>，只下载变化的文件。
                </div>
              )}

              {isDesktop && result && (
                <>
                  <div className="row" style={{ gap: 8 }}>
                    <span className={`status-chip ${result.route === 'lan' ? 'succeeded' : 'running'}`}>
                      {result.route === 'lan' ? '局域网线路' : result.route === 'wan' ? '外网线路' : '指定线路'}
                    </span>
                    <span className="dim mono" style={{ fontSize: 11 }}>
                      {result.feed ?? result.manifestUrl}
                    </span>
                    <span className="dim" style={{ fontSize: 11, marginLeft: 'auto' }}>
                      每次检查都会先探测局域网
                    </span>
                  </div>

                  <div className="update-versions">
                    <div className="stat">
                      <div className="stat-label">当前版本</div>
                      <div className="stat-value" style={{ fontSize: 18 }}>
                        {result.current}
                      </div>
                    </div>
                    <div className="update-arrow">→</div>
                    <div className="stat">
                      <div className="stat-label">最新版本</div>
                      <div className="stat-value" style={{ fontSize: 18, color: 'var(--accent-2)' }}>
                        {result.latest}
                      </div>
                    </div>
                    <div className="stat">
                      <div className="stat-label">本次需要下载</div>
                      <div className="stat-value" style={{ fontSize: 18 }}>
                        {result.changed.length} 个文件
                        <small>{kb(result.totalBytes)}</small>
                      </div>
                    </div>
                  </div>

                  {result.notes && <div className="update-notes">{result.notes}</div>}

                  {result.changed.length > 0 && (
                    <div className="update-files">
                      {result.changed.slice(0, 6).map((file) => (
                        <div className="update-file" key={file.path}>
                          <span className="mono">{file.path}</span>
                          <span className="dim">{kb(file.size)}</span>
                        </div>
                      ))}
                      {result.changed.length > 6 && (
                        <div className="update-file dim">…还有 {result.changed.length - 6} 个文件</div>
                      )}
                    </div>
                  )}
                </>
              )}

              {(phase === 'downloading' || phase === 'downloaded' || phase === 'applying') && (
                <div className="progress-wrap">
                  <div className="progress">
                    <div className="progress-fill" style={{ width: `${Math.min(100, percent)}%` }} />
                  </div>
                  <div className="progress-meta">
                    <span>{Math.round(percent)}%</span>
                    <span className="dim">
                      {progress?.file ? progress.file : phase === 'applying' ? '应用文件…' : '准备中…'}
                    </span>
                  </div>
                </div>
              )}

              {phase === 'uptodate' && (
                <div className="update-ok">
                  <CheckCircle2 size={16} /> 当前已是最新版本，无需更新。
                </div>
              )}

              {phase === 'error' && <div className="error-text">{message || '未知错误'}</div>}
            </div>

            <footer className="modal-foot">
              <span className="dim" style={{ fontSize: 11 }}>
                只下载变化的文件 · 覆盖前自动备份
              </span>
              <div className="row" style={{ marginLeft: 'auto' }}>
                {phase === 'ready' && (
                  <Button variant="primary" onClick={download}>
                    <DownloadCloud size={14} /> 下载并安装
                  </Button>
                )}
                {phase === 'downloaded' && (
                  <Button variant="primary" onClick={apply}>
                    <RotateCcw size={14} /> 重启并应用
                  </Button>
                )}
                {phase === 'downloading' && (
                  <Button disabled>
                    <ArrowDownToLine size={14} /> 下载中…
                  </Button>
                )}
                {phase === 'applying' && (
                  <Button disabled>
                    <RotateCcw size={14} /> 应用中…
                  </Button>
                )}
                {(phase === 'idle' || phase === 'uptodate' || phase === 'error') && (
                  <Button onClick={check}>
                    <RefreshCw size={14} /> 重新检查
                  </Button>
                )}
                {phase === 'checking' && (
                  <Button disabled>
                    <RefreshCw size={14} /> 检查中…
                  </Button>
                )}
              </div>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
