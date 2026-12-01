import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Film,
  FolderOpen,
  Loader2,
  Play,
  RefreshCw,
  X,
} from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button } from '../../components/ui'
import { usePersistentState } from '../../lib/persist'
import {
  bridge,
  type VideoConvertResult,
  type VideoOptions,
  type VideoProgress,
  type VideoResultItem,
  type VideoStatus,
} from '../../lib/desktop'

const QUALITY = [
  { id: 'high', label: '高画质' },
  { id: 'medium', label: '标准' },
  { id: 'low', label: '小体积' },
] as const

const HEIGHTS = [
  { value: 0, label: '保持原分辨率' },
  { value: 1080, label: '1080p' },
  { value: 720, label: '720p' },
  { value: 480, label: '480p' },
]

function fileName(file: string) {
  return file.split(/[\\/]/).pop() || file
}

export function VideoConvertTool() {
  const [status, setStatus] = useState<VideoStatus | null>(null)
  const [files, setFiles] = useState<string[]>([])
  const [format, setFormat] = usePersistentState('video-convert:format', 'mp4')
  const [quality, setQuality] = usePersistentState<'high' | 'medium' | 'low'>('video-convert:quality', 'medium')
  const [height, setHeight] = usePersistentState('video-convert:height', 0)
  const [hardware, setHardware] = usePersistentState('video-convert:hardware', true)
  const [copyMode, setCopyMode] = usePersistentState('video-convert:copy-mode', false)
  const [outputDir, setOutputDir] = usePersistentState('video-convert:output-dir', '')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<Record<string, VideoProgress>>({})
  const [results, setResults] = useState<VideoResultItem[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    void bridge?.video.status().then((info) => {
      setStatus(info)
      setHardware(Boolean(info.hardware?.type))
    })
    const off = bridge?.video.onProgress((item) => {
      setProgress((prev) => {
        const before = prev[item.file]
        return {
          ...prev,
          [item.file]: {
            ...before,
            ...item,
            // speed 事件不带 percent，不能把已有进度覆盖成 0
            percent: item.percent ?? before?.percent ?? 0,
          },
        }
      })
    })
    return () => off?.()
  }, [])

  const formats = status?.formats || []

  const addFiles = async () => {
    const picked = await bridge?.video.pickFiles()
    if (!picked?.length) return
    setFiles((prev) => [...new Set([...prev, ...picked])])
    setError('')
  }

  const pickOutput = async () => {
    const dir = await bridge?.video.pickOutput()
    if (dir) setOutputDir(dir)
  }

  const pickFfmpeg = async () => {
    const result = await bridge?.video.pickFfmpeg()
    if (result?.ok) setStatus(await bridge?.video.status() || null)
    else if (result?.error) setError(result.error)
  }

  const start = async () => {
    if (!bridge) return
    if (!files.length) {
      setError('请先选择要转换的视频')
      return
    }
    if (!status?.found) {
      setError('没有找到 FFmpeg，请先点上方「更换」选择 ffmpeg.exe')
      return
    }
    setRunning(true)
    setError('')
    setResults([])
    setProgress({})
    const options: VideoOptions = { format, quality, height, outputDir: outputDir || undefined, hardware, copy: copyMode }
    const result: VideoConvertResult = await bridge.video.convert({ files, options })
    setRunning(false)
    if (result.error) setError(result.error)
    if (result.results) {
      setResults(result.results)
      const failed = result.results.filter((entry) => !entry.ok)
      if (!result.error && failed.length) {
        setError(`${failed.length} 个文件失败：${failed[0].error || '未知错误'}`)
      }
    }
    if (result.canceled) setError('已取消（已完成的文件保留）')
  }

  const cancel = async () => {
    await bridge?.video.cancel()
  }

  const selectedFormat = useMemo(() => formats.find((item) => item.id === format), [formats, format])
  const doneCount = results.filter((item) => item.ok).length

  return (
    <div className="video-tool">
      <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <span className={`vc-dot ${status?.found ? 'ok' : 'off'}`} />
          <span style={{ fontSize: 12.5, fontWeight: 560 }}>FFmpeg</span>
          {status?.version && <span className="dim mono" style={{ fontSize: 11 }}>{status.version.slice(0, 70)}</span>}
          <Button size="sm" variant="ghost" style={{ marginLeft: 'auto' }} onClick={pickFfmpeg}>
            更换
          </Button>
        </div>
        <div className="dim mono" style={{ fontSize: 11, wordBreak: 'break-all' }}>
          {status?.path || '未找到 ffmpeg.exe，可点「更换」手动选择'}
          {status?.bundled ? '（内置）' : ''}
        </div>
      </div>

      <div className="panel" style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row" style={{ gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 560 }}>源文件</span>
          <span className="dim" style={{ fontSize: 11 }}>{files.length} 个</span>
          <Button size="sm" style={{ marginLeft: 'auto' }} onClick={addFiles} disabled={running}>
            选择视频
          </Button>
          {files.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setFiles([])} disabled={running}>
              清空
            </Button>
          )}
        </div>

        {files.length === 0 && <div className="empty-hint">选择要转换的视频/音频文件，支持多选。</div>}

        <div className="vc-files">
          {files.map((file) => {
            const item = progress[file]
            const result = results.find((entry) => entry.file === file)
            return (
              <div className="vc-file" key={file}>
                <Film size={14} className="vc-file-icon" />
                <div className="vc-file-main">
                  <div className="vc-file-name" title={file}>{fileName(file)}</div>
                  <div className="vc-file-path" title={file}>{file}</div>
                  {item && (
                    <div className="vc-bar">
                      <span style={{ width: `${item.percent ?? 0}%` }} />
                    </div>
                  )}
                  {result && !result.ok && (
                    <div className="vc-file-error" title={result.error}>{result.error || '转换失败'}</div>
                  )}
                </div>
                <div className="vc-file-state">
                  {result ? (
                    result.ok ? <CheckCircle2 size={14} className="vc-ok" /> : <AlertCircle size={14} className="vc-err" />
                  ) : item ? (
                    <span>{item.status === 'done' ? '完成' : item.speed ? `${item.percent ?? 0}% · ${item.speed}` : `${item.percent ?? 0}%`}</span>
                  ) : (
                    <span className="dim">等待</span>
                  )}
                </div>
                {result?.ok && result.output && (
                  <button type="button" className="vc-link" onClick={() => bridge?.video.reveal(result.output!)}>
                    <FolderOpen size={13} />
                  </button>
                )}
                {!running && (
                  <button type="button" className="vc-link" onClick={() => setFiles((prev) => prev.filter((entry) => entry !== file))}>
                    <X size={13} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>

      <div className="panel" style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 560 }}>转换设置</div>

        <label className="vc-setting">
          <span className="vc-setting-label">
            输出格式
            <small>{selectedFormat?.label || 'MP4'}</small>
          </span>
          <select className="input" value={format} onChange={(event) => setFormat(event.target.value)} disabled={running}>
            {formats.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </label>

        <div className="vc-setting">
          <span className="vc-setting-label">
            画质
            <small>H.264 CRF 18 / 23 / 28</small>
          </span>
          <div className="vc-seg">
            {QUALITY.map((item) => (
              <button
                key={item.id}
                type="button"
                className={quality === item.id ? 'active' : ''}
                onClick={() => setQuality(item.id)}
                disabled={running}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <label className="vc-setting">
          <span className="vc-setting-label">
            分辨率
            <small>按高度等比缩放</small>
          </span>
          <select className="input" value={height} onChange={(event) => setHeight(Number(event.target.value))} disabled={running}>
            {HEIGHTS.map((item) => (
              <option key={item.value} value={item.value}>{item.label}</option>
            ))}
          </select>
        </label>

        <div className="vc-setting">
          <span className="vc-setting-label">
            硬件加速
            <small>
              {status?.hardware?.type
                ? `${status.hardware.label} GPU 编码，快很多；画质略低于 CPU`
                : '未检测到可用的 GPU 编码器（NVENC / AMF / QSV）'}
            </small>
          </span>
          <label className="vc-switch">
            <input
              type="checkbox"
              className="switch"
              checked={hardware}
              disabled={!status?.hardware?.type || running}
              onChange={(event) => setHardware(event.target.checked)}
            />
            {hardware ? '开' : '关'}
          </label>
        </div>

        <div className="vc-setting">
          <span className="vc-setting-label">
            仅转封装
            <small>不重编码，秒完成；只适合 MP4 / MKV / MOV 之间换容器</small>
          </span>
          <label className="vc-switch">
            <input
              type="checkbox"
              className="switch"
              checked={copyMode}
              disabled={running}
              onChange={(event) => setCopyMode(event.target.checked)}
            />
            {copyMode ? '开' : '关'}
          </label>
        </div>

        <div className="vc-setting">
          <span className="vc-setting-label">
            输出目录
            <small>{outputDir || '与原文件同目录'}</small>
          </span>
          <div className="row" style={{ gap: 6 }}>
            <Button size="sm" variant="ghost" onClick={pickOutput} disabled={running}>选择</Button>
            {outputDir && (
              <Button size="sm" variant="ghost" onClick={() => setOutputDir('')} disabled={running}>默认</Button>
            )}
          </div>
        </div>
      </div>

      {error && <div className="vc-error">{error}</div>}

      <div className="vc-actions">
        {running ? (
          <>
            <Button variant="ghost" onClick={cancel}>
              <X size={14} /> 取消
            </Button>
            <span className="dim" style={{ fontSize: 12 }}>
              <Loader2 size={13} className="spin" /> 转换中…
            </span>
          </>
        ) : (
          <>
            <Button variant="primary" onClick={start} disabled={running}>
              <Play size={14} /> 开始转换
            </Button>
            <Button variant="ghost" onClick={() => void bridge?.video.status().then(setStatus)}>
              <RefreshCw size={13} /> 刷新引擎
            </Button>
            {results.length > 0 && (
              <span className="dim" style={{ fontSize: 11.5 }}>
                完成 {doneCount}/{results.length}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  )
}

const tool: ToolModule = {
  id: 'video-convert',
  name: '视频转换',
  description: '内置 FFmpeg 批量转码：MP4/MKV/WebM/MOV/AVI/GIF/MP3/WAV，带进度与取消。',
  category: 'util',
  icon: Film,
  tags: ['视频', 'FFmpeg', '转码'],
  keywords: ['视频', '转换', '转码', 'ffmpeg', 'mp4', 'gif', '压缩'],
  component: VideoConvertTool,
}

export default tool
