// IPC Channel definitions
export const IPC_CHANNELS = {
  // Terminal
  PTY_CREATE: 'pty:create',
  PTY_WRITE: 'pty:write',
  PTY_RESIZE: 'pty:resize',
  PTY_RENAME: 'pty:rename',
  PTY_CLOSE: 'pty:close',
  PTY_DATA: 'pty:data',
  PTY_EXIT: 'pty:exit',
  PTY_GET_SHELLS: 'pty:getShells',
  PTY_REFRESH_ENV: 'pty:refreshEnv',

  // SSH
  SSH_HOSTS_LIST: 'ssh:hostsList',
  SSH_HOST_SAVE: 'ssh:hostSave',
  SSH_HOST_DELETE: 'ssh:hostDelete',
  SSH_CONNECT: 'ssh:connect',
  SSH_DISCONNECT: 'ssh:disconnect',
  SSH_HOME: 'ssh:home',
  SSH_LIST_DIR: 'ssh:listDir',

  // Git
  GIT_STATUS: 'git:status',
  GIT_SET_WORKSPACE: 'git:setWorkspace',
  FS_CHANGED: 'fs:changed',  // Push event when filesystem changes (file watcher)
  GIT_META_CHANGED: 'git:metaChanged',  // 统一 git 状态刷新信号(FS 变更与 .git 元数据变更合流，2s 窗口去重)，kind: 'status' | 'full'
  GIT_LOG: 'git:log',
  GIT_COMMIT: 'git:commit',
  GIT_AMEND: 'git:amend',
  GIT_ADD: 'git:add',
  GIT_RESET: 'git:reset',
  GIT_CHECKOUT: 'git:checkout',
  GIT_APPLY_BRANCH: 'git:applyBranch',
  GIT_BRANCHES: 'git:branches',
  GIT_STASH_LIST: 'git:stashList',
  GIT_STASH_PUSH: 'git:stashPush',
  GIT_STASH_POP: 'git:stashPop',
  GIT_STASH_DROP: 'git:stashDrop',
  GIT_PUSH: 'git:push',
  GIT_INIT: 'git:init',
  GIT_SHOW: 'git:show',
  GIT_SHOW_FILE: 'git:showFile',
  GIT_DISCARD: 'git:discard',
  GIT_REMOTE_BRANCHES: 'git:remoteBranches',
  GIT_WORKTREE_PATH: 'git:worktreePath',
  GIT_WORKTREE_INFO: 'git:worktreeInfo',
  GIT_APPLY_BRANCH_RETRY: 'git:applyBranchRetry',
  GIT_DELETE_WORKTREE: 'git:deleteWorktree',
  GIT_DELETE_BRANCH: 'git:deleteBranch',
  GIT_SET_FILTER_RULES: 'git:setFilterRules',
  GIT_LINE_LOG: 'git:lineLog',
  GIT_GRAPH: 'git:graph',
  GIT_SUBMODULES: 'git:submodules',
  GIT_SUMMARY_BATCH: 'git:summaryBatch',

  // Git PR (multi-host: github / gitlab / intranet codehub)
  GIT_PR_PROVIDERS: 'git:prProviders',
  GIT_PR_PROVIDER_SAVE: 'git:prProviderSave',
  GIT_PR_PROVIDER_DELETE: 'git:prProviderDelete',
  GIT_PR_REMOTE_INFO: 'git:prRemoteInfo',
  GIT_PR_CREATE: 'git:prCreate',
  GIT_PR_TEST: 'git:prTest',
  GIT_PR_LIST: 'git:prList',
  GIT_PR_TEMPLATE: 'git:prTemplate',
  GIT_PR_CHECK_CONFLICT: 'git:prCheckConflict',

  // File
  FILE_READ: 'file:read',
  FILE_WRITE: 'file:write',
  FILE_READ_ENCODING: 'file:readEncoding',
  FILE_READ_BINARY: 'file:readBinary',
  FILE_WRITE_ENCODING: 'file:writeEncoding',
  FILE_LIST: 'file:list',
  FILE_EXISTS: 'file:exists',
  FILE_TREE: 'file:tree',
  FILE_DELETE: 'file:delete',
  FILE_RENAME: 'file:rename',
  FILE_CREATE_DIR: 'file:createDir',
  FILE_OPEN_EXPLORER: 'file:openExplorer',
  FILE_OPEN_TERMINAL: 'file:openTerminal',
  FILE_COPY: 'file:copy',
  FILE_MOVE: 'file:move',
  FILE_START_DRAG: 'file:startDrag',
  CLIPBOARD_DESCRIBE: 'clipboard:describe',
  CLIPBOARD_WRITE: 'clipboard:write',
  CLIPBOARD_CONSUME: 'clipboard:consume',
  FILE_GET_DRIVES: 'file:getDrives',
  FILE_GET_SPECIAL_DIRS: 'file:getSpecialDirs',
  FILE_FIND: 'file:find',
  FILE_SEARCH_BY_NAME: 'file:searchByName',
  FILE_PICK_FILES: 'file:pickFiles',

  // Claude config (model/provider groups switcher)
  CLAUDE_CONFIG_DIR: 'claudeConfig:dir',

  // Pi config: models.json 绝对路径（主进程用 join 拼，避免 renderer 猜分隔符）+ 写入一组模型配置
  PI_MODELS_PATH: 'pi:modelsPath',
  PI_APPLY_MODEL_CONFIG: 'pi:applyModelConfig',

  // Workspace
  WORKSPACE_OPEN: 'workspace:open',
  WORKSPACE_CURRENT: 'workspace:current',
  WORKSPACE_PICK_DIR: 'workspace:pickDir',

  // Search
  SEARCH_GREP: 'search:grep',
  SEARCH_REPLACE: 'search:replace',

  // Theme
  TITLE_BAR_UPDATE: 'titlebar:update',

  // Font
  FONT_ADJUST: 'font:adjust',
  FONT_LIST: 'font:list',

  // Focus
  FOCUS_SETTINGS: 'focus:settings',

  // Startup
  STARTUP_OPEN_PATH: 'startup:openPath',

  // CodeGraph
  CODE_SET_WORKSPACE: 'code:setWorkspace',
  CODE_IS_INITIALIZED: 'code:isInitialized',
  CODE_INIT: 'code:init',
  CODE_SEARCH_NODES: 'code:searchNodes',
  CODE_GET_CALLERS: 'code:getCallers',
  CODE_GET_CALLEES: 'code:getCallees',
  CODE_IS_INDEXING: 'code:isIndexing',
  CODE_PROGRESS: 'code:progress',           // push: init/index progress
  CODE_CANCEL_INIT: 'code:cancelInit',       // cancel ongoing init/index
  CODE_GET_STATS: 'code:getStats',
  CODE_INSTALL_MCP: 'code:installMcp',
  CODE_FIND_RELEVANT_CONTEXT: 'code:findRelevantContext',
  CODE_EXPLORE: 'code:explore',
  CODE_SET_ENABLED: 'code:setEnabled',
  CODE_CHECK_AVAILABLE: 'code:checkAvailable',

  // LSP (language server, on-demand)
  LSP_SET_ENABLED: 'lsp:setEnabled',
  LSP_SET_IDLE_KILL: 'lsp:setIdleKill',
  LSP_DEFINITION: 'lsp:definition',
  LSP_REFERENCES: 'lsp:references',
  LSP_STATUS: 'lsp:status',
  LSP_STOP: 'lsp:stop',
  LSP_SET_SCOPES: 'lsp:setScopes',
  LSP_CREATE_COMPILE_DB: 'lsp:createCompileDb',
  LSP_CALL_PREPARE: 'lsp:callPrepare',
  LSP_CALL_INCOMING: 'lsp:callIncoming',
  LSP_CALL_OUTGOING: 'lsp:callOutgoing',

  // Perf
  PERF_SNAPSHOT: 'perf:snapshot',

  // Voice input (sherpa-onnx in-process)
  VOICE_INFO: 'voice:info',
  VOICE_ENSURE_SERVER: 'voice:ensureServer',
  VOICE_TOGGLE_SERVER: 'voice:toggleServer',
  VOICE_TRANSCRIBE: 'voice:transcribe',
  VOICE_OPEN_MODEL_DIR: 'voice:openModelDir',
  VOICE_SET_MODEL: 'voice:setModel',
  VOICE_CHOOSE_MODEL_ROOT: 'voice:chooseModelRoot',
  VOICE_SET_MODEL_ROOT: 'voice:setModelRoot',
  VOICE_SET_SHORTCUT: 'voice:setShortcut',
  VOICE_SET_GLOBAL_ENABLED: 'voice:setGlobalEnabled',
  VOICE_TOGGLE: 'voice:toggle',

  // AI (OpenClaude)
  AI_CREATE: 'ai:create',
  AI_SEND: 'ai:send',
  AI_CANCEL: 'ai:cancel',
  AI_FORCE_STOP: 'ai:forceStop',
  AI_DESTROY: 'ai:destroy',
  AI_CHECK_AVAILABLE: 'ai:checkAvailable',
  AI_LIST_SESSIONS: 'ai:listSessions',
  AI_DELETE_SESSION: 'ai:deleteSession',
  AI_LOAD_SESSION_MESSAGES: 'ai:loadSessionMessages',
  AI_LIST_ALL_SESSIONS: 'ai:listAllSessions',
  AI_SEARCH_SESSIONS: 'ai:searchSessions',
  AI_LOAD_SESSION_MESSAGES_BY_DIR: 'ai:loadSessionMessagesByDir',
  AI_DELETE_SESSION_BY_DIR: 'ai:deleteSessionByDir',
  AI_PERMISSION_RESPONSE: 'ai:permissionResponse',
  AI_PLAN_EXECUTE: 'ai:planExecute',
  AI_SET_PERMISSION_MODE: 'ai:setPermissionMode',
  AI_SET_MODEL: 'ai:setModel',
  AI_RESOLVE_MODELS: 'ai:resolveModels',
  AI_RESOLVE_PI_MODELS: 'ai:resolvePiModels',
  AI_LIST_PI_SESSIONS: 'ai:listPiSessions',              // invoke: pi 会话历史（读 ~/.pi/agent/sessions）
  AI_SEARCH_PI_SESSIONS: 'ai:searchPiSessions',          // invoke: pi 会话全文搜索
  AI_LOAD_PI_SESSION_MESSAGES: 'ai:loadPiSessionMessages', // invoke: pi 会话转录（历史预览）
  AI_DELETE_PI_SESSION: 'ai:deletePiSession',            // invoke: 删除 pi 会话文件
  AI_PI_THINKING_LEVELS: 'ai:piThinkingLevels',          // invoke: pi 当前模型支持的思考强度
  AI_PI_SET_THINKING_LEVEL: 'ai:piSetThinkingLevel',     // invoke: 切换 pi 思考强度
  AI_RESOLVE_SKILLS: 'ai:resolveSkills',
  AI_SIDE_QUESTION: 'ai:sideQuestion',
  AI_SAVE_PASTED_IMAGE: 'ai:savePastedImage',   // invoke: 剪贴板图片落到 userData/pasted-images，返回路径供 @引用
  AI_SET_CONTEXT_WINDOW: 'ai:setContextWindow',
  AI_GET_CONTEXT_INFO: 'ai:getContextInfo',
  AI_SET_VISIBLE: 'ai:setVisible',       // invoke: renderer hidden → main drops stream tokens
  AI_SET_BUSY: 'ai:setBusy',             // send: 任意 AI 会话 busy 变化 → main 暂停/恢复 git 元数据监听
  AI_RESOLVE_CONFIG_DIR: 'ai:resolveConfigDir',
  AI_RESOLVE_PROJECT_DIR: 'ai:resolveProjectDir',  // invoke: cwd → ~/.claude/projects/<slug>（记忆目录的父目录）
  AI_SESSION_FILE_PATH: 'ai:sessionFilePath',     // invoke: 会话转录 jsonl 的绝对路径（claude / pi）
  AI_RENAME_SESSION: 'ai:renameSession',          // invoke: 同步会话显示名到 Claude Code（jsonl custom-title）
  AI_REVERT: 'ai:revert',
  AI_FORK: 'ai:fork',
  AI_FORK_TURN: 'ai:forkTurn',             // invoke: 从任意一轮分叉（源文件可能没有活跃 GUI 会话）
  AI_SESSION_GRAPH: 'ai:sessionGraph',     // invoke: 合并同组分叉文件 → 网状对话树
  AI_CREATE_BRANCH_WORKTREE: 'ai:createBranchWorktree', // invoke: 开一棵携带当前工作区改动的隔离工作树
  AI_LIST_USER_TURNS: 'ai:listUserTurns',  // invoke: real user turns from JSONL (single source of truth for revert index)
  AI_REPLY_INIT: 'ai:replyInit',          // invoke: init reply cursor for a session (pet bubble, TUI+GUI unified)
  AI_REPLY_STOP: 'ai:replyStop',          // invoke: clear reply cursor
  AI_REPLY_READ: 'ai:replyRead',          // invoke: event-driven incremental read (session idle → pet bubble)
  AI_REPLY: 'ai:reply',                   // push: new assistant reply text
  AI_MESSAGE: 'ai:message',               // push: full message (assistant text/tool_use)
  AI_STREAM_TOKEN: 'ai:streamToken',      // push: partial token for streaming display
  AI_PROGRESS: 'ai:progress',             // push: tool_progress events
  AI_PERMISSION: 'ai:permission',         // push: permission_request events
  AI_READY: 'ai:ready',                   // push: subprocess started, system init received
  AI_MODEL_CHANGED: 'ai:modelChanged',   // push: model switched via setModel
  AI_ERROR: 'ai:error',                   // push: process error or crash

  BOT_CONTROL: 'bot:control',             // push: main → renderer control request
  BOT_CONTROL_REPLY: 'bot:controlReply',  // push: renderer → main control result
  BOT_EVENTS: 'bot:events',               // invoke: buffered session activity events
  BOT_EVENT: 'bot:event',                 // push: live session activity event
  BOT_EXTERNAL_EVENT: 'bot:externalEvent', // push: local webhook event
  BOT_MAILBOX_INFO: 'bot:mailboxInfo',     // invoke: webhook endpoint info
  BOT_AVATARS: 'bot:avatars',              // invoke: snippets/assets/avatar-* image list
  BOT_MEMORY_FILE: 'bot:memoryFile',       // invoke: ensure & return bot MEMORY.md path
  BOT_HISTORY_FILE: 'bot:historyFile',     // invoke: latest Q&A record file (staging jsonl / archive json)
  BOT_HISTORY_DAYS: 'bot:historyDays',     // invoke: archived history days for a bot
  BOT_HISTORY_DAY: 'bot:historyDay',       // invoke: archived records of one day
  BOT_HISTORY_SEARCH: 'bot:historySearch', // invoke: BM25 search over archived history
  BOT_HISTORY_PRUNE: 'bot:historyPrune',   // invoke: delete archived history older than N days
  BOT_PLAYBOOKS_LIST: 'bot:playbooksList', // invoke: browser bot playbooks
  BOT_PLAYBOOKS_SAVE: 'bot:playbooksSave', // invoke: create/update a playbook
  BOT_PLAYBOOKS_DELETE: 'bot:playbooksDelete', // invoke: delete a playbook
  BOT_PLAYBOOKS_CHANGED: 'bot:playbooksChanged', // push: playbooks of a bot changed
  BOT_TRPG_STATE: 'bot:trpgState',         // invoke: TRPG world snapshot for a bot
  BOT_TRPG_CHANGED: 'bot:trpgChanged',     // push: TRPG state of a bot changed
  BOT_ALCHEMY_STATE: 'bot:alchemyState',   // invoke: alchemy lab snapshot for a bot
  BOT_ALCHEMY_CHANGED: 'bot:alchemyChanged', // push: alchemy lab of a bot changed
  BOT_LATEST_REPLY: 'bot:latestReply',     // invoke: latest assistant reply of a live session

  // App
  APP_VERSION: 'app:version',
  APP_HOME: 'app:home',
  SNIPPETS_LOAD: 'app:snippetsLoad',
  SNIPPETS_TOGGLE: 'app:snippetsToggle',
  SNIPPETS_CHANGED: 'app:snippetsChanged',
  BROWSER_OPEN: 'browser:open',           // push: 浏览器操控无 webview 时请求前端打开右栏浏览器


  // Pet (codex-style webp sprite sheet)
  PET_LIST: 'pet:list',
  PET_SET_ACTIVE: 'pet:setActive',
  PET_DELETE: 'pet:delete',
  PET_CHANGED: 'pet:changed',       // push: import/delete 后通知 renderer 重载

  // Pet floating window (app window ⇄ main ⇄ pet window)
  PETWIN_PUSH: 'petWin:push',             // app → main: 全量状态快照（main 缓存并转发）
  PETWIN_STATE: 'petWin:state',           // main → pet: 状态快照
  PETWIN_EVENT: 'petWin:event',           // app → main → pet: 一次性事件（旁路回复/注释）
  PETWIN_INTENT: 'petWin:intent',         // pet → main → app: 用户意图
  PETWIN_REPLY: 'petWin:reply',           // app → main → pet: 意图结果
  PETWIN_HITS: 'petWin:hits',             // pet → main: 可点击矩形（窗口内 CSS px）
  PETWIN_SPRITE_POS: 'petWin:spritePos',   // main → pet: 精灵在窗口内的坐标（拖动/跨屏由主进程算）
  PETWIN_DRAG: 'petWin:drag',             // pet → main: 拖拽开始（带精灵矩形）/结束（invoke，返回是否移动过）
  PETWIN_DRAG_STATE: 'petWin:dragState',  // main → pet: 拖拽中的方向/是否已移动
  PETWIN_READY: 'petWin:ready',           // pet → main: 请求缓存状态
  PETWIN_FOCUS: 'petWin:focus',           // main → app: 宠物窗口焦点变化
  PETWIN_RESET_POS: 'petWin:resetPos'     // app → main: 重置宠物窗口位置
} as const

