import { app, BrowserWindow } from 'electron'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'fs'
import { basename, dirname, join } from 'path'
import { randomBytes } from 'crypto'
import { IPC_CHANNELS } from '../shared/types'
import type { SnippetInfo, SnippetsLoadResult, BotAvatarImage } from '../shared/types'

export function getSnippetsDir(): string {
  return app.isPackaged
    ? join(dirname(app.getPath('exe')), 'snippets')
    : join(app.getAppPath(), 'snippets')
}

const AVATAR_FILE_RE = /^avatar-.+\.(webp|png|jpe?g|gif|svg)$/i

export function listBotAvatars(): BotAvatarImage[] {
  const dir = join(getSnippetsDir(), 'assets')
  if (!existsSync(dir)) return []
  try {
    return readdirSync(dir)
      .filter(f => AVATAR_FILE_RE.test(f))
      .sort()
      .map(f => ({ name: f, url: 'file:///' + join(dir, f).replace(/\\/g, '/') }))
  } catch {
    return []
  }
}

function snippetsJsonPath(): string {
  return join(getSnippetsDir(), 'snippets.json')
}

function loadSnippetsJson(): Record<string, unknown> {
  try {
    const p = snippetsJsonPath()
    if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'))
  } catch {}
  return {}
}

function saveSnippetsJson(state: Record<string, unknown>): void {
  try { writeFileSync(snippetsJsonPath(), JSON.stringify(state, null, 2), 'utf8') } catch {}
}

function resolveCssUrls(css: string, baseDir: string): string {
  return css.replace(/url\(['"]?([^'"()]+)['"]?\)/g, (match, url) => {
    if (/^(data:|https?:|file:)/.test(url)) return match
    const resolved = existsSync(url) ? url : join(baseDir, url)
    const ext = (resolved.match(/\.(\w+)$/)?.[1] || '').toLowerCase()
    const mimeMap: Record<string, string> = {
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
      gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
      bmp: 'image/bmp', ico: 'image/x-icon',
    }
    if (!mimeMap[ext] || !existsSync(resolved)) return match
    return `url('file:///${resolved.replace(/\\/g, '/')}')`
  })
}

function readSnippetDesc(filePath: string): string | undefined {
  try {
    const line2 = readFileSync(filePath, 'utf8').split(/\r?\n/)[1]
    const trimmed = line2?.trim()
    return trimmed || undefined
  } catch {
    return undefined
  }
}

export function buildSnippetsResult(): SnippetsLoadResult {
  const dir = getSnippetsDir()
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
    return { css: '', snippets: [], dir }
  }
  const state = loadSnippetsJson()
  const order: string[] = (state.__order__ as string[]) || []
  delete state.__order__

  const diskFiles = readdirSync(dir).filter(f => f.endsWith('.css')).sort()
  const orderNum = new Map<string, number>()
  let n = 0
  for (const name of order) {
    if (diskFiles.includes(name) && state[name]) {
      n++
      orderNum.set(name, n)
    }
  }
  for (const name of diskFiles) {
    if (!orderNum.has(name) && state[name]) {
      n++
      orderNum.set(name, n)
    }
  }

  const snippets: SnippetInfo[] = diskFiles.map(name => ({
    name,
    enabled: state[name] !== undefined ? !!state[name] : false,
    desc: readSnippetDesc(join(dir, name)),
    order: orderNum.get(name) || 0,
  }))

  const css = snippets
    .filter(s => s.enabled)
    .sort((a, b) => a.order - b.order)
    .map(s => {
      const raw = readFileSync(join(dir, s.name), 'utf8')
      return `/* ${s.name} */\n${resolveCssUrls(raw, dir)}`
    })
    .join('\n\n')

  return { css, snippets, dir }
}

function validName(name: string): string | null {
  const trimmed = String(name || '').trim()
  if (trimmed !== basename(trimmed) || !/\.css$/i.test(trimmed)) return null
  return trimmed
}

