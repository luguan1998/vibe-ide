import { app, BrowserWindow, dialog, globalShortcut, ipcMain, shell } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import net from 'net'
import { IPC_CHANNELS, type VoiceInfo, type VoiceServerResult } from '../shared/types'

const SIDECAR_EXE = 'sherpa-onnx-offline-websocket-server.exe'
const START_TIMEOUT_MS = 30000

let proc: ChildProcess | null = null
let serverPort: number | null = null
let starting: Promise<VoiceServerResult> | null = null
let lastError: string | null = null

let mainWin: BrowserWindow | null = null
let voiceAccelerator: string | null = null
let voiceGlobalRegistered = false
let voiceGlobalEnabled = true

const CODE_KEY_MAP: Record<string, string> = {
  Space: 'Space',
  Enter: 'Return',
  Escape: 'Escape',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Equal: '=',
  Minus: '-',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  Numpad0: 'num0',
  Numpad1: 'num1',
  Numpad2: 'num2',
  Numpad3: 'num3',
  Numpad4: 'num4',
  Numpad5: 'num5',
  Numpad6: 'num6',
  Numpad7: 'num7',
  Numpad8: 'num8',
  Numpad9: 'num9',
  NumpadAdd: 'numadd',
  NumpadSubtract: 'numsub',
  NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv',
  NumpadDecimal: 'numdec',
  NumpadEnter: 'Return',
}

function bindingToAccelerator(raw: string): string | null {
  if (!raw) return null
  const parts = raw.split('+').filter(Boolean)
  const mods: string[] = []
  let code = ''
  for (const part of parts) {
    if (part === 'Ctrl') mods.push('Ctrl')
    else if (part === 'Shift') mods.push('Shift')
    else if (part === 'Alt') mods.push('Alt')
    else if (part === 'Meta') mods.push(process.platform === 'darwin' ? 'Command' : 'Super')
    else code = part
  }
  if (!code || mods.length === 0) return null
  let key = CODE_KEY_MAP[code]
  if (!key) {
    if (/^Key[A-Z]$/.test(code)) key = code.slice(3)
    else if (/^Digit[0-9]$/.test(code)) key = code.slice(5)
    else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code
    else return null
  }
  return [...mods, key].join('+')
}

function unregisterVoiceGlobal(): void {
  if (!voiceGlobalRegistered || !voiceAccelerator) return
  try { globalShortcut.unregister(voiceAccelerator) } catch {}
  voiceGlobalRegistered = false
}

function registerVoiceGlobal(): void {
  if (voiceGlobalRegistered) return
  if (!voiceGlobalEnabled || !voiceAccelerator) return
  if (!BrowserWindow.getFocusedWindow()) return
  try {
    voiceGlobalRegistered = globalShortcut.register(voiceAccelerator, () => {
      if (!voiceGlobalEnabled) return
      const target = BrowserWindow.getFocusedWindow() ?? mainWin
      if (!target || target.isDestroyed()) return
      target.webContents.send(IPC_CHANNELS.VOICE_TOGGLE)
    })
  } catch {
    voiceGlobalRegistered = false
  }
}

function updateVoiceShortcut(binding: string): { accelerator: string | null; registered: boolean } {
  unregisterVoiceGlobal()
  voiceAccelerator = bindingToAccelerator(binding)
  registerVoiceGlobal()
  return { accelerator: voiceAccelerator, registered: voiceGlobalRegistered }
}

function setVoiceGlobalEnabled(enabled: boolean): boolean {
  voiceGlobalEnabled = enabled
  if (!enabled) unregisterVoiceGlobal()
  else registerVoiceGlobal()
  return voiceGlobalRegistered
}

export function setVoiceMainWindow(win: BrowserWindow | null): void {
  if (mainWin === win) return
  mainWin = win
  if (win) registerVoiceGlobal()
  else unregisterVoiceGlobal()
}

