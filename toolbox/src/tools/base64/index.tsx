import { useRef, useState } from 'react'
import { ArrowDownUp, Binary, Download, Eraser, FileUp, Upload } from 'lucide-react'
import type { ToolModule } from '../../types'
import { Button, CopyButton, Segmented } from '../../components/ui'
import { toast } from '../../lib/toast'
import { usePersistentState } from '../../lib/persist'

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function fromBase64(value: string): string {
  const normalized = value.replace(/\s+/g, '')
  const binary = atob(normalized)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

const bytesOf = (text: string) => new TextEncoder().encode(text).length

function Base64Tool() {
  const [mode, setMode] = usePersistentState<'text' | 'file'>('base64:mode', 'text')
  const [plain, setPlain] = usePersistentState('base64:plain', '你好，鲤鱼池工具箱')
  const [encoded, setEncoded] = useState('')
  const [fileName, setFileName] = useState('')
  const [fileSize, setFileSize] = useState(0)
  const [fileB64, setFileB64] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const encodeText = () => {
    try {
      setEncoded(toBase64(plain))
    } catch (err) {
      toast(err instanceof Error ? err.message : '编码失败', 'error')
    }
  }

  const decodeText = () => {
    try {
      setPlain(fromBase64(encoded))
      toast('解码成功', 'accent')
    } catch {
      toast('不是合法的 Base64 字符串', 'error')
    }
  }

  const readFile = (file: File) => {
    setFileName(file.name)
    setFileSize(file.size)
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      setFileB64(result.includes(',') ? result.slice(result.indexOf(',') + 1) : result)
    }
    reader.readAsDataURL(file)
  }

  const downloadDecoded = () => {
    try {
      const binary = atob(fileB64.replace(/\s+/g, ''))
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
      const blob = new Blob([bytes])
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = fileName || 'decoded.bin'
      anchor.click()
      URL.revokeObjectURL(url)
    } catch {
      toast('Base64 内容不合法，无法还原文件', 'error')
    }
  }

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="toolbar">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'text', label: '文本' },
            { value: 'file', label: '文件' },
          ]}
        />
        <div style={{ flex: 1 }} />
        <span className="badge">
          UTF-8 · {bytesOf(mode === 'text' ? plain : fileName)} bytes
        </span>
      </div>

      {mode === 'text' ? (
        <div className="split">
          <div className="field">
            <span className="field-label">
              原文
              <span style={{ marginLeft: 'auto' }}>{plain && <CopyButton value={plain} />}</span>
            </span>
            <textarea
              className="textarea"
              style={{ minHeight: 260 }}
              value={plain}
              onChange={(event) => setPlain(event.target.value)}
              placeholder="输入要编码的文本"
            />
          </div>

          <div className="field">
            <span className="field-label">
              Base64
              <span style={{ marginLeft: 'auto' }}>{encoded && <CopyButton value={encoded} />}</span>
            </span>
            <textarea
              className="textarea"
              style={{ minHeight: 260 }}
              value={encoded}
              onChange={(event) => setEncoded(event.target.value)}
              placeholder="粘贴 Base64 后点「解码」"
            />
          </div>
        </div>
      ) : (
        <div className="split">
          <div className="field">
            <span className="field-label">选择文件</span>
            <div
              className="output"
              style={{
                minHeight: 220,
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                borderStyle: 'dashed',
              }}
              onClick={() => fileRef.current?.click()}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                const file = event.dataTransfer.files?.[0]
                if (file) readFile(file)
              }}
            >
              <div style={{ textAlign: 'center', color: 'var(--muted)' }}>
                <FileUp size={26} style={{ color: 'var(--accent)', marginBottom: 8 }} />
                <div>点击选择，或把文件拖到这里</div>
                <div className="dim" style={{ fontSize: 11, marginTop: 4 }}>
                  文件只在浏览器内处理，不会上传
                </div>
                {fileName && (
                  <div className="mono" style={{ marginTop: 12, color: 'var(--text)', fontSize: 12 }}>
                    {fileName} · {(fileSize / 1024).toFixed(1)} KB
                  </div>
                )}
              </div>
            </div>
            <input
              ref={fileRef}
              type="file"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) readFile(file)
              }}
            />
          </div>

          <div className="field">
            <span className="field-label">
              Base64 内容
              <span style={{ marginLeft: 'auto' }}>
                {fileB64 && <CopyButton value={fileB64} />}
                <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
                  <Upload size={12} /> 重新选择
                </Button>
              </span>
            </span>
            <textarea
              className="textarea"
              style={{ minHeight: 220 }}
              value={fileB64}
              onChange={(event) => setFileB64(event.target.value)}
              placeholder="选择文件后自动填充，也可以粘贴 Base64 还原文件"
            />
            <div className="row">
              <Button onClick={downloadDecoded} disabled={!fileB64}>
                <Download size={14} />
                还原为文件
              </Button>
            </div>
          </div>
        </div>
      )}

      {mode === 'text' && (
        <div className="row">
          <Button variant="primary" onClick={encodeText}>
            <Binary size={14} />
            编码
          </Button>
          <Button onClick={decodeText}>
            <ArrowDownUp size={14} />
            解码
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setPlain('')
              setEncoded('')
            }}
          >
            <Eraser size={14} />
            清空
          </Button>
          <div style={{ flex: 1 }} />
          <span className="dim" style={{ fontSize: 11 }}>
            编码后体积约为原文的 4/3
          </span>
        </div>
      )}
    </div>
  )
}

const tool: ToolModule = {
  id: 'base64',
  name: 'Base64 编解码',
  description: '文本与任意文件的 Base64 编码 / 解码，全在本地完成。',
  category: 'dev',
  icon: Binary,
  tags: ['Base64', '编码'],
  keywords: ['base64', '编码', '解码', '文件'],
  component: Base64Tool,
}

export default tool
