import type { VoiceServerResult } from '@shared/types'

export type VoiceErrorCode =
  | 'mic-denied'
  | 'mic-missing'
  | 'mic-failed'
  | 'model-missing'
  | 'binary-missing'
  | 'start-failed'
  | 'transcribe-failed'
  | 'no-cursor'

export interface VoiceState {
  status: 'idle' | 'scanning' | 'starting' | 'listening' | 'transcribing' | 'error'
  level: number
  firstLoad?: boolean
  errorCode?: VoiceErrorCode
  detail?: string
}

const IDLE: VoiceState = { status: 'idle', level: 0 }
let state: VoiceState = IDLE
const listeners = new Set<() => void>()

function setState(next: VoiceState): void {
  state = next
  for (const cb of listeners) cb()
}

export function subscribeVoice(cb: () => void): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

export function getVoiceState(): VoiceState {
  return state
}

export function isVoiceActive(): boolean {
  return state.status === 'scanning' || state.status === 'starting' || state.status === 'listening' || state.status === 'transcribing'
}

const terminalPasteRegistry = new WeakMap<Element, (text: string) => void>()

export function registerTerminalPasteTarget(el: Element, paste: (text: string) => void): void {
  terminalPasteRegistry.set(el, paste)
}

export function unregisterTerminalPasteTarget(el: Element): void {
  terminalPasteRegistry.delete(el)
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password'])

async function insertIntoMonaco(el: Element, text: string): Promise<boolean> {
  try {
    const { getMonaco } = await import('./utils/monacoSingleton')
    const monaco = await getMonaco()
    const editors: any[] = Array.from(monaco.editor.getEditors?.() ?? [])
    const editor = editors.find(e => e.getDomNode?.()?.contains(el)) ?? editors.find(e => e.hasTextFocus?.())
    if (!editor) return false
    editor.focus()
    const selection = editor.getSelection?.()
    if (!selection) return false
    editor.pushUndoStop?.()
    editor.executeEdits('voice-input', [{ range: selection, text, forceMoveMarkers: true }])
    editor.pushUndoStop?.()
    editor.revealPositionInCenterIfOutsideViewport?.(editor.getPosition?.())
    return true
  } catch {
    return false
  }
}

export async function insertTextAtTarget(captured: Element | null, text: string): Promise<boolean> {
  const active = document.activeElement instanceof Element ? document.activeElement : null
  const el = captured && captured.isConnected ? captured : active
  if (!el) return false

  const xtermEl = el.closest('.xterm')
  if (xtermEl) {
    const paste = terminalPasteRegistry.get(xtermEl)
    if (!paste) return false
    paste(text)
    return true
  }

  if (el.closest('.monaco-editor')) return insertIntoMonaco(el, text)

  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(el.type))) {
    const input = el as HTMLInputElement | HTMLTextAreaElement
    if (input.disabled || input.readOnly) return false
    input.focus({ preventScroll: true })
    const start = input.selectionStart ?? input.value.length
    const end = input.selectionEnd ?? start
    input.setRangeText(text, start, end, 'end')
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
    const caret = start + text.length
    requestAnimationFrame(() => {
      if (!input.isConnected || document.activeElement !== input) return
      try { input.setSelectionRange(caret, caret) } catch {}
    })
    return true
  }

  if (el instanceof HTMLElement && el.isContentEditable) {
    el.focus({ preventScroll: true })
    const sel = window.getSelection()
    if (!sel) return false
    if (!sel.rangeCount || !el.contains(sel.anchorNode)) {
      const range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
      sel.removeAllRanges()
      sel.addRange(range)
    }
    return document.execCommand('insertText', false, text)
  }

  return false
}

function hasInsertTarget(el: Element | null): boolean {
  if (!el) return false
  const xtermEl = el.closest('.xterm')
  if (xtermEl) return terminalPasteRegistry.has(xtermEl)
  if (el.closest('.monaco-editor')) return true
  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(el.type))) {
    return !el.disabled && !el.readOnly
  }
  return el instanceof HTMLElement && el.isContentEditable
}

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input
  const ratio = fromRate / toRate
  const outLen = Math.max(1, Math.floor(input.length / ratio))
  const out = new Float32Array(outLen)
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio
    const idx = Math.floor(pos)
    const frac = pos - idx
    const a = input[idx] ?? 0
    const b = input[idx + 1] ?? a
    out[i] = a + (b - a) * frac
  }
  return out
}