function defaultModelsRoot(): string {
  return app.isPackaged
    ? join(dirname(app.getPath('exe')), 'models')
    : join(app.getAppPath(), 'models')
}

function modelsRoot(): string {
  return readConfig().modelRoot || defaultModelsRoot()
}

function sidecarDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'sherpa-onnx')
    : join(app.getAppPath(), 'resources', 'sherpa-onnx')
}

function sidecarCandidates(): string[] {
  const dir = sidecarDir()
  return [join(dir, SIDECAR_EXE), join(dir, 'bin', SIDECAR_EXE)]
}

function findSidecar(): string | null {
  return sidecarCandidates().find(p => existsSync(p)) ?? null
}

type VoiceModelFiles =
  | { kind: 'transducer'; encoder: string; decoder: string; joiner: string; tokens: string }
  | { kind: 'sense-voice'; model: string; tokens: string }

interface VoiceModel {
  name: string
  dir: string
  files: VoiceModelFiles
}

function pickOnnx(dir: string, files: string[], prefix: string): string | null {
  const lower = prefix.toLowerCase()
  const matched = files.filter(f => f.toLowerCase().startsWith(lower) && f.toLowerCase().endsWith('.onnx')).sort()
  const best = matched.find(f => f.toLowerCase().includes('.int8.')) ?? matched[0]
  return best ? join(dir, best) : null
}

function detectModel(name: string, dir: string): VoiceModel | null {
  let files: string[]
  try { files = readdirSync(dir) } catch { return null }
  const tokens = files.find(f => f.toLowerCase() === 'tokens.txt') ? join(dir, 'tokens.txt') : null
  const encoder = pickOnnx(dir, files, 'encoder')
  const decoder = pickOnnx(dir, files, 'decoder')
  const joiner = pickOnnx(dir, files, 'joiner')
  if (tokens && encoder && decoder && joiner) {
    return { name, dir, files: { kind: 'transducer', encoder, decoder, joiner, tokens } }
  }
  if (!tokens) return null
  const onnx = files.filter(f => f.toLowerCase().endsWith('.onnx') && !/^(encoder|decoder|joiner)/i.test(f)).sort()
  const modelFile = onnx.find(f => f.toLowerCase().includes('.int8.')) ?? onnx[0]
  if (!modelFile) return null
  const hint = (name + ' ' + modelFile).toLowerCase()
  if (!hint.includes('sense')) return null
  return { name, dir, files: { kind: 'sense-voice', model: join(dir, modelFile), tokens } }
}

let modelsCache: { root: string; models: VoiceModel[] } | null = null

function scanModels(root: string): VoiceModel[] {
  let entries: import('fs').Dirent[]
  try { entries = readdirSync(root, { withFileTypes: true }) } catch { return [] }
  const models: VoiceModel[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const dir = join(root, entry.name)
    const model = detectModel(entry.name, dir)
    if (model) models.push(model)
  }
  return models.sort((a, b) => a.name.localeCompare(b.name))
}

function listModels(force = false): VoiceModel[] {
  const root = modelsRoot()
  if (modelsCache && !force && modelsCache.root === root) return modelsCache.models
  const models = scanModels(root)
  modelsCache = { root, models }
  return models
}

function configPath(): string {
  return join(app.getPath('userData'), 'voice-config.json')
}

interface VoiceConfig {
  model: string | null
  modelRoot: string | null
}

let voiceConfig: VoiceConfig | undefined

function readConfig(): VoiceConfig {
  if (!voiceConfig) {
    try {
      const parsed = JSON.parse(readFileSync(configPath(), 'utf8'))
      voiceConfig = {
        model: typeof parsed?.model === 'string' ? parsed.model : null,
        modelRoot: typeof parsed?.modelRoot === 'string' && parsed.modelRoot.trim() ? parsed.modelRoot : null,
      }
    } catch {
      voiceConfig = { model: null, modelRoot: null }
    }
  }
  return voiceConfig
}

