'use strict'

/** 视频转换：内置/自选 FFmpeg，顺序转码并回传进度。 */

const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const FORMATS = {
  mp4: { ext: 'mp4', label: 'MP4 · H.264 + AAC' },
  mkv: { ext: 'mkv', label: 'MKV · H.264 + AAC' },
  mov: { ext: 'mov', label: 'MOV · H.264 + AAC' },
  webm: { ext: 'webm', label: 'WebM · VP9 + Opus' },
  avi: { ext: 'avi', label: 'AVI · MPEG-4 + MP3' },
  gif: { ext: 'gif', label: 'GIF · 动图' },
  mp3: { ext: 'mp3', label: 'MP3 · 仅音频' },
  wav: { ext: 'wav', label: 'WAV · 仅音频' },
}

const CRF = { high: 18, medium: 23, low: 28 }
const GIF_FPS = { high: 15, medium: 12, low: 8 }

function uniqueOutput(dir, base, ext) {
  let target = path.join(dir, `${base}.${ext}`)
  let index = 1
  while (fs.existsSync(target)) {
    target = path.join(dir, `${base}-${index}.${ext}`)
    index += 1
  }
  return target
}

class VideoService {
  constructor({ dataDir, appRoot, onLog }) {
    this.configFile = path.join(dataDir, 'ffmpeg.json')
    this.appRoot = appRoot
    this.onLog = onLog || (() => {})
    this.config = this.readConfig()
    this.child = null
    this.canceled = false
    this.hw = null
  }

  readConfig() {
    try {
      return JSON.parse(fs.readFileSync(this.configFile, 'utf8'))
    } catch {
      return {}
    }
  }

  writeConfig(patch) {
    this.config = { ...this.config, ...patch }
    try {
      fs.mkdirSync(path.dirname(this.configFile), { recursive: true })
      fs.writeFileSync(this.configFile, JSON.stringify(this.config, null, 2), 'utf8')
    } catch {
      /* ignore */
    }
  }