export type VoiceModelKind = 'transducer' | 'sense-voice'

export interface VoiceModelInfo {
  name: string
  dir: string
  kind: VoiceModelKind
}

export interface VoiceInfo {
  modelDir: string
  modelRoot: string
  models: VoiceModelInfo[]
  selectedModel: string | null
  modelFound: boolean
  binaryPath: string
  binaryFound: boolean
  running: boolean
  error: string | null
}

export interface VoiceRootResult {
  ok: boolean
  error?: string
  canceled?: boolean
  info: VoiceInfo
}

export interface VoiceServerResult {
  ok?: boolean
  error?: string
  code?: 'model-missing' | 'binary-missing' | 'start-failed'
  modelDir?: string
  binaryPath?: string
}

export interface VoiceTranscribeResult {
  ok: boolean
  text?: string
  error?: string
  code?: 'model-missing' | 'binary-missing' | 'start-failed' | 'transcribe-failed'
  modelDir?: string
  binaryPath?: string
}

// LSP types
export interface LspLocation {
  path: string        // 绝对本地路径（主进程已把 file:// URI 转好）
  line: number        // 1-based
  column: number      // 1-based
  text?: string       // 该行源码（仅 references 填，用于列表里的代码缩略）
}

// ok=已用语言服务器解析；warming=冷启动中（本次回落既有索引）；unavailable=未安装/已禁用；
// no-db=clangd 查不到结果且工程没有编译数据库（补一个 compile_flags.txt 就能跳头文件）
export type LspDefinitionState = 'ok' | 'warming' | 'unavailable' | 'no-db'

