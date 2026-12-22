# Vibe IDE

**English** | [中文](README.zh-CN.md)

> An Electron desktop IDE for vibe coding — a three-panel layout with session management, a native terminal, and Git/Aux/Dir/Search tools, plus built-in Claude Code and pi agent backends, experimental Bots, LSP navigation, SSH remote workspaces, a live code-graph, an embedded browser, and a desktop pet, all designed to keep your flow state uninterrupted.

---

## Quick Start: Four Basic Ways to Use

Vibe IDE’s center area has three core usage modes — **Terminal**, **Claude GUI**, and **pi** — plus an experimental **Bots** mode that coordinates them. The two AI modes share the same chat UI; Claude Code and pi history sessions can also be restored from Session History, so you can pick up where you left off.

### 1. Terminal — Native Shell

- The default center view. Use it for everyday commands, Git operations, scripts, and anything you would normally do in PowerShell / bash.
- Supports multiple terminal sessions, command history, right-click paste, clickable file paths, and `Ctrl+=` / `Ctrl+-` font-size adjustment.
- Remote SSH sessions run a real shell on the target host with automatic `cd` into the remote workspace.

### 2. Claude GUI — Claude Code Desktop GUI

- Pick **Claude** when creating a new session to open the built-in Claude Code desktop GUI.
- It is a desktop GUI over the Claude Code CLI: type your request in the chat box and watch streaming replies, thinking blocks, tool-use visualization, and permission prompts live.
- Supports session history, model switching, Plan→Execute, revert/fork (with file checkpoints), worktree navigation, and more — ideal for delegating coding tasks to Claude.

### 3. pi — Alternative AI Backend

- Pick **Pi** when creating a new session (or start a Claude session and switch the backend while the conversation is empty) to drive the same chat UI with the `pi` CLI instead of Claude Code.
- pi runs as an RPC subprocess and keeps its own session history under `~/.pi/agent/sessions`, browsable and resumable from Session History.
- Supports model selection, thinking levels, permission prompts, and the same streaming / tool-use rendering as the Claude backend.

### 4. Bots — Autonomous Assistants (Experimental)

- Bots sit above your sessions as global characters with their own soul, toolset, and right-panel workspace. Each Bot is backed by a hidden AI session and reuses the same streaming chat UI.
- Built-in kinds: **Dispatcher** (coordinates sessions), **Appearance** (rewrites the UI with CSS snippets), **Code Graph** (draws call graphs), **Browser Control** (drives the embedded browser), plus **Custom** bots.
- Bots can be driven by scheduled / one-shot / session-event / external triggers and persist long-term memory and browser playbooks.

---

## Screenshots

| Terminal | Git Management |
|----------|---------------|
| ![Terminal](build/term.png) | ![Git](build/git.png) |

![Diff](build/diff.png)

## Features

### 🔵 Left Panel — Session & Navigation
- **Multi-terminal & AI sessions** — create (local or SSH), clone, rename, switch, and close at will, grouped by workspace
- **Bots section** — pinned at the top of the session list with Bot sub-sessions nested underneath
- **Recent files & directories** — quick reopen, persisted across launches
- **Claude status indicator** — lightweight detection of Claude Code running state, acts as a navigation dashboard
- **Command history** — 500 entries per session, review and copy