  candidates() {
    const list = [
      this.config.path,
      process.env.NEBULA_FFMPEG,
      path.join(this.appRoot, 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
      'C:\\Program Files\\bilidown\\resources\\bin\\ffmpeg.exe',
      'C:\\Program Files\\JianyingPro\\11.5.0.14471\\ffmpeg.exe',
      // ★ 2026-12-01 加 macOS 支持：brew 装的 ffmpeg 在这几个位置
      '/opt/homebrew/bin/ffmpeg',
      '/usr/local/bin/ffmpeg',
      '/usr/bin/ffmpeg',
    ]
    // where.exe 只有 Windows 有；macOS/Linux 用 which
    const whichCmd = process.platform === 'win32' ? 'where.exe' : 'which'
    try {
      const result = require('node:child_process').execFileSync(whichCmd, ['ffmpeg'], { encoding: 'utf8' })
      for (const line of result.split(/\r?\n/)) if (line.trim()) list.push(line.trim())
    } catch {
      /* ignore */
    }
    return list.filter(Boolean)
  }

  resolve() {
    for (const item of this.candidates()) {
      try {
        if (fs.existsSync(item) && fs.statSync(item).isFile()) return item
      } catch {
        /* ignore */
      }
    }
    return ''
  }

  version(bin) {
    return new Promise((resolve) => {
      execFile(bin, ['-version'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
        if (err) return resolve('')
        resolve(String(stdout).split(/\r?\n/)[0] || '')
      })
    })
  }

  async detectHardware() {
    if (this.hw !== null) return this.hw
    this.hw = { type: '', label: '' }
    const bin = this.resolve()
    if (!bin) return this.hw
    const output = await new Promise((resolve) => {
      execFile(bin, ['-hide_banner', '-encoders'], { windowsHide: true, timeout: 8000 }, (_err, stdout) => {
        resolve(String(stdout || ''))
      })
    })
    if (/\bh264_amf\b/.test(output)) this.hw = { type: 'amf', label: 'AMD AMF' }
    else if (/\bh264_nvenc\b/.test(output)) this.hw = { type: 'nvenc', label: 'NVIDIA NVENC' }
    else if (/\bh264_qsv\b/.test(output)) this.hw = { type: 'qsv', label: 'Intel QSV' }
    return this.hw
  }

  async status() {
    const bin = this.resolve()
    const hardware = bin ? await this.detectHardware() : { type: '', label: '' }
    return {
      found: Boolean(bin),
      path: bin,
      version: bin ? await this.version(bin) : '',
      bundled: Boolean(bin && bin.toLowerCase().startsWith(path.join(this.appRoot, 'ffmpeg').toLowerCase())),
      hardware,
      formats: Object.entries(FORMATS).map(([id, item]) => ({ id, label: item.label })),
    }
  }

  async setPath(bin) {
    if (!bin || !fs.existsSync(bin)) return { ok: false, error: '文件不存在' }
    this.writeConfig({ path: bin })
    return { ok: true, ...(await this.status()) }
  }

  probeDuration(bin, file) {
    return new Promise((resolve) => {
      execFile(bin, ['-hide_banner', '-i', file], { windowsHide: true, timeout: 15000 }, (_err, _stdout, stderr) => {
        const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(String(stderr || ''))
        if (!match) return resolve(0)
        resolve((Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])) * 1e6)
      })
    })
  }

  buildArgs(file, output, options) {
    const format = FORMATS[options.format] ? options.format : 'mp4'
    const crf = CRF[options.quality] || CRF.medium
    const height = Number(options.height) || 0
    const scale = height ? ['-vf', `scale=-2:${height}`] : []
    const args = ['-hide_banner', '-y', '-i', file]

    if (options.copy && ['mp4', 'mkv', 'mov'].includes(format)) {
      args.push('-c', 'copy')
      if (format === 'mp4' || format === 'mov') args.push('-movflags', '+faststart')
      args.push('-progress', 'pipe:1', '-nostats', '-loglevel', 'error', output)
      return args
    }

    if (format === 'mp3') {
      args.push('-vn', '-c:a', 'libmp3lame', '-b:a', options.quality === 'high' ? '320k' : '192k')
    } else if (format === 'wav') {
      args.push('-vn', '-c:a', 'pcm_s16le')
    } else if (format === 'gif') {
      const fps = GIF_FPS[options.quality] || GIF_FPS.medium
      const width = height ? Math.round((height * 16) / 9) : 640
      args.push(
        '-vf',
        `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
        '-loop',
        '0',
      )
    } else if (format === 'webm') {
      args.push(...scale, '-c:v', 'libvpx-vp9', '-crf', String(crf + 8), '-b:v', '0', '-c:a', 'libopus', '-b:a', '128k')
    } else if (format === 'avi') {
      args.push(...scale, '-c:v', 'mpeg4', '-qscale:v', String(Math.max(2, 10 - Math.round((30 - crf) / 6))), '-c:a', 'libmp3lame', '-b:a', '192k')
    } else {
      args.push(...scale)
      const hardware = Boolean(options.hardware) && this.hw && this.hw.type && ['mp4', 'mkv', 'mov'].includes(format)
      if (hardware && this.hw.type === 'amf') {
        args.push('-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', String(crf), '-qp_p', String(crf + 2))
      } else if (hardware && this.hw.type === 'nvenc') {
        args.push('-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', String(crf), '-b:v', '0')
      } else if (hardware && this.hw.type === 'qsv') {
        args.push('-c:v', 'h264_qsv', '-preset', 'medium', '-global_quality', String(crf))
      } else {
        const preset = options.quality === 'high' ? 'medium' : options.quality === 'low' ? 'veryfast' : 'fast'
        args.push('-c:v', 'libx264', '-preset', preset, '-crf', String(crf))
      }
      args.push('-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k')
      if (format === 'mp4' || format === 'mov') args.push('-movflags', '+faststart')
      if (format === 'mkv') args.push('-c:a', 'aac')
    }

    args.push('-progress', 'pipe:1', '-nostats', '-loglevel', 'error', output)
    return args
  }

  convertOne(bin, file, options, index, total, onProgress) {
    return new Promise(async (resolve) => {
      if (this.canceled) return resolve({ ok: false, file, error: '已取消' })
      const duration = await this.probeDuration(bin, file)
      const base = path.basename(file, path.extname(file))
      const dir = options.outputDir && fs.existsSync(options.outputDir) ? options.outputDir : path.dirname(file)
      const output = uniqueOutput(dir, base, FORMATS[options.format].ext)
      const args = this.buildArgs(file, output, options)
      const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      this.child = child
      let stderr = ''
      let buffer = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk) => {
        buffer += chunk
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() || ''
        for (const line of lines) {
          const [key, value] = line.split('=')
          if (key === 'out_time_us' || key === 'out_time_ms') {
            const us = Number(value) || 0
            const percent = duration ? Math.min(99, Math.round((us / duration) * 100)) : 0
            onProgress({ index, total, file, output, percent, status: 'running' })
          } else if (key === 'speed') {
            onProgress({ index, total, file, output, percent: null, speed: value, status: 'running' })
          }
        }
      })
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk).slice(-4000)
      })
      child.on('error', (err) => resolve({ ok: false, file, error: err.message }))
      child.on('exit', (code) => {
        this.child = null
        if (this.canceled) return resolve({ ok: false, file, error: '已取消' })
        if (code === 0) {
          onProgress({ index, total, file, output, percent: 100, status: 'done' })
          resolve({ ok: true, file, output })
        } else {
          this.onLog(`视频转换失败：${file} (exit ${code}) ${stderr.slice(-300)}`)
          const lastLine = stderr.split(/\r?\n/).filter(Boolean).slice(-1)[0] || `ffmpeg 退出码 ${code}`
          const friendly = /moov atom not found/i.test(stderr)
            ? '文件不完整或不是有效视频（moov 缺失，通常是没有下载完）'
            : /does not contain any stream/i.test(stderr)
              ? '源文件没有可用的音频/视频流（例如无声视频转 MP3）'
              : /Invalid data found/i.test(stderr)
                ? '无法识别这个文件，可能已损坏或不是视频'
                : /Could not find tag for codec|not supported in container/i.test(stderr)
                  ? '该编码无法直接放进目标容器，请关闭「仅转封装」重新编码'
                  : lastLine
          resolve({ ok: false, file, error: friendly })
        }
      })
    })
  }

  async convert({ files, options }, onProgress) {
    const bin = this.resolve()
    if (!bin) return { ok: false, error: '没有找到 FFmpeg，请先选择 ffmpeg.exe' }
    await this.detectHardware()
    const list = (Array.isArray(files) ? files : []).filter((file) => typeof file === 'string' && fs.existsSync(file))
    if (!list.length) return { ok: false, error: '没有可转换的文件' }
    this.canceled = false
    const results = []
    for (let index = 0; index < list.length; index += 1) {
      if (this.canceled) break
      const result = await this.convertOne(bin, list[index], options || {}, index, list.length, onProgress)
      results.push(result)
    }
    return { ok: !this.canceled, canceled: this.canceled, results }
  }

  cancel() {
    this.canceled = true
    if (this.child) {
      try {
        this.child.kill()
      } catch {
        /* ignore */
      }
    }
    return { ok: true }
  }
}

module.exports = { VideoService, FORMATS }