export interface LspDefinitionResult {
  state: LspDefinitionState
  locations: LspLocation[]
}

// 引用查找与定义查找返回同形状；references 不做 no-db 判定（查不到引用是常态，不该报缺编译数据库）
export type LspReferencesResult = LspDefinitionResult

export interface LspCreateDbArgs {
  root: string          // 会话工作目录
  fullPath: string      // 当前文件，用于定位工程根
}

export interface LspCreateDbResult {
  ok: boolean
  path?: string
}

export interface LspStatus {
  available: Record<string, boolean>    // serverId → 服务器是否可解析
  running: { id: string; pid: number; root: string }[]
}

// definition 与 references 共用入参
export interface LspDefinitionArgs {
  root: string          // 会话工作目录（根的上界）
  langId: string        // Monaco 语言 id，主进程自行映射到服务器
  fullPath: string
  text: string          // 当前 buffer 内容（含未保存改动）
  line: number          // 1-based
  column: number        // 1-based
}

// 调用图的节点。id 由服务器给出的符号位置派生（同一符号在多次查询间复用同一 id），
// 主进程另存 LSP 原始 item（含 data 字段）—— 渲染层只当不透明句柄回传
export interface LspCallNode {
  id: string
  name: string
  kind: string        // 已从 LSP SymbolKind 数字归一为 function/method/class/... 文案
  filePath: string    // 绝对本地路径
  line: number        // 1-based
  column: number      // 1-based
  detail?: string     // 容器名（类/模块），浮层里当上下文
}