export function toggleSnippet(filename: string, enabled: boolean): SnippetsLoadResult {
  const name = validName(filename)
  if (!name) return buildSnippetsResult()
  const state = loadSnippetsJson()
  state[name] = enabled
  const order: string[] = (state.__order__ as string[]) || []
  if (enabled) {
    if (!order.includes(name)) order.push(name)
  } else {
    const idx = order.indexOf(name)
    if (idx !== -1) order.splice(idx, 1)
  }
  state.__order__ = order
  saveSnippetsJson(state)
  return buildSnippetsResult()
}

export function writeSnippet(filename: string, css: string, enable = true): SnippetsLoadResult {
  const name = validName(filename)
  const dir = getSnippetsDir()
  if (!name) throw new Error('snippet name must be a file name ending in .css')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, name), String(css || ''), 'utf8')
  if (enable) {
    const state = loadSnippetsJson()
    state[name] = true
    const order: string[] = (state.__order__ as string[]) || []
    if (!order.includes(name)) order.push(name)
    state.__order__ = order
    saveSnippetsJson(state)
  }
  return buildSnippetsResult()
}

export function deleteSnippet(filename: string): SnippetsLoadResult {
  const name = validName(filename)
  if (name) {
    try { unlinkSync(join(getSnippetsDir(), name)) } catch {}
    const state = loadSnippetsJson()
    delete state[name]
    const order: string[] = (state.__order__ as string[]) || []
    const idx = order.indexOf(name)
    if (idx !== -1) order.splice(idx, 1)
    state.__order__ = order
    saveSnippetsJson(state)
  }
  return buildSnippetsResult()
}

export function notifySnippetsChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue
    win.webContents.send(IPC_CHANNELS.SNIPPETS_CHANGED)
  }
}

export async function captureAppWindow(): Promise<string> {
  const windows = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed())
  const win = windows.find(w => !w.webContents.getURL().includes('renderer-pet') && w.isVisible())
    ?? windows.find(w => !w.webContents.getURL().includes('renderer-pet'))
    ?? windows[0]
  if (!win) throw new Error('no window to capture')
  const image = await win.webContents.capturePage()
  const dir = join(app.getPath('userData'), 'bot-captures')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `capture-${Date.now()}-${randomBytes(3).toString('hex')}.png`)
  writeFileSync(file, image.toPNG())
  return file
}

export const APPEARANCE_GUIDE = `# Vibe IDE appearance guide

## Where styles live
- CSS snippets: the snippets/ folder next to the app (already returned by snippet_context).
- Only enabled snippets are injected. Higher order numbers win.
- A snippet's second line becomes its description in the UI.

## Color tokens
Common tokens: --ide-bg, --ide-sidebar, --ide-border, --ide-text, --ide-text-muted,
--ide-accent, --ide-accent-hover, --ide-hover, --ide-active, --ide-success,
--ide-warning, --ide-danger.
ThemeProvider writes these inline, so overriding a token needs !important:
:root { --ide-accent: 255 179 0 !important; }
Color values are space-separated RGB numbers, not #hex or rgb(), otherwise Tailwind
opacity modifiers stop working.
When changing the CSS theme, also adjust the base colors: pair dark CSS with a suitable
dark theme, and light CSS with GitHub Light. Use list_themes / set_theme to switch it.

## Useful selectors
- .session-item--active, .session-panel__quick-action
- .ai-tab__user-bubble, .ai-tab__message--assistant
- .titlebar-drag, .git-tab__section-header

## Workflow
1. snippet_context / snippet_list to read the current state.
2. snippet_write with a new short filename and the CSS.
3. snippet_reload applies immediately.
4. app_capture when you need to see the result.
5. Do not edit application source code; snippets only.

## Product facts
- Sessions: Ctrl+N new session, Ctrl+Up/Down switch session, Ctrl+Left/Right switch right panel tabs.
- Files: Ctrl+E quick open, Ctrl+Shift+F content search.
- Bots live in the left sidebar; each bot has a soul and optional tools.
`