function transcribeSamples(samples: Float32Array, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false
    let ws: WebSocket
    try {
      ws = new WebSocket(`ws://127.0.0.1:${port}`)
    } catch (err: any) {
      reject(new Error(err?.message || 'websocket error'))
      return
    }
    ws.binaryType = 'arraybuffer'
    const timer = setTimeout(() => fail(new Error('timeout')), 60000)
    const fail = (err: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { ws.close() } catch {}
      reject(err)
    }
    ws.onopen = () => {
      try {
        const payload = new ArrayBuffer(8 + samples.length * 4)
        const view = new DataView(payload)
        view.setInt32(0, 16000, true)
        view.setInt32(4, samples.length * 4, true)
        new Float32Array(payload, 8).set(samples)
        const CHUNK = 32 * 1024
        for (let offset = 0; offset < payload.byteLength; offset += CHUNK) {
          ws.send(payload.slice(offset, Math.min(offset + CHUNK, payload.byteLength)))
        }
      } catch (err: any) {
        fail(new Error(err?.message || 'send failed'))
      }
    }
    ws.onmessage = (ev) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      let text = ''
      try {
        const json = JSON.parse(typeof ev.data === 'string' ? ev.data : '')
        if (typeof json?.text === 'string') text = json.text
      } catch {}
      try { ws.send('Done') } catch {}
      try { ws.close() } catch {}
      resolve(text.trim())
    }
    ws.onerror = () => fail(new Error('websocket error'))
    ws.onclose = () => { if (!settled) fail(new Error('websocket closed')) }
  })
}

interface RecordingSession {
  target: Element | null
  stream: MediaStream
  ctx: AudioContext
  source: MediaStreamAudioSourceNode
  processor: ScriptProcessorNode
  chunks: Float32Array[]
  sampleRate: number
  serverPromise: Promise<VoiceServerResult>
  lastLevelAt: number
}

let session: RecordingSession | null = null
let startToken = 0
let errorTimer: ReturnType<typeof setTimeout> | null = null
let modelsScanned = false
let serverReadyOnce = false
let stopTailTimer: ReturnType<typeof setTimeout> | null = null
const RELEASE_TAIL_MS = 400

function clearErrorTimer(): void {
  if (errorTimer) { clearTimeout(errorTimer); errorTimer = null }
}

function setError(code: VoiceErrorCode, detail?: string): void {
  clearErrorTimer()
  setState({ status: 'error', level: 0, errorCode: code, detail })
  errorTimer = setTimeout(() => {
    errorTimer = null
    if (state.status === 'error') setState(IDLE)
  }, 7000)
}

function cleanupSession(s: RecordingSession): void {
  s.processor.onaudioprocess = null
  try { s.source.disconnect() } catch {}
  try { s.processor.disconnect() } catch {}
  try { s.ctx.close() } catch {}
  s.stream.getTracks().forEach(t => { try { t.stop() } catch {} })
}