// 与跳转同形：ok / warming 之外多一个 empty（服务器答了但该位置不是可调用符号）
export type LspCallState = 'ok' | 'warming' | 'unavailable' | 'empty'

export interface LspCallResult {
  state: LspCallState
  nodes: LspCallNode[]
  // incoming 侧的回退来源：tsserver 不把 JSX 用法算作调用，组件只能靠引用找使用处。
  // 这类节点的 name 是所在行源码，且不可再展开
  via?: 'calls' | 'refs'
}

// 展开一层调用关系只需节点 id：LSP 原始 item 留在主进程
export interface LspCallRelationArgs {
  nodeId: string
}

// 可用的语言服务器清单：主进程注册表与设置面板共用，避免两处各写一份。
// short 是浮层徽标上的引擎名（"by LSP · tsserver"）
export const LSP_SERVERS: { id: string; label: string; short: string; installHint?: string }[] = [
  { id: 'python', label: 'Python (Pyright)', short: 'pyright' },
  { id: 'c', label: 'C / C++ (clangd)', short: 'clangd', installHint: 'clangd not found — run in terminal: winget install LLVM.LLVM' },
  { id: 'ts', label: 'TypeScript / JavaScript (tsserver)', short: 'tsserver' },
]

// Monaco 语言 id → 服务器 id（clangd 同时服务 c 与 cpp，tsserver 同时服务 ts 与 js）；主进程与渲染层共用
export const LSP_LANG_TO_SERVER: Record<string, string> = {
  python: 'python', c: 'c', cpp: 'c', typescript: 'ts', javascript: 'ts',
}

// Snippet types
export interface SnippetInfo {
  name: string
  enabled: boolean
  desc?: string
  order: number
}

export interface SnippetsLoadResult {
  css: string
  snippets: SnippetInfo[]
  dir: string
}

// Pet types (codex-style webp sprite sheet)
interface PetState {
  row: number
  frames: number
  frameDurationMs?: number
  loop?: boolean
}

export interface PetManifest {
  id: string
  displayName: string
  description?: string
  spritesheetUrl: string        // file:/// URL，renderer 直接作 background-image（无 CSP）
  frameWidth: number            // 默认 192
  frameHeight: number           // 默认 208
  cols: number                  // 默认 8
  rows: number                  // 默认 9
  frameDurationMs: number       // 默认 183
  states: Record<string, PetState>  // 默认 9 个 state（row 0-8）
}

export interface PetListResult {
  pets: PetManifest[]
  activeId: string | null
  dir: string
}

// Pet floating window: app 窗口是状态真相源，宠物窗口只渲染并回传意图
export type PetLogicalState = 'idle' | 'busy' | 'approval' | 'unfocused' | 'doubleTap' | 'sendMessage'

export interface PetWinRect { x: number; y: number; w: number; h: number }

export interface PetWinLayout {
  hits: PetWinRect[]
  sprite: PetWinRect | null
  hud?: boolean
  quick?: boolean
}

export interface PetWinPrefs {
  scale: number
  visible: boolean
  frameRate: number
  listenAi: boolean
  logicalStates: Record<string, string>
  logicalFrames: Record<string, number>
}

export interface PetDispatchEntry {
  id: string
  kind: 'session' | 'bot'
  name: string
  cwd?: string
  cwdKey?: string
  status: 'waiting' | 'done' | 'running'
  tool?: string
  detail?: string
  requestId?: string
  canRespond?: boolean
  toolInput?: Record<string, any>
}

export interface PetDispatchCwd {
  key: string
  name: string
  mascot?: string
  color?: string
}

export interface PetDispatchRound {
  input?: string
  event?: { label: string; detail?: string }
  reply?: string
}

