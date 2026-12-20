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

export const APPEARANCE_GUIDE = `# Vibe IDE 说明书 + 自定义 UI (manual + appearance)

## Where styles live
- CSS snippets: the snippets/ folder next to the app (the exact path is returned by snippet_context).
- Any .css file in that folder is a snippet. Only enabled snippets are injected. Higher order numbers win.
- A snippet's second line becomes its description in the UI.
- A new snippet file starts disabled until enabled (snippets.json stores enabled state + order). Toggle it in the Appearance right-panel tab (外观) → Snippets, or write it with snippet_write (enable defaults to true).
- url(...) inside a snippet resolves relative to the snippets/ folder; shared images live in snippets/assets/.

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

## Themes
- 15 built-in themes: Vibe Dark, One Dark, Dracula, Nord, Solarized Dark/Light, Rtm Retro Violet, Monokai Pro, VS Code Dark, GitHub Light, Monkey King, Hatsune Miku, Lemon Light, Retro Chinese, Claude Cream. Switch them in the Appearance tab, or via list_themes / set_theme.
- Snippets cannot recolor Monaco or the terminal chrome, so when a snippet changes the overall palette, pair it with a matching base theme.

## Useful selectors
- .session-item--active, .session-panel__quick-action
- .ai-tab__user-bubble, .ai-tab__message--assistant
- .titlebar-drag, .git-tab__section-header

## Bot avatars
- Avatar images live in snippets/assets/ and are recognized by file name: must start with "avatar-" and end with .webp / .png / .jpg / .jpeg / .gif / .svg. Anything after "avatar-" is free, e.g. avatar-star-fox.webp.
- Defaults: avatar-blue-beret (Dispatcher), avatar-orange-daisy (Manual / 说明书), avatar-white-horn (Code Graph), avatar-blue-whale (Browser Control), avatar-black-cat (Game Master), avatar-star-cat (Custom).
- To add a custom avatar for a bot: drop the image into snippets/assets/ using that naming, restart the app so the avatar list reloads, then pick it in the Avatar grid of the bot create/edit dialog. (In dev the folder is <repo>/snippets/assets/; packaged it is <exe dir>/snippets/assets/.)
- A bot avatar value can also be an emoji string; it shows 🤖 when the named image is missing.

## Desktop pets
- Pets are animated spritesheets in the pets/ folder next to the app. Drop a single .webp / .png into pets/ (grid is inferred from the image size), or create pets/<slug>/ with spritesheet.webp + pet.json to set grid and fps.
- Enable and configure in Appearance tab → Pets. Drag to move; the bubble menu has keypad quick-send and AI interject; pets can show the latest pi reply as a speech bubble.

## Voice input
- Hold Ctrl+Space to talk, release to finish, Esc cancels; recognized text is inserted at the cursor (text inputs, Monaco, terminal, AI input, pet input). Editable in Settings (设置) → Shortcuts.
- Models are not bundled: put each model in its own folder under models/ next to the app (recommended: X-ASR zh-en in models/x-asr-zh-en/), or pick a model folder in Appearance tab → Voice Input. Load Engine / Unload Engine there preheats or frees memory.

## Language servers (LSP)
- Built in: TypeScript/JavaScript, Python (Pyright), C/C++ (clangd). F12 or Ctrl+Click jumps to definition; Shift+F12 finds references (also in the editor context menu).
- Status and toggles are in Appearance tab → Language Server. Servers start lazily on first jump.

## Shortcuts (defaults; all editable in Settings (设置) → Shortcuts)
- Ctrl+N clone current session · Ctrl+Up/Down switch session
- Ctrl+Left/Right switch right-panel tab · Ctrl+1..5 jump to a right-panel tab
- Ctrl+E quick open file · Ctrl+F focus search panel
- Ctrl+Left-click a file / Markdown block to add it to the chat (@ reference)
- Ctrl+L toggle preview/edit · Ctrl+S save file · Ctrl+Enter commit in Git · Space next change in diff
- Ctrl+= / Ctrl+- font size · Ctrl+H command history
- Alt+Left/Right navigate back/forward · Alt+K CodeGraph search · Alt+F search terminal
- Shift+Enter newline in terminal · Esc close overlay / go back

## Right-click menus
### Left edge (session panel)
- Session row: Clone (when the session has init custom commands, hovering Clone opens a submenu to clone and run one), Rename, Split (terminal only, up to 3 panes), Clear Screen (terminal only), Sched (schedule a cron task for this session), Append (send a command to this session, optionally repeated 1/2/3/5/10 times), Close.
- Session icon: right-click opens the icon picker (type icon / blank / emoji list); left-click cycles a random emoji. Hovering a session row shows a preview popover of recent commands or AI user turns.
- Workspace group: click the folder name to open it in Explorer; the + button on hover opens a quick submenu (new Terminal / Claude GUI / pi in that folder, Preference = default new-session type, and a git pull shortcut that opens a terminal running git pull); the ... button opens Rename (alias, pixel mascot, mascot color), Open New Terminal (system terminal), Close Workspace. Clicking the mascot opens the same alias / mascot / color picker.
- Drag session rows to reorder or move between groups; drag group headers to reorder groups.
- Blank area: New Terminal, Custom Command, Recent Directories (click to start a session there, star = favorite, x = remove, 恢复收藏 restores favorites). Empty folders header has Tidy Up (close empty folders, sort SSH sessions by time).

### Center
- Terminal: right-click copies the selection; with no selection it pastes clipboard text, or pastes files copied from Explorer.
- Monaco editor / diff: right-click menu has Add to Chat, Go to Definition (F12), Find All References (Shift+F12), Open Call Graph by CodeGraph, Call Hierarchy, View Line History.
- Editor title bar: right-click opens the encoding menu (Reopen With Encoding / Save With Encoding).
- Markdown preview: right-click the edit / preview toggle button to export HTML.
- AI session (not Bot chat): right-click the conversation area gives Copy as Markdown, Copy Session Path, Branch Graph; right-click the input box pastes clipboard text, images or files.
- Desktop pet: left-click opens the quick-send bubble menu; right-click opens an interject input box.

### Right panel
- Right-panel tab bar: right-click to show/hide tabs (Dir, Git, Aux, Nga) and toggle Capsule Tabs; drag tab buttons to reorder.
- Git tab: file row gives Stash File, Copy Path, Open Containing Folder, Open in File Panel; commit row (history or graph) gives Copy Message, Copy Hash; branch row gives Merge Changes (worktree branch) / Delete Branch; commit message box right-click pastes.
- Dir / File tab: folder gives Open Folder in Explorer, Paste, Cut, Copy, plus New File / New Folder / arch toggle on the root folder; file gives Open in Explorer, Copy Path, Compare with Current, Paste, Cut, Copy, Rename, Delete. Title bar right-click toggles the arch section.
- Aux tab: right-click a terminal tab gives Split Down (up to 3 terminals) and Close.
- Custom commands list: right-click gives Edit, Delete.
- Search (smart mode) result node: right-click gives 展开 (explore call graph).

## Other features worth knowing (newcomer corner features)
- Layout: left = bots (top) + sessions grouped by workspace + recent files; center = terminal / AI sessions (Claude GUI or pi) / file tabs / previews / browser; right = Git, Aux, Dir, Search, Nga, Appearance, Settings tabs. Right-click a right-panel tab header to hide/show tabs; drag to reorder.
- File previews: Monaco editor + diff, Markdown (GFM + mermaid + outline + search + paste images), image, PDF, CSV/Excel sheet preview. Files open as kept-alive center tabs; Esc returns to the terminal.
- Git: stage/unstage, commit, branches, stash, push, worktree, line log, commit graph, create PR (GitHub/GHES, GitLab, CodeHub); changes auto-refresh.
- Search: ripgrep full-text search/replace with regex, case and file-type filters.
- Embedded browser: Chromium webview in the center or docked right, with an element picker that produces CSS selectors as AI input; the Browser Control bot drives it via browser MCP tools and saved playbooks.
- SSH remote workspaces: create a session on a host from ~/.ssh/config (or saved connections); remote terminal, files, search and Git work transparently.
- Nga toolbox: Session History (browse / search / resume Claude and pi sessions), Skills / Memory manager, Web Debug, Beads (photo to pixel art), and small games (2048, Sandspiel, Balatro, Survivors, Skyjet).
- Bots (left sidebar): Dispatcher, Manual (说明书 + 自定义 UI), Code Graph, Browser Control, Game Master, Custom. Each bot has a soul, optional MCP tools, a right-panel workbench, per-bot memory, automation triggers (schedule / once / session events / webhook) and browser playbooks.
- Appearance tab (外观): themes, session emoji (click any emoji in the sidebar to cycle), default session icon, editor / terminal fonts and opacity, panel layout, snippet toggles, voice input, language servers, pets.

## Workflow
1. snippet_context / snippet_list to read the current state.
2. snippet_write with a new short filename and the CSS.
3. snippet_reload applies immediately.
4. app_capture when you need to see the result.
5. Do not edit application source code; snippets only.
6. For questions about features, settings, shortcuts, right-click menus, themes, bot avatars, pets, voice input or LSP, answer from this guide in the user's language, step by step; if something is not covered, say you are unsure instead of guessing.
`