### 🟢 Center — Terminal / Editor / Preview / Browser
- **Native terminal** — xterm.js + node-pty (PowerShell / pwsh) with WebGL renderer, clipboard, web-links, unicode-graphemes addons
- **Program status protocol** — OSC 7501 lets the terminal report busy/idle state back to the IDE
- **Link jump** — click file paths in terminal output (`./src/file.ts:10`) to open in editor
- **Right-click paste** — paste clipboard content with bracketed paste mode support
- **Shift+Enter** — insert newline without sending command
- **Font size** — `Ctrl+=` / `Ctrl+-` to adjust on the fly
- **Terminal background image** — set via the `--terminal-bg-image` CSS variable, works with WebGL transparency
- **Monaco Editor** — edit files directly, syntax highlight for 30+ languages, encoding auto-detect (jschardet + iconv-lite)
- **LSP navigation** — TypeScript/JavaScript via `typescript-language-server`, Python via Pyright, C/C++ via bundled clangd: go-to-definition, find references, call relation queries, with automatic root/compile-database help
- **File tabs** — multiple files kept alive in the center view, dismiss back to terminal with `Esc`
- **Git Diff** — side-by-side comparison with per-hunk details, next-change (`Space`) navigation and file replay
- **Markdown preview** — GFM + mermaid diagrams, frontmatter, outline, search, inline edit, paste-image support, bundled LXGW font
- **PDF preview** — embedded viewer for `.pdf` files
- **Image preview** — `file://` viewer
- **Spreadsheet preview** — CSV / Excel (`.xlsx`) rendered as a table
- **Embedded browser** — Chromium webview (center or docked in the right panel) with URL bar, back/forward, and an element picker that emits CSS selectors as AI input; browser MCP tools (snapshot / click / fill / eval / console / dialogs / screenshots) and optional desktop computer-use MCP (screen capture, mouse & keyboard) let agents operate it directly

### 🟡 Right Panel — Multi-Tool Sidebar
- **Git** — visual staging/unstaging, commit (Ctrl+Enter), branch checkout, stash push/pop, push, worktree, line-log, visual commit graph (prune support), single-file stash, auto-refresh on file changes, and PR creation (GitHub / GHES, GitLab, CodeHub)
- **Aux** — auxiliary sub-terminals + DocTree (extracts `## Commands` sections from CLAUDE.md)
- **Dir** — file tree navigator, recent files, name search, filter rules, file clipboard, drag-in/drag-out with Windows Explorer
- **Search** — full-text search/replace powered by ripgrep, regex/case/glob filters, CodeGraph symbol results
- **Nga** — toolbox & game launcher: Session History, Skills / Memory manager, Web Debug, Beads, Balatro, Sandspiel, 2048, Vampire Survivors
- **Appearance** — theme picker, session emoji, panel layout, pet config, font/opacity/snippets toggles
- **Settings** — full keybinding editor (record / customize / reset)

### 🤖 AI Tab — Claude Code Desktop GUI
- Essentially a desktop GUI for Claude Code: CLI subprocess backend with streaming tokens and live markdown rendering
- **Thinking blocks** with durations, kept expanded mid-stream
- **Tool-use visualization** — file edits (with diff), commands, search, web, plan, skill, agent, question, task
- **Permission prompts** — plan / acceptEdits / bypassPermissions modes
- **Token speed & AI titles** — live tok/s display and AI-generated session titles
- **Edited files panel** — shows files changed in the current conversation
- **Interjection** — inject a follow-up message mid-turn without waiting for it to finish
- Slash commands, session list/load, model switcher, revert/fork with CLI file checkpoints, worktree nav, example prompts
- Plan→Execute pipeline; AskUserQuestion resume
- Optional **browser-use** and **computer-use** MCP tools, enabled per session
- Completion sound toggle

### 🧠 pi Backend — Alternative AI Agent
- Second AI backend alongside Claude Code, selectable when creating a session (or by switching backend in an empty conversation)
- Runs the `pi` CLI (`@earendil-works/pi-ai`) as an RPC subprocess; the same AiTab renders streaming replies, thinking, tool calls, and permissions
- Own session history in `~/.pi/agent/sessions`: list, search, preview, resume, and delete from Session History
- Model picker plus per-model thinking levels and custom model config; desktop pet can listen to the latest pi reply as a bubble