function writeConfig(): void {
  try { writeFileSync(configPath(), JSON.stringify(readConfig(), null, 2)) } catch {}
}

function readSelectedName(): string | null {
  return readConfig().model
}

function selectModel(models: VoiceModel[]): VoiceModel | null {
  const stored = readSelectedName()
  return models.find(m => m.name === stored) ?? models[0] ?? null
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '0.0.0.0', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

export function getVoiceInfo(force = false): VoiceInfo {
  const models = listModels(force)
  const model = selectModel(models)
  const binaryPath = findSidecar() ?? sidecarCandidates()[0]
  const running = !!(proc && proc.exitCode === null && serverPort)
  return {
    modelDir: model?.dir ?? modelsRoot(),
    modelRoot: modelsRoot(),
    models: models.map(m => ({ name: m.name, dir: m.dir, kind: m.files.kind })),
    selectedModel: model?.name ?? null,
    modelFound: !!model,
    binaryPath,
    binaryFound: !!findSidecar(),
    running,
    error: lastError,
  }
}

function modelArgs(files: VoiceModelFiles): string[] {
  switch (files.kind) {
    case 'transducer':
      return [`--tokens=${files.tokens}`, `--encoder=${files.encoder}`, `--decoder=${files.decoder}`, `--joiner=${files.joiner}`, '--model-type=transducer']
    case 'sense-voice':
      return [`--tokens=${files.tokens}`, `--sense-voice-model=${files.model}`, '--sense-voice-language=auto', '--sense-voice-use-itn=1']
  }
}

interface StartAttempt {
  ok: boolean
  child: ChildProcess
  output: string
}

function launchServerAttempt(exe: string, args: string[]): Promise<StartAttempt> {
  const child = spawn(exe, args, {
    cwd: dirname(exe),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  let settled = false
  return new Promise<StartAttempt>(resolve => {
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ok, child, output })
    }
    const timer = setTimeout(() => finish(false), START_TIMEOUT_MS)
    const onData = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-4000)
      if (settled) return
      if (/asio listen error|Address already in use|10013|10048/i.test(output)) finish(false)
      else if (/Listening on:/i.test(output)) finish(true)
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.on('error', (err) => {
      output += `
${err.message}`
      finish(false)
    })
    child.on('exit', () => finish(false))
  })
}

async function startServer(): Promise<VoiceServerResult> {
  lastError = null
  const model = selectModel(listModels())
  const exe = findSidecar()
  if (!model) {
    return { code: 'model-missing', error: `Voice model not found in: ${modelsRoot()}`, modelDir: modelsRoot() }
  }
  if (!exe) {
    return { code: 'binary-missing', error: `Voice engine not found: ${sidecarCandidates()[0]}`, binaryPath: sidecarCandidates()[0] }
  }

  const logPath = join(app.getPath('userData'), 'voice-sherpa.log')
  let lastDetail = ''
  for (let attempt = 0; attempt < 5; attempt++) {
    let port: number
    try {
      port = await getFreePort()
    } catch (err: any) {
      const message = err?.message || String(err)
      lastError = message
      return { code: 'start-failed', error: message }
    }
    const args = [
      `--port=${port}`,
      '--num-threads=2',
      ...modelArgs(model.files),
      '--max-batch-size=2',
      '--max-utterance-length=120',
      `--log-file=${logPath}`,
    ]
    const result = await launchServerAttempt(exe, args)
    if (result.ok && result.child.exitCode === null) {
      const child = result.child
      proc = child
      serverPort = port
      lastError = null
      child.on('exit', (code) => {
        if (proc !== child) return
        if (serverPort) lastError = `Voice engine exited (${code ?? 'unknown'})`
        proc = null
        serverPort = null
      })
      return { port }
    }
    lastDetail = result.output.trim()
    try { result.child.kill() } catch {}
  }
  const message = lastDetail || 'sherpa-onnx server failed to start'
  lastError = message
  return { code: 'start-failed', error: message }
}