export interface PetDispatchState {
  agentId: string | null
  agentName: string
  agentBusy: boolean
  agentPending: boolean
  rounds: PetDispatchRound[]
  needs: PetDispatchEntry[]
  running: PetDispatchEntry[]
  cwds: PetDispatchCwd[]
  disabledCwds: string[]
}

export interface PetWinState {
  logicalState: PetLogicalState
  activeSessionId: string | null
  activeSessionCwd: string | null
  sessions: { id: string; cwd: string; kind?: string }[]
  aiConfigDir?: string
  themeId: string
  prefs: PetWinPrefs
  dispatch?: PetDispatchState
}

export type PetWinEvent =
  | { type: 'btwReply'; detail: { pending?: boolean; text?: string | null; error?: string } }
  | { type: 'annotation'; detail: { rel: string; start?: number; end?: number } }
  | { type: 'outsideClick' }
  | { type: 'refreshCss' }

export type PetWinIntentType =
  | 'sendLine'
  | 'getInput'
  | 'openKeypadConfig'
  | 'dispatchSend'
  | 'dispatchRespond'
  | 'dispatchOpen'
  | 'dispatchFocus'

export interface PetWinIntent {
  id: number
  type: PetWinIntentType
  text?: string
  sessionId?: string
  requestId?: string
  approved?: boolean
  tool?: string
  toolInput?: Record<string, any>
  cwds?: string[]
}

export interface PetWinPoint {
  x: number
  y: number
}

export interface PetWinDragResult {
  moved: boolean
  dir: 'left' | 'right' | null
}

// Terminal types
export interface TerminalSession {
  id: string
  name: string
  cwd: string
  shell?: string
  sshConnectionId?: string
  active: boolean
  createdAt: number
}

export interface AuxTerminalTab {
  id: string
  terminals: TerminalSession[]
  sizes: number[]
  launchCommand?: string
}

export interface RenameTerminalResult {
  success: boolean
  session?: TerminalSession
  error?: string
}

export interface CreateTerminalOptions {
  id?: string
  cwd?: string
  name?: string
  shell?: string
  initCommand?: string
  sshConnectionId?: string
}

// SSH
export interface SshHost {
  id: string
  label: string
  host: string
  port?: number
  username?: string
  authMethod: 'password' | 'key' | 'agent'
  privateKeyPath?: string
}

export interface SshHostInput extends Omit<SshHost, 'id'> {
  id?: string
  password?: string
  passphrase?: string
}

export interface SshConnectOptions {
  hostId: string
  password?: string
  passphrase?: string
}

export type SshConnectionState = 'connected' | 'auth-failed' | 'error'

export interface SshConnectResult {
  connectionId: string
  state: SshConnectionState
  message?: string
  nodeVersion?: string
}

// Git types
export interface GitFileStatus {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'untracked' | 'staged' | 'unstaged' | 'conflicted'
  staged: boolean
  oldPath?: string
  additions?: number
  deletions?: number
}

export interface GitLogEntry {
  hash: string
  message: string
  author: string
  date: string
  refs?: string
}

export interface GitGraphEntry {
  hash: string
  parents: string[]
  refs: string
  message: string
  author: string
  date: string
}

export interface GitBranch {
  name: string
  current: boolean
  remote?: boolean
  // 该分支正被某棵 linked worktree 检出时的树路径（porcelain 解析，不看分支名前缀）
  worktreePath?: string
}

export interface GitSubmodule {
  path: string
  name: string
  absPath: string
  branch: string
  sha: string
  // 已声明但未初始化（git clone 默认不递归）：目录为空，进入会落到「不是 git 仓库」
  uninit?: boolean
}

export interface GitCommitFile {
  path: string
  status: 'added' | 'modified' | 'deleted' | 'renamed'
  additions: number
  deletions: number
  diff?: string
}

export interface GitShowResult {
  hash: string
  message: string
  author: string
  date: string
  files: GitCommitFile[]
  fileCount?: number
  diff?: string
  truncated?: boolean
  isRoot?: boolean
}

export interface GitStatusResult {
  files: GitFileStatus[]
  branch: string
  ahead: number
  behind: number
  staged: number
  unstaged: number
  untracked: number
  clean: boolean
  truncated: boolean
  totalFiles: number
}

export interface GitSummaryFile {
  path: string
  additions: number
  deletions: number
  status: string
}

export interface GitWorkspaceSummary {
  cwd: string
  repoRoot: string
  branch: string
  files: GitSummaryFile[]
  additions: number
  deletions: number
  filesCount: number
  untrackedCount: number
  error?: string
}

export type BotEventKind = 'turn_end' | 'permission_waiting' | 'ask_user' | 'process_exit'

export interface BotActivityEvent {
  kind: BotEventKind
  sessionId: string
  ts: number
  data?: Record<string, any>
}

export interface BotLatestReply {
  closed: boolean
  text: string
}

export interface BotSessionRestoreInfo {
  resumeSessionId: string
  cwd: string
  backend: 'claude' | 'pi'
  name: string
}

export interface BotExternalEvent {
  id: string
  event: string
  title?: string
  payload?: any
  source: 'http'
  receivedAt: number
}

export interface BotMailboxInfo {
  url: string
  token: string
}

export interface BotAvatarImage {
  name: string
  url: string
}

export interface BotHistoryEntry {
  ts: number
  role: 'user' | 'assistant'
  text: string
}

export interface BotHistoryHit {
  date: string
  ts: string
  role: 'user' | 'assistant'
  session?: string
  score: number
  snippet: string
  path: string
}

export interface BrowserPlaybookStep {
  tool?: string
  action: string
}

export interface BrowserPlaybook {
  id: string
  name: string
  site: string
  summary?: string
  steps: BrowserPlaybookStep[]
  notes?: string
  updatedAt: number
}

export type BrowserPlaybookInput = Partial<Omit<BrowserPlaybook, 'id' | 'updatedAt'>> & { id?: string }

export interface TrpgGoal {
  text: string
  progress: number
  done: boolean
}

export interface TrpgNpc {
  name: string
  role?: string
  desc?: string
  attitude: number
  goals: TrpgGoal[]
  knows: string[]
}

export interface TrpgPlayer {
  name: string
  concept?: string
  hp: number
  maxHp: number
  stats: Record<string, number>
  inventory: string[]
  status: string[]
  notes?: string
}