### 🤖 Bots — Autonomous Assistants (Experimental)
- Global characters on top of the session list; each Bot owns a hidden AI session, a soul, toolset, and a right-panel workspace keyed by kind
- **Dispatcher** — observes, dispatches, continues, interrupts, and reports across sessions via Bot MCP tools (`list_sessions`, `read_session`, `create_session`, `send_to_session`, …), with worktree isolation for parallel work
- **Appearance** — writes/toggles CSS snippets and can capture the app window to verify changes
- **Code Graph** — freely explores code and renders a `vibegraph` JSON artifact as an interactive diagram
- **Browser Control** — drives the embedded browser through browser MCP tools and reusable **browser playbooks** (summarize and save a workflow for later)
- **Custom** — user-defined soul and rules
- **Triggers & automation** — scheduled / one-shot / session-event (turn end, permission wait, ask user, process exit) / external triggers, session watches, and an automation panel per Bot
- **Memory** — per-Bot daily conversation journal with BM25 search, plus editable memory files
- Soul is passed via a temp file (`--append-system-prompt-file`); edits apply to the next new conversation

### 🌐 SSH Remote Workspaces
- New Session offers **Local / SSH** tabs; hosts come from `~/.ssh/config` plus saved credentials (password / private key / agent, ProxyJump supported, host-key TOFU)
- A lightweight Node relay is deployed to the remote host (`~/.vibe-ide/relay/`); the remote workspace supports:
  - real remote PTY terminal (auto `cd` into the remote directory)
  - remote file browsing, read/edit, create/rename/delete/copy/move, search
  - remote Git panel: status, staging, commit, branches, diff/show, stash, push
- Remote sessions restore lazily when opened and refresh busy/idle state from the remote directory

### 🐾 Desktop Pet
- Animated webp sprite-sheet pet living in its own transparent, always-on-top window
- 7 bundled characters: Clawd, Guga, Maodie, Sky Striker Raye, deepseek, anon-nailong, 月薪猫 — or drop your own spritesheet into `pets/`
- Draggable, configurable scale / position / frame-rate, 9 logical states (idle / running / waving / jumping / failed / waiting / reviewing + transient events)
- Bubble menu with keypad quick-send shortcuts + extensible sections
- **AI interjection** — send a mid-turn message to the active session from a bubble, with interjection history; AI reply bubble can surface the latest pi reply

### 🎙️ Voice Input
- Local speech-to-text running `sherpa-onnx-node` in-process (N-API binding, no cloud, no port, no subprocess); works in the main window and the desktop pet window
- **Hold `Ctrl+Space` to talk, release to finish** (400 ms tail captured), `Esc` cancels; recognized text is inserted at the cursor in any text field, Monaco editor, terminal, AI input box, or pet input box; shortcut is customizable in Settings → Keybindings
- **Model installation** — models are not bundled. **One folder per model directly under the model root; `tokens.txt` and `*.onnx` must sit directly inside that folder (one level only)**:
  ```
  models/                     ← model root (the path in Settings)
  ├─ x-asr-zh-en/             ← one folder per model, any name
  │  ├─ tokens.txt
  │  ├─ encoder-*.onnx
  │  ├─ decoder-*.onnx
  │  └─ joiner-*.onnx
  └─ sense-voice/
     ├─ tokens.txt
     └─ model*.onnx
  ```
  - Default root: Development `<repo>/models/`; packaged app `models/` next to `Vibe IDE.exe`
  - Or choose any directory in **Appearance → Voice Input**: type/paste the path and click Save (or use the folder picker). The path is validated (must exist and have a supported model in a **direct subfolder**) and saved to `voice-config.json` under userData
  - **Three common mistakes**:
    - Picking the model folder itself as the root (e.g. `models/x-asr-zh-en/`) → pick its parent `models/` instead
    - An extra nested folder after extracting (`models/x-asr-zh-en/x-asr-zh-en/tokens.txt`) → move the inner files up into `models/x-asr-zh-en/`
    - Scattering `*.onnx` / `tokens.txt` directly in the `models/` root → put them inside a subfolder