export function ensureVoiceServer(): Promise<VoiceServerResult> {
  if (proc && proc.exitCode === null && serverPort) return Promise.resolve({ port: serverPort })
  if (starting) return starting
  starting = startServer().finally(() => { starting = null })
  return starting
}

export function stopVoiceServer(): void {
  const child = proc
  proc = null
  serverPort = null
  if (!child) return
  try { child.kill() } catch {}
}

function validateModelRoot(root: string): string | null {
  const dir = root.trim()
  if (!dir) return 'Directory not found'
  try {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return 'Directory not found'
  } catch {
    return 'Directory not found'
  }
  if (scanModels(dir).length === 0) return 'No supported voice model found in this folder'
  return null
}

function applyModelRoot(root: string): { ok: boolean; error?: string; info: VoiceInfo } {
  const error = validateModelRoot(root)
  if (error) return { ok: false, error, info: getVoiceInfo() }
  readConfig().modelRoot = root.trim()
  writeConfig()
  modelsCache = null
  if (proc) {
    stopVoiceServer()
    serverPort = null
    lastError = null
  }
  return { ok: true, info: getVoiceInfo(true) }
}

export function registerVoiceHandlers(): void {
  app.on('browser-window-focus', () => registerVoiceGlobal())
  app.on('browser-window-blur', () => {
    if (!BrowserWindow.getFocusedWindow()) unregisterVoiceGlobal()
  })
  ipcMain.handle(IPC_CHANNELS.VOICE_SET_SHORTCUT, (_e, binding: string) => updateVoiceShortcut(binding))
  ipcMain.handle(IPC_CHANNELS.VOICE_SET_GLOBAL_ENABLED, (_e, enabled: boolean) => setVoiceGlobalEnabled(enabled))
  ipcMain.handle(IPC_CHANNELS.VOICE_INFO, (_e, force?: boolean) => getVoiceInfo(!!force))
  ipcMain.handle(IPC_CHANNELS.VOICE_ENSURE_SERVER, () => ensureVoiceServer())
  ipcMain.handle(IPC_CHANNELS.VOICE_TOGGLE_SERVER, async () => {
    if (proc && proc.exitCode === null) {
      stopVoiceServer()
      lastError = null
    } else {
      await ensureVoiceServer()
    }
    return getVoiceInfo()
  })
  ipcMain.handle(IPC_CHANNELS.VOICE_OPEN_MODEL_DIR, async () => {
    const dir = modelsRoot()
    try {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      const error = await shell.openPath(dir)
      return { ok: !error, dir, error: error || undefined }
    } catch (err: any) {
      return { ok: false, dir, error: err?.message || String(err) }
    }
  })
  ipcMain.handle(IPC_CHANNELS.VOICE_CHOOSE_MODEL_ROOT, async () => {
    const win = BrowserWindow.getFocusedWindow()
    const opts = { properties: ['openDirectory' as const], defaultPath: modelsRoot() }
    const result = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (result.canceled || result.filePaths.length === 0) return { ok: false, canceled: true, info: getVoiceInfo() }
    return { ...applyModelRoot(result.filePaths[0]), canceled: false }
  })
  ipcMain.handle(IPC_CHANNELS.VOICE_SET_MODEL_ROOT, (_e, root: string) => applyModelRoot(typeof root === 'string' ? root : ''))
  ipcMain.handle(IPC_CHANNELS.VOICE_SET_MODEL, (_e, name: string) => {
    const models = listModels()
    const target = models.find(m => m.name === name)
    if (!target) return getVoiceInfo()
    if (target.name !== selectModel(models)?.name || readSelectedName() !== target.name) {
      readConfig().model = target.name
      writeConfig()
      if (proc) {
        stopVoiceServer()
        serverPort = null
        lastError = null
      }
    }
    return getVoiceInfo()
  })
}