export interface TrpgQuest {
  title: string
  status: 'open' | 'done' | 'failed'
  desc?: string
}

export interface TrpgWorld {
  title: string
  system?: string
  premise?: string
  day: number
  time: string
  location: string
  locations: string[]
  player: TrpgPlayer
  npcs: TrpgNpc[]
  quests: TrpgQuest[]
  rumors: string[]
  flags: Record<string, string | number | boolean>
}

export interface TrpgRoll {
  id: string
  ts: number
  label?: string
  expr: string
  mode?: 'advantage' | 'disadvantage'
  dice: number[]
  modifier: number
  total: number
  dc?: number
  success?: boolean
}

export interface TrpgChronicleEntry {
  id: string
  ts: number
  day: number
  time: string
  location: string
  text: string
}

export interface TrpgSnapshot {
  world: TrpgWorld | null
  rolls: TrpgRoll[]
  chronicle: TrpgChronicleEntry[]
}

export interface AlchemyMetric {
  command: string
  regex: string
  direction: 'min' | 'max'
  unit?: string
}

export type AlchemyVerdict = 'baseline' | 'keep' | 'discard' | 'error'

export interface AlchemyRound {
  n: number
  ts: number
  hypothesis: string
  value?: number
  delta?: number
  verifyOk?: boolean
  verdict: AlchemyVerdict
  files?: number
  additions?: number
  deletions?: number
  commit?: string
  durationMs?: number
  outputTail?: string
  error?: string
}

export interface AlchemyLab {
  title: string
  cwd: string
  metric: AlchemyMetric
  verifyCommand?: string
  target?: number
  maxRounds: number
  status: 'running' | 'done' | 'stopped'
  sessionId?: string
  worktreePath?: string
  baseline?: number
  best?: number
  createdAt: number
  updatedAt: number
  rounds: AlchemyRound[]
}

export interface AlchemySnapshot {
  lab: AlchemyLab | null
  tsvPath: string
}

export interface CommitOptions {
  message: string
  files?: string[]
}

export interface AmendOptions {
  message?: string
}

export interface GitLineLogEntry {
  hash: string
  message: string
  author: string
  date: string
  uncommitted?: boolean
}

// PR 托管平台配置（github / gitlab / 内网 codehub）。
// token 只存在主进程（safeStorage 加密落 userData/pr-providers.json），renderer 只见 tokenSet
export type PrProviderType = 'github' | 'gitlab' | 'codehub'

export interface PrProvider {
  id: string
  type: PrProviderType
  host: string              // 匹配 remote 主机名（不含端口），如 github.com / codehub.xxx.cn
  baseUrl: string           // Web 根地址，如 https://codehub.xxx.cn（API 前缀按方言派生）
  trustSelfSigned: boolean  // 内网自签/内部 CA 证书
  token?: string            // 加密存储的 PAT / OAuth token
}

export interface PrProviderView extends Omit<PrProvider, 'token'> {
  tokenSet: boolean
}

export interface PrProviderInput {
  id?: string               // 缺省 = 新建
  type: PrProviderType
  host: string
  baseUrl: string
  trustSelfSigned: boolean
  token?: string            // 空串/缺省 = 保持原 token
}

export interface PrRemoteInfo {
  ok: boolean
  error?: string
  host?: string
  repoPath?: string         // group/sub/repo
  branch?: string           // 当前 HEAD = PR 源分支
  base?: string             // 推测的默认分支 = PR 目标
  provider?: PrProviderView | null
}

export interface CreatePrPayload {
  title: string
  body?: string
  base?: string
}

export interface PrResult {
  ok?: boolean
  url?: string
  number?: number
  error?: string
  needProvider?: boolean    // renderer 据此弹托管配置
}

export interface PrTestInput {
  id?: string
  host?: string
  repoPath?: string         // 传入则连带校验仓库可读
}

export interface PrTestResult {
  ok?: boolean
  login?: string
  error?: string
}

export interface PrListItem {
  number: number
  title: string
  url: string
  base: string
}

export interface PrListResult {
  ok?: boolean
  items?: PrListItem[]
  error?: string
}

export interface PrConflictResult {
  ok?: boolean
  conflict?: boolean
  error?: string
}

// File types
export interface FileNode {
  name: string
  path: string
  type: 'file' | 'directory'
  children?: FileNode[]
}

export interface ClipboardDescriptor {
  paths: string[]
  operation: 'copy' | 'cut'
  source: 'app' | 'os'
  error?: string
}

// Recently opened file entry (global, persisted in localStorage)
export interface RecentFileEntry {
  path: string      // fullPath
  line?: number     // 1-based line number
  endLine?: number  // 1-based end line for selection range
}

// Search types
export interface GrepMatch {
  file: string
  fullPath: string
  line: number
  column: number
  content: string
}

export interface GrepSearchResult {
  matches: GrepMatch[]
  total: number
  truncated: boolean
}

export interface ReplaceResult {
  filesModified: number
  totalReplacements: number
  errors: string[]
}

// CodeGraph types
export interface CodeSymbol {
  id: string
  name: string
  kind: string
  filePath: string
  line: number
  column: number
  signature?: string
}

// AI (Claude CLI) types
type AiMessageType =
  | 'system'
  | 'assistant'
  | 'user'
  | 'result'
  | 'stream_event'
  | 'permission_request'
  | 'tool_progress'

export interface AiMessage {
  sessionId: string
  type: AiMessageType
  role?: 'assistant' | 'user'
  // Stable across multi-block assistant messages. CLI's stream-json emits one assistant
  // message per content block (thinking, then text, then tool_use) but the underlying
  // message.id is the same. Without this, renderer appends each block as a separate
  // message → same sentence shows twice.
  messageId?: string
  content?: string
  thinking?: string
  thinkingDurationMs?: number
  model?: string
  toolUse?: AiToolUse[]
  toolResult?: AiToolResult
  error?: string
  installCmd?: string
  costUsd?: number
  numTurns?: number
  durationMs?: number
  contextPercent?: number | null
  subtype?: 'success' | 'error_max_tokens' | 'error_during_execution'
  isAborted?: boolean
  parentToolUseId?: string
  // 由主进程 turnByLine(parseUserTurns 对齐)注入：resume 历史中轮间无 result 行时，
  // renderer 的 prev-assistant 启发式会误判真实输入为工具回填，此标记绕过启发式
  isRealUserTurn?: boolean
  // 自动化触发消息的来源标记；仅本地乐观消息携带，历史回放不还原
  sourceKind?: 'schedule' | 'once' | 'session' | 'wait' | 'mail' | 'external' | 'batch' | 'playbook' | 'bot'
  sourceLabel?: string
  sourceDetail?: string
  sourceSessionId?: string
  sourceResumeSessionId?: string
  sourceSessionCwd?: string
  sourceBackend?: 'claude' | 'pi'
  timestamp: number
}