- **Recommended model**: **X-ASR zh-en** — online/offline unified zipformer transducer trained on ~1M hours, strong Chinese–English code-switching with built-in punctuation; int8 offline package ~170 MB unpacked, ~350 MB resident memory. Download `sherpa-onnx-x-asr-zipformer-transducer-zh-en-punct-int8-2026-06-03.tar.bz2` from [sherpa-onnx releases](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-x-asr-zipformer-transducer-zh-en-punct-int8-2026-06-03.tar.bz2), make sure `tokens.txt`, `encoder*.onnx`, `decoder*.onnx`, `joiner*.onnx` sit directly in a single folder, then place that folder under `models/` (rename to `x-asr-zh-en` or keep the original name)
- **Supported model formats** (auto-detected from files; `.int8.` preferred when both exist):
  - **Transducer (e.g. X-ASR zh-en)**: `tokens.txt` + `encoder*.onnx` + `decoder*.onnx` + `joiner*.onnx`
  - **SenseVoice**: `tokens.txt` + `model*.onnx`, with `sense` in the folder or model file name
- Multiple models can coexist in the root; pick one from the model dropdown in Appearance → Voice Input
- **Engine management** — the engine loads automatically on first voice input and stays resident. Use **Load Engine / Unload Engine** in Appearance → Voice Input to preload the model or release its memory manually. The first model load can take a few seconds (hinted in the overlay); the first-ever voice input also scans model folders once and caches the result in memory
- The engine comes from the `sherpa-onnx-node` dependency (sherpa-onnx v2.0.4), installed via `npm install` under `node_modules/sherpa-onnx-win-x64/` (inside `app.asar.unpacked` in packaged builds)

### 🗺️ CodeGraph
- Symbol indexing + call graph (DAGRE visualization)
- Symbol search with kind filters, explore mode, relevant-context finder
- Send context to Claude / Cursor / Codex / opencode / Hermes / Gemini / Kiro

### 🎨 Themes & Custom CSS
- **15 themes** — Vibe Dark, One Dark, Dracula, Nord, Solarized Dark/Light, Rtm Retro Violet, Monokai Pro, VS Code Dark, GitHub Light, Monkey King, Hatsune Miku, Lemon Light, Retro Chinese, Claude Cream
- **Custom CSS import (Snippets)** — drop any `.css` into `snippets/` and it's auto-discovered; toggle on/off from Settings → Snippets to **reshape the whole UI without touching source**:
  - Override theme color variables (`--ide-accent`, etc., needs `!important`)
  - Terminal background image / animations / font size / scrollbar styling
  - 15 bundled themes/snippets (starry-night, dont-starve, macos, nes-8bit, nyan-cat, diablo, silksong, …) plus utility `z-*` snippets (handwriting font, large font, jelly pop, session tab, …)

### 🎮 Extras
- **Session History** — browse/search Claude Code sessions (TUI/GUI) and pi sessions; resume or delete from one place
- **Skills / Memory** — manage Claude skills and per-project memory (`memory/MEMORY.md`) from the Nga toolbox
- **Beads** — turn any photo into perler bead pixel art, with editable color blocks and PNG export
- Mini-games: 2048, Sandspiel (falling sand), Balatro (poker roguelike), Vampire Survivors
- **i18n** — Chinese / English
- **Filesystem watcher** — live refresh on cwd changes
- **Crash log** — lifecycle / crash logging for diagnostics

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Framework** | Electron + electron-vite |
| **UI** | React 18 + TypeScript + Tailwind CSS |
| **Terminal** | xterm.js (WebGL / clipboard / web-links / unicode-graphemes) + node-pty |
| **Editor** | Monaco Editor (`@monaco-editor/react`) |
| **LSP** | typescript-language-server, pyright, bundled clangd |
| **AI** | Claude Code CLI subprocess (stream-json) |
| **pi agent** | `@earendil-works/pi-ai` CLI subprocess (RPC) |
| **SSH** | ssh2 + remote Node relay |
| **Git** | simple-git |
| **Search** | ripgrep (rg) + Node.js fallback |
| **Code graph** | `@colbymchenry/codegraph` CLI (symbol indexing / call analysis) + dagre (layout) |
| **Markdown** | react-markdown + remark-gfm + mermaid |
| **Spreadsheet** | papaparse + read-excel-file |
| **File clipboard** | clipboard-files (native) |
| **Encoding** | jschardet + iconv-lite |
| **Icons** | lucide-react |
| **Packaging** | electron-builder |

---

## Quick Start

### Prerequisites

- Node.js >= 18
- npm
- Windows (primary target)

