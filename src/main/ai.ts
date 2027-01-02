import { ipcMain, app } from 'electron'
import { spawn, ChildProcess, execSync } from 'child_process'
import { randomUUID } from 'crypto'
import { readFile, readdir, stat, rm, mkdir, writeFile, open, appendFile } from 'fs/promises'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join, isAbsolute, basename } from 'path'
import { setGitMetaPaused } from './watcher'
import { homedir } from 'os'
import { send, setAiMainWindow, setRendererVisible, sanitizeEnvForCli, mcpUsageHint } from './ai-shared'
import {
  hasPiSession, createPiSession, sendPiTurn, cancelPiTurn, forceStopPi, destroyPiSession, cleanupPiSessions,
  setPiModel, piContextInfo, setPiContextWindow, respondPiPermission, resolvePiModels, resolvePiCommands, findPiBinary,
  piThinkingLevels, setPiThinkingLevel, piSessionCwd,
} from './pi'
import { IPC_CHANNELS, DEFAULT_AI_CONTEXT_WINDOW, asToolArray } from '../shared/types'
import { emitBotEvent } from './bot-events'
import { cleanText } from './ai-text'
import { botHistoryFile, botMemoryDir, botMemoryFile, botMemoryInstruction, ingestBotHistory, ingestBotTranscript, recordBotTranscript, renderMemoryBlock } from './bot-memory'
import { loadBrowserPlaybooks, renderBrowserPlaybookIndex } from './browser-playbooks'
import { botDisallowedTools } from './bot-tools-policy'
import { guiToolKind } from '../shared/guiTools'
import type { AiBackend, AiCreateOptions, AiToolUse, AiToolResult, AiMessage, AiSendPayload, AiPermissionResponsePayload, AiPermissionMode, AiSetPermissionModePayload, AiSetModelPayload, AiSideQuestionPayload, AiSetContextWindowPayload, AiSlashCommand, UserTurn, AiReply, AiSessionSummary, BotKind } from '../shared/types'

// 其余主进程模块（ai-plan-execute/ai-revert/index）仍从 './ai' 取这两个
export { send, setAiMainWindow, cleanText }

export interface ManagedAiSession {
  process: ChildProcess
  sessionId: string
  cwd: string
  name?: string
  lineBuffer: Buffer
  ready: boolean
  claudeSessionId?: string
  contextWindow?: number
  lastUsage?: Record<string, number>
  // 纯生成速度累积：每条 API 请求的 output_tokens / (首个 delta→message_delta)，
  // 不含预填充与首 token 等待，空闲后 cache 失效不会把速度拉低
  apiFirstTokenAt?: number
  speedStats?: { tokens: number; ms: number }
  permissionMode?: AiPermissionMode
  model?: string
  configDir?: string
  cliCommand?: string
  pendingPermission?: {
    requestId: string
    toolName: string
    toolInput: Record<string, any>
    toolUseId?: string
  }
  cancelRequested?: boolean
  awaitingUserInput?: boolean
  resumeTargetMissing?: boolean
  revertAwaitingReady?: boolean
  enableWorktree?: boolean
  worktreePath?: string
  worktreeBranch?: string
  preWorktreeSnapshot?: Map<string, string>
  computerUse?: boolean
  browserUse?: boolean
  bot?: {
    id: string
    kind: BotKind
    soulPath: string
    mcpConfigPath?: string
    memoryDir: string
    baseSoul?: string
  }
  lastActivity?: number
  turnActive?: boolean
}

// 命中片段窗口：向前留少量上下文，命中词后留主展示区
const SNIPPET_CONTEXT_BEFORE = 20
const SNIPPET_CONTEXT_AFTER = 160