export const AI_FILE_EDIT_TOOLS = new Set([
  'write_file', 'edit_file', 'file_write', 'file_edit',
  'create_file', 'replace', 'insert', 'Write', 'Edit', 'NotebookEdit',
  'delete_file', 'DeleteFile', 'file_delete', 'rm', 'Remove', 'remove',
])

// 非 Claude 模型(代理/中转)常把嵌套数组参数双重编码为 JSON 字符串,或整个传成对象;
// 工具 input 是从 CLI 原样透传的,消费前必须归一化,否则 .map/.forEach 直接崩渲染
export function asToolArray<T>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[]
  if (typeof v === 'string' && v) {
    try {
      const parsed = JSON.parse(v)
      if (Array.isArray(parsed)) return parsed as T[]
    } catch { /* fall through */ }
  }
  return []
}

export interface AiToolUse {
  id: string
  name: string
  input: Record<string, any>
  result?: AiToolResult
}

export interface AiToolResult {
  toolUseId: string
  content: string
  isError: boolean
}

// A real user turn in the JSONL — single source of truth for revert/fork indexing.
// Slash command groups (caveat/command-name/args/stdout) collapse to one turn with
// isInternal=true; plain user text is one turn with isInternal=false. lineIdx is the
// JSONL line index of the turn's first line, used by truncate to locate the cut point.
export interface UserTurn {
  lineIdx: number
  content: string
  isInternal: boolean
}

// ── 网状对话（graph view）────────────────────────────────────────
// 一轮对话 = 一个节点；分支 = 从某个节点再长出一条会话（分叉文件）。
// 同一棵树的文件共享 uuid 前缀，按 uuid 去重合并即得整图。

export interface AiGraphFork {
  claudeSessionId: string  // 承载该轮的分支文件（fork 的复制源）
  sourceCwd: string        // 该文件所在项目目录对应的 cwd（worktree 分支与主树不同）
  content: string          // 该轮 user 文本（fork 按内容+occurrence 定位）
  occurrence: number       // 同一文本第几次出现
}

export interface AiGraphNode {
  id: string               // 该轮 user 行的 uuid
  parentId: string | null
  title: string            // user 文本摘要
  preview: string          // 该轮 assistant 回复摘要
  timestamp: number
  toolCallCount: number
  hasReply: boolean
  depth: number
  active: boolean          // 在当前会话的路径上
  branchIds: string[]      // 包含该轮的会话文件
  tipBranchIds: string[]   // 以该轮为末尾的会话文件（可直接续聊，无需分叉）
  fork: AiGraphFork | null // 合成节点（worktree 起点）没有对应轮次
  worktreeStart?: boolean  // worktree 分支的起点节点，与该分支的轮次分开显示
}

export interface AiGraphBranch {
  claudeSessionId: string
  cwd: string              // 该文件所在项目目录对应的 cwd（worktree 分支与主树不同，必须按它开会话）
  worktree: 'cli' | 'branch' | null  // 该分支是否跑在隔离工作树里
  branch: string | null              // 工作树检出的 git 分支名（非工作树 / detached 时为 null）
  turnCount: number
  tipNodeId: string | null
  forkNodeId: string | null          // 该分支从哪个节点长出来（无数独有轮次时等于 tip）
  createdAt: number
}

export interface AiGraph {
  rootId: string
  activeClaudeSessionId: string
  nodes: AiGraphNode[]
  branches: AiGraphBranch[]
}

export interface AiPermissionRequest {
  sessionId: string
  requestId: string       // tool_use_id from control_request
  tool: string            // tool_name
  description: string
  command?: string
  toolInput?: Record<string, any>  // original tool_input, needed for control_response
}

export interface AiSlashCommand {
  name: string
  description: string
  argumentHint?: string
}

interface AiRunningTool {
  tool: string
  elapsed: number
  updatedAt: number
}

export interface AiExamplePrompt {
  label: string
  prompt: string
}

export interface AiReply {
  sessionId: string
  messageId: string
  text: string
  timestamp: number
}

// Cross-project Claude history (Nga tab). projectDir is the absolute path to the
// project directory under <configDir>/projects, used to load/delete without a cwd.
// cwd is the real working directory recorded in the JSONL, used to resume.
export interface AiSessionSummary {
  session_id: string
  name: string
  timestamp: number
  model: string
  sizeBytes: number
  cwd: string
  projectDir: string
  projectDirName: string
  inCurrentProject: boolean
}

export interface AiSearchMatch {
  role: 'user' | 'assistant'
  text: string
}

export interface AiSessionSearchGroup extends AiSessionSummary {
  matches: AiSearchMatch[]
}

export interface AiSearchOptions {
  configDir?: string
  currentCwd?: string
  caseSensitive?: boolean
  maxFileBytes?: number
  maxMatchesPerSession?: number
  maxSessionsPerProject?: number
  maxTotalMatches?: number
}

export type AiBackend = 'claude' | 'pi'

export interface AiPiModelRow {
  id: string
  name: string
  provider: string
  contextWindow?: number
}

// 一组 pi 模型配置 → 写入 agentDir 下 models.json 的 providers.<providerId>，
// 并为同一 provider 声明默认模型 / 思考等级（写入 settings.json，留空则不动）。
// 每个模型带可选 contextWindow / maxTokens（"128k"/"1m"/纯数字），留空则继承该模型原有值
export interface PiModelConfigEntry {
  id: string
  contextWindow?: string
  maxTokens?: string
}

export interface PiModelConfigPayload {
  providerId: string
  baseUrl?: string
  api?: string
  apiKey?: string
  models: PiModelConfigEntry[]
  defaultModel?: string
  thinkingLevel?: string
}