### Install & Run (fresh machine)

**Prerequisites:** Node.js >= 18, Git, Windows, and Visual Studio Build Tools
with the "Desktop development with C++" workload (node-pty and clipboard-files are native modules).

**1. Clone**
```bash
git clone https://github.com/luguan/vibe-ide.git
cd vibe-ide
```

**2. Add `.npmrc`** (required in mainland China — otherwise electron's binary
download fails and `npm run dev` throws `Electron uninstall`)
```
registry=https://registry.npmmirror.com/
electron_mirror=https://npmmirror.com/mirrors/electron/
electron_builder_binaries_mirror=https://npmmirror.com/mirrors/electron-builder-binaries/
```
Outside China, drop the `registry` line (keep the two `electron_*` mirrors).

**3. Install dependencies — `npm ci`, never `npm install`**
```bash
npm ci
```
`npm ci` installs exactly the locked versions without re-resolving `^` ranges —
an `npm install` re-resolves and drifts the tree.

**4. Verify dev**
```bash
npm run dev
```
Open a Claude or pi session in the app and send a message to verify the AI backend works.

**5. Package**
```bash
npm run build:win
```
Outputs `dist/Vibe IDE-x64.exe` (NSIS installer) + `dist/Vibe IDE-x64.7z`. Install it and open a session to verify.

> **Gotchas (each was a real root cause):**
> - The electron **binary** must come through the mirror (step 2), or dev
>   throws `Electron uninstall`.
> - `node-pty` needs the VS C++ workload, or its build fails.
> - The `pi` backend needs the `pi` CLI on `PATH` (or resolved from its install dir).
> - `clipboard-files` is a native module with no prebuilt binaries. If
>   `npm run dev` crashes at startup with `Could not locate the bindings file`
>   after reinstalling dependencies, rebuild it (see next section).

### Rebuilding clipboard-files (dev crashes after npm reinstall)

`clipboard-files` (file clipboard) ships no prebuilt binary — after `npm ci`
you must compile `node_modules/clipboard-files/build/Release/binding.node`
locally, or the main process crashes on startup.

Machine-specific gotcha: with VS 2026 (v18) installed twice (BuildTools +
Community), `node-gyp` must be 12.1.0 or newer to recognize the version at all,
and its auto-detection picks BuildTools whose VCTargets lack
`Microsoft.Cpp.Default.props` → `MSB4019`. Point `VCINSTALLDIR` at Community
to skip detection entirely:

```bash
cd node_modules/clipboard-files
VCINSTALLDIR="C:\\Program Files\\Microsoft Visual Studio\\18\\Community\\VC\\" \
  npx node-gyp rebuild
node -e "require('.')"                    # verify it loads (prints readFiles/writeFiles/path)
```

Notes:
- `node-gyp@13.1.0` is the repo devDependency (12.1.0 is the first release to
  know VS 2026); npm lifecycle scripts pick it up from `node_modules/.bin`.
- `VCINSTALLDIR` must end with `VC\` (node-gyp appends `..` to find the root).
- The output lands in `build/Release/binding.node` (139KB). Another `npm ci`
  wipes it — rerun the steps above.

### Build & Package

```bash
# Compile the project
npm run build

# Package Windows installer (NSIS + 7z)
npm run build:win