// 关键词落在长文本中后段时，直接从头截断会让关键词被裁掉看不见，
// 故以命中位置为中心取窗口，两端加省略号。claude/pi 会话搜索共用。
export function buildMatchSnippet(text: string, index: number, queryLen: number): string {
  if (index <= SNIPPET_CONTEXT_BEFORE) {
    const end = queryLen + SNIPPET_CONTEXT_AFTER
    return text.length > end ? `${text.slice(0, end)}…` : text
  }
  const start = index - SNIPPET_CONTEXT_BEFORE
  const end = Math.min(text.length, index + queryLen + SNIPPET_CONTEXT_AFTER)
  return `…${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

const COMMAND_NAME_RE = /<command-name>([\s\S]*?)<\/command-name>/
const COMMAND_ARGS_RE = /<command-args>([\s\S]*?)<\/command-args>/

// 从 slash 命令的 caveat/command/stdout 组行重建纯文本（如 "/model haiku"）。
// command-name 内容已含 `/`，不另补。无 command-name 返回 ''。
function reconstructSlashCommand(groupContents: string[]): string {
  let name = ''
  let args = ''
  for (const c of groupContents) {
    const nm = c.match(COMMAND_NAME_RE)
    if (nm) name = nm[1].trim()
    const am = c.match(COMMAND_ARGS_RE)
    if (am) args = am[1].trim()
  }
  if (!name) return ''
  return args ? `${name} ${args}` : name
}

// Parse JSONL lines into user turns — single source of truth for revert/fork indexing,
// shared by truncateJsonlAtUserMessage, loadSessionMessages, and the listUserTurns IPC.
// A slash group = consecutive user-string lines with empty cleanText (caveat/command/stdout
// wrappers); reconstructSlashCommand rebuilds "/model haiku" from them, counting the group
// as 1 turn. Non-user lines (system/attachment/queue-operation) interspersed within a group
// do NOT break it: a failing /model that emits its error as a mid-group type=system line must
// still count as 1, not 2 (the bug that corrupted revert indices). A group ends only at a
// cleanText-non-empty user text or a new isMeta caveat.
export function parseUserTurns(lines: string[]): UserTurn[] {
  const turns: UserTurn[] = []
  let i = 0
  while (i < lines.length) {
    let msg: any
    try { msg = JSON.parse(lines[i]) } catch { i++; continue }
    const isUserStr = msg.type === 'user' && typeof msg.message?.content === 'string'
    if (!isUserStr) { i++; continue }

    const cleaned = cleanText(msg.message.content)
    if (cleaned !== '') {
      // 系统注入消息（AskUserQuestion 回答、plan 批准、continuation）带 isMeta，
      // task-notification 由 CLI 以 promptSource='system' 写入，二者只存在于 JSONL，
      // 不计入用户轮次，否则重载渲染成用户气泡、回合被劈成两段且 revert 索引错位。
      // 兜底：修复前写入的旧会话无 isMeta 标记，按内容特征识别
      if (msg.isMeta === true
        || msg.promptSource === 'system'
        || cleaned.includes('AskUserQuestionResultBase64:')
        || cleaned.startsWith('The user skipped this AskUserQuestion')) {
        i++; continue
      }
      turns.push({ lineIdx: i, content: cleaned, isInternal: false })
      i++
      continue
    }

    const groupStart = i
    const groupContents: string[] = [msg.message.content]
    let j = i + 1
    while (j < lines.length) {
      let nxt: any
      try { nxt = JSON.parse(lines[j]) } catch { break }
      const nxtUserStr = nxt.type === 'user' && typeof nxt.message?.content === 'string'
      if (!nxtUserStr) { j++; continue }
      if (cleanText(nxt.message.content) !== '') break
      if (nxt.isMeta) break
      groupContents.push(nxt.message.content)
      j++
    }
    const reconstructed = reconstructSlashCommand(groupContents)
    if (reconstructed) {
      turns.push({ lineIdx: groupStart, content: reconstructed, isInternal: true })
    }
    i = j
  }
  return turns
}

// 转录的 user turns 查询：同一文件（size+mtime 未变）直接吃缓存。
// 回合末（AI_LIST_USER_TURNS）与历史加载都走这里，一次回合里
// 同一份 3MB 级转录原本会被整读多次，现在只有文件真变了才重读一次。
const turnsCache = new Map<string, { size: number; mtimeMs: number; turns: UserTurn[] }>()
// 同一文件并发查询合并：缓存要等读+解析结束才落，期间涌入的调用若各自整读会叠出几百份 6MB 字符串
const turnsInflight = new Map<string, Promise<UserTurn[]>>()

export function readUserTurnsCached(jsonlPath: string): Promise<UserTurn[]> {
  const pending = turnsInflight.get(jsonlPath)
  if (pending) return pending
  const task = (async () => {
    const st = await stat(jsonlPath).catch(() => null)
    if (!st) return []
    const hit = turnsCache.get(jsonlPath)
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.turns
    const content = await readFile(jsonlPath, 'utf-8').catch(() => null)
    if (content === null) return hit?.turns ?? []
    const turns = parseUserTurns(content.split('\n').filter(Boolean))
    turnsCache.set(jsonlPath, { size: st.size, mtimeMs: st.mtimeMs, turns })
    return turns
  })().finally(() => turnsInflight.delete(jsonlPath))
  turnsInflight.set(jsonlPath, task)
  return task
}

export const aiSessions = new Map<string, ManagedAiSession>()

export type DormantAiSession = Pick<ManagedAiSession,
  | 'sessionId' | 'cwd' | 'name' | 'claudeSessionId' | 'contextWindow' | 'lastUsage' | 'speedStats'
  | 'permissionMode' | 'model' | 'configDir' | 'cliCommand'
  | 'enableWorktree' | 'worktreePath' | 'worktreeBranch' | 'preWorktreeSnapshot'
  | 'computerUse' | 'browserUse' | 'bot'>

const dormantSessions = new Map<string, DormantAiSession>()
const AI_IDLE_REAP_MS = 20 * 60_000
const IDLE_REAP_SWEEP_MS = 60_000
let idleReapTimer: NodeJS.Timeout | null = null

export function getAiSessionMeta(sessionId: string): ManagedAiSession | DormantAiSession | undefined {
  return aiSessions.get(sessionId) || dormantSessions.get(sessionId)
}

function touchSession(session: ManagedAiSession): void {
  session.lastActivity = Date.now()
}

type BotConfigProvider = {
  write: (sessionId: string, botId: string, kind: BotKind) => string | undefined
  remove: (sessionId: string) => void
}
let botConfigProvider: BotConfigProvider | null = null
export function setBotConfigProvider(provider: BotConfigProvider): void {
  botConfigProvider = provider
}

// Reverse map: CLI session ID (e.g. "claude-xxx") → renderer session ID ("term-xxxxx")
// Used by loadSessionMessages to look up contextWindow from the correct aiSessions entry.
const cliSessionToRenderer = new Map<string, string>()

// ── /btw side questions (control_request subtype=side_question, CLI >= 2.1.209) ──
// CLI answers in a forked, tool-less, 1-turn context: the main turn keeps running
// and the JSONL transcript stays clean (skipTranscript). The final answer arrives
// as control_response {response:{subtype:'success',request_id,response:{response,synthetic}}};
// started/api_retry progress comes as system/control_request_progress (ignored here —
// the pet shows its own pending bubble).
type SideQuestionResult = { success: boolean; response?: string | null; synthetic?: boolean; error?: string }
interface SideQuestionPending {
  sessionId: string
  resolve: (r: SideQuestionResult) => void
  timer: NodeJS.Timeout
}
const sidePending = new Map<string, SideQuestionPending>()
const SIDE_QUESTION_TIMEOUT_MS = 120_000

function settleSideQuestion(requestId: string, r: SideQuestionResult): void {
  const p = sidePending.get(requestId)
  if (!p) return
  sidePending.delete(requestId)
  clearTimeout(p.timer)
  p.resolve(r)
}

function dropSideQuestionsForSession(sessionId: string, reason: string): void {
  for (const [reqId, p] of sidePending) {
    if (p.sessionId === sessionId) settleSideQuestion(reqId, { success: false, error: reason })
  }
}

// ── CLI file checkpoints (control_request subtype=rewind_files) ──
// 只有 spawn 时带 CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING 的会话才有快照；
// 旧会话没有 file-history，CLI 回 canRewind:false。
type RewindFilesResult = { success: boolean; canRewind?: boolean; filesChanged?: string[]; error?: string }
interface RewindPending {
  resolve: (r: RewindFilesResult) => void
  timer: NodeJS.Timeout
}
const rewindPending = new Map<string, RewindPending>()
const REWIND_TIMEOUT_MS = 30_000

function settleRewind(requestId: string, r: RewindFilesResult): void {
  const p = rewindPending.get(requestId)
  if (!p) return
  rewindPending.delete(requestId)
  clearTimeout(p.timer)
  p.resolve(r)
}

export function requestRewindFiles(session: ManagedAiSession, userMessageId: string): Promise<RewindFilesResult> {
  if (session.process.exitCode !== null) return Promise.resolve({ success: false, error: 'AI process has exited' })
  const requestId = `rewind-${randomUUID()}`
  return new Promise<RewindFilesResult>((resolve) => {
    const timer = setTimeout(() => settleRewind(requestId, { success: false, error: 'File rewind timed out' }), REWIND_TIMEOUT_MS)
    rewindPending.set(requestId, { resolve, timer })
    try {
      touchSession(session)
      session.process.stdin!.write(JSON.stringify({
        type: 'control_request',
        request_id: requestId,
        request: { subtype: 'rewind_files', user_message_id: userMessageId },
      }) + '\n')
    } catch {
      settleRewind(requestId, { success: false, error: 'File rewind write failed' })
    }
  })
}
// 窗口与推送 helper 拆到 ai-shared：pi 后端同样要推送 AI_* 事件，
// 留在本文件会与 ai.ts → pi 的依赖形成环。

const AI_INSTALL_CMD = 'npm install -g @anthropic-ai/claude-code@latest'

type BinaryResult = { binary: string } | { error: string; installCmd: string }
type SpawnError = { error: string; installCmd: string }

function findBinary(customCommand?: string): BinaryResult {
  const names = customCommand ? [customCommand] : ['claude', 'openclaude', 'opencc']
  for (const name of names) {
    try {
      const cmd = process.platform === 'win32' ? `where.exe ${name}` : `which ${name}`
      execSync(cmd, { encoding: 'utf-8', timeout: 5000, stdio: 'pipe' })
      return { binary: name }
    } catch { /* try next */ }
  }
  return { error: `Claude CLI not found. Install with: ${AI_INSTALL_CMD}`, installCmd: AI_INSTALL_CMD }
}


function platformPrompt(cwd: string): string {
  const platformDesc = process.platform === 'win32'
    ? 'Windows (use paths like C:\\Users\\... with backslashes)'
    : process.platform === 'darwin'
      ? 'macOS (use paths like /Users/...)'
      : 'Linux (use paths like /home/user/...)'
  return `You are running on ${platformDesc}. The workspace directory is: ${cwd}`
}

export function botTranscriptPath(cwd: string, configDir: string | undefined, claudeSessionId: string): string {
  const projectDir = resolveProjectDir(cwd, configDir) || join(getProjectsRoot(configDir), normalizeCwdToProjectDir(cwd))
  return join(projectDir, `${claudeSessionId}.jsonl`)
}

async function appendCustomTitleLine(jsonlPath: string, claudeSessionId: string, title: string): Promise<void> {
  if (!existsSync(jsonlPath)) return
  try {
    const st = await stat(jsonlPath)
    let prefix = ''
    if (st.size > 0) {
      const fh = await open(jsonlPath, 'r')
      try {
        const buf = Buffer.alloc(1)
        await fh.read(buf, 0, 1, st.size - 1)
        if (buf[0] !== 10) prefix = '\n'
      } finally {
        await fh.close()
      }
    }
    await appendFile(jsonlPath, `${prefix}${JSON.stringify({ type: 'custom-title', customTitle: title, sessionId: claudeSessionId })}\n`, 'utf-8')
  } catch { /* ignore */ }
}

// Build the standard Claude CLI arg list (stream-json + permission-prompt-tool stdio).
// Explicit platform description is appended to --append-system-prompt as a safety net
// in case env sanitization is incomplete.
function buildClaudeArgs(opts: {
  cwd: string
  name?: string
  permissionMode: AiPermissionMode
  resumeSessionId?: string
  model?: string
  enableWorktree?: boolean
  computerUse?: boolean
  browserUse?: boolean
  mcpConfigPath?: string
  browserMcpConfigPath?: string
  bot?: { kind?: BotKind; soulPath: string; mcpConfigPath?: string; memoryDir?: string }
}): string[] {
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--input-format', 'stream-json',
    '--permission-prompt-tool', 'stdio',
    '--verbose',
    '--include-partial-messages',
    '--permission-mode', opts.permissionMode,
  ]
  if (opts.bot) {
    args.push('--append-system-prompt-file', opts.bot.soulPath)
    if (opts.bot.memoryDir) args.push('--add-dir', opts.bot.memoryDir)
    args.push('--disallowedTools', botDisallowedTools(opts.bot.kind).join(','))
  } else {
    args.push('--append-system-prompt', [
      platformPrompt(opts.cwd),
      mcpUsageHint(opts),
    ].filter(Boolean).join(' — '))
  }
  if (opts.resumeSessionId) {
    args.push('--resume', opts.resumeSessionId)
  }
  if (opts.name) {
    args.push('--name', opts.name)
  }
  if (opts.model) {
    args.push('--model', opts.model)
  }
  if (opts.enableWorktree) {
    args.push('--worktree')
  }
  if (opts.mcpConfigPath) {
    args.push('--mcp-config', opts.mcpConfigPath)
  }
  if (opts.browserMcpConfigPath) {
    args.push('--mcp-config', opts.browserMcpConfigPath)
  }
  if (opts.bot?.mcpConfigPath) {
    args.push('--mcp-config', opts.bot.mcpConfigPath)
  }
  return args
}

// Spawn a Claude CLI subprocess with the standard args. Returns the ChildProcess on success,
// or the findBinary error result (caller decides how to surface to UI).
function snapshotWorktrees(cwd: string): Map<string, string> {
  const map = new Map<string, string>()
  try {
    const output = execSync('git worktree list --porcelain', { cwd, encoding: 'utf-8', timeout: 5000, stdio: 'pipe' })
    let wtPath = ''
    for (const line of output.split('\n')) {
      if (line.startsWith('worktree ')) wtPath = line.replace('worktree ', '').trim()
      else if (line.startsWith('branch refs/heads/') && wtPath) {
        map.set(wtPath, line.slice('branch refs/heads/'.length).trim())
      }
    }
  } catch { /* ignore */ }
  return map
}

// The CLI mirrors the config-dir name inside the repo as its project-local folder (claude →
// ./.claude/worktrees, openclaude → ./.openclaude/worktrees, a custom ".opencc" → ./.opencc/worktrees).
// Deriving the marker from the config dir keeps one field driving both history lookup
// (~/.opencc/projects) and worktree detection — no per-binary hard-coding.
export function configDirMarker(configDir?: string): string {
  return basename(resolveConfigDir(configDir))
}

function isCliWorktree(p: string, marker: string): boolean {
  return p.includes(`${marker}/worktrees/`) || p.includes(`${marker}\\worktrees\\`)
}

// 某条分支的 cwd 是否为隔离工作树，以及是哪一种：
// 'cli' = CLI --worktree 开的（干净 HEAD），'branch' = 网状视图自建的（带当时未提交改动）
export function worktreeKind(cwd: string, configDir?: string): 'cli' | 'branch' | null {
  const marker = configDirMarker(configDir)
  if (cwd.includes(`${marker}/branch-worktrees/`) || cwd.includes(`${marker}\\branch-worktrees\\`)) return 'branch'
  return isCliWorktree(cwd, marker) ? 'cli' : null
}

function detectNewWorktree(cwd: string, before: Map<string, string>, marker: string): { path: string; branch: string } | null {
  try {
    const after = snapshotWorktrees(cwd)
    for (const [p, branch] of after) {
      if (!before.has(p) && isCliWorktree(p, marker)) return { path: p, branch }
    }
  } catch { /* ignore */ }
  return null
}

// Destroy fallback: find any worktree spawned since preSnapshot that ready-detection
// never recorded (path lacks <config-dir>/worktrees, e.g. cwd is not the repo root).
function detectUnmanagedWorktree(cwd: string, before: Map<string, string>): string | null {
  try {
    const after = snapshotWorktrees(cwd)
    for (const p of after.keys()) {
      if (!before.has(p)) return p
    }
  } catch { /* ignore */ }
  return null
}

// The CLI creates the worktree a moment after the ready message, so poll every
// 500ms (up to ~4s) to record it for destroy cleanup. 命中后补发 ready：
// 渲染层靠这道推送才知道晚创建的树（路径+分支），否则会话列表/AiTab 上显示不出 worktree。
function trackWorktreeLater(sessionId: string, attempts: number): void {
  setTimeout(() => {
    const cur = aiSessions.get(sessionId)
    if (!cur || cur.worktreePath) return
    const wt = detectNewWorktree(cur.cwd, cur.preWorktreeSnapshot!, configDirMarker(cur.configDir))
    if (wt) {
      cur.worktreePath = wt.path
      cur.worktreeBranch = wt.branch
      cur.cwd = wt.path
      send(IPC_CHANNELS.AI_READY, { sessionId, worktreePath: wt.path, worktreeBranch: wt.branch })
    } else if (attempts > 0) {
      trackWorktreeLater(sessionId, attempts - 1)
    }
  }, 500)
}

// Best-effort worktree teardown: taskkill leaves the dying process holding files for
// a few hundred ms on Windows, so the remove is retried. Also deletes the linked branch
// (git worktree remove never touches it), run from the main repo so it works after
// removal. Silently gives up after 3 tries.
async function removeWorktree(wtPath: string): Promise<void> {
  let branch = ''
  let repoCwd = wtPath
  try {
    const out = execSync('git worktree list --porcelain', { cwd: wtPath, encoding: 'utf-8', timeout: 5000, stdio: 'pipe' })
    // porcelain blocks are separated by blank lines; find the block whose worktree
    // line matches wtPath so branch belongs to THIS worktree, not some other one.
    for (const block of out.split(/\n\s*\n/)) {
      const wtLine = block.split('\n').find(l => l.startsWith('worktree '))
      if (wtLine && wtLine.replace('worktree ', '').trim().toLowerCase() === wtPath.toLowerCase()) {
        const br = block.split('\n').find(l => l.startsWith('branch '))
        if (br) branch = br.replace('branch ', '').trim().replace(/^refs\/heads\//, '')
        break
      }
    }
    const first = out.split('\n').find(l => l.startsWith('worktree '))
    if (first) repoCwd = first.replace('worktree ', '').trim()
  } catch {
    // git record already gone, but the directory may be orphaned → fs.rm sweep below
  }
  let removed = false
  for (let i = 0; i < 3; i++) {
    try {
      execSync(`git worktree remove --force "${wtPath}"`, { cwd: repoCwd, encoding: 'utf-8', timeout: 10000, stdio: 'pipe' })
      removed = true
      break
    } catch (e: any) {
      // "is not a working tree" means git removed its record on a prior attempt —
      // only the directory (and branch) remain
      if ((e?.message || '').includes('is not a working tree')) { removed = true; break }
      if (i === 2) break
      await new Promise(r => setTimeout(r, 300))
    }
  }
  if (removed && branch) {
    try { execSync(`git branch -D "${branch}"`, { cwd: repoCwd, encoding: 'utf-8', timeout: 5000, stdio: 'pipe' }) } catch { /* branch already gone */ }
  }
  // Once the git record is gone the dir can only be swept directly; locked files
  // (right after taskkill) release within a second or two, so retry before giving up.
  for (let i = 0; i < 3; i++) {
    try {
      await rm(wtPath, { recursive: true, force: true })
      return
    } catch {
      if (i === 2) return // give up — directory left behind
      await new Promise(r => setTimeout(r, 400))
    }
  }
}

export function spawnClaude(opts: {
  cwd: string
  name?: string
  permissionMode: AiPermissionMode
  resumeSessionId?: string
  cliCommand?: string
  configDir?: string
  model?: string
  enableWorktree?: boolean
  computerUse?: boolean
  browserUse?: boolean
  mcpConfigPath?: string
  browserMcpConfigPath?: string
  bot?: { kind?: BotKind; soulPath: string; mcpConfigPath?: string; memoryDir?: string }
}): ChildProcess | SpawnError {
  const resolved = findBinary(opts.cliCommand)
  if ('error' in resolved) return resolved

  const args = buildClaudeArgs(opts)
  const env = sanitizeEnvForCli()
  // Pin the config dir even when unset so a fallback-picked binary (e.g. opencc)
  // writes sessions into the same dir all read paths resolve to.
  env.CLAUDE_CONFIG_DIR = resolveConfigDir(opts.configDir)
  env.CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING = '1'
  if (opts.computerUse || opts.browserUse) {
    env.ENABLE_TOOL_SEARCH = 'false'
  }
  const spawnOpts = {
    cwd: opts.cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'],
  }
  // shell 模式只拼接参数不转义：含空格的参数必须手动加引号，否则 --mcp-config 等后续开关被拆散。
  // 换行在 cmd 里是命令分隔符（引号也挡不住），system prompt 因此不能用 \n 分段。
  if (process.platform === 'win32') {
    return spawn([resolved.binary, ...args].map(quoteWinArg).join(' '), { ...spawnOpts, shell: true })
  }
  return spawn(resolved.binary, args, spawnOpts)
}

function quoteWinArg(s: string): string {
  if (!/[\s"]/.test(s)) return s
  return '"' + s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"'
}

// 工具 result 仅 UI 展示用（agent 上下文由 CLI 自持），人不会读超大原文；
// 截断到 16KB 避免几 MB 的工具输出无限常驻渲染进程。原文仍在 CLI jsonl 里。
const MAX_TOOL_RESULT_CHARS = 16 * 1024
function truncateToolResult(text: string): string {
  if (text.length <= MAX_TOOL_RESULT_CHARS) return text
  return text.slice(0, MAX_TOOL_RESULT_CHARS) + `\n…(truncated ${text.length - MAX_TOOL_RESULT_CHARS} chars, see session jsonl)`
}

// tool_result 转文本：数组内容里若带图片块，JSON.stringify 会把整段 base64 拷一份出来
// （贴图/截图会话每张几百 KB），而下游一律 truncate 到 16KB —— 先把图片块换占位再序列化
function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return JSON.stringify(content)
  return JSON.stringify(content.map((b: any) => (b?.type === 'image' ? { type: 'image', note: '[image]' } : b)))
}

// Calculate context percentage from usage token counts.
// Claude CLI stream-json does NOT include context_window in output.
// modelUsage block (used by newer CLI versions) has not been observed in practice.
// Fallback: parse context window from model name (e.g. "deepseek-v4-pro[1m]" → 1M).

function parseContextWindowFromModel(model: string): number | undefined {
  const m = model.match(/\[(\d+(?:\.\d+)?)\s*(k|m)\]/i)
  if (!m) return undefined
  return m[2].toLowerCase() === 'm' ? parseFloat(m[1]) * 1_000_000 : parseFloat(m[1]) * 1_000
}

// Manual max-context overrides (ring click → edit), keyed by claudeSessionId so a
// resumed conversation keeps its custom window across app restarts.
function contextWindowOverridesFile(): string {
  return join(app.getPath('userData'), 'ai-context-windows.json')
}

function loadContextWindowOverrides(): Record<string, number> {
  try {
    const raw = JSON.parse(readFileSync(contextWindowOverridesFile(), 'utf-8'))
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function persistContextWindowOverride(claudeSessionId: string, tokens: number): void {
  try {
    const all = loadContextWindowOverrides()
    all[claudeSessionId] = tokens
    writeFileSync(contextWindowOverridesFile(), JSON.stringify(all))
  } catch { /* non-fatal */ }
}

// 应用模型上报的分母；手动 override 最后覆盖，用户意志最高
function applyContextWindow(s: { claudeSessionId?: string; contextWindow?: number }, parsed?: number): void {
  if (parsed) s.contextWindow = parsed
  const override = s.claudeSessionId ? loadContextWindowOverrides()[s.claudeSessionId] : undefined
  if (override) s.contextWindow = override
}

// 与 CLI /context 头部口径一致（cli.js wHo: T=oJt(最后一条带 usage 的 assistant) 的三项和）。
// bTe 四项(+output)是子代理/auto-compact 计费口径，勿混入。
// message_start 快照形态 {input, out:0, 无 cache 字段}：魔改网关按 block 拆发时快照=整轮起点
// 半量估算(实测 31031 vs 真值 56218)，不得覆盖真 usage；纯快照 CLI(npm claude 实测 stdout 只有
// 快照)则全靠它，ring 不能空转。
function isRealUsage(u: any): boolean {
  return !!u && ((u.output_tokens || 0) > 0 || u.cache_creation_input_tokens != null || u.cache_read_input_tokens != null)
}

function usedContextTokens(usage: any): number {
  return (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0)
}

function calcContextPercent(usage: any, contextWindow?: number): number | undefined {
  if (!usage) return undefined
  const used = usedContextTokens(usage)
  if (used === 0) return undefined
  const denom = contextWindow || DEFAULT_AI_CONTEXT_WINDOW
  return (used / denom) * 100
}

function handleNdjsonMessage(sessionId: string, msg: any, cwd: string): void {
  switch (msg.type) {
    case 'system': {
      // 只有 init 是会话就绪事件；thinking_tokens（每个思考 delta 一条）/hook_*/stop_hook_summary
      // 等高频事件误当 init 发 AI_READY，会让渲染层每个 token 调 listUserTurns 整读转录 → 主进程 OOM
      if (msg.subtype !== 'init') break
      const s = aiSessions.get(sessionId)
      if (s) {
        s.ready = true
        s.revertAwaitingReady = false
        if (msg.session_id) {
          // claudeSessionId 已知(attach 预置的 --resume 目标 / 旧值)时,init 上报的
          // session_id 不可信:实测 CLI 2.1.152 resume 后写盘 id 恒为 resume 目标,
          // init 字段可能给出一个全新"本地运行 id"(如 enqueue 行仍用旧 id 写盘)。
          // 覆盖会让 revert/listUserTurns 指向不存在的 JSONL,保持旧值并把差异留痕
          if (s.claudeSessionId && s.claudeSessionId !== msg.session_id) {
            console.error(`[ai:${sessionId}] init session_id ${msg.session_id} differs from known ${s.claudeSessionId} (kept known; CLI writes transcript as ${s.claudeSessionId})`)
          } else {
            const hadId = !!s.claudeSessionId
            s.claudeSessionId = msg.session_id
            cliSessionToRenderer.set(msg.session_id, sessionId)
            if (!hadId && s.bot) void recordBotTranscript(s.bot.id, botTranscriptPath(s.cwd, s.configDir, msg.session_id))
          }
        }
        applyContextWindow(s, msg.model ? parseContextWindowFromModel(msg.model) : undefined)
      }
      const payload: any = { sessionId, tools: msg.tools, model: msg.model, slashCommands: msg.slash_commands }
      if (s?.claudeSessionId) payload.session_id = s.claudeSessionId
      if (s?.cwd) payload.cwd = s.cwd
      if (s?.enableWorktree && !s.worktreePath && s.preWorktreeSnapshot) {
        const wt = detectNewWorktree(s.cwd, s.preWorktreeSnapshot, configDirMarker(s.configDir))
        if (wt) {
          s.worktreePath = wt.path
          s.worktreeBranch = wt.branch
          s.cwd = wt.path
          payload.worktreePath = wt.path
          payload.worktreeBranch = wt.branch
        } else {
          // CLI creates the worktree after the ready message — poll briefly so
          // destroy can clean it up without relying on the snapshot fallback
          // (which mis-attributes worktrees when several agents spawn together)
          trackWorktreeLater(sessionId, 8)
        }
      }
      send(IPC_CHANNELS.AI_READY, payload)
      break
    }

    case 'assistant': {
      const content = msg.message?.content
      if (!Array.isArray(content)) break
      const textParts: string[] = []
      const thinkingParts: string[] = []
      const toolUses: AiToolUse[] = []
      for (const block of content) {
        if (block.type === 'text') {
          textParts.push(block.text)
        } else if (block.type === 'thinking') {
          if (block.thinking) thinkingParts.push(block.thinking)
        } else if (block.type === 'tool_use') {
          toolUses.push({ id: block.id, name: block.name, input: block.input })
        }
      }
      // CLI emits intermediate assistant messages after each content block.
      // All are sent through — thinking-only messages preserve per-turn thinking.
      if (textParts.length === 0 && toolUses.length === 0 && thinkingParts.length === 0) break
      // Sub-agent (Task/Agent) assistant messages carry parent_tool_use_id. The CLI transcript
      // uses top-level linking fields (isSidechain/parentUuid), so the stream field may sit at
      // top level (msg.parent_tool_use_id) rather than under msg.message — read both.
      const parentToolUseId = msg.message?.parent_tool_use_id || msg.parent_tool_use_id
      const session = aiSessions.get(sessionId)
      // 子代理消息的 usage 是其自身的小上下文，覆盖 lastUsage 会把主会话 ring 拉低。
      // 快照 usage 不得覆盖已有真 usage（防 ring 抖低），无真 usage 时才顶上（纯快照 CLI 兜底）。
      const usage = msg.message?.usage
      const useUsage = !!usage && !parentToolUseId && (isRealUsage(usage) || !isRealUsage(session?.lastUsage))
      if (session && useUsage) session.lastUsage = usage
      send(IPC_CHANNELS.AI_MESSAGE, {
        sessionId,
        type: 'assistant',
        role: 'assistant',
        messageId: msg.message?.id,
        model: msg.message?.model,
        content: cleanText(textParts.join('\n')),
        thinking: thinkingParts.length > 0 ? cleanText(thinkingParts.join('\n')) : undefined,
        toolUse: toolUses.length > 0 ? toolUses : undefined,
        parentToolUseId: parentToolUseId || undefined,
        contextPercent: useUsage ? calcContextPercent(usage, session?.contextWindow) : undefined,
        timestamp: Date.now(),
      })
      break
    }

    // Streaming text deltas — CLI wraps Anthropic API events inside stream_event:
    // {type:"stream_event", event:{type:"content_block_delta", delta:{type:"text_delta", text:"..."}}, ...}
    case 'stream_event': {
      const innerEvent = msg.event?.type
      if (innerEvent === 'content_block_delta') {
        const s = aiSessions.get(sessionId)
        if (s && s.apiFirstTokenAt == null && !msg.parent_tool_use_id && !msg.message?.parent_tool_use_id) {
          s.apiFirstTokenAt = Date.now()
        }
        const delta = msg.event.delta
        const deltaType = delta?.type
        if (deltaType === 'text_delta' && delta.text) {
          send(IPC_CHANNELS.AI_STREAM_TOKEN, { sessionId, token: delta.text })
        } else if (deltaType === 'thinking_delta' && delta.thinking) {
          // Sub-agent thinking would otherwise stream into the main thinkingBuffer and expand
          // live at top level. Skip it when the sub-agent marker (top-level parent_tool_use_id,
          // same as assistant messages) is present — the thinking survives in the completed
          // sub-agent message (collapsed ThinkingBlock) inside its agent group. Main-agent
          // thinking (no marker) streams as before.
          if (!(msg.parent_tool_use_id || msg.message?.parent_tool_use_id)) {
            send(IPC_CHANNELS.AI_STREAM_TOKEN, { sessionId, token: delta.thinking, kind: 'thinking' })
          }
        }
        // Skip signature_delta, input_json_delta — not for live display
      }
      if (innerEvent === 'message_start') {
        if (!msg.parent_tool_use_id && !msg.message?.parent_tool_use_id) {
          const s = aiSessions.get(sessionId)
          // 新请求开始：首 token 时刻等第一个 delta 到来再记
          if (s) s.apiFirstTokenAt = undefined
        }
      }
      if (innerEvent === 'message_delta') {
        // --include-partial-messages 下每条 API 调用的最终 usage 在此（真值，与 transcript/
        // /context 同源）；assistant block 事件带的 input-only 快照是冻结假值，不可信。
        const du = msg.event?.usage
        if (du && !msg.parent_tool_use_id && !msg.message?.parent_tool_use_id && isRealUsage(du)) {
          const s = aiSessions.get(sessionId)
          if (s) {
            s.lastUsage = du
            const tokens = du.output_tokens || 0
            if (s.apiFirstTokenAt != null && tokens > 0) {
              const stat = s.speedStats || (s.speedStats = { tokens: 0, ms: 0 })
              stat.tokens += tokens
              stat.ms += Date.now() - s.apiFirstTokenAt
            }
            s.apiFirstTokenAt = undefined
          }
        }
      }
      break
    }

    // Anthropic API-style content block deltas (text_delta / input_json_delta)
    case 'content_block_delta': {
      const deltaType = msg.delta?.type
      let token = ''
      if (deltaType === 'text_delta') {
        token = msg.delta?.text || ''
      } else if (deltaType === 'input_json_delta') {
        token = msg.delta?.partial_json || ''
      } else {
        token = msg.delta?.text || msg.delta?.partial_json || ''
      }
      if (token) {
        send(IPC_CHANNELS.AI_STREAM_TOKEN, { sessionId, token })
      }
      break
    }

    // Some CLI versions wrap API events inside an outer message
    case 'content_block_start':
    case 'content_block_stop':
    case 'message_start':
    case 'message_delta':
    case 'message_stop':
    // Heartbeat from CLI — no action needed
    case 'keep_alive':
      // No text content in these — just metadata markers, ignore
      break

    // CLI 取消了一个未应答的 control_request（用户点停止/中断，或被新事件覆盖）。
    // 不清挂起缓存的话，之后键入的文字会被 AI_SEND 当成早已作废那个问题的答案。
    case 'control_cancel_request': {
      const s = aiSessions.get(sessionId)
      if (s?.pendingPermission && (!msg.request_id || msg.request_id === s.pendingPermission.requestId)) {
        s.pendingPermission = undefined
        s.awaitingUserInput = false
      }
      break
    }

    case 'permission_request':
    case 'control_request': {
      // claude CLI uses 'control_request' with --permission-prompt-tool stdio
      // Format: {type:"control_request", request_id:"...", request:{subtype:"can_use_tool", tool_name, input}}
      const toolName = msg.request?.tool_name || msg.tool_name || 'unknown'
      const toolInput = msg.request?.input || msg.request?.tool_input || msg.tool_input || {}
      const requestId = msg.request_id || msg.tool_use_id || msg.id || `perm-${Date.now()}`
      const command = toolInput.command || toolInput.file_path || ''

      const toolUseId = msg.tool_use_id || msg.request?.tool_use_id || ''

      // Cache in session so control_response can include tool_name + tool_input + toolUseID
      const session = aiSessions.get(sessionId)
      if (session) {
        session.pendingPermission = { requestId, toolName, toolInput, toolUseId }
      }

      // AskUserQuestion 走普通 control_response：把 answers 塞进 updatedInput 即可（实测
      // 2.1.139+ 全版本支持，且 CLI 不会自动填空答案）。进程保持存活，/btw 旁路提问在
      // 等待作答期间仍可用；answer 迟到多久都能正常续跑。
      // 标记 awaitingUserInput 只为让 AI_SEND 知道「此刻键入的文本是答案」，不是新消息
      // （待答期间直接写 user 消息会被 CLI 静默丢弃）。
      if (toolName === 'AskUserQuestion' && session) {
        session.awaitingUserInput = true
      }

      send(IPC_CHANNELS.AI_PERMISSION, {
        sessionId,
        requestId,
        tool: toolName,
        description: `${toolName}: ${command}`,
        command,
        toolInput,
      })
      const questions = Array.isArray(toolInput.questions) ? toolInput.questions : []
      const question = toolName === 'AskUserQuestion'
        ? questions.map((q: any) => [q?.header, q?.question].filter(Boolean).join(': ')).filter(Boolean).join(' / ').slice(0, 500)
        : ''
      emitBotEvent(toolName === 'AskUserQuestion' ? 'ask_user' : 'permission_waiting', sessionId, {
        toolName,
        requestId,
        ...(command ? { command: String(command).slice(0, 300) } : {}),
        ...(question ? { question } : {}),
      })
      break
    }

    case 'tool_progress':
      send(IPC_CHANNELS.AI_PROGRESS, {
        sessionId,
        toolUseId: msg.tool_use_id,
        tool: msg.tool_name || msg.tool,
        elapsed: msg.elapsed_time_seconds,
      })
      break

    case 'result': {
      // CLI 旧版本可能不带 subtype，按 is_error 兜底
      const subtype = msg.subtype || (msg.is_error ? 'error_during_execution' : 'success')
      const session = aiSessions.get(sessionId)
      // --resume 目标不存在时 CLI 会先吐一条 error result 再退出：不转发给渲染层，
      // 只打标记交给 exit 分支重置会话，否则 UI 会先闪一帧报错对话再回到空态
      const resultText = [msg.result, ...(Array.isArray(msg.errors) ? msg.errors : [])]
        .filter((x: any) => typeof x === 'string').join('\n')
      if (resultText.includes('No conversation found with session ID')) {
        if (session) session.resumeTargetMissing = true
        break
      }
      // User-initiated cancel: treat result as aborted, not error
      const wasCancelled = session?.cancelRequested
      if (wasCancelled) session!.cancelRequested = false
      const parentToolUseId = msg.message?.parent_tool_use_id || msg.parent_tool_use_id
      // 主回合收尾即作废挂起的权限/提问缓存：用户点了停止、或 CLI 自行放弃该轮，
      // 缓存留着会让之后键入的文字被 AI_SEND 误当成早已作废那个问题的答案。
      if (!parentToolUseId && session) {
        session.pendingPermission = undefined
        session.awaitingUserInput = false
        session.turnActive = false
      }
      // result.usage/modelUsage 的 token 计数为 session 累加值（实测 usage=各桶求和），
      // 不得用作 ring 分子——renderer 保留最后一条 assistant 的真实上下文。
      // 但 modelUsage 桶的 contextWindow 是静态分母且最权威（实测 deepseek-v4-flash-0731[1m]
      // → 1000000，而模型名不带 [1m] 时名字解析会漏、错按 200k 算出 5 倍偏差），恒校正。
      if (!parentToolUseId && session && msg.modelUsage && typeof msg.modelUsage === 'object') {
        const buckets = msg.modelUsage as Record<string, any>
        const keys = Object.keys(buckets)
        const bucket = (session.model && buckets[session.model])
          || (keys.length === 1 ? buckets[keys[0]] : null)
          || (keys.length > 1 ? buckets[keys.reduce((a, b) => ((buckets[a]?.contextWindow || 0) >= (buckets[b]?.contextWindow || 0) ? a : b))] : null)
        const win = bucket?.contextWindow || 0
        if (win) applyContextWindow(session, win)
      }
      send(IPC_CHANNELS.AI_MESSAGE, {
        sessionId,
        type: 'result',
        content: msg.result,
        subtype,
        isAborted: !!msg.is_aborted || wasCancelled,
        costUsd: msg.total_cost_usd,
        durationMs: msg.duration_ms,
        numTurns: msg.num_turns,
        parentToolUseId: parentToolUseId || undefined,
        // 收口：用本轮 message_delta 落库的真值刷 ring（快照事件期间 ring 可能是旧真值）
        contextPercent: parentToolUseId ? undefined : calcContextPercent(session?.lastUsage, session?.contextWindow),
        timestamp: Date.now(),
      })
      if (!parentToolUseId) {
        emitBotEvent('turn_end', sessionId, {
          subtype,
          isAborted: !!msg.is_aborted || wasCancelled,
          durationMs: msg.duration_ms,
          cwd: session?.cwd,
          resumeSessionId: session?.claudeSessionId,
          backend: 'claude',
          result: typeof msg.result === 'string' ? msg.result.slice(0, 800) : '',
        })
        if (session?.bot && session.claudeSessionId) {
          void ingestBotTranscript(session.bot.id, botTranscriptPath(session.cwd, session.configDir, session.claudeSessionId))
        }
      }
      break
    }

    // 'user' messages (tool_result) — pass through for context display
    case 'user': {
      const content = msg.message?.content
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === 'tool_result') {
            const parentToolUseId = msg.message?.parent_tool_use_id || msg.parent_tool_use_id
            const resultContent = toolResultText(block.content)
            send(IPC_CHANNELS.AI_MESSAGE, {
              sessionId,
              type: 'user',
              role: 'user',
              toolResult: {
                toolUseId: block.tool_use_id,
                content: truncateToolResult(resultContent),
                isError: block.is_error || false,
              },
              parentToolUseId: parentToolUseId || undefined,
              timestamp: Date.now(),
            })
            // Backgrounded agents (async_launched) return "Async agent launched successfully...
            // agentId: <hex>" but stream their transcript only to a sidecar file; watch it
            // so the live UI shows the sub-agent's tool calls. (Completed foreground agents
            // also embed an "agentId:" trailer — matching the launch marker excludes them.)
            const launchMatch = /Async agent launched successfully[\s\S]*?agentId:\s*([0-9a-f]{8,})/i.exec(resultContent)
            if (launchMatch) {
              const session = aiSessions.get(sessionId)
              const cliSessionId = msg.sessionId || session?.claudeSessionId
              if (cliSessionId) {
                startSidecarWatcher(sessionId, cliSessionId, launchMatch[1], block.tool_use_id, cwd, session?.configDir)
              }
            }
          }
        }
      }
      break
    }

    case 'control_response': {
      const resp = msg.response
      const requestId: string = resp?.request_id || ''
      if (requestId && rewindPending.has(requestId)) {
        if (resp.subtype !== 'success') {
          settleRewind(requestId, { success: false, error: typeof resp.error === 'string' ? resp.error : 'File rewind failed' })
          break
        }
        const payload = resp.response || {}
        const canRewind = payload.canRewind === true
        settleRewind(requestId, {
          success: canRewind,
          canRewind,
          filesChanged: Array.isArray(payload.filesChanged) ? payload.filesChanged : [],
          error: canRewind ? undefined : (typeof payload.error === 'string' ? payload.error : 'No file checkpoint for this turn'),
        })
        break
      }
      if (!requestId || !sidePending.has(requestId)) break
      if (resp.subtype !== 'success') {
        settleSideQuestion(requestId, { success: false, error: typeof resp.error === 'string' ? resp.error : 'Side question failed' })
        break
      }
      const payload = resp.response
      if (payload && typeof payload === 'object' && 'response' in payload) {
        settleSideQuestion(requestId, { success: true, response: payload.response, synthetic: !!payload.synthetic })
      }
      break
    }

    default:
      // Log unknown message types for debugging new CLI versions
      console.log(`[ai:${sessionId}] unhandled NDJSON type='${msg.type}':`, JSON.stringify(msg).slice(0, 300))
      break
  }
}

// ── Live sub-agent sidecar watchers ──────────────────────────────
// Backgrounded agents write their transcript to <projectDir>/<cliSessionId>/
// subagents/agent-<agentId>.jsonl — never into the main stream. Poll the sidecar
// and forward new lines as AI_MESSAGE events (parentToolUseId = spawning Agent
// tool_use id) so the live agent group shows the sub-agent's tool calls in real time.
interface SidecarWatcher {
  sessionId: string       // renderer session id (AI_MESSAGE routing)
  sidecarPath: string
  parentToolUseId: string // spawning Agent tool_use id
  lastLineIdx: number     // sidecar lines already forwarded
  unchangedPolls: number  // consecutive polls with no new lines
  misses: number          // consecutive polls where the file was missing/unreadable
  timer: NodeJS.Timeout
}
const sidecarWatchers = new Map<string, SidecarWatcher>()
const SIDECAR_POLL_MS = 1000
const SIDECAR_STOP_UNCHANGED_POLLS = 180 // 3min of silence → agent finished (covers long silent tools)
const SIDECAR_STOP_MISS_POLLS = 10      // sidecar never appeared → nothing to watch

function stopSidecarWatcher(key: string): void {
  const w = sidecarWatchers.get(key)
  if (!w) return
  clearInterval(w.timer)
  sidecarWatchers.delete(key)
}

function stopSidecarWatchersForSession(sessionId: string): void {
  for (const [key, w] of sidecarWatchers) {
    if (w.sessionId === sessionId) stopSidecarWatcher(key)
  }
}

function emitSidecarMessage(sessionId: string, msg: any, parentToolUseId: string): void {
  switch (msg.type) {
    case 'assistant': {
      const content = msg.message?.content
      if (!Array.isArray(content)) return
      const textParts: string[] = []
      const thinkingParts: string[] = []
      const toolUses: AiToolUse[] = []
      for (const block of content) {
        if (block.type === 'text') textParts.push(block.text)
        else if (block.type === 'thinking' && block.thinking) thinkingParts.push(block.thinking)
        else if (block.type === 'tool_use') toolUses.push({ id: block.id, name: block.name, input: block.input })
      }
      if (textParts.length === 0 && toolUses.length === 0 && thinkingParts.length === 0) return
      send(IPC_CHANNELS.AI_MESSAGE, {
        sessionId,
        type: 'assistant',
        role: 'assistant',
        messageId: msg.message?.id,
        model: msg.message?.model,
        content: cleanText(textParts.join('\n')) || undefined,
        thinking: thinkingParts.length > 0 ? cleanText(thinkingParts.join('\n')) : undefined,
        toolUse: toolUses.length > 0 ? toolUses : undefined,
        parentToolUseId,
        timestamp: Date.now(),
      })
      break
    }
    case 'user': {
      const content = msg.message?.content
      if (!Array.isArray(content)) return
      for (const block of content) {
        if (block.type !== 'tool_result') continue
        send(IPC_CHANNELS.AI_MESSAGE, {
          sessionId,
          type: 'user',
          role: 'user',
          toolResult: {
            toolUseId: block.tool_use_id,
            content: truncateToolResult(toolResultText(block.content)),
            isError: block.is_error || false,
          },
          parentToolUseId,
          timestamp: Date.now(),
        })
      }
      break
    }
  }
}

function pollSidecarWatcher(key: string): void {
  const w = sidecarWatchers.get(key)
  if (!w) return
  readFile(w.sidecarPath, 'utf-8').then((content) => {
    const watcher = sidecarWatchers.get(key)
    if (!watcher) return
    watcher.misses = 0
    // A trailing segment without '\n' may be a line still being written — hold it back
    // so a mid-write read doesn't permanently drop that line.
    const segments = content.endsWith('\n') ? content.split('\n') : content.split('\n').slice(0, -1)
    const lines = segments.filter(Boolean)
    if (lines.length <= watcher.lastLineIdx) {
      watcher.unchangedPolls++
      if (watcher.unchangedPolls >= SIDECAR_STOP_UNCHANGED_POLLS) stopSidecarWatcher(key)
      return
    }
    watcher.unchangedPolls = 0
    const live = aiSessions.get(watcher.sessionId)
    if (live) touchSession(live)
    for (let i = watcher.lastLineIdx; i < lines.length; i++) {
      let lineMsg: any
      try { lineMsg = JSON.parse(lines[i]) } catch { continue }
      if (lineMsg.type !== 'assistant' && lineMsg.type !== 'user') continue
      emitSidecarMessage(watcher.sessionId, lineMsg, watcher.parentToolUseId)
    }
    watcher.lastLineIdx = lines.length
  }).catch(() => {
    const watcher = sidecarWatchers.get(key)
    if (!watcher) return
    watcher.misses++
    if (watcher.misses >= SIDECAR_STOP_MISS_POLLS) stopSidecarWatcher(key)
  })
}

function startSidecarWatcher(sessionId: string, cliSessionId: string, agentId: string, parentToolUseId: string, cwd: string, configDir?: string): void {
  const key = `${sessionId}:${parentToolUseId}`
  if (sidecarWatchers.has(key)) return
  const projectDir = resolveProjectDir(cwd, configDir)
  if (!projectDir) return
  const sidecarPath = join(projectDir, cliSessionId, 'subagents', `agent-${agentId}.jsonl`)
  const watcher: SidecarWatcher = {
    sessionId,
    sidecarPath,
    parentToolUseId,
    lastLineIdx: 0,
    unchangedPolls: 0,
    misses: 0,
    timer: setInterval(() => pollSidecarWatcher(key), SIDECAR_POLL_MS),
  }
  sidecarWatchers.set(key, watcher)
  pollSidecarWatcher(key)
}

// ── Session list: read from ~/.claude/projects/<normalized-cwd>/ ──
// Claude CLI stores sessions as <session-id>.jsonl files under project directories.
// Normalization must match CLI: replace(/[^a-zA-Z0-9]/g, "-"), truncate at 200 + hash.

const CLI_PROJECT_DIR_MAX = 200

function djb2Hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h << 5) - h + s.charCodeAt(i) | 0
  return h
}

export function normalizeCwdToProjectDir(cwd: string): string {
  let t = cwd.replace(/[^a-zA-Z0-9]/g, '-')
  if (t.length <= CLI_PROJECT_DIR_MAX) return t
  return `${t.slice(0, CLI_PROJECT_DIR_MAX)}-${Math.abs(djb2Hash(cwd)).toString(36)}`
}

export type AiSessionMeta = Omit<AiSessionSummary, 'projectDir' | 'projectDirName' | 'inCurrentProject'>

// 元信息最多只用前 40 行，整份 readFile 会让主进程把整个转录库反复吞进堆
// （实测 316 个 jsonl / 304MB：一次会话列表扫描就是几百 MB 临时字符串，V8 堆涨上去不还）
const META_LINES = 40
const READ_CHUNK = 64 * 1024

// 只读到前 maxLines 个非空行，语义与整份读一致（调用方只取 slice(0,40)/slice(0,20)）。
// 按字节找 \n 再逐行解码：分块边界落在多字节字符（中文正文）中间时不会解出替换字符
async function readSessionHeadLines(filePath: string, maxLines = META_LINES): Promise<string[]> {
  const fh = await open(filePath, 'r')
  try {
    const buf = Buffer.alloc(READ_CHUNK)
    const out: string[] = []
    let carry = Buffer.alloc(0)
    while (out.length < maxLines) {
      const { bytesRead } = await fh.read(buf, 0, READ_CHUNK)
      if (bytesRead === 0) break
      const chunk = carry.length ? Buffer.concat([carry, buf.subarray(0, bytesRead)]) : Buffer.from(buf.subarray(0, bytesRead))
      let start = 0
      for (let nl = chunk.indexOf(10, start); nl >= 0; nl = chunk.indexOf(10, start)) {
        const line = chunk.subarray(start, nl).toString('utf-8')
        start = nl + 1
        if (line && out.length < maxLines) out.push(line)
      }
      carry = Buffer.from(chunk.subarray(start))
    }
    if (carry.length && out.length < maxLines) {
      const line = carry.toString('utf-8') // 末行无换行
      if (line) out.push(line)
    }
    return out
  } finally {
    await fh.close().catch(() => {})
  }
}

function customTitleFromLines(lines: string[]): string {
  let title = ''
  for (const line of lines) {
    if (!line.includes('custom-title')) continue
    try {
      const o = JSON.parse(line)
      if (o?.type === 'custom-title' && typeof o.customTitle === 'string' && o.customTitle.trim()) title = o.customTitle.trim()
    } catch {}
  }
  return title
}

const CUSTOM_TITLE_TAIL_BYTES = 16 * 1024

async function readTailCustomTitle(filePath: string): Promise<string> {
  try {
    const st = await stat(filePath)
    if (!st.size) return ''
    const size = Math.min(st.size, CUSTOM_TITLE_TAIL_BYTES)
    const fh = await open(filePath, 'r')
    try {
      const buf = Buffer.alloc(size)
      await fh.read(buf, 0, size, st.size - size)
      const lines = buf.toString('utf-8').split('\n')
      if (st.size > size) lines.shift()
      return customTitleFromLines(lines)
    } finally {
      await fh.close()
    }
  } catch { return '' }
}

// Read metadata from a single session JSONL file (first few lines only).
// Shared by listSessionsForCwd and the cross-project history/搜索 IPC in ai-history.ts.
// `lines` may be passed in when the caller already read the file (search), avoiding a double read.
export async function extractSessionMeta(filePath: string, sizeBytes: number, lines?: string[], fullTranscript = false): Promise<AiSessionMeta | null> {
  try {
    if (!lines) lines = await readSessionHeadLines(filePath)
    const sessionId = basename(filePath).replace('.jsonl', '')

    // parseUserTurns 跳过 <local-command-*> 等命令标签，优先取真实正文作 name
    const turns = parseUserTurns(lines.slice(0, 40))
    if (turns.length === 0) return null
    const nameTurn = turns.find(t => !t.isInternal) ?? turns[0]
    const headTitle = customTitleFromLines(lines)
    const customTitle = fullTranscript
      ? headTitle
      : (lines.length >= 40 ? await readTailCustomTitle(filePath) : headTitle) || headTitle
    const name = customTitle || nameTurn.content.slice(0, 60)

    const firstTurnLine = JSON.parse(lines[turns[0].lineIdx])
    const timestamp = firstTurnLine.timestamp ? new Date(firstTurnLine.timestamp).getTime() : 0
    if (!timestamp || Number.isNaN(timestamp)) return null
    const cwd = typeof firstTurnLine.cwd === 'string' ? firstTurnLine.cwd : ''

    let model = ''
    for (const line of lines.slice(0, 20)) {
      try {
        const msg = JSON.parse(line)
        if (msg.type === 'assistant' && msg.message?.model) { model = msg.message.model; break }
      } catch { /* skip malformed */ }
    }

    return { session_id: sessionId, name, timestamp, model, sizeBytes, cwd }
  } catch { return null }
}

async function listSessionsForCwd(cwd: string, configDir?: string): Promise<{ sessions: any[] }> {
  const projectsRoot = getProjectsRoot(configDir)
  let projectDirName = normalizeCwdToProjectDir(cwd).toLowerCase()

  // Try both lowercase and original case
  const allDirs = await readdir(projectsRoot).catch(() => [] as string[])
  const match = allDirs.find(d => d === projectDirName || d === normalizeCwdToProjectDir(cwd))
  if (!match) return { sessions: [] }

  const projectDir = join(projectsRoot, match)
  const files = await readdir(projectDir).catch(() => [] as string[])
  const jsonlFiles = files.filter(f => f.endsWith('.jsonl'))

  const sessions: any[] = []
  for (const jsonlFile of jsonlFiles) {
    const filePath = join(projectDir, jsonlFile)
    const fileStat = await stat(filePath).catch(() => null)
    const sizeBytes = fileStat?.size ?? 0
    const meta = await extractSessionMeta(filePath, sizeBytes)
    if (meta) sessions.push(meta)
  }

  // Sort most recent first
  sessions.sort((a, b) => b.timestamp - a.timestamp)
  return { sessions: sessions.slice(0, 30) }
}

// ── Load full session history from .jsonl for resume display ──

// Priority: explicit setting > CLAUDE_CONFIG_DIR env (spawn used to inherit it — keep
// honoring it) > existence probe ~/.claude → ~/.openclaude → ~/.opencc (same order as
// findBinary) > ~/.claude default. Shared by spawn-side CLAUDE_CONFIG_DIR and all JSONL
// read paths so writes and reads always agree.
function expandHomeDir(v: string): string {
  const home = homedir()
  if (v === '~') return home
  if (v.startsWith('~/') || v.startsWith('~\\')) return join(home, v.slice(2))
  return isAbsolute(v) ? v : join(home, v)
}

export function resolveConfigDir(configDir?: string): string {
  if (configDir && configDir.trim()) return expandHomeDir(configDir.trim())
  const envDir = process.env.CLAUDE_CONFIG_DIR?.trim()
  if (envDir) return expandHomeDir(envDir)
  for (const dir of ['.claude', '.openclaude', '.opencc']) {
    const p = join(homedir(), dir)
    if (existsSync(p)) return p
  }
  return join(homedir(), '.claude')
}

export function getProjectsRoot(configDir?: string): string {
  return join(resolveConfigDir(configDir), 'projects')
}

export function resolveProjectDir(cwd: string, configDir?: string): string | null {
  const projectsRoot = getProjectsRoot(configDir)
  // Synchronous scan needed here — only a few dirs
  try {
    const allDirs = require('fs').readdirSync(projectsRoot)
    const lowerName = normalizeCwdToProjectDir(cwd).toLowerCase()
    const upperName = normalizeCwdToProjectDir(cwd)
    const match = allDirs.find((d: string) => d === lowerName || d === upperName)
    return match ? join(projectsRoot, match) : null
  } catch { return null }
}

// ── 自定义 skill/command 目录扫描 ────────────────────────────────
// CLI 2.x 收到首条用户消息才输出 system(init)，空会话拿不到 slash_commands，
// 斜杠菜单只能靠这里扫盘兜底。来源与 CLI 一致：configDir 与项目 .claude 下的
// skills/（目录+SKILL.md）与 commands/（顶层 *.md），项目级覆盖用户级。

function frontmatterDescription(content: string): string {
  const lines = content.split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return ''
  for (let i = 1; i < lines.length; i++) {
    const t = lines[i].trim()
    if (t === '---') break
    const m = lines[i].match(/^description:\s*(.*)$/)
    if (m) {
      let v = m[1].trim()
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
      return v
    }
  }
  return ''
}

async function scanSkillRoot(dir: string, byName: Map<string, AiSlashCommand>): Promise<void> {
  let entries
  try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
  for (const e of entries) {
    if (!e.isDirectory()) continue
    try {
      const md = await readFile(join(dir, e.name, 'SKILL.md'), 'utf-8')
      byName.set(e.name, { name: e.name, description: frontmatterDescription(md) })
    } catch { /* 无 SKILL.md 不算 skill */ }
  }
}

async function scanCommandRoot(dir: string, byName: Map<string, AiSlashCommand>): Promise<void> {
  let entries
  try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.md')) continue
    const name = e.name.slice(0, -3)
    let desc = ''
    try { desc = frontmatterDescription(await readFile(join(dir, e.name), 'utf-8')) } catch { /* ignore */ }
    byName.set(name, { name, description: desc })
  }
}

async function scanCustomSlashCommands(cwd: string, configDir?: string): Promise<AiSlashCommand[]> {
  const cfgRoot = resolveConfigDir(configDir)
  const byName = new Map<string, AiSlashCommand>()
  await scanSkillRoot(join(cfgRoot, 'skills'), byName)
  await scanCommandRoot(join(cfgRoot, 'commands'), byName)
  if (cwd) {
    await scanSkillRoot(join(cwd, '.claude', 'skills'), byName)
    await scanCommandRoot(join(cwd, '.claude', 'commands'), byName)
  }
  return [...byName.values()]
}

// ── Pet AI-reply cursor ─────────────────────────────────────────
// 宠物气泡的统一数据源：TUI（终端里直接跑 claude）与 AI tab 都会把会话写入
// <configDir>/projects/<normalized-cwd>/ 下的 <uuid>.jsonl。渲染进程检测到后台会话
// busy→idle（warn 场景）时调 readReplyIncrement，扫描该目录下 mtime 最新的 jsonl，
// 取最后一条 assistant 回复 push AI_REPLY——与"显示最新回复"按钮同一取数逻辑
// （无状态快照，renderer 按 messageId 去重），不依赖增量游标。
// cursor 只记录会话 → projectDir 映射，不监听任何东西。

const replyCursors = new Map<string, string>() // sessionId → projectDir

function extractReplyText(msg: any): { messageId: string; text: string } | null {
  if (!msg || msg.type !== 'assistant' || !msg.message) return null
  const content = msg.message.content
  if (!Array.isArray(content)) return null
  const parts: string[] = []
  let askQuestion: string | null = null
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      parts.push(block.text)
    } else if (block?.type === 'tool_use' && block.input && block.name === 'Ask' && typeof block.input.question === 'string' && block.input.question.trim()) {
      askQuestion = block.input.question
    }
  }
  if (askQuestion) return { messageId: msg.message.id || '', text: cleanText(`🤔 ${askQuestion}`) }
  if (parts.length === 0) return null
  return { messageId: msg.message.id || '', text: cleanText(parts.join('\n')) }
}

// 扫项目目录，返回 mtime 最新 jsonl 的最后一条 assistant 回复（快照用）。
// 不做 size 跳过：TUI 模式的 CLI 可能整文件重写 jsonl（非 append），size 相同不等于内容未变。
// 只读文件尾部（不够再翻倍）：整份读会让 3MB 级转录每次转闲都被完整复制进堆。
const REPLY_TAIL_BYTES = 64 * 1024

async function scanActiveJsonl(projectDir: string): Promise<{ messageId: string; text: string } | null> {
  const files = await readdir(projectDir).catch(() => [] as string[])
  const jsonlFiles = files.filter(f => f.endsWith('.jsonl'))
  if (jsonlFiles.length === 0) return null
  let best: { name: string; mtime: number; size: number } | null = null
  for (const f of jsonlFiles) {
    const st = await stat(join(projectDir, f)).catch(() => null)
    if (!st) continue
    if (!best || st.mtimeMs > best.mtime) best = { name: f, mtime: st.mtimeMs, size: st.size }
  }
  if (!best || best.size === 0) return null

  const fh = await open(join(projectDir, best.name), 'r').catch(() => null)
  if (!fh) return null
  try {
    for (let len = REPLY_TAIL_BYTES; ; len *= 4) {
      const start = Math.max(0, best.size - len)
      const buf = Buffer.alloc(best.size - start)
      // 定位读可能短读，补读到达标或 EOF（否则会静默丢掉尾部 → 取到旧回复）
      let filled = 0
      while (filled < buf.length) {
        const { bytesRead } = await fh.read(buf, filled, buf.length - filled, start + filled)
        if (bytesRead === 0) break
        filled += bytesRead
      }
      let text = buf.subarray(0, filled).toString('utf-8')
      if (start > 0) {
        // 起始位置可能落在半行：丢掉第一个不完整的行
        const nl = text.indexOf('\n')
        if (nl < 0) continue
        text = text.slice(nl + 1)
      }
      const lines = text.split('\n').filter(Boolean)
      for (let i = lines.length - 1; i >= 0; i--) {
        let msg: any
        try { msg = JSON.parse(lines[i]) } catch { continue }
        const r = extractReplyText(msg)
        if (r) return r
      }
      if (start === 0) break
    }
    return null
  } finally {
    await fh.close().catch(() => {})
  }
}

// 事件驱动读取：后台会话 busy→idle（warn 场景）时调用，取最新 jsonl 的最后一条
// 回复 push AI_REPLY（与"显示最新回复"按钮同一取数逻辑）。
// 游标未注册（监听未开启）时直接返回，零 IO。
function readReplyIncrement(sessionId: string): void {
  const projectDir = replyCursors.get(sessionId)
  if (!projectDir) return
  scanActiveJsonl(projectDir).then((reply) => {
    if (!reply) return
    send(IPC_CHANNELS.AI_REPLY, { sessionId, messageId: reply.messageId, text: reply.text, timestamp: Date.now() })
  }).catch(() => { /* project dir missing → 下次触发再试 */ })
}

function clearReplyCursor(sessionId: string): void {
  replyCursors.delete(sessionId)
}

async function initReplyCursor(sessionId: string, cwd: string, configDir?: string): Promise<AiReply | null> {
  clearReplyCursor(sessionId)
  const projectDir = resolveProjectDir(cwd, configDir)
  if (!projectDir) return null
  replyCursors.set(sessionId, projectDir)
  const reply = await scanActiveJsonl(projectDir)
  if (reply) return { sessionId, messageId: reply.messageId, text: reply.text, timestamp: Date.now() }
  return null
}

// Resolve contextWindow for a CLI session ID via the reverse map to a renderer session.
function getContextWindowForCliSession(cliSessionId: string): number | undefined {
  const rendererId = cliSessionToRenderer.get(cliSessionId)
  return rendererId ? getAiSessionMeta(rendererId)?.contextWindow : undefined
}

interface TranscriptParseResult {
  messages: AiMessage[]
  model: string
  slashCommands: string[]
  computerUse: boolean
  browserUse: boolean
}

// 系统注入的伪用户消息（task 通知 / 跨会话消息 / superagent 上下文）同样会以
// queued_command 出现在转录里，但不是用户敲的字，不能补成用户气泡
function isInjectedPrompt(c: string): boolean {
  return c.startsWith('<task-notification')
    || c.startsWith('<cross-session-message')
    || c.startsWith('[[superagent-')
}

// Parse transcript JSONL lines (main session or sub-agent sidecar) into AiMessage[].
// Local toolUseIndex per call → no id collisions across main + sidecars. parentToolUseId
// stamps sub-agent messages so MessageList groups them under the parent Agent tool_use.
// allowSidechain=false (main) skips stray isSidechain lines; true (sidecar) keeps them
// (sidecar lines are all isSidechain). turnByLine (main only) emits reconstructed user turns
// at their line index for revert-index alignment; absent (sidecar) → user-string lines
// (the sub-agent task prompt) are skipped.
function parseTranscriptLines(
  lines: string[],
  sid: string,
  opts: { parentToolUseId?: string; allowSidechain?: boolean; turnByLine?: Map<number, UserTurn> }
): TranscriptParseResult {
  const messages: AiMessage[] = []
  let model = ''
  const slashCommands: string[] = []
  let computerUse = false
  let browserUse = false
  const toolUseIndex = new Map<string, { msgIdx: number; toolIdx: number }>()
  const allowSidechain = opts.allowSidechain ?? false

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx]
    let msg: any
    try { msg = JSON.parse(line) } catch { continue }

    if (['permission-mode', 'file-history-snapshot', 'stream_event', 'content_block_delta',
      'content_block_start', 'content_block_stop', 'message_start', 'message_delta',
      'message_stop', 'keep_alive', 'control_cancel_request', 'tool_progress',
      'permission_request', 'control_request', 'attachment'].includes(msg.type)) {
      // 忙碌中插话不落 user 行，只在转录里留一条 queued_command attachment（含发送时间与原话）。
      // 实时渲染是本地气泡，重开历史时若不补，这句插话就像凭空消失。
      if (msg.type === 'attachment' && msg.attachment?.type === 'queued_command') {
        const prompt = typeof msg.attachment.prompt === 'string' ? msg.attachment.prompt.trim() : ''
        if (prompt && !isInjectedPrompt(prompt)) {
          messages.push({
            sessionId: sid, type: 'user', role: 'user',
            content: prompt,
            timestamp: Date.parse(msg.attachment.timestamp || msg.timestamp) || Date.now(),
            isRealUserTurn: true,
          })
        }
      }
      continue
    }

    if (!allowSidechain && msg.isSidechain === true) continue

    const ts = msg.timestamp ? new Date(msg.timestamp).getTime() : Date.now()

    if (msg.type === 'system') {
      if (msg.subtype === 'init') {
        model = msg.model || model
        if (Array.isArray(msg.slash_commands)) {
          for (const c of msg.slash_commands) slashCommands.push(c)
        }
      }
      continue
    }

    // User turn (plain text or reconstructed slash group) — sourced from parseUserTurns so
    // the count matches revert truncation exactly; slash-group continuation lines are skipped
    // in the msg.type==='user' branch below.
    if (opts.turnByLine && opts.turnByLine.has(lineIdx)) {
      const turn = opts.turnByLine.get(lineIdx)!
      messages.push({
        sessionId: sid, type: 'user', role: 'user',
        messageId: msg.message?.id,
        content: turn.content,
        timestamp: ts,
        // 标记让 renderer 的 isRealUserInput 直接认可该行（跨轮无 result 分隔时启发式会误判）
        isRealUserTurn: turn.isInternal !== true,
      })
      continue
    }

    if (msg.type === 'assistant') {
      const contentArr = msg.message?.content
      if (!Array.isArray(contentArr)) continue
      const textParts: string[] = []
      const thinkingParts: string[] = []
      const toolUses: AiToolUse[] = []
      for (const block of contentArr) {
        if (block.type === 'text') textParts.push(block.text)
        else if (block.type === 'thinking' && block.thinking) thinkingParts.push(block.thinking)
        else if (block.type === 'tool_use') {
          const tu: AiToolUse = { id: block.id, name: block.name, input: block.input }
          toolUses.push(tu)
          const guiKind = guiToolKind(block.name)
          if (guiKind === 'computerUse') computerUse = true
          else if (guiKind === 'browserUse') browserUse = true
          toolUseIndex.set(block.id, { msgIdx: messages.length, toolIdx: toolUses.length - 1 })
        }
      }
      if (textParts.length === 0 && toolUses.length === 0 && thinkingParts.length === 0) continue
      const assistantContent = cleanText(textParts.join('\n')) || undefined
      const assistantThinking = thinkingParts.length > 0 ? cleanText(thinkingParts.join('\n')) : undefined
      if (!assistantContent && !assistantThinking && toolUses.length === 0) continue
      messages.push({
        sessionId: sid, type: 'assistant', role: 'assistant',
        messageId: msg.message?.id,
        model: msg.message?.model,
        content: assistantContent,
        thinking: assistantThinking,
        toolUse: toolUses.length > 0 ? toolUses : undefined,
        parentToolUseId: opts.parentToolUseId,
        contextPercent: isRealUsage(msg.message?.usage) ? calcContextPercent(msg.message.usage, getContextWindowForCliSession(sid)) : undefined,
        timestamp: ts,
      })
      continue
    }

    if (msg.type === 'user') {
      const userContent = msg.message?.content
      // String user lines: plain text and slash-group heads are already emitted by the
      // turnByLine branch above; slash-group continuation lines (cleanText empty) are skipped.
      if (typeof userContent === 'string') continue
      if (Array.isArray(userContent)) {
        for (const block of userContent) {
          if (block.type === 'tool_result') {
            const toolUseId = block.tool_use_id
            const resultContent = toolResultText(block.content)
            const result: AiToolResult = { toolUseId, content: truncateToolResult(resultContent), isError: block.is_error || false }

            const pos = toolUseIndex.get(toolUseId)
            if (pos) {
              const existingMsg = messages[pos.msgIdx]
              if (existingMsg.toolUse) {
                existingMsg.toolUse[pos.toolIdx] = { ...existingMsg.toolUse[pos.toolIdx], result }
              }
            }
          }
        }
        // 中断标记不是用户轮次（parseUserTurns 也不计入），live 流同样不转发；
        // 历史里渲染成假用户气泡会打乱轮次对位
        const textPart = userContent.find(b => b.type === 'text')
        if (textPart && !textPart.text.startsWith('[Request interrupted by user')) {
          messages.push({
            sessionId: sid, type: 'user', role: 'user',
            content: textPart.text, timestamp: ts,
          })
        }
      }
      continue
    }

    if (msg.type === 'result') {
      if (msg.is_error) {
        messages.push({
          sessionId: sid, type: 'result',
          error: msg.errors?.join('\n') || msg.result || 'Unknown error',
          parentToolUseId: opts.parentToolUseId,
          timestamp: ts,
        })
      } else {
        messages.push({
          sessionId: sid, type: 'result',
          content: msg.result,
          costUsd: msg.total_cost_usd,
          numTurns: msg.num_turns,
          durationMs: msg.duration_ms,
          parentToolUseId: opts.parentToolUseId,
          timestamp: ts,
        })
      }
      continue
    }
  }

  return { messages, model, slashCommands, computerUse, browserUse }
}

// Recursively inline sub-agent sidecar transcripts under their parent Agent tool_use.
// The CLI stores each sub-agent's full transcript in
// <projectDir>/<sessionId>/subagents/agent-<agentId>.jsonl (isSidechain:true), NOT inline in
// the main jsonl. The Agent tool_result text carries "agentId: <hex>" which maps to the
// sidecar filename. We parse each sidecar with parentToolUseId = the Agent tool_use id so
// MessageList groups the sub-agent's messages under the Agent card. Depth-limited (5) as a
// runaway-recursion backstop. Missing/unreadable sidecars are skipped (graceful degradation).
async function inlineSubagents(
  messages: AiMessage[],
  projectDir: string,
  parentSessionId: string,
  depth: number,
  guiUsage: { computerUse: boolean; browserUse: boolean },
): Promise<void> {
  if (depth > 5) return

  const insertions: Array<{ afterIdx: number; msgs: AiMessage[] }> = []

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]
    if (!msg.toolUse) continue
    for (const tool of msg.toolUse) {
      if (tool.name !== 'Agent' || !tool.result?.content) continue
      const m = /agentId:\s*([0-9a-f]{8,})/i.exec(tool.result.content)
      if (!m) continue
      const sidecarPath = join(projectDir, parentSessionId, 'subagents', `agent-${m[1]}.jsonl`)
      let sidecarContent: string
      try { sidecarContent = await readFile(sidecarPath, 'utf-8') } catch { continue }
      const parsed = parseTranscriptLines(sidecarContent.split('\n').filter(Boolean), parentSessionId, {
        parentToolUseId: tool.id,
        allowSidechain: true,
      })
      guiUsage.computerUse ||= parsed.computerUse
      guiUsage.browserUse ||= parsed.browserUse
      insertions.push({ afterIdx: i, msgs: parsed.messages })
      await inlineSubagents(parsed.messages, projectDir, parentSessionId, depth + 1, guiUsage)
    }
  }

  for (let k = insertions.length - 1; k >= 0; k--) {
    messages.splice(insertions[k].afterIdx + 1, 0, ...insertions[k].msgs)
  }
}

export async function loadSessionMessagesFromProject(resumeSessionId: string, projectDir: string): Promise<{
  messages: AiMessage[]
  model: string
  slashCommands: string[]
  computerUse: boolean
  browserUse: boolean
  actualCwd?: string
}> {
  const jsonlPath = join(projectDir, `${resumeSessionId}.jsonl`)
  let content: string
  try { content = await readFile(jsonlPath, 'utf-8') } catch { return { messages: [], model: '', slashCommands: [], computerUse: false, browserUse: false, actualCwd: undefined } }

  const lines = content.split('\n').filter(Boolean)
  let actualCwd: string | undefined
  for (const line of lines) {
    try { const o = JSON.parse(line); if (typeof o.cwd === 'string' && o.cwd) { actualCwd = o.cwd; break } } catch { /* skip malformed */ }
  }
  const turnByLine = new Map<number, UserTurn>()
  for (const t of parseUserTurns(lines)) turnByLine.set(t.lineIdx, t)

  const parsed = parseTranscriptLines(lines, resumeSessionId, { allowSidechain: false, turnByLine })
  const guiUsage = { computerUse: parsed.computerUse, browserUse: parsed.browserUse }
  await inlineSubagents(parsed.messages, projectDir, resumeSessionId, 0, guiUsage)

  return { messages: parsed.messages, model: parsed.model, slashCommands: parsed.slashCommands, ...guiUsage, actualCwd }
}

async function loadSessionMessages(resumeSessionId: string, cwd: string, configDir?: string): Promise<{
  messages: AiMessage[]
  model: string
  slashCommands: string[]
  computerUse: boolean
  browserUse: boolean
  actualCwd?: string
}> {
  const projectDir = resolveProjectDir(cwd, configDir)
  if (!projectDir) return { messages: [], model: '', slashCommands: [], computerUse: false, browserUse: false, actualCwd: undefined }
  return loadSessionMessagesFromProject(resumeSessionId, projectDir)
}

// Computer-use pipe lifecycle helpers. stop 幂等（session 不存在即 no-op）;
// start 失败返回 undefined（spawn 不带 --mcp-config，工具静默缺失但会话不崩）。
// 所有 kill+重建路径必须 stop 旧 + start 新，否则 pipe server / temp json 泄漏。
export function stopCuForSession(sessionId: string, enabled: boolean | undefined): void {
  if (!enabled) return
  try { require('./computer-use').stopForSession(sessionId) } catch { /* ignore */ }
}

export function startCuForSession(sessionId: string, enabled: boolean | undefined): string | undefined {
  if (!enabled) return undefined
  try {
    const r = require('./computer-use').startForSession(sessionId)
    console.log(`[ai:${sessionId}] computer-use started: pipe=${r.pipeName} mcpConfig=${r.mcpConfigPath}`)
    return r.mcpConfigPath
  } catch (e) {
    console.error(`[ai:${sessionId}] computer-use start failed:`, e)
    return undefined
  }
}

// Browser-use pipe lifecycle helpers — mirror of the computer-use pair above.
export function stopBmForSession(sessionId: string, enabled: boolean | undefined): void {
  if (!enabled) return
  try { require('./browser-use').stopForSession(sessionId) } catch { /* ignore */ }
}

export function startBmForSession(sessionId: string, enabled: boolean | undefined): string | undefined {
  if (!enabled) return undefined
  try {
    const r = require('./browser-use').startForSession(sessionId)
    console.log(`[ai:${sessionId}] browser-use started: pipe=${r.pipeName} mcpConfig=${r.mcpConfigPath}`)
    return r.mcpConfigPath
  } catch (e) {
    console.error(`[ai:${sessionId}] browser-use start failed:`, e)
    return undefined
  }
}

// Attach all process event handlers (stdout/stderr/error/exit) to a spawned Claude CLI process.
// Shared between initial AI_CREATE spawn and plan-execute restart — extracted so
// the restart path reuses identical NDJSON parsing / error reporting / lifecycle logic.
export function attachAiProcess(sessionId: string, proc: ChildProcess, cwd: string, model?: string, configDir?: string, cliCommand?: string, computerUse?: boolean, browserUse?: boolean, resumeSessionId?: string, bot?: ManagedAiSession['bot']): void {
  const session: ManagedAiSession = {
    process: proc,
    sessionId,
    cwd,
    lineBuffer: Buffer.alloc(0),
    ready: true,
    model,
    configDir,
    cliCommand,
    computerUse,
    browserUse,
    bot,
    // spawn 侧已知 resume 目标时就预置 claudeSessionId:CLI 2.1.152 要收到首条用户消息
    // 才输出 system(init)(实测),若依赖 init 落位,revert/resume 后的新进程在用户下次
    // 发送前 claudeSessionId 为空,AI_REVERT/AI_LIST_USER_TURNS 会静默失败——
    // resume 后立即回退或同 tab 连续回退必挂。且 init 上报的 session_id 可能是本地
    // 运行 id(写盘 id 恒为 resume 目标),预置值才是唯一可靠的转录 id(见 system case)
    claudeSessionId: resumeSessionId,
    lastActivity: Date.now(),
    turnActive: false,
  }
  aiSessions.set(sessionId, session)

  const stderrChunks: string[] = []
  send(IPC_CHANNELS.AI_READY, { sessionId })

  // 逐行切 NDJSON：残留只留"未闭合的那一行"（Buffer），既不做整缓冲反复 split
  // （一行几 MB 的 tool_result 会让每次分块都重切一遍整行），也不让分块边界切断多字节字符
  proc.stdout!.on('data', (chunk: Buffer) => {
    touchSession(session)
    const carry = session.lineBuffer
    const combined = carry.length ? Buffer.concat([carry, chunk]) : chunk
    let start = 0
    for (let nl = combined.indexOf(10, start); nl >= 0; nl = combined.indexOf(10, start)) {
      const line = combined.subarray(start, nl).toString('utf-8')
      start = nl + 1
      const trimmed = line.trim()
      if (!trimmed) continue
      if (trimmed.includes('No conversation found with session ID')) session.resumeTargetMissing = true
      try {
        handleNdjsonMessage(sessionId, JSON.parse(trimmed), cwd)
      } catch {
        console.warn(`[ai:${sessionId}] NDJSON parse failed:`, trimmed.slice(0, 200))
      }
    }
    session.lineBuffer = start === 0 ? Buffer.from(combined) : Buffer.from(combined.subarray(start))
  })

  proc.stderr!.on('data', (chunk: Buffer) => {
    touchSession(session)
    const text = chunk.toString('utf-8').trim()
    if (text) {
      stderrChunks.push(text)
      console.error(`[ai:${sessionId}] stderr:`, text.slice(0, 500))
    }
  })

  // Windows: spawn 走 shell:true（cmd.exe 中转），启动恢复会话时 CLI 尚未消费 stdin，
  // 管道缓冲打满会让异步 write 以 EAGAIN 完成并在 stdin 流上 emit 'error'；无监听器即
  // 主进程 uncaught exception（"A JavaScript error occurred in the main process"）。
  proc.stdin?.on('error', (err) => {
    console.warn(`[ai:${sessionId}] stdin write error:`, err?.message)
  })

  proc.on('error', (err) => {
    // Only handle if this is still the active process for this session
    // (a new process may have been spawned for the same sessionId via resume)
    const current = aiSessions.get(sessionId)
    if (current && current.process.pid === proc.pid) {
      if (current.computerUse) { try { require('./computer-use').stopForSession(sessionId) } catch {} }
      if (current.browserUse) { try { require('./browser-use').stopForSession(sessionId) } catch {} }
      dropSideQuestionsForSession(sessionId, 'AI process error')
      stopSidecarWatchersForSession(sessionId)
      aiSessions.delete(sessionId)
      send(IPC_CHANNELS.AI_ERROR, { sessionId, error: err.message })
    }
  })

  proc.on('exit', (code, signal) => {
    // Only handle if this is still the active process for this session
    const current = aiSessions.get(sessionId)
    if (current && current.process.pid === proc.pid) {
      dropSideQuestionsForSession(sessionId, 'AI process exited')
      const stderrMsg = stderrChunks.join('\n').trim()
      // --resume 目标报文已不存在（被清理/fork 失联）：不展示死错误现场，
      // 通知渲染层按新对话清空，再免 resume 重开 CLI 完成恢复
      const resumeMissing = session.resumeTargetMissing === true || stderrMsg.includes('No conversation found with session ID')
      if (!resumeMissing) emitBotEvent('process_exit', sessionId, { code })
      if (current.computerUse) { try { require('./computer-use').stopForSession(sessionId) } catch {} }
      if (current.browserUse) { try { require('./browser-use').stopForSession(sessionId) } catch {} }
      stopSidecarWatchersForSession(sessionId)
      aiSessions.delete(sessionId)
      if (resumeMissing) {
        send(IPC_CHANNELS.AI_ERROR, { sessionId, error: 'No conversation found with session ID' })
        const mcpConfigPath = startCuForSession(sessionId, current.computerUse)
        const browserMcpConfigPath = startBmForSession(sessionId, current.browserUse)
        const result = spawnClaude({
          cwd: current.cwd,
          name: current.name,
          permissionMode: current.permissionMode || 'bypassPermissions',
          model: current.model,
          cliCommand: current.cliCommand,
          configDir: current.configDir,
          computerUse: current.computerUse,
          browserUse: current.browserUse,
          mcpConfigPath,
          browserMcpConfigPath,
          bot: current.bot,
        })
        if ('error' in result) {
          stopCuForSession(sessionId, current.computerUse)
          stopBmForSession(sessionId, current.browserUse)
          send(IPC_CHANNELS.AI_ERROR, { sessionId, error: result.error, installCmd: result.installCmd })
          return
        }
        attachAiProcess(sessionId, result, current.cwd, current.model, current.configDir, current.cliCommand, current.computerUse, current.browserUse, undefined, current.bot)
        const fresh = aiSessions.get(sessionId)
        if (fresh) {
          fresh.name = current.name
          fresh.permissionMode = current.permissionMode || 'bypassPermissions'
          if (current.model) fresh.model = current.model
          if (current.contextWindow) fresh.contextWindow = current.contextWindow
        }
        return
      }
      if (code !== 0 && code !== null) {
        const baseMsg = `Process exited with code ${code}${signal ? ` (signal: ${signal})` : ''}`
        const errorDetail = stderrMsg ? `${baseMsg}\n\n${stderrMsg}` : baseMsg
        send(IPC_CHANNELS.AI_ERROR, {
          sessionId,
          error: errorDetail,
        })
      }
    }
  })
}

// Kill an active AI subprocess. Uses taskkill /f /t on Windows to terminate the process tree
// (claude.cmd spawns node children; SIGTERM only kills the cmd wrapper).
export function killAiProcess(proc: ChildProcess): void {
  if (process.platform === 'win32') {
    try {
      spawn('taskkill', ['/pid', String(proc.pid), '/f', '/t'])
    } catch { /* ignore */ }
  } else {
    try { proc.kill('SIGTERM') } catch { /* ignore */ }
  }
}

function toDormant(session: ManagedAiSession): DormantAiSession {
  return {
    sessionId: session.sessionId,
    cwd: session.cwd,
    name: session.name,
    claudeSessionId: session.claudeSessionId,
    contextWindow: session.contextWindow,
    lastUsage: session.lastUsage,
    speedStats: session.speedStats,
    permissionMode: session.permissionMode,
    model: session.model,
    configDir: session.configDir,
    cliCommand: session.cliCommand,
    enableWorktree: session.enableWorktree,
    worktreePath: session.worktreePath,
    worktreeBranch: session.worktreeBranch,
    preWorktreeSnapshot: session.preWorktreeSnapshot,
    computerUse: session.computerUse,
    browserUse: session.browserUse,
    bot: session.bot,
  }
}

function hasPendingSideQuestion(sessionId: string): boolean {
  for (const p of sidePending.values()) {
    if (p.sessionId === sessionId) return true
  }
  return false
}

function hasSidecarWatcher(sessionId: string): boolean {
  for (const w of sidecarWatchers.values()) {
    if (w.sessionId === sessionId) return true
  }
  return false
}

function canReapSession(session: ManagedAiSession, now: number): boolean {
  if (now - (session.lastActivity || 0) < AI_IDLE_REAP_MS) return false
  if (session.process.exitCode !== null) return false
  if (session.turnActive || session.pendingPermission || session.awaitingUserInput || session.revertAwaitingReady) return false
  if (session.enableWorktree && !session.worktreePath) return false
  if (hasPendingSideQuestion(session.sessionId) || hasSidecarWatcher(session.sessionId)) return false
  return true
}

function reapIdleSessions(): void {
  const now = Date.now()
  for (const [sessionId, session] of aiSessions) {
    if (!canReapSession(session, now)) continue
    dormantSessions.set(sessionId, toDormant(session))
    aiSessions.delete(sessionId)
    stopCuForSession(sessionId, session.computerUse)
    stopBmForSession(sessionId, session.browserUse)
    stopSidecarWatchersForSession(sessionId)
    killAiProcess(session.process)
  }
}

export function wakeDormantSession(sessionId: string): { ok: true } | { ok: false; error: string; installCmd?: string } | null {
  if (aiSessions.has(sessionId)) return { ok: true }
  const dormant = dormantSessions.get(sessionId)
  if (!dormant) return null
  if (dormant.bot?.baseSoul) {
    try {
      const memory = readFileSync(botMemoryFile(dormant.bot.id), 'utf-8')
      writeFileSync(dormant.bot.soulPath, [dormant.bot.baseSoul, renderMemoryBlock(memory)].join('\n\n'), 'utf8')
    } catch { /* ignore */ }
  }
  const mcpConfigPath = startCuForSession(sessionId, dormant.computerUse)
  const browserMcpConfigPath = startBmForSession(sessionId, dormant.browserUse)
  const result = spawnClaude({
    cwd: dormant.cwd,
    name: dormant.name,
    permissionMode: dormant.permissionMode || 'bypassPermissions',
    model: dormant.model,
    cliCommand: dormant.cliCommand,
    configDir: dormant.configDir,
    resumeSessionId: dormant.claudeSessionId,
    computerUse: dormant.computerUse,
    browserUse: dormant.browserUse,
    ...(dormant.enableWorktree && !dormant.worktreePath ? { enableWorktree: true } : {}),
    mcpConfigPath,
    browserMcpConfigPath,
    bot: dormant.bot,
  })
  if ('error' in result) {
    stopCuForSession(sessionId, dormant.computerUse)
    stopBmForSession(sessionId, dormant.browserUse)
    return { ok: false, error: result.error, installCmd: result.installCmd }
  }
  attachAiProcess(sessionId, result, dormant.cwd, dormant.model, dormant.configDir, dormant.cliCommand, dormant.computerUse, dormant.browserUse, dormant.claudeSessionId, dormant.bot)
  const live = aiSessions.get(sessionId)
  if (live) {
    live.name = dormant.name
    live.permissionMode = dormant.permissionMode || 'bypassPermissions'
    live.contextWindow = dormant.contextWindow
    live.model = dormant.model
    live.lastUsage = dormant.lastUsage
    live.speedStats = dormant.speedStats
    live.enableWorktree = dormant.enableWorktree
    live.worktreePath = dormant.worktreePath
    live.worktreeBranch = dormant.worktreeBranch
    live.preWorktreeSnapshot = dormant.preWorktreeSnapshot
  }
  dormantSessions.delete(sessionId)
  return { ok: true }
}

// 回 control_response 并清掉挂起的权限缓存。AI_PERMISSION_RESPONSE（点卡片）与
// respondAskUserQuestion（待答期间直接键入文字）共用同一条写路径。
function writePermissionDecision(session: ManagedAiSession, requestId: string, decision: Record<string, any>): void {
  touchSession(session)
  session.turnActive = true
  session.process.stdin!.write(JSON.stringify({
    type: 'control_response',
    response: { subtype: 'success', request_id: requestId, response: decision },
  }) + '\n')
  if (session.pendingPermission?.toolName === 'AskUserQuestion') session.awaitingUserInput = false
  session.pendingPermission = undefined
}

// 待答期间把键入的文本当作答案回给 CLI：每个问题都填这段文本，等价于在问答卡里点「自定义」。
// 必须走 control_response 而不是裸写 user 消息——提问挂起时的 user 消息会被 CLI 静默丢弃。
function respondAskUserQuestion(
  session: ManagedAiSession,
  answers: Record<string, string>,
): { success: boolean; error?: string } {
  const pending = session.pendingPermission
  if (!pending?.requestId) return { success: false, error: 'No pending AskUserQuestion' }
  writePermissionDecision(session, pending.requestId, {
    behavior: 'allow',
    updatedInput: { ...pending.toolInput, answers },
    toolUseID: pending.toolUseId || '',
  })
  return { success: true }
}

export function registerAiHandlers(): void {
  if (!idleReapTimer) idleReapTimer = setInterval(reapIdleSessions, IDLE_REAP_SWEEP_MS)

  ipcMain.handle(IPC_CHANNELS.AI_SET_VISIBLE, (_event, visible: boolean) => {
    setRendererVisible(!!visible)
  })

  // 任意 agent(running)→ 暂停 .git 元数据监听(AI 每轮裸 git 命令刷 index 会反射成
  // GitTab 全套刷新风暴);全部非 running → 恢复。renderer 按 App 层 agentStatus
  // 聚合(AI tab/主终端输出活动)上报忙闲真值。
  ipcMain.on(IPC_CHANNELS.AI_SET_BUSY, (_event, busy: boolean) => {
    setGitMetaPaused(!!busy)
  })

  // List available sessions for resume
  ipcMain.handle(IPC_CHANNELS.AI_LIST_SESSIONS, async (_event, cwd?: string, configDir?: string) => {
    return listSessionsForCwd(cwd || '', configDir)
  })

  ipcMain.handle(IPC_CHANNELS.AI_DELETE_SESSION, async (_event, sessionId: string, cwd: string, configDir?: string) => {
    if (!/^[a-zA-Z0-9_-]+$/.test(sessionId)) return { success: false, error: 'invalid session id' }
    const projectDir = resolveProjectDir(cwd, configDir)
    if (!projectDir) return { success: false, error: 'project dir not found' }
    try {
      await rm(join(projectDir, `${sessionId}.jsonl`), { force: true })
      await rm(join(projectDir, sessionId), { force: true, recursive: true })
      return { success: true }
    } catch (e: any) {
      return { success: false, error: e?.message || '删除失败' }
    }
  })

  // Load full message history from .jsonl for resume display
  ipcMain.handle(IPC_CHANNELS.AI_LOAD_SESSION_MESSAGES, async (_event, resumeSessionId: string, cwd: string, configDir?: string) => {
    return loadSessionMessages(resumeSessionId, cwd, configDir)
  })

  // Pet bubble: reply cursor over JSONL (TUI + AI tab unified source)
  ipcMain.handle(IPC_CHANNELS.AI_REPLY_INIT, async (_event, sessionId: string, cwd: string, configDir?: string) => {
    return initReplyCursor(sessionId, cwd, configDir)
  })
  ipcMain.handle(IPC_CHANNELS.AI_REPLY_STOP, (_event, sessionId: string) => {
    clearReplyCursor(sessionId)
    return true
  })
  ipcMain.handle(IPC_CHANNELS.AI_REPLY_READ, (_event, sessionId: string) => {
    readReplyIncrement(sessionId)
    return true
  })

  // Check if claude/openclaude/opencc (or pi, per backend) CLI is available
  ipcMain.handle(IPC_CHANNELS.AI_CHECK_AVAILABLE, (_event, cliCommand?: string, backend?: AiBackend) => {
    const result = backend === 'pi' ? findPiBinary() : findBinary(cliCommand || undefined)
    if ('binary' in result) {
      return { available: true, binary: result.binary }
    }
    return { available: false, error: result.error, installCmd: result.installCmd }
  })

  ipcMain.handle(IPC_CHANNELS.AI_RESOLVE_PI_MODELS, async () => {
    return (await resolvePiModels()) ?? []
  })

  ipcMain.handle(IPC_CHANNELS.AI_PI_THINKING_LEVELS, async (_event, sessionId: string) => {
    return piThinkingLevels(sessionId)
  })

  ipcMain.handle(IPC_CHANNELS.AI_PI_SET_THINKING_LEVEL, (_event, sessionId: string, level: string) => {
    return setPiThinkingLevel(sessionId, level)
  })

  // Resolve a config-dir input (bare name → ~/name, ~/x → home-relative, absolute → as-is) to
  // the absolute path. History sessions live under this resolved dir; the worktree marker in
  // the repo is its basename. Shared so the tui launch command and the history/worktree logic
  // agree on the same resolved path.
  ipcMain.handle(IPC_CHANNELS.AI_RESOLVE_CONFIG_DIR, (_event, configDir?: string) => {
    return resolveConfigDir(configDir)
  })

  // Spawn claude/openclaude/opencc subprocess
  ipcMain.handle(IPC_CHANNELS.AI_CREATE, async (_event, options: AiCreateOptions) => {
    const { sessionId, cwd, name, autoApprove, permissionMode, resumeSessionId, cliCommand, configDir, enableWorktree, worktreePath, computerUse, bot, lazy } = options
    const browserUse = options.browserUse || bot?.kind === 'browser'

    if (options.backend === 'pi') return createPiSession(options)
    dormantSessions.delete(sessionId)
    const effectiveResume = bot && resumeSessionId && !existsSync(botTranscriptPath(cwd, configDir, resumeSessionId))
      ? undefined
      : resumeSessionId

    let botSpawn: ManagedAiSession['bot']
    if (bot) {
      const soulPath = join(app.getPath('temp'), `vibe-bot-soul-${sessionId}.txt`)
      const memoryDir = botMemoryDir(bot.id)
      await mkdir(memoryDir, { recursive: true }).catch(() => {})
      const playbookBlock = bot.kind === 'browser' ? renderBrowserPlaybookIndex(await loadBrowserPlaybooks(bot.id)) : ''
      const baseSoul = [bot.soul, botMemoryInstruction(memoryDir, botHistoryFile(bot.id)), playbookBlock].filter(Boolean).join('\n\n')
      const memory = await readFile(botMemoryFile(bot.id), 'utf-8').catch(() => '')
      const blocks = [baseSoul, renderMemoryBlock(memory)]
      try { await writeFile(soulPath, blocks.join('\n\n'), 'utf8') } catch (e) { console.warn(`[ai:${sessionId}] bot soul write failed:`, e) }
      if (effectiveResume) await recordBotTranscript(bot.id, botTranscriptPath(cwd, configDir, effectiveResume))
      void ingestBotHistory(bot.id)
      const mcpConfigPath = botConfigProvider?.write(sessionId, bot.id, bot.kind)
      botSpawn = { id: bot.id, kind: bot.kind, soulPath, mcpConfigPath, memoryDir, baseSoul }
    }

    const existing = aiSessions.get(sessionId)
    if (existing) {
      stopCuForSession(sessionId, existing.computerUse)
      stopBmForSession(sessionId, existing.browserUse)
      killAiProcess(existing.process)
      aiSessions.delete(sessionId)
    }

    const permMode: AiPermissionMode = permissionMode || (autoApprove ? 'acceptEdits' : 'bypassPermissions')

    if (lazy) {
      dormantSessions.set(sessionId, {
        sessionId,
        cwd,
        name,
        claudeSessionId: effectiveResume,
        permissionMode: permMode,
        model: options.model,
        configDir,
        cliCommand,
        enableWorktree,
        worktreePath,
        computerUse,
        browserUse,
        bot: botSpawn,
      })
      return { success: true }
    }

    const preSnapshot = enableWorktree ? snapshotWorktrees(cwd) : undefined

    const mcpConfigPath = startCuForSession(sessionId, computerUse)
    const browserMcpConfigPath = startBmForSession(sessionId, browserUse)

    const result = spawnClaude({ cwd, name, permissionMode: permMode, resumeSessionId: effectiveResume, cliCommand, configDir, enableWorktree, computerUse, browserUse, mcpConfigPath, browserMcpConfigPath, bot: botSpawn })
    if ('error' in result) {
      stopCuForSession(sessionId, computerUse)
      stopBmForSession(sessionId, browserUse)
      send(IPC_CHANNELS.AI_ERROR, {
        sessionId,
        error: result.error,
        installCmd: result.installCmd,
      })
      return { success: false, error: result.error, installCmd: result.installCmd }
    }

    attachAiProcess(sessionId, result, cwd, undefined, configDir, cliCommand, computerUse, browserUse, effectiveResume, botSpawn)

    const created = aiSessions.get(sessionId)
    if (created) {
      created.name = name
      created.permissionMode = permMode
      if (enableWorktree && preSnapshot) {
        created.enableWorktree = true
        created.preWorktreeSnapshot = preSnapshot
      }
      // 调用方已经建好的 worktree（网状视图的分支）：直接登记，销毁时走同一条 removeWorktree
      if (worktreePath) created.worktreePath = worktreePath
    }

    return { success: true }
  })

  ipcMain.handle(IPC_CHANNELS.AI_RENAME_SESSION, async (_event, payload: { sessionId?: string; name?: string; claudeSessionId?: string; cwd?: string; configDir?: string }) => {
    const sessionId = String(payload?.sessionId || '')
    const name = String(payload?.name || '').trim()
    if (!sessionId || !name) return { success: false }
    const meta = getAiSessionMeta(sessionId)
    const live = aiSessions.get(sessionId)
    const dormant = dormantSessions.get(sessionId)
    if (live) live.name = name
    if (dormant) dormant.name = name
    const claudeSessionId = meta?.claudeSessionId || payload.claudeSessionId
    const cwd = meta?.cwd || payload.cwd
    const configDir = meta?.configDir ?? payload.configDir
    if (!claudeSessionId || !cwd) return { success: true }
    await appendCustomTitleLine(botTranscriptPath(cwd, configDir, claudeSessionId), claudeSessionId, name)
    return { success: true }
  })

  // Send user message via stdin
  ipcMain.handle(IPC_CHANNELS.AI_SEND, (_event, payload: AiSendPayload) => {
    if (hasPiSession(payload.sessionId)) return sendPiTurn(payload.sessionId, payload.message)
    if (!aiSessions.has(payload.sessionId)) {
      const woken = wakeDormantSession(payload.sessionId)
      if (woken && !woken.ok) return { success: false, error: woken.error, installCmd: woken.installCmd }
    }
    const session = aiSessions.get(payload.sessionId)
    if (!session || !session.ready) return { success: false, error: 'AI not ready' }
    touchSession(session)
    // 待答期间直接写 user 消息会被 CLI 静默丢弃，所以把这段文本当作答案回给 CLI：
    // 每个问题都填这段文本，效果等同用户在问答卡里点「自定义」。
    if (session.awaitingUserInput) {
      const questions = asToolArray<{ question: string }>(session.pendingPermission?.toolInput?.questions)
      const answers: Record<string, string> = {}
      for (const q of questions) answers[q.question] = payload.message
      return respondAskUserQuestion(session, answers)
    }
    session.turnActive = true
    const ndjson = JSON.stringify({
      type: 'user',
      message: { role: 'user', content: payload.message },
    }) + '\n'
    session.process.stdin!.write(ndjson)
    return { success: true }
  })

  // 剪贴板图片 → userData/pasted-images（AiTab Ctrl+V 粘贴截图，转 @path 引用与拖拽同链路）。
  // 不落 %TEMP%：历史 JSONL 里记的是该路径，临时目录被清理后引用会失效
  ipcMain.handle(IPC_CHANNELS.AI_SAVE_PASTED_IMAGE, async (_event, data: { buffer: Uint8Array; ext: string }) => {
    try {
      const ext = /^[a-z0-9]{1,5}$/i.test(data.ext) ? data.ext.toLowerCase() : 'png'
      const dir = join(app.getPath('userData'), 'pasted-images')
      await mkdir(dir, { recursive: true })
      const file = join(dir, `paste-${Date.now()}.${ext}`)
      await writeFile(file, Buffer.from(data.buffer))
      return { path: file }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Respond to permission request
  ipcMain.handle(IPC_CHANNELS.AI_PERMISSION_RESPONSE, (_event, payload: AiPermissionResponsePayload) => {
    if (hasPiSession(payload.sessionId)) {
      return respondPiPermission(payload.sessionId, payload.requestId, payload.approved, payload.toolInput, payload.feedback)
    }
    const session = aiSessions.get(payload.sessionId)
    if (!session) return { success: false, error: 'Session not found' }

    const pending = session.pendingPermission
    const requestId = payload.requestId || pending?.requestId || ''
    const toolInput = payload.toolInput || pending?.toolInput || {}
    const toolUseId = pending?.toolUseId || ''

    // Correct NDJSON format for --permission-prompt-tool stdio:
    // {type:"control_response", response:{subtype:"success", request_id:"...", response:{behavior:..., ...}}}
    const decision = payload.approved
      ? { behavior: 'allow', updatedInput: toolInput, toolUseID: toolUseId }
      : { behavior: 'deny', message: payload.feedback || 'User denied permission', toolUseID: toolUseId }

    writePermissionDecision(session, requestId, decision)
    return { success: true }
  })

  // Switch permission mode at runtime (no subprocess restart).
  // Claude CLI 2.1.139 supports control_request subtype=set_permission_mode via raw stream-json
  // stdin. Without this, switching ModeSelector only updates React state — subprocess keeps the
  // old --permission-mode from spawn time, so "plan" UI display lies about actual mode.
  ipcMain.handle(IPC_CHANNELS.AI_SET_PERMISSION_MODE, (_event, payload: AiSetPermissionModePayload) => {
    const session = aiSessions.get(payload.sessionId)
    if (!session) {
      const dormant = dormantSessions.get(payload.sessionId)
      if (!dormant) return { success: false, error: 'Session not found' }
      dormant.permissionMode = payload.mode
      return { success: true }
    }
    if (!session.ready) return { success: false, error: 'AI not ready' }
    touchSession(session)

    const ndjson = JSON.stringify({
      type: 'control_request',
      request_id: `set-mode-${randomUUID()}`,
      request: {
        subtype: 'set_permission_mode',
        mode: payload.mode,
      },
    }) + '\n'
    session.process.stdin!.write(ndjson)
    session.permissionMode = payload.mode
    return { success: true }
  })

  // Switch model at runtime via control_request subtype=set_model.
  // CLI resolves aliases (opus/sonnet/haiku) via ANTHROPIC_DEFAULT_*_MODEL env vars.
  ipcMain.handle(IPC_CHANNELS.AI_SET_MODEL, (_event, payload: AiSetModelPayload) => {
    if (hasPiSession(payload.sessionId)) return setPiModel(payload.sessionId, payload.model)
    const session = aiSessions.get(payload.sessionId)
    const meta = session || dormantSessions.get(payload.sessionId)
    if (!meta) return { success: false, error: 'Session not found' }

    // Parse context window from model name (e.g. "deepseek-v4-pro[1m]" → 1M) and cache
    // immediately regardless of ready state, since the CLI doesn't echo [1m] in system/init.
    const parsed = parseContextWindowFromModel(payload.model)
    applyContextWindow(meta, parsed)
    meta.model = payload.model

    if (!session) return { success: true }
    if (!session.ready) return { success: false, error: 'AI not ready' }
    touchSession(session)

    const ndjson = JSON.stringify({
      type: 'control_request',
      request_id: `set-model-${randomUUID()}`,
      request: {
        subtype: 'set_model',
        model: payload.model,
      },
    }) + '\n'
    session.process.stdin!.write(ndjson)
    send(IPC_CHANNELS.AI_MODEL_CHANGED, { sessionId: payload.sessionId, model: payload.model })
    return { success: true }
  })

  ipcMain.handle(IPC_CHANNELS.AI_RESOLVE_MODELS, async (_event, sessionId?: string) => {
    const session = sessionId ? getAiSessionMeta(sessionId) : undefined
    let fileEnv: Record<string, unknown> = {}
    let fileModel = ''
    try {
      const parsed = JSON.parse(await readFile(join(resolveConfigDir(session?.configDir), 'settings.json'), 'utf-8'))
      if (parsed && typeof parsed.env === 'object' && parsed.env) fileEnv = parsed.env
      if (parsed && typeof parsed.model === 'string') fileModel = parsed.model.trim()
    } catch { /* settings.json missing or invalid — fall through to shell env */ }
    const out: Record<string, string> = {}
    for (const alias of ['opus', 'sonnet', 'haiku']) {
      const key = `ANTHROPIC_DEFAULT_${alias.toUpperCase()}_MODEL`
      const fromFile = typeof fileEnv[key] === 'string' ? (fileEnv[key] as string).trim() : ''
      const fromShell = (process.env[key] || '').trim()
      out[alias] = fromFile || fromShell || alias
    }
    const fileDefault = typeof fileEnv.ANTHROPIC_MODEL === 'string' ? (fileEnv.ANTHROPIC_MODEL as string).trim() : ''
    out.default = fileDefault || (process.env.ANTHROPIC_MODEL || '').trim() || fileModel || 'default'
    return out
  })

  ipcMain.handle(IPC_CHANNELS.AI_RESOLVE_SKILLS, async (_event, sessionId?: string, cwdArg?: string) => {
    if (sessionId && hasPiSession(sessionId)) {
      const commands = await resolvePiCommands(cwdArg || piSessionCwd(sessionId) || undefined)
      return commands ?? []
    }
    const session = sessionId ? getAiSessionMeta(sessionId) : undefined
    return scanCustomSlashCommands(session?.cwd || cwdArg || '', session?.configDir)
  })

  // /btw side question: non-interrupting forked single-turn answer (CLI >= 2.1.209).
  // Resolves on the matching control_response; progress frames and main-turn output
  // are ignored. Old CLIs that don't know the subtype answer error or stay silent —
  // both settle as a failure so the renderer can fall back to queueing.
  ipcMain.handle(IPC_CHANNELS.AI_SIDE_QUESTION, (_event, payload: AiSideQuestionPayload) => {
    if (!aiSessions.has(payload.sessionId)) wakeDormantSession(payload.sessionId)
    const session = aiSessions.get(payload.sessionId)
    if (!session || !session.ready) return { success: false, error: 'AI not ready' }
    // 进程已退出时 stdin 是死管道：写入只会触发 stdin 'error'（被吞掉），Promise 只能等
    // 超时。immediate fail 让渲染层马上回落。exitCode 而非 killed —— Windows 下是外部
    // taskkill 杀的，proc.killed 恒为 false。
    if (session.process.exitCode !== null) return { success: false, error: 'AI process has exited' }
    const requestId = `side-${randomUUID()}`
    return new Promise<SideQuestionResult>((resolve) => {
      const timer = setTimeout(() => {
        settleSideQuestion(requestId, { success: false, error: 'Side question timed out' })
      }, SIDE_QUESTION_TIMEOUT_MS)
      sidePending.set(requestId, { sessionId: payload.sessionId, resolve, timer })
      try {
        touchSession(session)
        session.process.stdin!.write(JSON.stringify({
          type: 'control_request',
          request_id: requestId,
          request: { subtype: 'side_question', question: payload.question },
        }) + '\n')
      } catch {
        settleSideQuestion(requestId, { success: false, error: 'Side question write failed' })
      }
    })
  })

  // Manually set max context window (tokens) for a session; persisted by claudeSessionId.
  ipcMain.handle(IPC_CHANNELS.AI_SET_CONTEXT_WINDOW, (_event, payload: AiSetContextWindowPayload) => {
    if (hasPiSession(payload.sessionId)) return setPiContextWindow(payload.sessionId, payload.contextWindow)
    const session = aiSessions.get(payload.sessionId)
    const meta = session || dormantSessions.get(payload.sessionId)
    if (!meta) return { success: false, error: 'Session not found' }
    const tokens = Math.max(1000, Math.round(payload.contextWindow))
    meta.contextWindow = tokens
    if (meta.claudeSessionId) persistContextWindowOverride(meta.claudeSessionId, tokens)
    const contextPercent = calcContextPercent(meta.lastUsage, tokens)
    if (session) touchSession(session)
    return { success: true, contextPercent }
  })

  // Current context occupancy facts for the ring's info row (used / max tokens).
  ipcMain.handle(IPC_CHANNELS.AI_GET_CONTEXT_INFO, (_event, sessionId: string) => {
    if (hasPiSession(sessionId)) return piContextInfo(sessionId)
    const session = getAiSessionMeta(sessionId)
    if (!session) return null
    const usage = session.lastUsage
    const usedTokens = usage ? usedContextTokens(usage) : null
    const speed = session.speedStats
    const avgTokensPerSec = speed && speed.ms > 0 ? Math.round(speed.tokens * 1000 / speed.ms) : null
    return { usedTokens, contextWindow: session.contextWindow ?? null, contextPercent: calcContextPercent(usage, session.contextWindow) ?? null, avgTokensPerSec }
  })

  // Cancel current operation — send interrupt via stdin (CLI handles it gracefully)
  ipcMain.handle(IPC_CHANNELS.AI_CANCEL, (_event, sessionId: string) => {
    if (hasPiSession(sessionId)) return cancelPiTurn(sessionId)
    const session = aiSessions.get(sessionId)
    if (!session || !session.ready) return false
    touchSession(session)
    session.cancelRequested = true
    session.process.stdin!.write(JSON.stringify({
      type: 'control_request',
      request_id: randomUUID(),
      request: { subtype: 'interrupt' },
    }) + '\n')
    return true
  })

  // Force stop — kill + --resume respawn so the conversation survives even when the CLI
  // is stuck in a long tool/sub-agent that ignores interrupt.
  ipcMain.handle(IPC_CHANNELS.AI_FORCE_STOP, (_event, sessionId: string) => {
    if (hasPiSession(sessionId)) return forceStopPi(sessionId)
    const session = aiSessions.get(sessionId)
    if (!session) return { success: false, error: 'Session not found' }
    const claudeSessionId = session.claudeSessionId
    if (!claudeSessionId) return { success: false, error: 'No claudeSessionId cached' }
    const cwd = session.cwd
    const permissionMode = session.permissionMode || 'bypassPermissions'
    session.cancelRequested = true
    killAiProcess(session.process)
    stopCuForSession(sessionId, session.computerUse)
    stopBmForSession(sessionId, session.browserUse)
    stopSidecarWatchersForSession(sessionId)
    aiSessions.delete(sessionId)

    const mcpConfigPath = startCuForSession(sessionId, session.computerUse)
    const browserMcpConfigPath = startBmForSession(sessionId, session.browserUse)
    const result = spawnClaude({ cwd, name: session.name, permissionMode, model: session.model, cliCommand: session.cliCommand, configDir: session.configDir, resumeSessionId: claudeSessionId, computerUse: session.computerUse, browserUse: session.browserUse, mcpConfigPath, browserMcpConfigPath, bot: session.bot })
    if ('error' in result) {
      stopCuForSession(sessionId, session.computerUse)
      stopBmForSession(sessionId, session.browserUse)
      send(IPC_CHANNELS.AI_ERROR, {
        sessionId,
        error: result.error,
        installCmd: result.installCmd,
      })
      return { success: false, error: result.error, installCmd: result.installCmd }
    }

    attachAiProcess(sessionId, result, cwd, session.model, session.configDir, session.cliCommand, session.computerUse, session.browserUse, claudeSessionId, session.bot)

    const newSession = aiSessions.get(sessionId)
    if (newSession) {
      newSession.name = session.name
      newSession.permissionMode = permissionMode
      newSession.contextWindow = session.contextWindow
      if (session.model) newSession.model = session.model
      newSession.enableWorktree = session.enableWorktree
      newSession.worktreePath = session.worktreePath
      newSession.preWorktreeSnapshot = session.preWorktreeSnapshot
    }
    return { success: true }
  })

  // Destroy session entirely
  ipcMain.handle(IPC_CHANNELS.AI_DESTROY, async (_event, sessionId: string) => {
    if (hasPiSession(sessionId)) return destroyPiSession(sessionId)
    const session = aiSessions.get(sessionId)
    if (!session) {
      const dormant = dormantSessions.get(sessionId)
      if (!dormant) return false
      dormantSessions.delete(sessionId)
      stopCuForSession(sessionId, dormant.computerUse)
      stopBmForSession(sessionId, dormant.browserUse)
      stopSidecarWatchersForSession(sessionId)
      if (dormant.bot) {
        botConfigProvider?.remove(sessionId)
        rm(dormant.bot.soulPath, { force: true }).catch(() => {})
      }
      for (const [cliId, rendererId] of cliSessionToRenderer) {
        if (rendererId === sessionId) { cliSessionToRenderer.delete(cliId); break }
      }
      if (dormant.worktreePath) await removeWorktree(dormant.worktreePath)
      return true
    }
    // Deregister first so a concurrent create with the same id (mujica respawn)
    // can't be clobbered by the async worktree cleanup below.
    stopCuForSession(sessionId, session.computerUse)
    stopBmForSession(sessionId, session.browserUse)
    stopSidecarWatchersForSession(sessionId)
    aiSessions.delete(sessionId)
    if (session.bot) {
      botConfigProvider?.remove(sessionId)
      rm(session.bot.soulPath, { force: true }).catch(() => {})
    }
    for (const [cliId, rendererId] of cliSessionToRenderer) {
      if (rendererId === sessionId) { cliSessionToRenderer.delete(cliId); break }
    }
    // execSync taskkill so the process tree is gone before the worktree remove runs
    // (async spawn leaves files locked on Windows → remove fails → worktree leaks).
    if (process.platform === 'win32') {
      try {
        execSync(`taskkill /pid ${session.process.pid} /f /t`, { timeout: 5000, stdio: 'pipe' })
      } catch { /* already dead */ }
    } else {
      try { session.process.kill('SIGTERM') } catch { /* already dead */ }
    }
    let wt: string | null = session.worktreePath ?? null
    if (!wt && session.enableWorktree && session.preWorktreeSnapshot) {
      // trackWorktreeLater may not have fired if the agent was deleted quickly —
      // give the CLI a short window to create the worktree before the fallback
      for (let i = 0; i < 5 && !wt; i++) {
        await new Promise(r => setTimeout(r, 200))
        wt = session.worktreePath ?? detectNewWorktree(session.cwd, session.preWorktreeSnapshot, configDirMarker(session.configDir))?.path ?? null
      }
      if (!wt) wt = detectUnmanagedWorktree(session.cwd, session.preWorktreeSnapshot)
    }
    if (wt) await removeWorktree(wt)
    return true
  })
}

export function cleanupAiSessions(): void {
  if (idleReapTimer) { clearInterval(idleReapTimer); idleReapTimer = null }
  dormantSessions.clear()
  cleanupPiSessions()
  for (const [sid, session] of aiSessions) {
    if (session.computerUse) { try { require('./computer-use').stopForSession(sid) } catch {} }
    if (session.browserUse) { try { require('./browser-use').stopForSession(sid) } catch {} }
    if (process.platform === 'win32') {
      try {
        spawn('taskkill', ['/pid', String(session.process.pid), '/f', '/t'])
      } catch { /* ignore */ }
    } else {
      session.process.kill('SIGTERM')
    }
  }
  aiSessions.clear()
  cliSessionToRenderer.clear()
}