async function startRecording(): Promise<void> {
  clearErrorTimer()
  const token = ++startToken
  const target = document.activeElement instanceof Element ? document.activeElement : null
  if (!hasInsertTarget(target)) {
    setError('no-cursor')
    return
  }
  if (!modelsScanned) setState({ status: 'scanning', level: 0 })
  else setState({ status: 'starting', level: 0 })
  try {
    const info = await window.api.voice.info()
    modelsScanned = true
    serverReadyOnce = info.running
    if (token !== startToken) return
    if (!info.modelFound) { setError('model-missing', info.modelDir); return }
    if (!info.binaryFound) { setError('binary-missing', info.binaryPath); return }
  } catch {
    modelsScanned = true
  }
  if (token !== startToken) return
  setState({ status: 'starting', level: 0 })
  const serverPromise: Promise<VoiceServerResult> = window.api.voice.ensureServer()
    .catch((err: any) => ({ code: 'start-failed' as const, error: err?.message || String(err) }))

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
  } catch (err: any) {
    if (token !== startToken) return
    const name = err?.name || ''
    if (name === 'NotAllowedError' || name === 'SecurityError') setError('mic-denied', err?.message)
    else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') setError('mic-missing', err?.message)
    else setError('mic-failed', err?.message || String(err))
    return
  }
  if (token !== startToken) {
    stream.getTracks().forEach(t => { try { t.stop() } catch {} })
    return
  }

  try {
    let ctx: AudioContext
    try {
      ctx = new AudioContext({ sampleRate: 16000 })
    } catch {
      ctx = new AudioContext()
    }
    const source = ctx.createMediaStreamSource(stream)
    const processor = ctx.createScriptProcessor(4096, 1, 1)
    const chunks: Float32Array[] = []
    const s: RecordingSession = {
      target,
      stream,
      ctx,
      source,
      processor,
      chunks,
      sampleRate: ctx.sampleRate,
      serverPromise,
      lastLevelAt: 0,
    }
    processor.onaudioprocess = (e) => {
      if (session !== s) return
      const input = e.inputBuffer.getChannelData(0)
      const copy = new Float32Array(input.length)
      copy.set(input)
      chunks.push(copy)
      let sum = 0
      for (let i = 0; i < copy.length; i++) sum += copy[i] * copy[i]
      const rms = Math.sqrt(sum / copy.length)
      const now = performance.now()
      if (now - s.lastLevelAt > 50) {
        s.lastLevelAt = now
        const level = Math.min(1, Math.pow(Math.min(1, rms * 8), 0.7))
        if (state.status === 'listening') setState({ status: 'listening', level })
      }
    }
    source.connect(processor)
    processor.connect(ctx.destination)
    session = s
    if (ctx.state === 'suspended') {
      try { await ctx.resume() } catch {}
    }
    if (token !== startToken) {
      if (session === s) session = null
      cleanupSession(s)
      return
    }
    setState({ status: 'listening', level: 0 })
  } catch (err: any) {
    stream.getTracks().forEach(t => { try { t.stop() } catch {} })
    if (token === startToken) setError('mic-failed', err?.message || String(err))
  }
}

export function cancelVoiceInput(): void {
  startToken++
  clearStopTail()
  const s = session
  session = null
  if (s) cleanupSession(s)
  clearErrorTimer()
  if (state.status !== 'idle') setState(IDLE)
}

async function stopRecordingAndTranscribe(): Promise<void> {
  clearStopTail()
  const s = session
  if (!s) return
  session = null
  cleanupSession(s)
  const token = startToken

  const total = s.chunks.reduce((n, c) => n + c.length, 0)
  if (total === 0) {
    if (token === startToken) setState(IDLE)
    return
  }
  const merged = new Float32Array(total)
  let off = 0
  for (const c of s.chunks) {
    merged.set(c, off)
    off += c.length
  }
  const samples = s.sampleRate === 16000 ? merged : resampleLinear(merged, s.sampleRate, 16000)
  if (samples.length < 2400) {
    if (token === startToken) setState(IDLE)
    return
  }

  setState({ status: 'transcribing', level: 0, firstLoad: !serverReadyOnce })
  const server = await s.serverPromise
  if (token !== startToken) return
  if (!server || server.port == null) {
    if (server?.code === 'model-missing') setError('model-missing', server.modelDir)
    else if (server?.code === 'binary-missing') setError('binary-missing', server.binaryPath)
    else setError('start-failed', server?.error)
    return
  }
  serverReadyOnce = true

  let text = ''
  try {
    text = await transcribeSamples(samples, server.port)
  } catch (err: any) {
    if (token !== startToken) return
    setError('transcribe-failed', err?.message || String(err))
    return
  }
  if (token !== startToken) return
  if (!text) {
    setState(IDLE)
    return
  }

  const inserted = await insertTextAtTarget(s.target, text)
  if (token !== startToken) return
  if (!inserted) {
    setError('no-cursor')
    return
  }
  setState(IDLE)
}

export function startVoiceInput(): void {
  if (state.status === 'idle' || state.status === 'error') void startRecording()
}

function clearStopTail(): void {
  if (stopTailTimer) { clearTimeout(stopTailTimer); stopTailTimer = null }
}

function scheduleStopAfterTail(): void {
  if (stopTailTimer) return
  stopTailTimer = setTimeout(() => {
    stopTailTimer = null
    void stopRecordingAndTranscribe()
  }, RELEASE_TAIL_MS)
}

export function stopVoiceInput(): void {
  if (state.status === 'scanning' || state.status === 'starting') {
    cancelVoiceInput()
    window.api.voice.ensureServer().catch(() => {})
  } else if (state.status === 'listening') scheduleStopAfterTail()
}