# Package only the 7z archive
npm run build:win:7z
```

### Test

```bash
npm test           # node --test test/**/*.test.mjs
npm run test:perf  # auto build + launch + rapid file switching + CPU/memory sample
```

### Release

```bash
npm run release                # patch by default
npm run release -- minor       # major / minor / patch
npm run release -- current     # republish the current version without bumping
npm run release -- --dry-run   # generate and print the notes only
```

One command: bump the version → generate Chinese release notes with the local `claude` CLI in the style of the previous release → create an annotated tag carrying those notes → push.

Pushing a `v*` tag triggers `.github/workflows/release.yml`, which runs `npm ci`, verifies native modules, tests, builds on a Windows runner, uploads `Vibe IDE-x64.7z` + `Vibe IDE-x64.exe`, and publishes the release using the tag message as the body. To re-run or backfill an already pushed tag, use `workflow_dispatch` with the tag name (it goes through `gh release upload --clobber`).

### Bundled clangd (affects builds)

C/C++ navigation uses a bundled clangd. The repo only stores the archive
`vendor/clangd-23.1.2.7z` (12MB); the extracted `vendor/clangd/` directory is
not version-controlled.

`npm run dev` / `npm run build` / `npm start` run `scripts/prepare-clangd.mjs`
automatically and skip extraction when the directory already exists. If you
bypass the npm scripts and run `npx electron-vite build` or `npx electron-builder`
directly, extract it first:

```bash
node scripts/prepare-clangd.mjs
```

Otherwise the package ships without clangd and falls back to a system-installed
clangd at runtime (C/C++ navigation is unavailable if none is installed).

### Preview Built App

```bash
npm run preview
```

---

## Project Structure

```
src/
├── main/                          # Main process (Node.js)
│   ├── index.ts                   # App lifecycle, window, IPC registration, snippet/pet loading
│   ├── ai.ts                      # Claude CLI subprocess (stream-json, permissions, model/mode switching)
│   ├── ai-ask-resume.ts           # AskUserQuestion resume
│   ├── ai-plan-execute.ts         # Plan→Execute pipeline
│   ├── ai-revert.ts               # Conversation revert + fork (CLI file checkpoints)
│   ├── ai-worktree.ts             # Git worktree sessions
│   ├── ai-tree.ts / ai-history.ts # Session tree / Claude history reading
│   ├── pi/                        # pi backend (RPC process, config, history, protocol)
│   ├── pty.ts                     # node-pty terminal session management
│   ├── ssh.ts / remote/           # SSH remote workspaces, relay client, hosts store
│   ├── lsp.ts                     # TypeScript / Python / C-C++ language servers
│   ├── git.ts                     # simple-git (status/log/diff/commit/branch/stash/push/worktree/graph)
│   ├── pr.ts                      # PR creation providers (GitHub/GHES, GitLab, CodeHub)
│   ├── file.ts                    # File system read/write/tree/rename/copy/move
│   ├── search.ts                  # ripgrep content search/replace
│   ├── codegraph.ts               # Symbol indexing + call graph
│   ├── bot-tools.ts               # Bot MCP server (session control, appearance, memory)
│   ├── bot-control.ts / bot-events.ts / bot-mailbox.ts / bot-memory.ts
│   ├── browser-use.ts             # Embedded browser MCP tools
│   ├── browser-playbooks.ts       # Reusable browser automation playbooks
│   ├── computer-use.ts            # Desktop control MCP (screenshot, mouse, keyboard)
│   ├── pet-window.ts              # Dedicated transparent always-on-top pet window
│   ├── snippets.ts                # CSS snippets read/write/broadcast/capture
│   ├── lifecycle-log.ts           # Crash / lifecycle logging
│   └── watcher.ts                 # Filesystem watcher
├── relay/                         # Node relay deployed to SSH remote hosts
├── preload/
│   └── index.ts                   # contextBridge (terminal/git/file/workspace/search/ai/code/lsp/ssh/bot/…)
├── shared/
│   ├── types.ts                   # IPC channel constants + shared types
│   └── encodings.ts               # Encoding groups for iconv-lite
└── renderer/
    └── src/
        ├── App.tsx                # Layout, center-view switcher, global shortcuts
        ├── aiStore.ts             # AI session state store
        ├── botsStore.ts           # Bot definitions / souls / sessions (localStorage)
        ├── botAutomation.ts       # Bot triggers / queues / watches runtime
        ├── fileTabs.ts            # Global file-tab system
        ├── i18n.ts                # Chinese/English i18n
        ├── shortcuts.ts           # Keybinding definitions + persistence
        ├── themes/                # 15 themes + Monaco themes + ThemeProvider
        ├── bots/                  # Bot kinds, defaults, avatars, playbook prompt, graph schema
        ├── languages/             # Monaco tokenizer patches (JSX/Python/Shell)
        ├── utils/                 # Shared utilities
        └── components/
            ├── SessionPanel.tsx   # Left sidebar: sessions + recent files
            ├── TerminalView.tsx   # xterm.js terminal view
            ├── DiffViewer.tsx     # Monaco Editor / Diff viewer
            ├── FileTabsView.tsx   # Center file tabs
            ├── RightPanel.tsx     # Right panel orchestrator
            ├── GitTab.tsx         # Git version control tab
            ├── GitGraph.tsx       # Visual commit graph
            ├── AuxTab.tsx         # Aux terminal + DocTree
            ├── FileTab.tsx        # File explorer
            ├── SearchPanel.tsx    # Ripgrep search
            ├── AiTab/             # Claude / pi chat panel (messages, markdown, tools, permissions)
            ├── Bots/              # Bot chat + per-kind right panels + automation panel
            ├── HistoryView.tsx    # Session history browser (Claude + pi)
            ├── SkillMemoryView.tsx# Skills / Memory manager
            ├── MemoryView.tsx     # Project memory editor
            ├── BrowserView.tsx    # Embedded browser + element picker
            ├── MarkdownPreview.tsx# Markdown + mermaid preview
            ├── ImagePreview.tsx   # Image viewer
            ├── PdfPreview.tsx     # PDF viewer
            ├── SheetPreview.tsx   # CSV / Excel preview
            ├── QuickOpen.tsx      # Ctrl+E fuzzy file open
            ├── OutlinePanel.tsx   # Document outline
            ├── SettingsPanel.tsx  # Keybinding editor
            ├── AppearancePanel.tsx# Theme / pet / layout config
            ├── CreatePrModal.tsx / PrProvidersModal.tsx # PR creation UI
            ├── DesktopPet/        # Animated pet (sprite, state map, bubble menu, interjection)
            ├── CodeGraph*.tsx     # Call graph + symbol search
            └── Game*.tsx          # Launcher: Session History, Skills/Memory, Web Debug, Beads, Balatro, Sandspiel, 2048, Vampire Survivors