export interface AiLiveState {
  streaming: boolean
  streamBuffer: string
  thinkingBuffer: string
  thinkingStartedAt: number | null
  fast: boolean
}

export interface AiSessionState {
  backend: AiBackend
  ready: boolean
  busy: boolean
  messages: AiMessage[]
  pendingPermission: AiPermissionRequest | null
  slashCommands: AiSlashCommand[]
  model: string
  thinkingLevel?: string
  contextPercent: number | null
  name: string
  userTurns: UserTurn[]
  cwd: string
  worktreePath?: string
  worktreeBranch?: string
  pipedPrompt?: string
  // 会话级 GUI 操控开关，仅对话开始前在 AiTab 头部点亮；不落盘，
  // Claude 恢复会话时按转录里是否用过 mcp__vibe* 工具推断（pi 不自动恢复）；
  // 切换会 destroy+重 spawn CLI，会话产生消息后按钮隐藏
  computerUse?: boolean
  browserUse?: boolean
  // busy 时发消息（插话）打点：isAborted result 至此 5s 内视为"中断切轮"，busy 保持 true
  interjectingAt?: number
  // 网状视图投递待发消息时自增，唤醒 AiTab 的投递 effect（已 ready 的会话不会因 ready 变化重跑）
  pendingSendTick?: number
  runningTools: Record<string, AiRunningTool>
}

export type AiPermissionMode = 'plan' | 'acceptEdits' | 'bypassPermissions'

export type BotKind = 'dispatch' | 'appearance' | 'codegraph' | 'browser' | 'trpg' | 'alchemy' | 'custom'

export interface AiBotCreateOptions {
  id: string
  kind: BotKind
  soul: string
}

export interface AiCreateOptions {
  sessionId: string
  cwd: string
  name?: string
  autoApprove: boolean
  permissionMode: AiPermissionMode
  backend: AiBackend
  resumeSessionId?: string
  model?: string
  cliCommand?: string
  configDir?: string
  enableWorktree?: boolean
  // 调用方已建好的 worktree（网状视图的分支）：直接以它作为工作目录，并登记以便销毁时清理
  worktreePath?: string
  computerUse?: boolean
  browserUse?: boolean
  bot?: AiBotCreateOptions
  // 只登记 dormant 元数据，等首条消息 / revert / fork 时再 --resume 拉起进程
  lazy?: boolean
  // pi revert 重建会话时用：renderer 已把消息乐观截断到回退点，重放历史会让两段叠加
  skipHistoryReplay?: boolean
}

export interface BotControlRequest {
  id: string
  op: string
  args?: any
}

export interface BotControlReply {
  id: string
  ok: boolean
  result?: any
  error?: string
}

export interface AiSendPayload {
  sessionId: string
  message: string
}

export interface AiPermissionResponsePayload {
  sessionId: string
  requestId: string
  approved: boolean
  tool?: string
  toolInput?: Record<string, any>
  feedback?: string  // For deny path: shown to model as reason. For ExitPlanMode keep-planning feedback.
}

// Clear conversation context + restart in acceptEdits mode + send plan as first message.
// Used by ExitPlanMode "Clear + Execute" path: plan is already on disk (input.planFilePath).
export interface AiPlanExecutePayload {
  sessionId: string
  planFilePath: string
  model?: string
  resume?: boolean
}

// Switch permission mode at runtime via control_request subtype=set_permission_mode
// (no subprocess restart). Validated against Claude CLI 2.1.139 raw stream-json input.
export interface AiSetPermissionModePayload {
  sessionId: string
  mode: AiPermissionMode
}

// Switch model at runtime via control_request subtype=set_model
// (same pattern as set_permission_mode). CLI resolves aliases (opus/sonnet/haiku)
// via ANTHROPIC_DEFAULT_*_MODEL env vars.
export interface AiSetModelPayload {
  sessionId: string
  model: string
}

// Actual names the default/opus/sonnet/haiku aliases resolve to, read from the session
// configDir's settings.json env block, then shell env, falling back to the alias.
// default resolves via ANTHROPIC_MODEL > settings "model" > literal "default".
export interface AiResolvedModels {
  default: string
  opus: string
  sonnet: string
  haiku: string
}

// Side question via control_request subtype=side_question (CLI >= 2.1.209).
// Answers in a forked, tool-less context without interrupting the main turn;
// response never enters the conversation transcript.
export interface AiSideQuestionPayload {
  sessionId: string
  question: string
}

// Manually override a session's max context window (tokens), persisted by
// claudeSessionId so resumed conversations keep the custom value.
export interface AiSetContextWindowPayload {
  sessionId: string
  contextWindow: number
}

// Fallback context window (tokens) when the model name carries no [Nk|Nm] marker.
export const DEFAULT_AI_CONTEXT_WINDOW = 200_000

// Revert conversation to a specific user message by truncating the JSONL and restarting CLI.
// Scope 'conversation' only rewinds messages; 'both' also asks the CLI to restore files from
// its file-history checkpoints before the transcript is truncated.
export interface AiRevertPayload {
  sessionId: string
  scope: 'conversation' | 'both'
  cwd: string
  // claude：目标轮次在 JSONL 里的精确行号（parseUserTurns.lineIdx）。主进程重新解析后
  // 按行号定位并校验 content，对不上返回 stale，不回退到任何下标猜测。
  lineIdx?: number
  content?: string
  // pi：没有 JSONL 轮次表，按渲染层轮次下标 + content/occurrence 定位。
  userMessageIndex?: number
  occurrence?: number
}

// Fork conversation at a specific user message: create a new truncated JSONL with a fresh
// session ID. The renderer spawns a new CLI process via --resume to the forked session.
export interface AiForkPayload {
  sessionId: string
  cwd: string
  lineIdx?: number
  content?: string
  userMessageIndex?: number
  occurrence?: number
}

export interface AiForkTurnPayload {
  sessionId: string              // 发起分叉的活跃会话（提供 cwd / configDir）
  sourceClaudeSessionId: string  // 复制源分支文件
  cwd: string
  content: string                // 目标轮的 user 文本
  occurrence: number
  sourceCwd?: string             // 源文件所在项目目录对应的 cwd（缺省 = cwd）
  targetCwd?: string             // 新文件写到哪个 cwd 的项目目录（缺省 = sourceCwd）；worktree 分支靠它落地
}