pets/                              # Pet sprite sheets (7 characters)
snippets/                          # CSS snippets (toggle in Settings → Snippets)
resources/                         # MCP helpers (bot / browser / computer-use, pi MCP bridge)
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+Click` | Add file / Markdown block to chat (as `@` reference) |
| `Ctrl+F` | Focus search panel |
| `Ctrl+H` | Command history (terminal / AI) |
| `Ctrl+S` | Save file edits |
| `Ctrl+Enter` | Commit Git changes |
| `Ctrl+E` | Quick Open file |
| `Ctrl+N` | Clone current session |
| `Ctrl+L` | Toggle preview / edit (Diff ↔ Markdown) |
| `Space` | Next Git change |
| `Ctrl+↑` / `Ctrl+↓` | Switch terminal session |
| `Ctrl+←` / `Ctrl+→` | Switch right panel tab |
| `Ctrl+1` … `Ctrl+5` | Jump to right panel tab |
| `Ctrl+=` / `Ctrl+-` | Increase / decrease terminal font size |
| `Shift+Enter` | Insert newline in terminal (without sending) |
| `Alt+K` | Open CodeGraph search |
| `Alt+F` | Search terminal |
| `Ctrl+Space` (hold) | Voice input — hold to talk, release to finish |
| `Alt+←` / `Alt+→` | Navigate back / forward |
| `Right-click` | Terminal copy / paste |
| `Esc` | Close diff view / preview / go back |

> Shortcuts are fully customizable in **Settings → Keybindings**.

---

## Related Projects

- [electron-vite](https://github.com/alex8088/electron-vite)
- [xterm.js](https://github.com/xtermjs/xterm.js)
- [Monaco Editor](https://github.com/microsoft/monaco-editor)
- [Claude Code](https://github.com/anthropics/claude-code)
- [dagre](https://github.com/dagrejs/dagre)
- [mermaid](https://github.com/mermaid-js/mermaid)
- [ssh2](https://github.com/mscdex/ssh2)

---

## License

[MIT](LICENSE)
