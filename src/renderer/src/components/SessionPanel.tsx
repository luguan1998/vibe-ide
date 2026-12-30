import React, { useState, useRef, useEffect, useMemo, useImperativeHandle, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { type SessionTab, type DefaultSessionIcon, ICON_NONE, DEFAULT_SESSION_EMOJIS, sessionGroupKey, getDefaultSessionIcon, persistDefaultSessionIcon, emojiForDefaultIcon, isSshSession } from '../sessionRestore'
import { PIXEL_MASCOTS, PIXEL_MASCOT_FIXED_COLORS, PIXEL_MASCOT_THEME_COLORS, mascotColorValue, pixelMascot } from '../pixelMascots'
import { PixelMascot } from './PixelMascot'
import { Zap, Plus, Copy, X, Check, ChevronRight, ChevronDown, Archive, MessageSquarePlus, Loader2, Square, RotateCcw, Bot, Keyboard, Filter, Star, Clock, FolderPlus, FolderOpen, ScrollText, HelpCircle, ArrowDownToLine, GitBranch, Info, Languages, Ellipsis, Heart } from 'lucide-react'
import { useI18n } from '../i18n'
import { cwdStore, useRecentDirs, useFavCwds, useGroupOrder, useEmptyGroups, orderGroups } from '../cwdStore'
import { useAdaptiveMenuPos } from '@renderer/utils/useAdaptiveMenuPos'
import { getMainShellType, setMainShellType, getAuxShellType, setAuxShellType } from '@renderer/utils/shellPrefs'
import { getLastNewMode, setLastNewMode } from '@renderer/utils/sessionModePrefs'
import type { SessionMode } from './DirectoryPicker'
import SettingsPanel from './SettingsPanel'
import { ModalOverlay } from './ModalOverlay'
import AppearancePanel from './AppearancePanel'
import CustomCommands, { CustomCommandsHandle, loadCustomCommands, CustomCommand } from './CustomCommands'
import { loadFilterRules, saveFilterRules, DEFAULT_FILTER_RULES } from '../utils/fileFilter'
import type { ProgramStatus } from '../programStatus'
import { ClaudeLogoIcon } from './ClaudeLogoIcon'
import { PiLogoIcon } from './PiLogoIcon'
import { SessionGlyph, SshIcon, renderKindIcon } from '../sessionIcon'
import { useSchedTasks, setSchedTask, deleteSchedTask, markSchedFired, pruneSchedTasks } from '../schedStore'
import iconPattern from '@renderer/assets/icon-pattern.png?inline'
import iconBgMask from '@renderer/assets/icon-bg-mask.png?inline'
import { ToolIcon } from './AiTab/tools'
import { deriveUserTurns } from './AiTab/messages'
import { useAiSession } from '../aiStore'
import { useBots, normalizeCwdKey } from '../botsStore'
import type { Bot as BotData } from '../bots/types'
import { EditIcon } from './EditIcon'

// ── Claude 配置组（model/provider 多组切换）──
interface ClaudeConfigGroup {
  id: string
  name: string
  env: Record<string, string>
}
interface ClaudeConfigStore {
  groups: ClaudeConfigGroup[]
  activeId: string | null
}

// ── Pi 模型配置组（一组 provider + 模型清单，应用时写入 ~/.pi/agent/models.json）──
interface PiModelEntry {
  id: string
  contextWindow: string
  maxTokens: string
}
interface PiModelConfigGroup {
  id: string
  providerId: string
  baseUrl: string
  api: string
  apiKey: string
  models: PiModelEntry[]
  defaultModel: string
  thinkingLevel: string
}
interface PiModelConfigStore {
  groups: PiModelConfigGroup[]
  activeId: string | null
}

// pi 支持的 API 实现（models.json 里 provider.api 的取值）——只列常用的三类；
// 其余实现（azure / google / bedrock / mistral）要接时手改 models.json
const PI_API_TYPES = [
  'openai-completions',
  'anthropic-messages',
  'openai-responses',
]

const PI_THINKING_LEVELS = ['', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

// ── 会话类型（term/gui/pi）图标与名称：新建会话菜单 + 会话配置弹窗 tab 共用 ──
const MODE_LABELS: Record<SessionMode, string> = { term: 'Terminal', gui: 'Claude', pi: 'Pi' }

const SESSION_ROW_OPTS = {
  showCwd: false,
  outerClass: 'pl-4 pr-3 py-1 cursor-grab active:cursor-grabbing transition-colors min-h-[44px] h-auto',
  nameClass: 'line-clamp-2 break-all',
  minHeightClass: 'min-h-[44px]',
}

export const GROUP_SESSION_LIMIT = 5
export const GROUP_TIDY_LIMIT = GROUP_SESSION_LIMIT + 1

const renderModeIcon = (mode: SessionMode, cls = 'text-ide-text-muted') =>
  mode === 'term' ? (
    <ToolIcon category="command" className={cls} />
  ) : mode === 'gui' ? (
    <ClaudeLogoIcon size={14} className={`shrink-0 ${cls}`} fill="currentColor" />
  ) : (
    <PiLogoIcon size={14} className={`shrink-0 ${cls}`} />
  )

// ── 会话配置弹窗 tab ──
type CliConfigTab = 'term' | 'gui' | 'pi'
const CLI_CONFIG_TABS: CliConfigTab[] = ['term', 'gui', 'pi']

function CliConfigToggle({ labelKey, descKey, checked, onChange }: {
  labelKey: string; descKey: string; checked: boolean; onChange: (v: boolean) => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex flex-col gap-0.5 flex-1 min-w-0">
        <span className="text-xs text-ide-text">{t(labelKey)}</span>
        <p className="text-[11px] text-ide-text-muted">{t(descKey)}</p>
      </div>
      <label className="shrink-0 cursor-pointer relative inline-flex items-center mt-0.5">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-ide-accent sr-only peer" />
        <span className="w-7 h-4 rounded-full bg-ide-hover border border-ide-border peer-checked:bg-ide-accent peer-checked:border-ide-accent transition-colors" />
        <span className="absolute left-0.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white transition-transform peer-checked:translate-x-3" />
      </label>
    </div>
  )
}

// 新建配置组时 env 默认预填的 key（值留空由用户填）
const DEFAULT_CLAUDE_ENV_KEYS = [
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL',
  'CLAUDE_CODE_AUTO_COMPACT_WINDOW',
  'CLAUDE_CODE_EFFORT_LEVEL',
]

// env 值输入框的示例提示：按 key 覆盖，未列出的走默认 URL 示例
const CLAUDE_ENV_VALUE_PLACEHOLDERS: Record<string, string> = {
  ANTHROPIC_AUTH_TOKEN: 'sk-xxx',
  ANTHROPIC_MODEL: 'deepseek-flash[1m]',
  ANTHROPIC_DEFAULT_OPUS_MODEL: 'deepseek-pro[1m]',
  ANTHROPIC_DEFAULT_SONNET_MODEL: 'deepseek-pro[1m]',
  ANTHROPIC_DEFAULT_HAIKU_MODEL: 'deepseek-flash[1m]',
  CLAUDE_CODE_SUBAGENT_MODEL: 'deepseek-flash[1m]',
  CLAUDE_CODE_AUTO_COMPACT_WINDOW: 'e.g. 140000 (auto-compact context threshold)',
  CLAUDE_CODE_EFFORT_LEVEL: 'low | medium | high | max',
}

let claudeDirCache: string | null = null
async function claudeDir(): Promise<string> {
  if (claudeDirCache) return claudeDirCache
  claudeDirCache = (await window.api.claudeConfig.dir()).replace(/\\/g, '/')
  return claudeDirCache
}
function groupSummary(g: ClaudeConfigGroup): string {
  let host = g.env.ANTHROPIC_BASE_URL || ''
  try { if (host) host = new URL(host).host } catch {}
  const model = g.env.ANTHROPIC_MODEL || ''
  return [host, model].filter(Boolean).join(' · ')
}
// file.read 返回 { content } | { error }，file.write 返回 { success } | { error }——包一层取纯文本/校验写入
async function readTextFile(path: string): Promise<string | null> {
  const r: any = await window.api.file.read(path)
  if (r && typeof r.content === 'string') return r.content
  return null
}
async function writeTextFile(path: string, content: string): Promise<void> {
  const r: any = await window.api.file.write(path, content)
  if (!r || r.success !== true) throw new Error((r && r.error) || '写入失败')
}
async function loadClaudeGroups(): Promise<ClaudeConfigStore> {
  try {
    const dir = await claudeDir()
    const raw = await readTextFile(`${dir}/.vibe-ide-model-groups.json`)
    if (raw) {
      const obj = JSON.parse(raw)
      if (obj && Array.isArray(obj.groups)) {
        return {
          groups: obj.groups.filter((g: any) => g && typeof g.id === 'string'),
          activeId: typeof obj.activeId === 'string' ? obj.activeId : null,
        }
      }
    }
  } catch {}
  return { groups: [], activeId: null }
}
async function saveClaudeGroups(store: ClaudeConfigStore): Promise<void> {
  try {
    const dir = await claudeDir()
    await writeTextFile(`${dir}/.vibe-ide-model-groups.json`, JSON.stringify(store, null, 2))
  } catch {}
}
async function readCurrentSettings(): Promise<Record<string, string>> {
  try {
    const dir = await claudeDir()
    const raw = await readTextFile(`${dir}/settings.json`)
    if (raw) {
      const obj = JSON.parse(raw)
      return obj.env && typeof obj.env === 'object' ? obj.env : {}
    }
  } catch {}
  return {}
}
async function applyClaudeGroup(group: ClaudeConfigGroup): Promise<void> {
  const dir = await claudeDir()
  const path = `${dir}/settings.json`
  const r: any = await window.api.file.read(path)
  let obj: any = {}
  if (r && typeof r.content === 'string') {
    if (r.content.trim()) {
      try {
        obj = JSON.parse(r.content)
      } catch {
        throw new Error('settings.json 解析失败，未写入以保护现有配置')
      }
    }
  } else if (r && r.code !== 'ENOENT') {
    // 目录整体不存在时也是 ENOENT —— 交给 write 递归建目录，不算失败
    throw new Error('settings.json 读取失败，未写入以保护现有配置')
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) obj = {}
  // 合并而非整组替换：只覆盖组里有的 key（跳过空值以免误清），其它 env 字段（DISABLE_AUTOUPDATER 等）原样保留
  const env: Record<string, string> = { ...(obj.env && typeof obj.env === 'object' ? obj.env : {}) }
  for (const [k, v] of Object.entries(group.env)) if (v !== '') env[k] = v
  obj.env = env
  await writeTextFile(`${dir}/settings.json`, JSON.stringify(obj, null, 2) + '\n')
}

function piGroupSummary(g: PiModelConfigGroup, modelsLabel: string): string {
  let host = g.baseUrl || ''
  try { if (host) host = new URL(host).host } catch {}
  return [host, `${g.models.length} ${modelsLabel}`].filter(Boolean).join(' · ')
}
// 组列表是 vibe-ide 自己的偏好，不进 pi 的目录（pi 路径固定，无切换场景）
const PI_GROUPS_KEY = 'vibe-ide-pi-model-groups'
function loadPiGroups(): PiModelConfigStore {
  try {
    const raw = localStorage.getItem(PI_GROUPS_KEY)
    if (raw) {
      const obj = JSON.parse(raw)
      if (obj && Array.isArray(obj.groups)) {
        return {
          groups: obj.groups
            .filter((g: any) => g && typeof g.id === 'string')
            .map((g: any) => ({
              ...g,
              models: (Array.isArray(g.models) ? g.models : [])
                .filter((m: any) => m && typeof m.id === 'string')
                .map((m: any) => ({
                  id: m.id,
                  contextWindow: typeof m.contextWindow === 'string' ? m.contextWindow : '',
                  maxTokens: typeof m.maxTokens === 'string' ? m.maxTokens : '',
                })),
            })),
          activeId: typeof obj.activeId === 'string' ? obj.activeId : null,
        }
      }
    }
  } catch {}
  return { groups: [], activeId: null }
}
function savePiGroups(store: PiModelConfigStore): void {
  try { localStorage.setItem(PI_GROUPS_KEY, JSON.stringify(store)) } catch {}
}
async function applyPiGroup(group: PiModelConfigGroup): Promise<void> {
  const result = await window.api.piConfig.applyModelConfig({
    providerId: group.providerId,
    baseUrl: group.baseUrl,
    api: group.api,
    apiKey: group.apiKey,
    models: group.models.map((m) => ({ id: m.id, contextWindow: m.contextWindow, maxTokens: m.maxTokens })),
    defaultModel: group.defaultModel,
    thinkingLevel: group.thinkingLevel,
  })
  if (!result?.success) throw new Error(result?.error || '写入失败')
}

// CWD 图标：按目录分配（标题行）
function midTruncatePath(path: string, maxLen: number = 28): string {
  if (path.length <= maxLen) return path
  const sep = path.includes('\\') ? '\\' : '/'
  const parts = path.split(sep).filter(Boolean)
  if (parts.length <= 2) return path
  const root = /^[A-Z]:\\/i.test(path) ? path.slice(0, 3) : (path.startsWith('/') ? '/' : '')
  const rest = path.slice(root.length).split(sep).filter(Boolean)
  if (rest.length <= 2) return path
  const last = rest.slice(-2).join(sep)
  return root + '...' + sep + last
}

function dirNameOf(path: string): string {
  if (!path) return path
  const sep = path.includes('\\') ? '\\' : '/'
  const parts = path.split(sep).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

function loadCwdMascots(): Record<string, string> {
  try {
    const raw = localStorage.getItem('vibe-ide-cwd-mascots')
    if (raw) {
      const obj = JSON.parse(raw)
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const next: Record<string, string> = {}
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'string') next[k] = v
        }
        return next
      }
    }
  } catch {}
  return {}
}

function saveCwdMascots(mascots: Record<string, string>): void {
  try { localStorage.setItem('vibe-ide-cwd-mascots', JSON.stringify(mascots)) } catch {}
  window.dispatchEvent(new Event('vibe-cwd-mascot-changed'))
}

function loadCwdMascotColors(): Record<string, string> {
  try {
    const raw = localStorage.getItem('vibe-ide-cwd-mascot-colors')
    if (raw) {
      const obj = JSON.parse(raw)
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const next: Record<string, string> = {}
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'string' && v) next[k] = v
        }
        return next
      }
    }
  } catch {}
  return {}
}

function saveCwdMascotColors(colors: Record<string, string>): void {
  try { localStorage.setItem('vibe-ide-cwd-mascot-colors', JSON.stringify(colors)) } catch {}
  window.dispatchEvent(new Event('vibe-cwd-mascot-changed'))
}

function loadCwdAliases(): Record<string, string> {
  try {
    const raw = localStorage.getItem('vibe-ide-cwd-aliases')
    if (raw) {
      const obj = JSON.parse(raw)
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const next: Record<string, string> = {}
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'string' && v) next[k] = v
        }
        return next
      }
    }
  } catch {}
  return {}
}

function saveCwdAliases(aliases: Record<string, string>): void {
  try { localStorage.setItem('vibe-ide-cwd-aliases', JSON.stringify(aliases)) } catch {}
}

function loadCollapsedGroups(): Set<string> {
  try {
    const raw = localStorage.getItem('vibe-ide-collapsed-cwd-groups')
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) return new Set(arr.filter((d): d is string => typeof d === 'string'))
    }
  } catch {}
  return new Set()
}

function saveCollapsedGroups(groups: Set<string>): void {
  try { localStorage.setItem('vibe-ide-collapsed-cwd-groups', JSON.stringify([...groups])) } catch {}
}

function loadSessionEmojis(): string[] {
  try {
    const raw = localStorage.getItem('vibe-ide-session-emojis')
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) {
        const valid = arr.filter((v: unknown) => typeof v === 'string')
        if (valid.length > 0) return valid
      }
    }
  } catch {}
  return [...DEFAULT_SESSION_EMOJIS]
}

function saveSessionEmojis(emojis: string[]): void {
  try { localStorage.setItem('vibe-ide-session-emojis', JSON.stringify(emojis)) } catch {}
}

// 🌀 fallback — IPC 取不到时兜底
const FALLBACK_SHELLS = [
  { value: 'pwsh', label: 'PowerShell 7' },
  { value: 'powershell', label: 'PowerShell 5' },
]

// 行首图标状态机见 sessionIcon.tsx

interface SessionPanelProps {
  sessions: SessionTab[]
  activeSessionId: string | null
  compact?: boolean
  onCreateSession: (shell?: string) => void
  onCreateSshSession?: () => void
  onCreateSessionAt?: (cwd: string, shell?: string) => void
  onCloneSession: (parentId: string | null, cwd: string, shell?: string, name?: string) => void
  onSplitSession?: (sessionId: string) => void
  onCloneWithInit?: (sessionId: string, cwd: string, shell: string | undefined, command: string) => void
  onNewTermCommand?: (cwd: string, command: string) => void
  onSwitchSession: (id: string) => void
  onCloseSession: (id: string) => void
  onRenameSession?: (id: string, newName: string) => Promise<void>
  onSetSessionEmoji?: (id: string, emoji?: string) => void
  onReorderGroup?: (fromGroupIndex: number, toGroupIndex: number) => void
  onReorderSessionInGroup?: (sessionId: string, targetSessionId: string, before: boolean) => void
  onTidyAllSessions?: () => Promise<string[]> | void
  onTidyOthers?: (emptyCwds: string[]) => void
  commandHistory?: Record<string, string[]>
  onRevealUserTurn?: (sessionId: string, turnIdx: number) => void
  agentStatus?: Record<string, 'running' | 'idle' | 'warn'>
  idleSinceMap?: Record<string, number>
  programStatus?: Record<string, ProgramStatus>
  sessionWorktreeNav?: Record<string, { originalPath: string; worktreePath: string; originalBranch: string }>
  botsSection?: React.ReactNode
  onResetCache?: (sessionId: string) => void
  wordWrap?: boolean
  onToggleWordWrap?: (value: boolean) => void
  cgEnabled?: boolean
  onToggleCgEnabled?: (value: boolean) => void
  idleSound?: boolean
  onToggleIdleSound?: (value: boolean) => void
  lspLangs?: string[]
  onToggleLspLang?: (serverId: string, value: boolean) => void
  lspMultiDef?: string
  onSetLspMultiDef?: (value: string) => void
  lspIdleKill?: boolean
  onToggleLspIdleKill?: (value: boolean) => void
  inlineDiff?: boolean
  onToggleInlineDiff?: (value: boolean) => void
  diffSplitRatio?: number
  onSetDiffSplitRatio?: (value: number) => void
  capsuleTabs?: boolean
  onToggleCapsuleTabs?: (value: boolean) => void
  forceDomRenderer?: boolean
  onToggleForceDomRenderer?: (value: boolean) => void
  focusSettingsTrigger?: number
  onExecuteCommand?: (command: string) => void
  onInitCommand?: (command: string) => void
  onPipeCommand?: (command: string) => void
  onPipeToSession?: (sessionId: string, command: string) => void
  pipeRunning?: Record<string, boolean>
  pipeProgress?: Record<string, { current: number; total: number }>
  onCancelPipe?: (sessionId: string) => void
  onNewSessionHere?: (cwd: string, mode: SessionMode, sshConnectionId?: string) => void
  onCloseGroupSessions?: (cwd: string) => void
  onOpenCoordinator?: (botId: string) => void
  onStartCoordinator?: (cwd: string) => void
  onStopCoordinator?: (bot: BotData) => void
  showAppInfo?: boolean
  onToggleShowAppInfo?: (v: boolean) => void
  terminalFontSize?: number
  editorFontSize?: number
  onAdjustTerminalFontSize?: (delta: number) => void
  onAdjustEditorFontSize?: (delta: number) => void
  fontFamily?: string
  onSetFontFamily?: (font: string) => void
  uiFontFamily?: string
  onSetUiFontFamily?: (font: string) => void
  termFontFamily?: string
  onSetTermFontFamily?: (font: string) => void
  onResetUiStyle?: () => void
  onOpenRecentFile?: (fullPath: string, lineNumber?: number) => void
}

export interface SessionPanelHandle {
  openAppearance: () => void
  openCliConfig: () => void
  openFileFilterRules: () => void
}

// hover 预览 timer 清理：清掉并置 null，统一入口避免各处重复 clearTimeout 判断
function clearTimer(ref: { current: ReturnType<typeof setTimeout> | null }) {
  if (ref.current) { clearTimeout(ref.current); ref.current = null }
}

// ── 定时任务：5 段 cron（分 时 日 月 周）最小解析（SchedTask 类型见 schedStore.ts）

function cronFieldMatch(field: string, value: number, min: number, max: number): boolean {
  for (const raw of field.split(',')) {
    const part = raw.trim()
    if (!part) continue
    let step = 1
    let range = part
    const slashIdx = part.indexOf('/')
    if (slashIdx >= 0) {
      step = parseInt(part.slice(slashIdx + 1), 10)
      if (!(step >= 1)) continue
      range = part.slice(0, slashIdx)
    }
    let start: number, end: number
    if (range === '*') { start = min; end = max }
    else if (range.includes('-')) {
      const [a, b] = range.split('-').map(s => parseInt(s.trim(), 10))
      if (!(a >= min && b <= max)) continue
      start = a; end = b
    } else {
      const v = parseInt(range, 10)
      if (!(v >= min && v <= max)) continue
      start = v; end = v
    }
    if (value >= start && value <= end && (value - start) % step === 0) return true
  }
  return false
}

function cronMatches(cron: string, d: Date): boolean {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) return false
  return (
    cronFieldMatch(parts[0], d.getMinutes(), 0, 59) &&
    cronFieldMatch(parts[1], d.getHours(), 0, 23) &&
    cronFieldMatch(parts[2], d.getDate(), 1, 31) &&
    cronFieldMatch(parts[3], d.getMonth() + 1, 1, 12) &&
    cronFieldMatch(parts[4], d.getDay(), 0, 6)
  )
}

function cronFieldValid(field: string, min: number, max: number): boolean {
  for (let v = min; v <= max; v++) {
    if (cronFieldMatch(field, v, min, max)) return true
  }
  return false
}

function cronValid(cron: string): boolean {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) return false
  return cronFieldValid(parts[0], 0, 59) && cronFieldValid(parts[1], 0, 23) &&
    cronFieldValid(parts[2], 1, 31) && cronFieldValid(parts[3], 1, 12) && cronFieldValid(parts[4], 0, 6)
}

// 常用 cron 示例（分 时 日 月 周）
const SCHED_EXAMPLES = [
  { cron: '*/5 * * * *', desc: 'Every 5 minutes' },
  { cron: '0 * * * *', desc: 'Every hour' },
  { cron: '0 9 * * *', desc: 'Every day at 09:00' },
  { cron: '30 8 * * 1-5', desc: 'Weekdays at 08:30' },
  { cron: '0 0 * * *', desc: 'Every day at 00:00' },
]

function SessionCmdCopyButton({ cmd }: { cmd: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  return (
    <button
      className={
        copied
          ? 'shrink-0 transition-opacity p-0.5 opacity-100 text-ide-success'
          : 'opacity-0 group-hover:opacity-100 text-ide-text-muted hover:text-ide-text shrink-0 transition-opacity p-0.5'
      }
      onClick={(e) => {
        e.stopPropagation()
        navigator.clipboard.writeText(cmd).then(() => {
          setCopied(true)
          if (timerRef.current) clearTimeout(timerRef.current)
          timerRef.current = setTimeout(() => setCopied(false), 1500)
        })
      }}
      title={t('Copy')}
    >
      {copied ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      )}
    </button>
  )
}

// hover 弹窗行：序号 + 文本 + 存为命令 + 复制；onClick 存在即表示该行可跳转
function HoverPopoverRow({ no, text, commandsRef, onClick }: {
  no: number
  text: string
  commandsRef: React.RefObject<CustomCommandsHandle | null>
  onClick?: () => void
}) {
  const { t } = useI18n()
  return (
    <div
      className={`px-3 py-0.5 text-xs font-mono text-ide-text hover:bg-ide-hover flex items-center gap-2 group relative${onClick ? ' cursor-pointer' : ''}`}
      onClick={onClick}
    >
      <button
        onClick={(e) => { e.stopPropagation(); commandsRef.current?.openCreateModal({ command: text }) }}
        className="absolute left-0.5 opacity-0 group-hover:opacity-100 text-ide-text-muted hover:text-ide-accent shrink-0 transition-opacity p-0.5"
        title={t('Save to command')}
      >
        <EditIcon size={12} />
      </button>
      <span className="text-ide-text-muted shrink-0 select-none w-4 text-right">{no}</span>
      <span className="truncate flex-1" title={text}>{text.length > 60 ? text.slice(0, 60) + '...' : text}</span>
      <SessionCmdCopyButton cmd={text} />
    </div>
  )
}

// AI 会话的 hover 列表：真实用户轮（与消息区 [data-user-turn] 同域），点一轮跳到该轮
function HoverTurnRows({ sessionId, commandsRef, onPick }: {
  sessionId: string
  commandsRef: React.RefObject<CustomCommandsHandle | null>
  onPick: (turnIdx: number) => void
}) {
  const { t } = useI18n()
  const st = useAiSession(sessionId)
  const turns = useMemo(() => deriveUserTurns(st.messages), [st.messages])
  if (turns.length === 0) {
    return <div className="px-3 py-4 text-xs text-ide-text-muted text-center">{t('No commands yet')}</div>
  }
  return (
    <>
      {turns.map(turn => (
        <HoverPopoverRow
          key={`hp-${turn.turnIdx}`}
          no={turn.turnIdx + 1}
          text={turn.content}
          commandsRef={commandsRef}
          onClick={() => onPick(turn.turnIdx)}
        />
      ))}
    </>
  )
}

function useHoverPreviewPos(open: boolean, left: number, anchorTop: number, anchorBottom: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<React.CSSProperties>({ left, top: anchorTop })
  useLayoutEffect(() => {
    if (!open || !ref.current) return
    const el = ref.current
    const h = el.offsetHeight
    const w = el.offsetWidth
    const vw = window.innerWidth
    const vh = window.innerHeight
    let l = left
    let top = anchorTop
    if (l + w > vw - 4) l = Math.max(4, vw - w - 4)
    if (top + h > vh - 4) top = Math.max(4, Math.min(anchorBottom - h, vh - h - 4))
    setStyle({ left: l, top })
  }, [open, left, anchorTop, anchorBottom])
  return { ref, style }
}

// 会话闲置时长短英文：<60s 显示 now，否则 Nm / Nh / Nd
function formatIdleDuration(durMs: number): string {
  if (durMs < 60_000) return 'now'
  const m = Math.floor(durMs / 60_000)
  if (m < 60) return `${m}m`
  const h = Math.floor(durMs / 3_600_000)
  if (h < 24) return `${h}h`
  const d = Math.floor(durMs / 86_400_000)
  return `${d}d`
}
// 自调度的小组件：算到下一次格式变化的时刻再 tick，稳态每分钟(或更久)一次，无空转
function SessionIdleAge({ idleSince, running, className }: { idleSince?: number; running: boolean; className?: string }) {
  const [str, setStr] = useState<string>(() => running ? 'now' : formatIdleDuration(Date.now() - (idleSince ?? Date.now())))
  useEffect(() => {
    if (running) { setStr('now'); return }
    const start = idleSince ?? Date.now()
    let timer: ReturnType<typeof setTimeout> | null = null
    let alive = true
    const tick = () => {
      if (!alive) return
      const elapsed = Date.now() - start
      setStr(formatIdleDuration(elapsed))
      // 下一次格式变化的时刻：按当前单位算到下一个整单位边界
      const steps: [number, number][] = [[60_000, 60_000], [3_600_000, 60_000], [86_400_000, 3_600_000], [Infinity, 86_400_000]]
      let unit = 60_000
      for (const [bound, u] of steps) { if (elapsed < bound) { unit = u; break } }
      const nextAt = start + (Math.floor(elapsed / unit) + 1) * unit
      timer = setTimeout(tick, Math.max(1000, nextAt - Date.now()))
    }
    tick()
    return () => { alive = false; if (timer) clearTimeout(timer) }
  }, [running, idleSince])
  return <span className={className}>{str}</span>
}

const SessionPanel = React.memo(React.forwardRef<SessionPanelHandle, SessionPanelProps>(function SessionPanel({
  sessions,
  activeSessionId,
  compact,
  onCreateSession,
  onCreateSshSession,
  onCreateSessionAt,
  onCloneSession,
  onSplitSession,
  onCloneWithInit,
  onNewTermCommand,
  onSwitchSession,
  onCloseSession,
  onRenameSession,
  onSetSessionEmoji,
  onReorderGroup,
  onReorderSessionInGroup,
  onTidyAllSessions,
  onTidyOthers,
  commandHistory = {},
  onRevealUserTurn,
  agentStatus = {},
  idleSinceMap = {},
  programStatus = {},
  sessionWorktreeNav = {},
  botsSection,
  onResetCache,
  wordWrap = false,
  onToggleWordWrap,
  cgEnabled = true,
  onToggleCgEnabled,
  idleSound = false,
  onToggleIdleSound,
  lspLangs,
  onToggleLspLang,
  lspMultiDef,
  onSetLspMultiDef,
  lspIdleKill,
  onToggleLspIdleKill,
  forceDomRenderer = false,
  onToggleForceDomRenderer,
  inlineDiff = false,
  onToggleInlineDiff,
  diffSplitRatio = 0.3,
  onSetDiffSplitRatio,
  capsuleTabs = true,
  onToggleCapsuleTabs,
  focusSettingsTrigger = 0,
  onExecuteCommand,
  onInitCommand,
  onPipeCommand,
  onPipeToSession,
  pipeRunning = {},
  pipeProgress = {},
  onCancelPipe,
  onNewSessionHere,
  onCloseGroupSessions,
  onOpenCoordinator,
  onStartCoordinator,
  onStopCoordinator,
  showAppInfo = true,
  onToggleShowAppInfo,
  terminalFontSize = 14,
  editorFontSize = 14,
  onAdjustTerminalFontSize,
  onAdjustEditorFontSize,
  fontFamily = 'Consolas',
  onSetFontFamily,
  uiFontFamily = 'Consolas',
  onSetUiFontFamily,
  termFontFamily = 'Cascadia Code',
  onSetTermFontFamily,
  onResetUiStyle,
  onOpenRecentFile,
}: SessionPanelProps, ref: React.ForwardedRef<SessionPanelHandle>) {
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [showFileFilterRules, setShowFileFilterRules] = useState(false)
  const [fileFilterRules, setFileFilterRules] = useState<string[]>(() => loadFilterRules())
  const [fileFilterRulesDraft, setFileFilterRulesDraft] = useState('')
  const [showCliConfigModal, setShowCliConfigModal] = useState(false)
  const [cliConfigTab, setCliConfigTab] = useState<CliConfigTab>('term')
  const [cliCommand, setCliCommand] = useState(() => {
    try { return localStorage.getItem('vibe-ide-ai-cli-command') || '' } catch { return '' }
  })
  const [cliCommandDraft, setCliCommandDraft] = useState('')
  const [cliConfigDir, setCliConfigDir] = useState(() => {
    try { return localStorage.getItem('vibe-ide-ai-config-dir') || '' } catch { return '' }
  })
  const [cliConfigDirDraft, setCliConfigDirDraft] = useState('')
  const [resolvedConfigDir, setResolvedConfigDir] = useState('')
  const openConfigDir = async () => {
    const dir = await window.api.claudeConfig.dir(cliConfigDirDraft || undefined)
    onNewSessionHere?.(dir, 'term')
  }
  useEffect(() => {
    let cancelled = false
    window.api.claudeConfig.dir(cliConfigDirDraft || undefined).then((d) => {
      if (!cancelled) setResolvedConfigDir(d)
    })
    return () => { cancelled = true }
  }, [cliConfigDirDraft])
  // pi 目录固定，但 renderer 无 homedir：路径由主进程 join 好返回，原样透传（不重排分隔符）
  const [piModelsPath, setPiModelsPath] = useState('')
  useEffect(() => {
    let cancelled = false
    window.api.piConfig.modelsPath().then((p) => {
      if (!cancelled) setPiModelsPath(p)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])
  const [defaultAgent, setDefaultAgent] = useState(() => {
    try { return localStorage.getItem('vibe-ide-default-agent') || '' } catch { return '' }
  })
  const [defaultAgentDraft, setDefaultAgentDraft] = useState('')
  const [claudeGroups, setClaudeGroups] = useState<ClaudeConfigGroup[]>([])
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null)
  const [showClaudeGroupEditModal, setShowClaudeGroupEditModal] = useState(false)
  const [editingGroup, setEditingGroup] = useState<ClaudeConfigGroup | null>(null)
  const [editName, setEditName] = useState('')
  const [editEnv, setEditEnv] = useState<{ key: string; value: string }[]>([])
  const [piGroups, setPiGroups] = useState<PiModelConfigGroup[]>([])
  const [piActiveGroupId, setPiActiveGroupId] = useState<string | null>(null)
  const [showPiGroupEditModal, setShowPiGroupEditModal] = useState(false)
  const [editingPiGroup, setEditingPiGroup] = useState<PiModelConfigGroup | null>(null)
  const [editProviderId, setEditProviderId] = useState('')
  const [editPiBaseUrl, setEditPiBaseUrl] = useState('')
  const [editPiApi, setEditPiApi] = useState(PI_API_TYPES[0])
  const [editPiApiKey, setEditPiApiKey] = useState('')
  const [editPiModels, setEditPiModels] = useState<PiModelEntry[]>([])
  const [editPiDefaultModel, setEditPiDefaultModel] = useState('')
  const [editPiThinking, setEditPiThinking] = useState('')
  const [piApplyMsg, setPiApplyMsg] = useState('')
  const [claudeApplyMsg, setClaudeApplyMsg] = useState('')
  const [termType, setTermType] = useState(() => getMainShellType())
  const [auxTermType, setAuxTermType] = useState(() => getAuxShellType())
  const [shellOptions, setShellOptions] = useState(FALLBACK_SHELLS)
  const [sessionEmojis, setSessionEmojis] = useState<string[]>(() => loadSessionEmojis())
  const [defaultIcon, setDefaultIcon] = useState<DefaultSessionIcon>(() => getDefaultSessionIcon())
  const [cwdMascots, setCwdMascots] = useState<Record<string, string>>(() => loadCwdMascots())
  const [cwdMascotColors, setCwdMascotColors] = useState<Record<string, string>>(() => loadCwdMascotColors())
  const [cwdAliases, setCwdAliases] = useState<Record<string, string>>(() => loadCwdAliases())
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => loadCollapsedGroups())
  const [limitedGroups, setLimitedGroups] = useState<Set<string>>(new Set())
  const toggleGroupCollapsed = (cwd: string) => {
    const collapsing = !collapsedGroups.has(cwd)
    setCollapsedGroups(prev => {
      const next = new Set(prev)
      if (next.has(cwd)) next.delete(cwd)
      else next.add(cwd)
      saveCollapsedGroups(next)
      return next
    })
    if (!collapsing) {
      setLimitedGroups(prev => {
        if (!prev.has(cwd)) return prev
        const next = new Set(prev)
        next.delete(cwd)
        return next
      })
    }
  }
  const [showAppearance, setShowAppearance] = useState(false)
  const [projectsCollapsed, setProjectsCollapsed] = useState(() => {
    try { return localStorage.getItem('vibe-ide-projects-collapsed') === '1' } catch { return false }
  })
  const toggleProjectsCollapsed = () => {
    setProjectsCollapsed(v => {
      const next = !v
      try { localStorage.setItem('vibe-ide-projects-collapsed', next ? '1' : '0') } catch {}
      return next
    })
  }
  const [otherCollapsed, setOtherCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem('vibe-ide-other-collapsed')
      if (saved !== null) return saved === '1'
    } catch {}
    return true
  })
  const toggleOtherCollapsed = () => {
    setOtherCollapsed(v => {
      const next = !v
      try { localStorage.setItem('vibe-ide-other-collapsed', next ? '1' : '0') } catch {}
      return next
    })
  }
  const [remoteCollapsed, setRemoteCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem('vibe-ide-remote-collapsed')
      if (saved !== null) return saved === '1'
    } catch {}
    return false
  })
  const toggleRemoteCollapsed = () => {
    setRemoteCollapsed(v => {
      const next = !v
      try { localStorage.setItem('vibe-ide-remote-collapsed', next ? '1' : '0') } catch {}
      return next
    })
  }

  const setCwdMascot = (cwd: string, name: string) => {
    const next = { ...cwdMascots, [cwd]: name }
    setCwdMascots(next)
    saveCwdMascots(next)
  }

  const setCwdAlias = (cwd: string, name: string) => {
    const next = { ...cwdAliases }
    if (name) next[cwd] = name
    else delete next[cwd]
    setCwdAliases(next)
    saveCwdAliases(next)
  }

  const cwdTitle = (cwd: string) => cwdAliases[cwd] || dirNameOf(cwd)

  const setCwdMascotColor = (cwd: string, colorName: string) => {
    const next = { ...cwdMascotColors }
    if (colorName) next[cwd] = colorName
    else delete next[cwd]
    setCwdMascotColors(next)
    saveCwdMascotColors(next)
  }
  // 会话 emoji 已收进 SessionTab.emoji（随 session 持久化）；池变更时把引用失效 emoji 的会话复位为类型图标
  useEffect(() => {
    for (const s of sessions) {
      if (s.emoji && s.emoji !== ICON_NONE && !sessionEmojis.includes(s.emoji)) {
        onSetSessionEmoji?.(s.id, undefined)
      }
    }
  }, [sessionEmojis, sessions, onSetSessionEmoji])

  // 默认会话图标：写盘 + 立即套用到现有会话（random 每个会话各摇一次）
  const handleSetDefaultIcon = (v: DefaultSessionIcon) => {
    setDefaultIcon(v)
    persistDefaultSessionIcon(v)
    for (const s of sessions) onSetSessionEmoji?.(s.id, isSshSession(s) ? undefined : emojiForDefaultIcon(v))
  }

  // 启动时从主进程获取本机已安装的 shell，过滤选项
  useEffect(() => {
    window.api.terminal.getShells().then((shells: { value: string; label: string }[]) => {
      if (shells.length > 0) {
        setShellOptions(shells)
        // 如果当前选中的 shell 不在可用列表中，切到第一个
        setTermType(prev => {
          if (shells.some(s => s.value === prev)) return prev
          const first = shells[0].value
          setMainShellType(first)
          return first
        })
        setAuxTermType(prev => {
          if (shells.some(s => s.value === prev)) return prev
          const first = shells[0].value
          setAuxShellType(first)
          return first
        })
      }
    }).catch(() => {})
  }, [])

  // Sync filter rules to git watcher (main process) on mount and when rules change
  useEffect(() => {
    window.api.git.setFilterRules(fileFilterRules)
  }, [fileFilterRules])

  const { t, lang, setLang } = useI18n()
  const [appVersion, setAppVersion] = useState('')
  useEffect(() => { window.api.appVersion().then(setAppVersion).catch(() => {}) }, [])
  const [showInfoMenu, setShowInfoMenu] = useState(false)
  const [appName, setAppName] = useState('Session')
  const [editingAppName, setEditingAppName] = useState(false)
  // 隐藏图标后标题左移 4px：px-3(12) + 4 = 16 = 快捷行 mx-2(8) + pl-2(8) 的图标左缘
  const [hideAppIcon, setHideAppIcon] = useState(true)
  useEffect(() => {
    if (!showInfoMenu) return
    const onDocClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.app-info-menu')) setShowInfoMenu(false)
    }
    document.addEventListener('click', onDocClick, true)
    return () => document.removeEventListener('click', onDocClick, true)
  }, [showInfoMenu])
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; sessionId: string } | null>(null)
  const [emojiMenu, setEmojiMenu] = useState<{ x: number; y: number } & ({ sessionId: string } | { cwd: string }) | null>(null)
  const menuSession = contextMenu ? sessions.find(s => s.id === contextMenu.sessionId) : null
  const menuInitCmds = contextMenu ? loadCustomCommands().filter(c => c.type === 'init') : []
  // 换 emoji 反馈：一次性扫描显像动画
  const [revealSessionId, setRevealSessionId] = useState<string | null>(null)
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [newMode, setNewMode] = useState<SessionMode>(() => getLastNewMode())
  // 勾选即持久化，重启后新建菜单勾选项/历史会话默认都跟它
  const pickNewMode = (mode: SessionMode) => {
    setNewMode(mode)
    setLastNewMode(mode)
  }
  // 新建类型菜单：勾选项置顶
  const newModesSorted = useMemo(() => {
    const all: SessionMode[] = ['term', 'gui', 'pi']
    return [newMode, ...all.filter(m => m !== newMode)]
  }, [newMode])
  const renderNewModeItem = (mode: SessionMode, onPick: (mode: SessionMode) => void) => (
    <button
      key={mode}
      className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
      onClick={() => onPick(mode)}
    >
      {renderModeIcon(mode)}
      <span>{t(MODE_LABELS[mode])}</span>
      <span className="ml-auto flex items-center">
        {newMode === mode ? <Check size={14} className="text-ide-accent shrink-0" /> : <span className="w-3.5 h-3.5 shrink-0" />}
      </span>
    </button>
  )

  const [showNewModeModal, setShowNewModeModal] = useState(false)
  const [groupQuickNewSubmenu, setGroupQuickNewSubmenu] = useState<{ x: number; y: number; cwd: string | null } | null>(null)
  const groupQuickNewSubmenuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [groupMenu, setGroupMenu] = useState<{ x: number; y: number; cwd: string } | null>(null)
  const [groupCloseAsk, setGroupCloseAsk] = useState<{ cwd: string; count: number } | null>(null)
  const [cloneSubmenu, setCloneSubmenu] = useState<{ x: number; y: number; sessionId: string; cwd: string; shell?: string; initCommands: CustomCommand[] } | null>(null)
  const cloneSubmenuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [emptyAreaMenu, setEmptyAreaMenu] = useState<{ x: number; y: number } | null>(null)
  const ctxMenuPos = useAdaptiveMenuPos(!!contextMenu, contextMenu?.x ?? 0, contextMenu?.y ?? 0)
  const emptyMenuPos = useAdaptiveMenuPos(!!emptyAreaMenu, emptyAreaMenu?.x ?? 0, emptyAreaMenu?.y ?? 0)
  const emojiMenuPos = useAdaptiveMenuPos(!!emojiMenu, emojiMenu?.x ?? 0, emojiMenu?.y ?? 0)
  const cloneSubmenuPos = useAdaptiveMenuPos(!!cloneSubmenu, cloneSubmenu?.x ?? 0, cloneSubmenu?.y ?? 0)
  const groupQuickNewSubmenuPos = useAdaptiveMenuPos(!!groupQuickNewSubmenu, groupQuickNewSubmenu?.x ?? 0, groupQuickNewSubmenu?.y ?? 0)
  const groupMenuPos = useAdaptiveMenuPos(!!groupMenu, groupMenu?.x ?? 0, groupMenu?.y ?? 0)
  const recentDirs = useRecentDirs()
  const favCwds = useFavCwds()
  const prevSessionIdsRef = useRef<Set<string>>(new Set())
  const didMountRef = useRef(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [showAppendCmdModal, setShowAppendCmdModal] = useState(false)
  const [appendCmdSessionId, setAppendCmdSessionId] = useState<string | null>(null)
  const [appendCmdDraft, setAppendCmdDraft] = useState('')
  const [appendCmdTimes, setAppendCmdTimes] = useState(1)
  const appendCmdAnchorYRef = useRef(0)
  const schedTasks = useSchedTasks()
  const schedTasksRef = useRef(schedTasks)
  schedTasksRef.current = schedTasks
  const [showSchedModal, setShowSchedModal] = useState(false)
  const [schedSessionId, setSchedSessionId] = useState<string | null>(null)
  const [schedCronDraft, setSchedCronDraft] = useState('')
  const [schedCmdDraft, setSchedCmdDraft] = useState('')
  const [schedCronError, setSchedCronError] = useState('')
  const [showSchedExamples, setShowSchedExamples] = useState(false)

  const hourglassSvg = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 text-ide-text-muted">
      <path d="M5 22h14M5 2h14M17 22v-4.17a3 3 0 0 0-.59-1.8L12 11l-4.41 5.03A3 3 0 0 0 7 17.83V22" />
      <path d="M7 2v4.17a3 3 0 0 0 .59 1.8L12 13l4.41-5.03A3 3 0 0 0 17 6.17V2" />
    </svg>
  )
  const tidyIcon = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 shrink-0">
      <path d="M12 2v8" />
      <path d="M8 10h8l2.5 11h-13z" />
      <path d="M9.5 13l-1 8M12 13v8M14.5 13l1 8" />
    </svg>
  )
  const handleSendAppendCmd = () => {
    if (!appendCmdDraft.trim() || !appendCmdSessionId) return
    onSwitchSession(appendCmdSessionId)
    for (let i = 0; i < appendCmdTimes; i++) onPipeCommand?.(appendCmdDraft)
    setShowAppendCmdModal(false)
  }
  const openSchedModal = (sessionId: string) => {
    const existing = schedTasks[sessionId]
    setSchedSessionId(sessionId)
    setSchedCronDraft(existing?.cron ?? '')
    setSchedCmdDraft(existing?.command ?? '')
    setSchedCronError('')
    setShowSchedExamples(false)
    setShowSchedModal(true)
  }
  const handleSaveSched = () => {
    if (!schedSessionId || !schedCmdDraft.trim()) return
    const cron = schedCronDraft.trim()
    if (!cronValid(cron)) {
      setSchedCronError(t('Invalid cron format. Need 5 fields: minute hour day month weekday'))
      return
    }
    setSchedTask(schedSessionId, { cron, command: schedCmdDraft, lastFired: '' })
    setShowSchedModal(false)
  }
  const handleDeleteSched = () => {
    if (!schedSessionId) return
    deleteSchedTask(schedSessionId)
    setShowSchedModal(false)
  }
  // 定时轮询：秒级检查 cron 命中，同一分钟只触发一次，向指定 session 发命令
  const onPipeToSessionRef = useRef(onPipeToSession)
  onPipeToSessionRef.current = onPipeToSession
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date()
      const stamp = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()} ${now.getHours()}:${now.getMinutes()}`
      for (const [sid, task] of Object.entries(schedTasksRef.current)) {
        if (task.lastFired === stamp) continue
        if (cronMatches(task.cron, now)) {
          if (markSchedFired(sid, stamp)) onPipeToSessionRef.current?.(sid, task.command)
        }
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [])
  // session 关闭后清理其定时任务
  useEffect(() => {
    pruneSchedTasks(new Set(sessions.map(s => s.id)))
  }, [sessions])
  // 定时弹窗 ESC（window capture 优先于 App 层）
  useEffect(() => {
    if (!showSchedModal) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (showSchedExamples) setShowSchedExamples(false)
        else setShowSchedModal(false)
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [showSchedModal, showSchedExamples])
  const [hoverPreview, setHoverPreview] = useState<{ sessionId: string; left: number; top: number; bottom: number } | null>(null)
  const hoverPreviewPos = useHoverPreviewPos(!!hoverPreview, hoverPreview?.left ?? 0, hoverPreview?.top ?? 0, hoverPreview?.bottom ?? 0)
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastMouseMoveAtRef = useRef(0)
  const cwdHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [cwdLinkSession, setCwdLinkSession] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const commandsRef = useRef<CustomCommandsHandle>(null)
  const [dragGroupIndex, setDragGroupIndex] = useState<number | null>(null)
  const [dropGroupIndex, setDropGroupIndex] = useState<number | null>(null)
  // 分组模式 session 拖动：按 session id 定位拖投目标（组内拖动不跨组）
  const [dragSessionId, setDragSessionId] = useState<string | null>(null)
  const [dropSessionId, setDropSessionId] = useState<string | null>(null)
  const [dropBefore, setDropBefore] = useState(false)
  // 外部文本（看板待办等）拖入时命中的会话
  const [dropTextSessionId, setDropTextSessionId] = useState<string | null>(null)
  // 整组拖动插入标记 top：absolute overlay 定位，clamp 到列表容器内侧防顶部被裁
  const [groupMarkerTop, setGroupMarkerTop] = useState<number | null>(null)

  useImperativeHandle(ref, () => ({
    openAppearance: () => setShowAppearance(true),
    openFileFilterRules: () => {
      setFileFilterRulesDraft(fileFilterRules.join('\n'))
      setShowFileFilterRules(true)
    },
    openCliConfig: () => {
      setCliCommandDraft(cliCommand)
      setCliConfigDirDraft(cliConfigDir)
      setDefaultAgentDraft(defaultAgent)
      setCliConfigTab('term')
      setShowCliConfigModal(true)
    },
  }), [fileFilterRules, cliCommand, cliConfigDir, defaultAgent])

  useEffect(() => {
    if (renaming && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [renaming])

  useEffect(() => () => { clearTimer(hoverTimerRef) }, [])
  // session 关闭时其行整体卸载，mouseleave 不触发 → hover 预览窗格残留，随 session 消失主动清理
  useEffect(() => {
    if (hoverPreview && !sessions.some(s => s.id === hoverPreview.sessionId)) {
      clearTimer(hoverTimerRef)
      setHoverPreview(null)
    }
  }, [sessions, hoverPreview])
  useEffect(() => {
    const handler = () => { lastMouseMoveAtRef.current = Date.now() }
    window.addEventListener('mousemove', handler)
    return () => window.removeEventListener('mousemove', handler)
  }, [])

  // Track new sessions to record their cwd as recent directories
  useEffect(() => {
    const addedAll = sessions.filter(s => !prevSessionIdsRef.current.has(s.id))
    const added = addedAll.filter(s => !s.sshConnectionId && !s.sshHostId)
    for (const s of added) cwdStore.addRecentDir(s.cwd)
    if (didMountRef.current && added.length > 0) {
      setProjectsCollapsed(v => {
        if (!v) return v
        try { localStorage.setItem('vibe-ide-projects-collapsed', '0') } catch {}
        return false
      })
      setCollapsedGroups(prev => {
        if (prev.size === 0) return prev
        const next = new Set(prev)
        let changed = false
        for (const s of added) {
          if (next.delete(sessionGroupKey(s))) changed = true
        }
        if (!changed) return prev
        saveCollapsedGroups(next)
        return next
      })
      setLimitedGroups(prev => {
        if (prev.size === 0) return prev
        const next = new Set(prev)
        let changed = false
        for (const s of added) {
          if (next.delete(sessionGroupKey(s))) changed = true
        }
        return changed ? next : prev
      })
    }
    if (didMountRef.current && addedAll.some(isSshSession)) {
      setRemoteCollapsed(v => {
        if (!v) return v
        try { localStorage.setItem('vibe-ide-remote-collapsed', '0') } catch {}
        return false
      })
    }
    didMountRef.current = true
    prevSessionIdsRef.current = new Set(sessions.map(s => s.id))
  }, [sessions])

  // 二重布局：cwd 组序取持久化 groupOrder（空组也保留），组内会话按 sessions 相对顺序
  // worktree 会话并入其来源仓库的组：组键取 worktreeOriginalPath || cwd（sessionGroupKey）
  const groupOrder = useGroupOrder()
  const emptyGroups = useEmptyGroups()
  const bots = useBots()
  const coordinatorByCwd = useMemo(() => {
    const m = new Map<string, BotData>()
    for (const b of bots) if (b.projectCwd && !b.projectPaused) m.set(normalizeCwdKey(b.projectCwd).toLowerCase(), b)
    return m
  }, [bots])
  // SSH 会话不进 cwd 分组：每个 SSH 会话单独一条，避免远端路径被当成工作区目录
  const sshSessions = useMemo(() => sessions.filter(isSshSession), [sessions])
  const { sessionGroups, emptySessionGroups } = useMemo(() => {
    const map = new Map<string, SessionTab[]>()
    for (const s of sessions) {
      if (isSshSession(s)) continue
      const key = sessionGroupKey(s)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(s)
    }
    const groups = orderGroups([...map.keys()], groupOrder, emptyGroups)
      .map(cwd => ({ cwd, sessions: map.get(cwd) ?? [] }))
    return {
      sessionGroups: groups.filter(g => g.sessions.length > 0),
      emptySessionGroups: groups.filter(g => g.sessions.length === 0),
    }
  }, [sessions, groupOrder, emptyGroups])

  const groupRefs = useRef<(HTMLDivElement | null)[]>([])
  // 边界用当前组数而非 groupRefs.length：组被删除后数组尾部残留旧条目（React 置 null 不截断），
  // 用残留长度会使"拖到底部"返回的下标对不上 sessionGroups.length，尾部树杈标记不显示
  const computeGroupDropIndex = (clientY: number) => {
    for (let i = 0; i < sessionGroups.length; i++) {
      const el = groupRefs.current[i]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      if (clientY < rect.top + rect.height / 2) return i
    }
    return sessionGroups.length
  }

  useEffect(() => {
    const handleClick = () => {
      setContextMenu(null)
      setEmptyAreaMenu(null)
      setEmojiMenu(null)
      setCloneSubmenu(null)
      setGroupMenu(null)
      if (cloneSubmenuTimerRef.current) { clearTimeout(cloneSubmenuTimerRef.current); cloneSubmenuTimerRef.current = null }
    }
    window.addEventListener('click', handleClick)
    return () => window.removeEventListener('click', handleClick)
  }, [])

  // ESC handler for CLI Config modal (capture phase per CLAUDE.md rule #8)
  useEffect(() => {
    if (!showCliConfigModal) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        setShowCliConfigModal(false)
      }
    }
    document.addEventListener('keydown', handler, true)
    return () => document.removeEventListener('keydown', handler, true)
  }, [showCliConfigModal])

  // ESC 关闭「设置偏好」弹窗
  useEffect(() => {
    if (!showNewModeModal) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        setShowNewModeModal(false)
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [showNewModeModal])

  // ESC 关闭「关闭工作区」确认弹窗
  useEffect(() => {
    if (!groupCloseAsk) return
    const handler = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      setGroupCloseAsk(null)
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [groupCloseAsk])

  // ── Claude 配置组：打开 CLI 配置弹窗时加载；子编辑弹窗 ESC（window capture 优先于外层） ──
  useEffect(() => {
    if (!showCliConfigModal) return
    let cancelled = false
    loadClaudeGroups().then(s => {
      if (cancelled) return
      setClaudeGroups(s.groups)
      setActiveGroupId(s.activeId)
    })
    return () => { cancelled = true }
  }, [showCliConfigModal])

  useEffect(() => {
    if (!showClaudeGroupEditModal) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        setShowClaudeGroupEditModal(false)
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [showClaudeGroupEditModal])

  // ── Pi 模型配置组：与 Claude 组同构（弹窗打开时加载；子编辑弹窗 ESC 分层）──
  useEffect(() => {
    if (!showCliConfigModal) return
    const s = loadPiGroups()
    setPiGroups(s.groups)
    setPiActiveGroupId(s.activeId)
  }, [showCliConfigModal])

  useEffect(() => {
    if (!showPiGroupEditModal) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        setShowPiGroupEditModal(false)
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [showPiGroupEditModal])

  const persistClaudeGroups = (groups: ClaudeConfigGroup[], activeId: string | null) => {
    setClaudeGroups(groups)
    setActiveGroupId(activeId)
    saveClaudeGroups({ groups, activeId })
  }
  const handleRefreshEnv = async () => {
    try {
      const result = await window.api.terminal.refreshEnv()
      if (result.success) {
        setClaudeApplyMsg(t('Refreshed {n} environment variables').replace('{n}', String(result.count)))
        window.setTimeout(() => setClaudeApplyMsg(''), 3000)
      } else {
        setClaudeApplyMsg(t('Refresh failed: {err}').replace('{err}', result.error ?? ''))
      }
    } catch (e: any) {
      setClaudeApplyMsg(t('Refresh failed: {err}').replace('{err}', e?.message || e))
    }
  }
  const handleClaudeApply = async (g: ClaudeConfigGroup) => {
    try {
      await applyClaudeGroup(g)
      persistClaudeGroups(claudeGroups, g.id)
      setClaudeApplyMsg(t('Written to ~/.claude/settings.json · effective after claude restarts'))
      window.setTimeout(() => setClaudeApplyMsg(''), 4000)
    } catch (e: any) {
      setClaudeApplyMsg(t('Write failed: {err}').replace('{err}', e?.message || t('Settings preserved')))
    }
  }
  const handleClaudeDelete = (g: ClaudeConfigGroup) => {
    const next = claudeGroups.filter(x => x.id !== g.id)
    persistClaudeGroups(next, activeGroupId === g.id ? null : activeGroupId)
  }
  const handleClaudeEdit = (g: ClaudeConfigGroup) => {
    setEditingGroup(g)
    setEditName(g.name)
    setEditEnv(Object.entries(g.env).map(([k, v]) => ({ key: k, value: String(v) })))
    setShowClaudeGroupEditModal(true)
  }
  const handleClaudeNew = async () => {
    const cur = await readCurrentSettings()
    setEditingGroup(null)
    setEditName('')
    setEditEnv(DEFAULT_CLAUDE_ENV_KEYS.map(k => ({ key: k, value: String(cur[k] ?? '') })))
    setShowClaudeGroupEditModal(true)
  }
  const handleClaudeEditSave = () => {
    const name = editName.trim()
    if (!name) return
    const env: Record<string, string> = {}
    for (const r of editEnv) {
      const k = r.key.trim()
      if (k) env[k] = r.value
    }
    const id = editingGroup?.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 6))
    const group: ClaudeConfigGroup = { id, name, env }
    const exists = claudeGroups.some(x => x.id === id)
    const next = exists ? claudeGroups.map(x => (x.id === id ? group : x)) : [...claudeGroups, group]
    persistClaudeGroups(next, activeGroupId)
    setShowClaudeGroupEditModal(false)
  }

  const persistPiGroups = (groups: PiModelConfigGroup[], activeId: string | null) => {
    setPiGroups(groups)
    setPiActiveGroupId(activeId)
    savePiGroups({ groups, activeId })
  }
  const handlePiApply = async (g: PiModelConfigGroup) => {
    try {
      await applyPiGroup(g)
      persistPiGroups(piGroups, g.id)
      // 模型清单变了：让已打开的模型选择器丢掉旧缓存
      window.dispatchEvent(new CustomEvent('pi-models-changed'))
      setPiApplyMsg(t('Written to models.json · effective after pi restarts'))
      window.setTimeout(() => setPiApplyMsg(''), 4000)
    } catch (e: any) {
      setPiApplyMsg(t('Write failed: {err}').replace('{err}', e?.message || t('Settings preserved')))
    }
  }
  const handlePiDelete = (g: PiModelConfigGroup) => {
    const next = piGroups.filter(x => x.id !== g.id)
    persistPiGroups(next, piActiveGroupId === g.id ? null : piActiveGroupId)
  }
  const handlePiEdit = (g: PiModelConfigGroup) => {
    setEditingPiGroup(g)
    setEditProviderId(g.providerId)
    setEditPiBaseUrl(g.baseUrl)
    setEditPiApi(g.api || PI_API_TYPES[0])
    setEditPiApiKey(g.apiKey)
    setEditPiModels(g.models.map((m) => ({ ...m })))
    setEditPiDefaultModel(g.defaultModel)
    setEditPiThinking(g.thinkingLevel)
    setShowPiGroupEditModal(true)
  }
  const handlePiNew = () => {
    setEditingPiGroup(null)
    setEditProviderId('')
    setEditPiBaseUrl('')
    setEditPiApi(PI_API_TYPES[0])
    setEditPiApiKey('')
    setEditPiModels([{ id: '', contextWindow: '', maxTokens: '' }])
    setEditPiDefaultModel('')
    setEditPiThinking('')
    setShowPiGroupEditModal(true)
  }
  const handlePiEditSave = () => {
    const providerId = editProviderId.trim()
    if (!providerId) return
    const group: PiModelConfigGroup = {
      id: editingPiGroup?.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
      providerId,
      baseUrl: editPiBaseUrl.trim(),
      api: editPiApi,
      apiKey: editPiApiKey.trim(),
      models: editPiModels.filter((m) => m.id.trim()),
      defaultModel: editPiDefaultModel.trim(),
      thinkingLevel: editPiThinking,
    }
    const exists = piGroups.some(x => x.id === group.id)
    const next = exists ? piGroups.map(x => (x.id === group.id ? group : x)) : [...piGroups, group]
    persistPiGroups(next, piActiveGroupId)
    setShowPiGroupEditModal(false)
  }

  // Menu → Settings → Keyboard Shortcuts opens the shortcuts modal
  useEffect(() => {
    if (focusSettingsTrigger > 0) {
      setShowShortcuts(true)
    }
  }, [focusSettingsTrigger])

  useEffect(() => {
    const handler = () => setShowAppearance(true)
    window.addEventListener('vibe-open-voice-settings', handler)
    return () => window.removeEventListener('vibe-open-voice-settings', handler)
  }, [])

  const handleContextMenu = (e: React.MouseEvent, sessionId: string) => {
    e.preventDefault()
    e.stopPropagation()
    setEmptyAreaMenu(null)
    setEmojiMenu(null)
    setCloneSubmenu(null)
    setGroupMenu(null)
    if (cloneSubmenuTimerRef.current) { clearTimeout(cloneSubmenuTimerRef.current); cloneSubmenuTimerRef.current = null }
    setContextMenu({ x: e.clientX, y: e.clientY, sessionId })
  }

  const handleEmptyAreaContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    setContextMenu(null)
    setEmojiMenu(null)
    setCloneSubmenu(null)
    setGroupMenu(null)
    if (cloneSubmenuTimerRef.current) { clearTimeout(cloneSubmenuTimerRef.current); cloneSubmenuTimerRef.current = null }
    setEmptyAreaMenu({ x: e.clientX, y: e.clientY })
  }

  const handleRename = async () => {
    if (!renaming || !newName.trim()) {
      setRenaming(null)
      return
    }
    if (onRenameSession) {
      await onRenameSession(renaming, newName.trim())
    } else {
      await (window.api.terminal as any).rename(renaming, newName.trim())
    }
    setRenaming(null)
    setNewName('')
  }

  const startRename = (session: SessionTab) => {
    setRenaming(session.id)
    setNewName(session.name)
    setContextMenu(null)
  }

  // 触发一次换 emoji 显像动画
  const flashEmoji = (id: string) => {
    setRevealSessionId(id)
    if (revealTimerRef.current) clearTimeout(revealTimerRef.current)
    revealTimerRef.current = setTimeout(() => setRevealSessionId(null), 1400)
  }
  useEffect(() => () => { if (revealTimerRef.current) clearTimeout(revealTimerRef.current) }, [])

  const clearDragState = () => {
    setDragGroupIndex(null)
    setDropGroupIndex(null)
    setDragSessionId(null)
    setDropSessionId(null)
    setDropBefore(false)
    setGroupMarkerTop(null)
  }

  const renderSessionItem = (
    session: SessionTab,
    opts: { showCwd: boolean; outerClass: string; nameClass: string; minHeightClass: string }
  ) => (
    <div
      key={session.id}
      draggable={!!onReorderSessionInGroup}
      className={`group ${opts.outerClass} session-item${
        session.id === activeSessionId ? ' session-item--active' : ''
      }${pipeRunning?.[session.id] ? ' session-item--pipe-running' : ''}${
        agentStatus[session.id] === 'running' ? ' session-item--running' : ''
      }${
        agentStatus[session.id] === 'warn' ? ' session-item--warn' : ''
      }${
        schedTasks[session.id] ? ' session-item--scheduled' : ''
      }${
        sessionWorktreeNav[session.id] ? ' session-item--worktree' : ''
      } ${
        session.id === activeSessionId
          ? 'bg-ide-accent/20 text-ide-text border-l-[3px] border-ide-accent'
          : agentStatus[session.id] === 'running'
            ? 'text-ide-text-muted hover:bg-ide-hover hover:text-ide-text border-l-[3px] border-ide-accent/60'
            : agentStatus[session.id] === 'warn'
              ? 'text-ide-warning hover:bg-ide-hover border-l-[3px] border-ide-warning/60'
              : 'text-ide-text-muted hover:bg-ide-hover hover:text-ide-text'
      }${
        dragSessionId === session.id ? ' opacity-40' : ''
      }${
        dropTextSessionId === session.id ? ' bg-ide-accent/15 ring-1 ring-inset ring-ide-accent' : ''
      }${
        dropSessionId === session.id
          ? dropBefore
            ? ' session-item__drop-marker session-item__drop-marker--before'
            : ' session-item__drop-marker session-item__drop-marker--after'
          : ''
      }`}
      onClick={() => onSwitchSession(session.id)}
      onContextMenu={(e) => handleContextMenu(e, session.id)}
      // mouseEnter 驱动 + 真实移动校验：display:none→visible 或 item 插入鼠标下会派发幽灵 mouseover（无 mousemove 伴随），
      // 判非真实 hover 不打开；timer 触发时再校验鼠标仍在 item 上，防 leave 丢失导致异常打开
      onMouseEnter={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const itemEl = e.currentTarget
        const enterAt = Date.now()
        const mx = e.clientX
        const my = e.clientY
        clearTimer(hoverTimerRef)
        hoverTimerRef.current = setTimeout(() => {
          if (lastMouseMoveAtRef.current < enterAt - 300) return
          const el = document.elementFromPoint(mx, my)
          if (el && itemEl.contains(el)) {
            setHoverPreview({ sessionId: session.id, left: rect.right + 2, top: rect.top, bottom: rect.bottom })
          }
        }, 500)
      }}
      onMouseLeave={() => {
        clearTimer(hoverTimerRef)
        hoverTimerRef.current = setTimeout(() => setHoverPreview(null), 200)
      }}
      onDragStart={() => {
        setDragSessionId(session.id)
        setDropSessionId(null)
        setDropBefore(false)
        setDragGroupIndex(null)
        setDropGroupIndex(null)
      }}
      onDragOver={(e) => {
        if (dragGroupIndex === null && dragSessionId === null) {
          if (!Array.from(e.dataTransfer.types).includes('text/plain')) return
          e.preventDefault()
          e.stopPropagation()
          e.dataTransfer.dropEffect = 'copy'
          setDropTextSessionId(session.id)
          return
        }
        if (dragGroupIndex !== null) return
        if (dragSessionId === null) return
        const dragged = sessions.find(s => s.id === dragSessionId)
        if (!dragged || dragSessionId === session.id || sessionGroupKey(dragged) !== sessionGroupKey(session)) {
          setDropSessionId(null)
          return
        }
        e.preventDefault()
        e.stopPropagation()
        const rect = e.currentTarget.getBoundingClientRect()
        const midY = rect.top + rect.height / 2
        setDropSessionId(session.id)
        setDropBefore(e.clientY < midY)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return
        setDropTextSessionId(null)
      }}
      onDrop={(e) => {
        if (dragGroupIndex === null && dragSessionId === null) {
          const text = e.dataTransfer.getData('text/plain').trim()
          setDropTextSessionId(null)
          if (!text) return
          e.preventDefault()
          e.stopPropagation()
          onPipeToSession?.(session.id, text)
          return
        }
        if (dragGroupIndex !== null) return
        e.preventDefault()
        e.stopPropagation()
        if (dragSessionId !== null && dropSessionId !== null && dragSessionId !== dropSessionId && dropSessionId === session.id) {
          onReorderSessionInGroup?.(dragSessionId, dropSessionId, dropBefore)
        }
        clearDragState()
      }}
      onDragEnd={() => { clearDragState() }}
    >
      <div className={`flex items-center justify-between ${opts.minHeightClass}`}>
        <div className={`flex items-center gap-1.5 min-w-0 flex-1 ${opts.showCwd ? 'pr-12' : ''}`}>
          {renaming === session.id ? (
            <input
              ref={inputRef}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleRename()
                }
                if (e.key === 'Escape') setRenaming(null)
              }}
              onBlur={handleRename}
              className="bg-ide-bg border border-ide-accent rounded px-1 text-xs text-ide-text outline-none w-24"
            />
          ) : (
            <>
              <SessionGlyph
                session={session}
                status={agentStatus[session.id]}
                worktreeNav={sessionWorktreeNav[session.id] ?? null}
                reveal={revealSessionId === session.id}
                active={session.id === activeSessionId}
                onClick={(info) => {
                  if (info.state === 'scheduled') { openSchedModal(session.id); return }
                  if (sessionEmojis.length === 0) return
                  const candidates = info.curEmoji ? sessionEmojis.filter(em => em !== info.curEmoji) : sessionEmojis
                  if (candidates.length === 0) return
                  const next = candidates[Math.floor(Math.random() * candidates.length)]
                  onSetSessionEmoji?.(session.id, next)
                  flashEmoji(session.id)
                }}
                onContextMenu={(e) => {
                  setContextMenu(null)
                  setEmptyAreaMenu(null)
                  setCloneSubmenu(null)
                  setGroupQuickNewSubmenu(null)
                  setEmojiMenu({ x: e.clientX, y: e.clientY, sessionId: session.id })
                }}
              />
              <span
                className={`text-sm min-w-0 cursor-pointer ${opts.nameClass} session-item__name ${agentStatus[session.id] === 'running' ? 'animate-text-wave' : ''}`}
                title={programStatus[session.id]?.msg}
                onDoubleClick={(e) => { e.stopPropagation(); startRename(session) }}
              >{session.name}</span>
              {session.worktreePath && (
                <span
                  className="session-item__worktree shrink min-w-0 inline-flex items-center gap-0.5 px-1 h-4 rounded bg-ide-accent/10 text-ide-accent text-[10px] max-w-[110px]"
                  title={`${session.worktreeBranch ? `${session.worktreeBranch}\n` : ''}${session.worktreePath}`}
                >
                  <GitBranch size={9} className="shrink-0" />
                  <span className="truncate">{(session.worktreeBranch || dirNameOf(session.worktreePath)).replace(/^worktree-/, '')}</span>
                </span>
              )}
            </>
          )}
        </div>
        <div className={`flex items-center session-item__actions ${opts.showCwd ? 'absolute right-3 top-1/2 -translate-y-1/2' : ''}`}>
          {pipeRunning?.[session.id] && (
            <div className="session-item__pipe flex items-center gap-0.5 mr-0.5 pl-1.5 pr-1 h-5 rounded bg-ide-accent/10 text-ide-accent shrink-0">
              <Loader2 size={11} className="session-item__pipe-spinner animate-spin" />
              <span className="session-item__pipe-progress text-[10px] tabular-nums leading-none">{pipeProgress?.[session.id]?.current}/{pipeProgress?.[session.id]?.total}</span>
              <button
                onClick={(e) => { e.stopPropagation(); onCancelPipe?.(session.id) }}
                className="session-item__pipe-cancel w-4 h-4 rounded flex items-center justify-center text-ide-danger hover:bg-ide-danger/25 transition-colors"
                title={t('Cancel')}
              >
                <Square size={10} className="fill-current" />
              </button>
            </div>
          )}
          <div className="relative w-5 h-5 shrink-0">
            <SessionIdleAge
              idleSince={idleSinceMap[session.id]}
              running={agentStatus[session.id] === 'running'}
              className="absolute inset-0 flex items-center justify-center text-xs tabular-nums text-ide-text-muted opacity-100 group-hover:opacity-0 transition-opacity pointer-events-none select-none whitespace-nowrap"
            />
            <button
              onClick={(e) => {
                e.stopPropagation()
                onCloseSession(session.id)
              }}
              className="absolute inset-0 opacity-0 group-hover:opacity-100 rounded text-ide-text-muted hover:bg-ide-accent hover:text-white transition-all flex items-center justify-center pointer-events-none group-hover:pointer-events-auto"
              title={t('Close Session')}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>
      </div>
      {opts.showCwd && (
        <div
          className="text-xs mt-0.5 session-item__cwd"
          onMouseEnter={() => {
            cwdHoverTimerRef.current = setTimeout(() => {
              setCwdLinkSession(session.id)
            }, 600)
          }}
          onMouseLeave={() => {
            if (cwdHoverTimerRef.current) {
              clearTimeout(cwdHoverTimerRef.current)
              cwdHoverTimerRef.current = null
            }
            setCwdLinkSession(null)
          }}
        >
          <span
            className={`inline-block max-w-full truncate transition-all ${
              cwdLinkSession === session.id
                ? 'underline text-ide-text cursor-pointer bg-ide-accent/15 rounded px-0.5'
                : 'text-ide-text-muted opacity-70'
            }`}
            title={session.cwd}
            onClick={(e) => {
              if (cwdLinkSession === session.id) {
                e.stopPropagation()
                window.api.file.openExplorer(session.cwd)
              }
            }}
          >
            {midTruncatePath(session.cwd)}
          </span>
        </div>
      )}
    </div>
  )

  const renderGroupCard = (group: { cwd: string; sessions: SessionTab[] }, gi: number | null) => {
    const dirName = cwdTitle(group.cwd)
    const coordinator = coordinatorByCwd.get(normalizeCwdKey(group.cwd).toLowerCase())
    const groupMascotColor = mascotColorValue(cwdMascotColors[group.cwd]) ?? pixelMascot(group.cwd, cwdMascots[group.cwd]).color
    const groupHasActive = activeSessionId && group.sessions.some(s => s.id === activeSessionId)
    const groupMascotRunning = group.sessions.some(s => agentStatus[s.id] === 'running')
    const groupMenuAnchor = groupMenu?.cwd === group.cwd ? groupMenu : null
    const hasSessions = group.sessions.length > 0
    const groupCollapsed = hasSessions && collapsedGroups.has(group.cwd)
    const visibleSessions = limitedGroups.has(group.cwd) ? group.sessions.slice(0, GROUP_SESSION_LIMIT) : group.sessions
    return (
      <div
        key={group.cwd}
        ref={el => { if (gi !== null) groupRefs.current[gi] = el }}
        className={`session-group${coordinator ? ' session-group--coordinator' : ''}`}
        onDragOver={(e) => {
          if (dragGroupIndex !== null || dragSessionId === null || group.sessions.length === 0) return
          const dragged = sessions.find(s => s.id === dragSessionId)
          if (!dragged || sessionGroupKey(dragged) !== group.cwd) return
          e.preventDefault()
          e.stopPropagation()
          const rect = e.currentTarget.getBoundingClientRect()
          const first = visibleSessions[0]
          const last = visibleSessions[visibleSessions.length - 1]
          // 拖到组头部区域 → 插到第一项前；其余空白 → 插到组尾；目标即被拖项时视为无效
          if (e.clientY < rect.top + 28) {
            if (first.id === dragSessionId) { setDropSessionId(null); return }
            setDropSessionId(first.id)
            setDropBefore(true)
          } else {
            if (last.id === dragSessionId) { setDropSessionId(null); return }
            setDropSessionId(last.id)
            setDropBefore(false)
          }
        }}
        onDrop={(e) => {
          if (dragGroupIndex !== null || dragSessionId === null) return
          e.preventDefault()
          e.stopPropagation()
          if (dropSessionId !== null && dropSessionId !== dragSessionId) {
            onReorderSessionInGroup?.(dragSessionId, dropSessionId, dropBefore)
          }
          clearDragState()
        }}
      >
        {/* Folder header */}
        <div
          draggable={gi !== null && !!onReorderGroup}
          className={`group shrink-0 select-none flex items-center justify-between ${coordinator ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'} session-group__header ${
            gi !== null && dragGroupIndex === gi ? 'opacity-40' : ''
          }`}
          onClick={(e) => {
            if (!coordinator) return
            if ((e.target as HTMLElement).closest('button')) return
            onOpenCoordinator?.(coordinator.id)
          }}
          onDragStart={() => { if (gi !== null) setDragGroupIndex(gi) }}
          onDragEnd={() => {
            setDragGroupIndex(null)
            setDropGroupIndex(null)
          }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`group/cwd-icon relative shrink-0 w-4 h-4 flex items-center justify-center rounded select-none transition-colors${hasSessions ? ' cursor-pointer hover:bg-ide-hover' : ''}`}
              title={hasSessions ? (groupCollapsed ? t('Expand') : t('Collapse')) : undefined}
              draggable={false}
              onClick={(e) => {
                if (!hasSessions) return
                e.stopPropagation()
                e.preventDefault()
                toggleGroupCollapsed(group.cwd)
              }}
            >
              {groupCollapsed ? (
                <>
                  <Archive size={14} className={hasSessions ? 'group-hover/cwd-icon:hidden' : ''} style={{ color: groupMascotColor }} />
                  {hasSessions && (
                    <PixelMascot
                      seed={group.cwd}
                      name={cwdMascots[group.cwd]}
                      color={mascotColorValue(cwdMascotColors[group.cwd])}
                      active={!!coordinator}
                      className="hidden group-hover/cwd-icon:block size-3.5"
                    />
                  )}
                </>
              ) : (
                <>
                  <PixelMascot
                    seed={group.cwd}
                    name={cwdMascots[group.cwd]}
                    color={mascotColorValue(cwdMascotColors[group.cwd])}
                    active={groupMascotRunning || !!coordinator}
                    className={`size-3.5${hasSessions ? ' group-hover/cwd-icon:hidden' : ''}`}
                  />
                  {hasSessions && (
                    <Archive size={14} className="hidden group-hover/cwd-icon:block" style={{ color: groupMascotColor }} />
                  )}
                </>
              )}
            </span>
            <span
              className={`text-xs font-medium truncate min-w-0 cursor-pointer transition-all session-group__path ${
                groupHasActive || cwdLinkSession === group.cwd ? 'text-ide-text' : 'text-ide-text-muted'
              } ${
                cwdLinkSession === group.cwd
                  ? 'underline bg-ide-accent/15 rounded px-0.5'
                  : ''
              }`}
              title={group.cwd}
              onMouseEnter={() => setCwdLinkSession(group.cwd)}
              onMouseLeave={() => setCwdLinkSession(null)}
              onClick={(e) => {
                e.stopPropagation()
                if (coordinator) {
                  onOpenCoordinator?.(coordinator.id)
                  return
                }
                if (cwdLinkSession === group.cwd) {
                  window.api.file.openExplorer(group.cwd)
                }
              }}
            >{dirName}</span>
            {coordinator && <span className="cwd-coordinator-dot shrink-0" title={t('Coordinator')} />}
          </div>
          <div className="flex items-center">
            <button
              onClick={(e) => {
                e.stopPropagation()
                setContextMenu(null)
                setEmptyAreaMenu(null)
                setCloneSubmenu(null)
                setGroupQuickNewSubmenu(null)
                const r = e.currentTarget.getBoundingClientRect()
                setGroupMenu(groupMenu?.cwd === group.cwd ? null : { x: r.left, y: r.bottom + 4, cwd: group.cwd })
              }}
              className="w-5 h-5 rounded text-ide-text-muted opacity-0 group-hover:opacity-100 hover:bg-ide-hover hover:text-ide-text transition-all shrink-0 flex items-center justify-center"
              title={t('Settings')}
            >
              <Ellipsis size={13} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation()
                setGroupMenu(null)
                if (groupQuickNewSubmenuTimerRef.current) { clearTimeout(groupQuickNewSubmenuTimerRef.current); groupQuickNewSubmenuTimerRef.current = null }
                setGroupQuickNewSubmenu(null)
                onNewSessionHere?.(group.cwd, newMode)
              }}
              onMouseEnter={(e) => {
                clearTimer(hoverTimerRef)
                setGroupMenu(null)
                setHoverPreview(null)
                if (groupQuickNewSubmenuTimerRef.current) { clearTimeout(groupQuickNewSubmenuTimerRef.current); groupQuickNewSubmenuTimerRef.current = null }
                const r = e.currentTarget.getBoundingClientRect()
                setGroupQuickNewSubmenu({ x: r.right + 4, y: r.top, cwd: group.cwd })
              }}
              onMouseLeave={() => {
                groupQuickNewSubmenuTimerRef.current = setTimeout(() => setGroupQuickNewSubmenu(null), 150)
              }}
              className="w-5 h-5 rounded text-ide-text-muted opacity-0 group-hover:opacity-100 hover:bg-ide-accent hover:text-white transition-all shrink-0 flex items-center justify-center"
              title={t('New Session')}
            >
              <Plus size={13} />
            </button>
            {groupMenuAnchor && (
              <div
                className="fixed pointer-events-auto bg-ide-bg border border-ide-border rounded shadow-lg py-1 z-50 min-w-[132px]"
                ref={groupMenuPos.ref}
                style={groupMenuPos.style}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
                  onClick={(e) => {
                    const headerEl = e.currentTarget.closest('.session-group__header')
                    const rect = headerEl?.getBoundingClientRect()
                    const padLeft = headerEl ? parseFloat(getComputedStyle(headerEl).paddingLeft) || 0 : 0
                    setGroupMenu(null)
                    setEmojiMenu({ x: rect ? rect.left + padLeft : groupMenuAnchor.x, y: groupMenuAnchor.y, cwd: group.cwd })
                  }}
                >
                  <EditIcon className="w-3.5 h-3.5 text-ide-text-muted shrink-0" />
                  <span>{t('Rename')}</span>
                </button>
                <button
                  className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
                  onClick={() => {
                    setGroupMenu(null)
                    window.api.file.openTerminal(group.cwd)
                  }}
                >
                  {renderModeIcon('term')}
                  <span>{t('Open New Terminal')}</span>
                </button>
                {coordinator ? (
                  <button
                    className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
                    onClick={() => {
                      setGroupMenu(null)
                      onStopCoordinator?.(coordinator)
                    }}
                  >
                    <Square size={14} className="text-ide-text-muted shrink-0" />
                    <span>{t('Stop coordinator')}</span>
                  </button>
                ) : (
                  <button
                    className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
                    onClick={() => {
                      setGroupMenu(null)
                      onStartCoordinator?.(group.cwd)
                    }}
                  >
                    <Bot size={14} className="text-ide-text-muted shrink-0" />
                    <span>{t('Start coordinator')}</span>
                  </button>
                )}
                <button
                  className="w-full px-3 py-1.5 text-left text-sm text-ide-danger hover:bg-ide-hover flex items-center gap-2"
                  onClick={() => {
                    setGroupMenu(null)
                    if (group.sessions.length === 0) {
                      if (coordinator) onStopCoordinator?.(coordinator)
                      cwdStore.removeGroup(group.cwd)
                      return
                    }
                    setGroupCloseAsk({ cwd: group.cwd, count: group.sessions.length })
                  }}
                >
                  <X size={14} className="text-ide-danger" />
                  <span>{t('Close Workspace')}</span>
                </button>
              </div>
            )}
            {groupQuickNewSubmenu && groupQuickNewSubmenu.cwd === group.cwd && (
              <div
                className="fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1 z-50 w-[168px]"
                ref={groupQuickNewSubmenuPos.ref}
                style={groupQuickNewSubmenuPos.style}
                onMouseEnter={() => {
                  if (groupQuickNewSubmenuTimerRef.current) { clearTimeout(groupQuickNewSubmenuTimerRef.current); groupQuickNewSubmenuTimerRef.current = null }
                }}
                onMouseLeave={() => setGroupQuickNewSubmenu(null)}
              >
                {newModesSorted.map(mode => renderNewModeItem(mode, (m) => {
                  if (onNewSessionHere) onNewSessionHere(group.cwd, m)
                  setGroupQuickNewSubmenu(null)
                }))}
                <button
                  className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
                  onClick={() => { setGroupQuickNewSubmenu(null); setShowNewModeModal(true) }}
                >
                  <Heart size={14} className="text-ide-text-muted shrink-0" />
                  <span>{t('Preference')}</span>
                  <span className="ml-auto w-3.5 h-3.5 shrink-0" />
                </button>
                <div className="border-t border-ide-border my-1" />
                <button
                  className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
                  onClick={() => { onNewTermCommand?.(group.cwd, 'git pull'); setGroupQuickNewSubmenu(null) }}
                >
                  <ArrowDownToLine size={14} className="text-ide-accent shrink-0" />
                  <span className="font-mono truncate">git pull</span>
                  <span className="ml-auto w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            )}
          </div>
        </div>
        {/* Sessions under this folder */}
        {!groupCollapsed && (
        <div>
        {visibleSessions.map((session) => {
          return renderSessionItem(session, SESSION_ROW_OPTS)
        })}
        {group.sessions.length > visibleSessions.length && (
          <button
            className="mt-0.5 w-full h-8 px-2 rounded-lg bg-ide-bg flex items-center gap-1.5 text-sm text-ide-text-muted hover:text-ide-text hover:bg-ide-hover/55 transition-colors"
            onClick={() => setLimitedGroups(prev => {
              if (!prev.has(group.cwd)) return prev
              const next = new Set(prev)
              next.delete(group.cwd)
              return next
            })}
          >
            <span className="shrink-0 w-3.5 h-3.5 flex items-center justify-center">
              <ChevronDown size={14} />
            </span>
            <span>{t('Show More')}</span>
            <span className="text-ide-text-muted/60">{group.sessions.length - visibleSessions.length}</span>
          </button>
        )}
        </div>
        )}
      </div>
    )
  }

  return (
    <div ref={panelRef} className={`flex flex-col relative session-panel${compact ? '' : ' h-full'}`} style={{ fontFamily: 'var(--ide-session-font)' }}>
      {/* App 信息行：放在 .session-panel 内部，好让各主题既有的面板底（玻璃/贴图）自动覆盖到这一栏 */}
      {showAppInfo && (
      <div className="app-info group/app-info relative h-8 px-3 flex items-center select-none shrink-0">
        <span className={`relative w-[22px] h-[22px] mr-2 shrink-0 ${hideAppIcon ? 'hidden' : 'block'}`}>
          <span
            className="app-info__icon-bg absolute inset-0 bg-ide-accent"
            style={{ maskImage: `url(${iconBgMask})`, WebkitMaskImage: `url(${iconBgMask})`, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: 'center', WebkitMaskPosition: 'center' }}
          />
          <img src={iconPattern} alt="" className="absolute inset-0 w-full h-full object-contain" />
        </span>
        {editingAppName ? (
          <input
            autoFocus
            defaultValue={appName}
            onBlur={(e) => { const v = e.target.value.trim(); if (v) setAppName(v); setEditingAppName(false) }}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setEditingAppName(false)
            }}
            className={`bg-ide-bg border border-ide-accent rounded px-1 text-[18px] font-normal tracking-wide text-ide-text outline-none min-w-0${hideAppIcon ? ' ml-1' : ''}`}
            style={{ fontFamily: 'var(--ide-app-name-font)' }}
          />
        ) : (
          <span className={`text-ide-text text-[18px] leading-none font-normal tracking-wide truncate${hideAppIcon ? ' ml-1' : ''}`} style={{ fontFamily: 'var(--ide-app-name-font)' }}>{appName}</span>
        )}
        <button
          className={`app-info-menu w-5 h-5 ml-1 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-all shrink-0 ${showInfoMenu ? 'opacity-100' : 'opacity-0 pointer-events-none group-hover/app-info:opacity-100 group-hover/app-info:pointer-events-auto'}`}
          onClick={() => setShowInfoMenu(v => !v)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
        <div className="flex-1" />
        <button
          className="app-info-menu w-5 h-5 mr-1 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-all shrink-0 opacity-0 pointer-events-none group-hover/app-info:opacity-100 group-hover/app-info:pointer-events-auto"
          onClick={() => setShowShortcuts(true)}
          title={t('Keyboard Shortcuts')}
        >
          <Keyboard className="size-3.5" />
        </button>
        {showInfoMenu && (
          <div className="app-info-menu absolute left-3 top-full z-50 min-w-[180px] bg-ide-bg border border-ide-border rounded shadow-lg py-1">
            <div className="group/rename w-full px-3 py-1.5 text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2">
              <button
                className="flex-1 min-w-0 text-left flex items-center gap-2"
                onClick={() => { setShowInfoMenu(false); setEditingAppName(true) }}
              >
                <EditIcon size={14} className="text-ide-text-muted" />
                <span>{t('Rename')}</span>
              </button>
              <label
                className="shrink-0 cursor-pointer relative inline-flex items-center opacity-0 pointer-events-none group-hover/rename:opacity-100 group-hover/rename:pointer-events-auto transition-opacity"
                title={t('Hide App Icon')}
              >
                <input type="checkbox" checked={hideAppIcon} onChange={(e) => setHideAppIcon(e.target.checked)} className="accent-ide-accent sr-only peer" />
                <span className="w-7 h-4 rounded-full bg-ide-hover border border-ide-border peer-checked:bg-ide-accent peer-checked:border-ide-accent transition-colors" />
                <span className="absolute left-0.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white transition-transform peer-checked:translate-x-3" />
              </label>
            </div>
            {appVersion && (
              <div className="w-full px-3 py-1.5 text-sm text-ide-text flex items-center gap-2">
                <Info size={14} className="text-ide-text-muted" />
                <span className="text-ide-text-muted">v{appVersion}</span>
              </div>
            )}
            <div className="w-full px-3 py-1.5 text-sm text-ide-text flex items-center gap-2">
              <Languages size={14} className="text-ide-text-muted" />
              <span>{t('Language')}</span>
              <div className="ml-auto inline-flex items-center rounded bg-ide-hover overflow-hidden">
                <button
                  className={`px-2 py-0.5 text-[11px] transition-colors ${lang === 'zh' ? 'bg-ide-accent text-white' : 'text-ide-text-muted hover:text-ide-text'}`}
                  onClick={() => setLang('zh')}
                >中</button>
                <button
                  className={`px-2 py-0.5 text-[11px] transition-colors ${lang === 'en' ? 'bg-ide-accent text-white' : 'text-ide-text-muted hover:text-ide-text'}`}
                  onClick={() => setLang('en')}
                >EN</button>
              </div>
            </div>
          </div>
        )}
      </div>
      )}
      {botsSection}

      <div className="group mx-2 mt-1 h-7 pl-2 pr-1.5 flex items-center text-sm font-medium text-ide-text-muted select-none">
        <button onClick={toggleProjectsCollapsed} className="flex items-center gap-1.5 hover:text-ide-text transition-colors">
          <span className="shrink-0 w-4 h-4 flex items-center justify-center">
            {projectsCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          </span>
          <span>{t('Projects')}</span>
        </button>
        {projectsCollapsed && sessionGroups.length > 0 && (
          <span className="section-head__count ml-1.5">{sessionGroups.length}</span>
        )}
        <div className="flex-1" />
        <button
          onClick={() => onCreateSession(termType)}
          title={t('New Session')}
          className="hidden group-hover:flex w-5 h-5 rounded-md items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <Plus size={13} />
        </button>
      </div>

      {/* Session List */}
      <div className="flex-1 min-h-0 mx-2 mb-2 mt-1 overflow-hidden flex flex-col rounded-lg session-panel__list-wrapper">
        {!projectsCollapsed && (
        <div className="flex-1 min-h-0 overflow-y-auto pb-2 relative session-panel__list"
          onDragOver={(e) => {
            if (dragGroupIndex !== null && sessionGroups.length > 0) {
              e.preventDefault()
              e.stopPropagation()
              const idx = computeGroupDropIndex(e.clientY)
              setDropGroupIndex(idx)
              if (idx < sessionGroups.length) {
                const el = groupRefs.current[idx]
                if (el) {
                  const listRect = e.currentTarget.getBoundingClientRect()
                  setGroupMarkerTop(Math.max(2, el.getBoundingClientRect().top - listRect.top - 7))
                }
              } else {
                setGroupMarkerTop(null)
              }
            }
          }}
          onDrop={(e) => {
            if (dragGroupIndex !== null && dragGroupIndex !== sessionGroups.length) {
              e.preventDefault()
              e.stopPropagation()
              const targetIdx = dropGroupIndex !== null ? dropGroupIndex : sessionGroups.length
              const toIdx = targetIdx > dragGroupIndex ? targetIdx - 1 : targetIdx
              onReorderGroup?.(dragGroupIndex, toIdx)
            }
            clearDragState()
          }}
          onContextMenu={handleEmptyAreaContextMenu}
        >
        {sessionGroups.map((group, gi) => renderGroupCard(group, gi))}
        {dropGroupIndex !== null && dropGroupIndex === sessionGroups.length && dropGroupIndex !== dragGroupIndex && (
          <div className="session-drop-tail mt-1" />
        )}
        {dropGroupIndex !== null && dropGroupIndex < sessionGroups.length && dropGroupIndex !== dragGroupIndex && groupMarkerTop !== null && (
          <div className="group-drop-overlay" style={{ top: groupMarkerTop }} />
        )}
        {/* 悬停列表空白处才浮出：新建工作区（虚线框），占位常在避免 hover 时列表跳动；显隐判定见 globals.css */}
        {(sessionGroups.length > 0 || emptySessionGroups.length > 0) && (
          <div className="session-panel__new-workspace pt-2 transition-opacity">
            <div className="h-8 flex items-stretch rounded-lg border border-dashed border-ide-border hover:border-ide-accent overflow-hidden transition-colors">
              <button
                onClick={() => onCreateSession(termType)}
                className="flex-1 min-w-0 flex items-center justify-center gap-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
              >
                <FolderPlus size={14} />
                {t('New')}
              </button>
              <button
                onClick={async () => {
                  const limited = await onTidyAllSessions?.()
                  setLimitedGroups(new Set(limited ?? []))
                }}
                className="flex-1 min-w-0 flex items-center justify-center gap-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover border-l border-dashed border-ide-border transition-colors"
                title={t('Sort by latest reply (newest first) and clean sessions still using default names')}
              >
                {tidyIcon}
                {t('Tidy Up')}
              </button>
            </div>
          </div>
        )}
        </div>
      )}

      {/* Custom Commands */}
      <CustomCommands ref={commandsRef} onExecuteCommand={onExecuteCommand} onInitCommand={onInitCommand} onPipeCommand={onPipeCommand} />

      {sshSessions.length > 0 && (
        <>
          <div className="group mt-1 mb-1 h-7 pl-2 pr-1.5 flex items-center text-sm font-medium text-ide-text-muted select-none shrink-0">
            <button onClick={toggleRemoteCollapsed} className="flex items-center gap-1.5 hover:text-ide-text transition-colors">
              <span className="shrink-0 w-4 h-4 flex items-center justify-center">
                {remoteCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              </span>
              <span>{t('Remote')}</span>
            </button>
            {remoteCollapsed && (
              <span className="section-head__count ml-1.5">{sshSessions.length}</span>
            )}
            <div className="ml-auto flex items-center gap-0.5">
              <button
                onClick={() => onTidyOthers?.([])}
                className="hidden group-hover:flex w-5 h-5 rounded-md items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
                title={t('Sort SSH sessions by time')}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 shrink-0">
                  <path d="M4 6h16" />
                  <path d="M4 12h10" />
                  <path d="M4 18h6" />
                </svg>
              </button>
              <button
                onClick={() => onCreateSshSession?.()}
                className="hidden group-hover:flex w-5 h-5 rounded-md items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
                title={t('New Workspace')}
              >
                <Plus size={13} />
              </button>
            </div>
          </div>
          {!remoteCollapsed && (
            <div className="max-h-[45%] shrink-0 min-h-0 overflow-y-auto flex flex-col pb-1 session-panel__list session-panel__empty-groups">
              <div className="session-group">
                {sshSessions.map((session) => renderSessionItem(session, SESSION_ROW_OPTS))}
              </div>
            </div>
          )}
        </>
      )}

      {emptySessionGroups.length > 0 && (
        <>
          <div className="group mt-1 h-7 pl-2 pr-1.5 flex items-center text-sm font-medium text-ide-text-muted select-none shrink-0">
            <button onClick={toggleOtherCollapsed} className="flex items-center gap-1.5 hover:text-ide-text transition-colors">
              <span className="shrink-0 w-4 h-4 flex items-center justify-center">
                {otherCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              </span>
              <span>{t('Others')}</span>
            </button>
            {otherCollapsed && (
              <span className="section-head__count ml-1.5">{emptySessionGroups.length}</span>
            )}
            <button
              onClick={() => onTidyOthers?.(emptySessionGroups.map(g => g.cwd))}
              className="ml-auto hidden group-hover:flex w-5 h-5 rounded-md items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
              title={t('Close empty folders')}
            >
              {tidyIcon}
            </button>
          </div>
          {!otherCollapsed && (
            <div className="mb-2 max-h-[45%] shrink-0 min-h-0 overflow-y-auto flex flex-col pb-2 session-panel__list session-panel__empty-groups">
              {emptySessionGroups.map(group => renderGroupCard(group, null))}
            </div>
          )}
        </>
      )}

      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          ref={ctxMenuPos.ref}
          className="fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1 z-50 min-w-[140px] overflow-y-auto"
          style={ctxMenuPos.style}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className="relative"
            onMouseEnter={(e) => {
              if (menuInitCmds.length === 0) return
              const session = sessions.find(s => s.id === contextMenu.sessionId)
              if (!session) return
              if (cloneSubmenuTimerRef.current) { clearTimeout(cloneSubmenuTimerRef.current); cloneSubmenuTimerRef.current = null }
              const r = e.currentTarget.getBoundingClientRect()
              setCloneSubmenu({ x: r.right + 4, y: r.top, sessionId: session.id, cwd: session.cwd, shell: session.shell, initCommands: menuInitCmds })
            }}
            onMouseLeave={() => {
              cloneSubmenuTimerRef.current = setTimeout(() => setCloneSubmenu(null), 150)
            }}
          >
            <button
              className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
              onClick={() => {
                const session = sessions.find(s => s.id === contextMenu.sessionId)
                if (session) {
                  onCloneSession(session.id, session.cwd, session.shell)
                }
                setContextMenu(null)
                setCloneSubmenu(null)
              }}
            >
              <Copy size={14} className="text-ide-text-muted" />
              <span>{t('Clone')}</span>
              {menuInitCmds.length > 0 && (
                <ChevronRight size={14} className="ml-auto text-ide-text-muted" />
              )}
            </button>
            {cloneSubmenu && cloneSubmenu.sessionId === contextMenu.sessionId && (
              <div
                className="fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1 z-50 min-w-[140px]"
                ref={cloneSubmenuPos.ref}
                style={cloneSubmenuPos.style}
                onMouseEnter={() => {
                  if (cloneSubmenuTimerRef.current) { clearTimeout(cloneSubmenuTimerRef.current); cloneSubmenuTimerRef.current = null }
                }}
                onMouseLeave={() => {
                  setCloneSubmenu(null)
                }}
              >
                {cloneSubmenu.initCommands.map(cmd => (
                  <button
                    key={cmd.id}
                    className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
                    onClick={() => {
                      if (onCloneWithInit) {
                        onCloneWithInit(cloneSubmenu.sessionId, cloneSubmenu.cwd, cloneSubmenu.shell, cmd.command)
                      }
                      setContextMenu(null)
                      setCloneSubmenu(null)
                    }}
                  >
                    <MessageSquarePlus size={14} className="text-ide-accent" />
                    <span className="truncate max-w-[180px]">{cmd.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
            onClick={() => {
              const session = sessions.find(s => s.id === contextMenu.sessionId)
              if (session) startRename(session)
            }}
          >
            <EditIcon size={14} className="text-ide-text-muted" />
            <span>{t('Rename')}</span>
          </button>
          <div className="border-t border-ide-border my-1" />
          {menuSession?.kind === 'terminal' && (
            <button
              className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
              onClick={() => {
                if (menuSession && menuSession.kind === 'terminal') onSplitSession?.(menuSession.id)
                setContextMenu(null)
                setCloneSubmenu(null)
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5 text-ide-text-muted shrink-0">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M3 9h18" />
              </svg>
              <span>{t('Split')}</span>
            </button>
          )}
          {onResetCache && menuSession?.kind === 'terminal' && (
            <button
              className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
              onClick={() => {
                onResetCache(contextMenu.sessionId)
                setContextMenu(null)
              }}
            >
              <RotateCcw size={14} className="text-ide-text-muted" />
              <span>{t('Clear Screen')}</span>
            </button>
          )}
          <button
            className={`w-full px-3 py-1.5 text-left text-sm flex items-center gap-2 ${schedTasks[contextMenu.sessionId] ? 'text-ide-accent bg-ide-accent/15 hover:bg-ide-accent/25' : 'text-ide-text hover:bg-ide-hover'}`}
            title={t('Scheduled')}
            onClick={() => {
              const session = sessions.find(s => s.id === contextMenu.sessionId)
              if (session) openSchedModal(session.id)
              setContextMenu(null)
            }}
          >
            <Clock size={14} className={schedTasks[contextMenu.sessionId] ? 'text-ide-accent' : 'text-ide-text-muted'} />
            <span>{t('Sched')}</span>
          </button>
          <button
            className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
            onClick={() => {
              setAppendCmdSessionId(contextMenu.sessionId)
              setAppendCmdDraft('')
              setAppendCmdTimes(1)
              appendCmdAnchorYRef.current = contextMenu.y
              setShowAppendCmdModal(true)
              setContextMenu(null)
            }}
          >
            {hourglassSvg}
            <span>{t('Append')}</span>
          </button>
          <button
            className="w-full px-3 py-1.5 text-left text-sm text-ide-danger hover:bg-ide-hover flex items-center gap-2"
            onClick={() => {
              onCloseSession(contextMenu.sessionId)
              setContextMenu(null)
            }}
          >
            <X size={14} className="text-ide-danger" />
            <span>{t('Close')}</span>
          </button>
        </div>
      )}

      {/* Emoji Picker Menu（session）/ Pixel Sprite Picker（cwd） */}
      {emojiMenu && (() => {
        if (!('sessionId' in emojiMenu)) {
          const cwd = emojiMenu.cwd
          const activeSprite = pixelMascot(cwd, cwdMascots[cwd])
          const current = activeSprite.name
          const currentColor = cwdMascotColors[cwd] ?? ''
          const overrideColor = mascotColorValue(currentColor)
          return (
            <div
              ref={emojiMenuPos.ref}
              className="fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1.5 px-1.5 z-50 max-h-[300px] overflow-y-auto w-[284px]"
              style={emojiMenuPos.style}
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation() }}
            >
              <div className="px-0.5 pb-1.5 mb-1 border-b border-ide-border">
                <input
                  autoFocus
                  type="text"
                  defaultValue={cwdAliases[cwd] ?? ''}
                  placeholder={dirNameOf(cwd)}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      setCwdAlias(cwd, (e.target as HTMLInputElement).value.trim())
                      setEmojiMenu(null)
                    }
                    if (e.key === 'Escape') setEmojiMenu(null)
                  }}
                  onBlur={(e) => setCwdAlias(cwd, e.target.value.trim())}
                  className="w-full bg-ide-bg border border-ide-border focus:border-ide-accent rounded px-1.5 py-1 text-xs text-ide-text outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-0.5">
                {PIXEL_MASCOTS.map(mascot => (
                  <button
                    key={mascot.name}
                    title={mascot.name}
                    className={`grid size-6 place-items-center rounded hover:bg-ide-hover transition-colors${current === mascot.name ? ' bg-ide-accent/20 ring-1 ring-ide-accent' : ''}`}
                    onClick={() => setCwdMascot(cwd, mascot.name)}
                  >
                    <PixelMascot seed={cwd} name={mascot.name} color={overrideColor} className="size-3.5" />
                  </button>
                ))}
              </div>
              <div className="border-t border-ide-border mt-1 pt-1">
                {(() => {
                  const colorSwatch = (color: { name: string; value: string }) => (
                    <button
                      key={color.name}
                      title={color.name}
                      className={`grid size-6 place-items-center rounded hover:bg-ide-hover transition-colors${currentColor === color.name ? ' bg-ide-accent/20 ring-1 ring-ide-accent' : ''}`}
                      onClick={() => setCwdMascotColor(cwd, currentColor === color.name ? '' : color.name)}
                    >
                      <span className="size-3 rounded-sm" style={{ background: color.value }} />
                    </button>
                  )
                  return (
                    <>
                      <div className="flex items-center gap-0.5">
                        <button
                          title={t('Default color')}
                          className={`grid size-6 place-items-center rounded hover:bg-ide-hover transition-colors${currentColor === '' ? ' bg-ide-accent/20 ring-1 ring-ide-accent' : ''}`}
                          onClick={() => setCwdMascotColor(cwd, '')}
                        >
                          <span className="grid size-3.5 place-items-center rounded-full border border-dashed border-ide-text-muted">
                            <span className="size-2 rounded-full" style={{ background: activeSprite.color }} />
                          </span>
                        </button>
                        {PIXEL_MASCOT_THEME_COLORS.map(colorSwatch)}
                      </div>
                      <div className="flex items-center gap-0.5 mt-0.5">{PIXEL_MASCOT_FIXED_COLORS.map(colorSwatch)}</div>
                    </>
                  )
                })()}
              </div>
            </div>
          )
        }
        const pickSession = sessions.find(s => s.id === emojiMenu.sessionId)
        const ov = pickSession?.emoji
        const pick = (v: string | undefined) => {
          onSetSessionEmoji?.(emojiMenu.sessionId, v)
          setEmojiMenu(null)
        }
        const cellCls = (active: boolean) => `w-8 h-8 rounded flex items-center justify-center text-base hover:bg-ide-hover transition-colors${active ? ' bg-ide-accent/20 ring-1 ring-ide-accent' : ''}`
        return (
          <div
            ref={emojiMenuPos.ref}
            className="fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1.5 px-1.5 z-50 w-[248px] max-h-[260px] overflow-y-auto"
            style={emojiMenuPos.style}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation() }}
          >
            <div className="grid grid-cols-7 gap-0.5">
              <button title={t('Type Icon')} className={cellCls(ov === undefined)} onClick={() => pick(undefined)}>
                {pickSession ? (isSshSession(pickSession) ? <SshIcon size={14} /> : renderKindIcon(pickSession.kind, pickSession.aiBackend)) : null}
              </button>
              <button title={t('Blank')} className={cellCls(ov === ICON_NONE)} onClick={() => pick(ICON_NONE)}>
                <span className="w-3.5 h-3.5 rounded-sm border border-dashed border-ide-text-muted" />
              </button>
              {sessionEmojis.map(em => (
                <button key={em} title={em} className={cellCls(ov === em)} onClick={() => pick(em)}>{em}</button>
              ))}
            </div>
          </div>
        )
      })()}

      {/* Empty Area Context Menu — recent directories */}
      {emptyAreaMenu && (() => {
        const activeSession = sessions.find(s => s.id === activeSessionId)
        return (
        <div
          ref={emptyMenuPos.ref}
          className="fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1 z-50 min-w-[200px] overflow-y-auto"
          style={emptyMenuPos.style}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
            onClick={() => {
              if (activeSession && onNewSessionHere) onNewSessionHere(activeSession.cwd, 'term', activeSession.sshConnectionId)
              else onCreateSession(termType)
              setEmptyAreaMenu(null)
            }}
          >
            {renderModeIcon('term')}
            {t('New Terminal')}
          </button>
          <button
            className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2"
            onClick={() => {
              commandsRef.current?.openCreateModal()
              setEmptyAreaMenu(null)
            }}
          >
            <ScrollText size={14} className="text-ide-text-muted" />
            {t('Custom Command')}
          </button>
          {recentDirs.length > 0 && (
            <>
              <div className="border-t border-ide-border my-1" />
              <div className="flex items-center justify-between px-3 py-1">
                <span className="text-[11px] text-ide-text-muted uppercase tracking-wider">{t('Recent Directories')}</span>
                <button
                  onClick={() => {
                    for (const d of favCwds) onNewSessionHere?.(d, newMode)
                    setEmptyAreaMenu(null)
                  }}
                  disabled={favCwds.length === 0}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded text-[11px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <RotateCcw className="size-3" />
                  {t('Restore Selected')}
                </button>
              </div>
              {[...recentDirs]
                .sort((a, b) => Number(cwdStore.isFav(b)) - Number(cwdStore.isFav(a)))
                .map(dir => {
                  const isFav = cwdStore.isFav(dir)
                  return (
                    <div
                      key={dir}
                      className="w-full px-3 py-1.5 text-left text-sm text-ide-text hover:bg-ide-hover flex items-center gap-2 group"
                    >
                      <button
                        className={`w-3.5 h-3.5 shrink-0 flex items-center justify-center transition-colors ${isFav ? 'text-ide-accent' : 'text-ide-text-muted/70 hover:text-ide-text-muted'}`}
                        onClick={(e) => { e.stopPropagation(); cwdStore.toggleFav(dir) }}
                        title={t('Favorite')}
                      >
                        <Star className="w-3.5 h-3.5" fill={isFav ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        className="flex items-center gap-2 truncate flex-1 cursor-pointer bg-transparent border-none text-inherit text-sm p-0"
                        onClick={() => {
                          onNewSessionHere?.(dir, newMode)
                          setEmptyAreaMenu(null)
                        }}
                      >
                        <span className="truncate">{dir}</span>
                      </button>
                      {isFav ? (
                        <span className="w-4 h-4 shrink-0 -mr-1" aria-hidden="true" />
                      ) : (
                        <button
                          className="opacity-0 group-hover:opacity-100 w-4 h-4 rounded text-ide-text-muted hover:text-ide-danger hover:bg-ide-hover flex items-center justify-center shrink-0 transition-all -mr-1"
                          onClick={(e) => { e.stopPropagation(); cwdStore.removeRecentDir(dir) }}
                          title={t('Remove')}
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3">
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                      )}
                    </div>
                  )
                })}
            </>
          )}
        </div>
        )
      })()}

      {/* History Hover Popover */}
      {hoverPreview && (() => {
        const cmds = commandHistory[hoverPreview.sessionId] || []
        const displayed = cmds.slice(-30)
        const hoverSess = sessions.find(s => s.id === hoverPreview.sessionId)
        return (
          <div
            ref={hoverPreviewPos.ref}
            className="fixed z-50 bg-ide-bg rounded-lg overflow-hidden shadow-2xl w-80 max-h-64 flex flex-col border border-ide-border"
            style={{ left: hoverPreviewPos.style.left, top: hoverPreviewPos.style.top }}
            onMouseEnter={() => { clearTimer(hoverTimerRef) }}
            onMouseLeave={() => {
              clearTimer(hoverTimerRef)
              hoverTimerRef.current = setTimeout(() => setHoverPreview(null), 300)
            }}
          >
            <div className="flex items-center gap-1.5 px-3 py-1 border-b border-ide-border shrink-0 bg-ide-sidebar min-w-0">
              <span className="text-xs font-medium text-ide-text min-w-0 line-clamp-2">{hoverSess?.name || t('Cmd')}</span>
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {hoverSess?.kind === 'gui' ? (
                <HoverTurnRows
                  sessionId={hoverSess.id}
                  commandsRef={commandsRef}
                  onPick={(turnIdx) => onRevealUserTurn?.(hoverSess.id, turnIdx)}
                />
              ) : cmds.length === 0 ? (
                <div className="px-3 py-4 text-xs text-ide-text-muted text-center">
                  {t('No commands yet')}
                </div>
              ) : (
                displayed.map((cmd, i) => (
                  <HoverPopoverRow
                    key={`hp-${i}`}
                    no={cmds.length - displayed.length + i + 1}
                    text={cmd}
                    commandsRef={commandsRef}
                  />
                ))
              )}
            </div>
          </div>
        )
      })()}

      {/* New Session Preference Modal */}
      {showNewModeModal && createPortal(
        <ModalOverlay onClose={() => setShowNewModeModal(false)}>
          <div className="bg-ide-bg border border-ide-border rounded-lg shadow-2xl w-[320px] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-ide-border shrink-0">
              <span className="text-sm font-semibold text-ide-text flex items-center gap-1.5"><Heart className="size-3.5" />{t('Preference')}</span>
              <button
                className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors text-sm leading-none"
                onClick={() => setShowNewModeModal(false)}
              >
                ×
              </button>
            </div>
            <div className="p-1.5">
              {(['term', 'gui', 'pi'] as SessionMode[]).map(mode => (
                <button
                  key={mode}
                  className="w-full px-3 py-2 text-left text-sm text-ide-text hover:bg-ide-hover rounded flex items-center gap-2"
                  onClick={() => {
                    pickNewMode(mode)
                    setShowNewModeModal(false)
                  }}
                >
                  {renderModeIcon(mode)}
                  <span>{t(MODE_LABELS[mode])}</span>
                  <span className="ml-auto flex items-center">
                    {newMode === mode ? <Check size={14} className="text-ide-accent shrink-0" /> : <span className="w-3.5 h-3.5 shrink-0" />}
                  </span>
                </button>
              ))}
            </div>
            <p className="px-4 pb-3 text-[11px] text-ide-text-muted">{t('Default type for the New Session button and history restore')}</p>
          </div>
        </ModalOverlay>
      , document.body)}

      {/* Keyboard Shortcuts Modal */}
      {showShortcuts && createPortal(
        <ModalOverlay onClose={() => setShowShortcuts(false)}>
          <div className="bg-ide-bg border border-ide-border rounded-lg shadow-2xl w-[420px] max-h-[70vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-ide-border shrink-0">
              <span className="text-sm font-semibold text-ide-text flex items-center gap-1.5"><Keyboard className="size-3.5" />{t('Keyboard Shortcuts')}</span>
              <button
                className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors text-sm leading-none"
                onClick={() => setShowShortcuts(false)}
              >
                ×
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <SettingsPanel />
            </div>
          </div>
        </ModalOverlay>
      , document.body)}

      {/* File Filter Rules Modal */}
      {showFileFilterRules && createPortal(
        <ModalOverlay onClose={() => setShowFileFilterRules(false)}>
          <div className="bg-ide-bg border border-ide-border rounded-lg shadow-2xl w-[420px] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-ide-border shrink-0">
              <span className="text-sm font-semibold text-ide-text flex items-center gap-1.5"><Filter className="size-3.5" />{t('File Filter Rules')}</span>
              <button
                className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors text-sm leading-none"
                onClick={() => setShowFileFilterRules(false)}
              >
                ×
              </button>
            </div>
            <div className="p-3">
              <p className="text-xs text-ide-text-muted mb-2">{t('Skip directories matching these names. One per line.')}</p>
              <textarea
                className="w-full h-48 bg-ide-bg border border-ide-border rounded px-3 py-2 text-sm text-ide-text font-mono focus:border-ide-accent focus:outline-none resize-none"
                value={fileFilterRulesDraft}
                onChange={(e) => setFileFilterRulesDraft(e.target.value)}
                placeholder=".git&#10;node_modules&#10;dist&#10;build"
              />
              <div className="flex justify-between gap-2 mt-3">
                <button
                  className="px-3 py-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded transition-colors"
                  onClick={() => setFileFilterRulesDraft(DEFAULT_FILTER_RULES.join('\n'))}
                >
                  {t('Reset Defaults')}
                </button>
                <div className="flex gap-2">
                <button
                  className="px-3 py-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded transition-colors"
                  onClick={() => setShowFileFilterRules(false)}
                >
                  {t('Cancel')}
                </button>
                <button
                  className="px-3 py-1.5 text-xs bg-ide-accent hover:bg-ide-accent-hover text-white rounded transition-colors"
                  onClick={() => {
                    const rules = fileFilterRulesDraft.split('\n').map(s => s.trim()).filter(Boolean)
                    setFileFilterRules(rules)
                    saveFilterRules(rules)
                    setShowFileFilterRules(false)
                    window.dispatchEvent(new CustomEvent('file-filter-rules-changed'))
                  }}
                >
                  {t('Save')}
                </button>
                </div>
              </div>
            </div>
          </div>
        </ModalOverlay>
      , document.body)}


      {createPortal(<AppearancePanel
        open={showAppearance}
        onClose={() => setShowAppearance(false)}
        capsuleTabs={capsuleTabs}
        onToggleCapsuleTabs={onToggleCapsuleTabs}
        showAppInfo={showAppInfo}
        onToggleShowAppInfo={onToggleShowAppInfo}
        inlineDiff={inlineDiff}
        onToggleInlineDiff={onToggleInlineDiff}
        wordWrap={wordWrap}
        onToggleWordWrap={onToggleWordWrap}
        diffSplitRatio={diffSplitRatio}
        onSetDiffSplitRatio={onSetDiffSplitRatio}
        editorFontSize={editorFontSize}
        onAdjustEditorFontSize={onAdjustEditorFontSize}
        fontFamily={fontFamily}
        onSetFontFamily={onSetFontFamily}
        uiFontFamily={uiFontFamily}
        onSetUiFontFamily={onSetUiFontFamily}
        termFontFamily={termFontFamily}
        onSetTermFontFamily={onSetTermFontFamily}
        terminalFontSize={terminalFontSize}
        onAdjustTerminalFontSize={onAdjustTerminalFontSize}
        cgEnabled={cgEnabled}
        onToggleCgEnabled={onToggleCgEnabled}
        idleSound={idleSound}
        onToggleIdleSound={onToggleIdleSound}
        lspLangs={lspLangs}
        onToggleLspLang={onToggleLspLang}
        lspMultiDef={lspMultiDef}
        onSetLspMultiDef={onSetLspMultiDef}
        lspIdleKill={lspIdleKill}
        onToggleLspIdleKill={onToggleLspIdleKill}
        sessionEmojis={sessionEmojis}
        onSetSessionEmojis={(arr) => { setSessionEmojis(arr); saveSessionEmojis(arr) }}
        defaultSessionIcon={defaultIcon}
        onSetDefaultSessionIcon={handleSetDefaultIcon}
        onResetUiStyle={onResetUiStyle}
        onCreateSessionAt={onCreateSessionAt}
      />, document.body)}

      {/* CLI Configuration Modal — Shell Type + AI CLI Command */}
      {showCliConfigModal && createPortal(
        <ModalOverlay onClose={() => setShowCliConfigModal(false)}>
          <div className="relative bg-ide-bg border border-ide-border rounded-lg shadow-2xl w-[440px] h-[440px] max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-9 py-3 border-b border-ide-border shrink-0">
              <span className="text-sm font-semibold text-ide-text flex items-center gap-1.5"><Bot className="size-3.5" />{t('CLI Configuration')}</span>
              <div className="flex items-center gap-1">
                <button
                  className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors mr-1"
                  title={t('Refresh Env')}
                  onClick={handleRefreshEnv}
                >
                  <RotateCcw className="size-3" />
                </button>
                <button
                  className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors text-sm leading-none"
                  onClick={() => setShowCliConfigModal(false)}
                >
                  ×
                </button>
              </div>
            </div>
            <div className="flex items-center px-9 pt-3 shrink-0">
              <div className="flex items-center rounded-lg bg-ide-hover p-0.5">
                {CLI_CONFIG_TABS.map((id) => {
                  const active = cliConfigTab === id
                  return (
                    <button
                      key={id}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${active ? 'bg-ide-accent/15 text-ide-accent' : 'text-ide-text-muted hover:text-ide-text'}`}
                      onClick={() => setCliConfigTab(id)}
                    >
                      {renderModeIcon(id, active ? 'text-ide-accent' : 'text-ide-text-muted')}
                      <span>{t(MODE_LABELS[id])}</span>
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="px-9 py-4 flex flex-col gap-4 flex-1 min-h-0 overflow-y-auto">
              {cliConfigTab === 'term' && (<>
              {/* Shell Type */}
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Shell Type')}</span>
                <select
                  value={termType}
                  onChange={(e) => {
                    const val = e.target.value
                    setTermType(val)
                    setMainShellType(val)
                  }}
                  className="w-full px-3 py-2 text-sm bg-ide-sidebar border border-ide-border rounded text-ide-text focus:outline-none focus:border-ide-accent/60"
                >
                  {shellOptions.map((tt) => (
                    <option key={tt.value} value={tt.value}>{tt.label}</option>
                  ))}
                </select>
              </label>
              {/* Aux Shell Type */}
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Aux Shell Type')}</span>
                <select
                  value={auxTermType}
                  onChange={(e) => {
                    const val = e.target.value
                    setAuxTermType(val)
                    setAuxShellType(val)
                  }}
                  className="w-full px-3 py-2 text-sm bg-ide-sidebar border border-ide-border rounded text-ide-text focus:outline-none focus:border-ide-accent/60"
                >
                  {shellOptions.map((tt) => (
                    <option key={tt.value} value={tt.value}>{tt.label}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Default Agent')}</span>
                <input
                  type="text"
                  value={defaultAgentDraft}
                  onChange={(e) => setDefaultAgentDraft(e.target.value)}
                  onBlur={() => {
                    const val = defaultAgentDraft.trim()
                    setDefaultAgent(val)
                    try { localStorage.setItem('vibe-ide-default-agent', val) } catch {}
                  }}
                  placeholder={t('Optional. Auto-run on new session (empty = disabled)')}
                  className="w-full px-3 py-2 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
              </label>
              {onToggleForceDomRenderer && (
                <CliConfigToggle labelKey="Force DOM Renderer" descKey="Disable WebGL terminal renderer, fall back to DOM/canvas. Restart terminal session to take effect."
                  checked={forceDomRenderer} onChange={onToggleForceDomRenderer} />
              )}
              </>)}
              {cliConfigTab === 'gui' && (<>
              {/* AI CLI Command */}
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Claude Code CLI')}</span>
                <input
                  type="text"
                  value={cliCommandDraft}
                  onChange={(e) => setCliCommandDraft(e.target.value)}
                  onBlur={() => {
                    const val = cliCommandDraft.trim()
                    setCliCommand(val)
                    try { localStorage.setItem('vibe-ide-ai-cli-command', val) } catch {}
                  }}
                  placeholder="可选: openclaude, opencc, codeagent"
                  className="w-full px-3 py-2 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
              </label>
              {/* AI Config Dir */}
              <label className="flex flex-col gap-1">
                <span className="flex items-center justify-between">
                  <span className="text-xs text-ide-text-muted">{t('Claude Config Dir')}</span>
                  <span className="flex items-center gap-1">
                    <button
                      type="button"
                      title={`在 vibe ide 打开 ${resolvedConfigDir}`}
                      onClick={openConfigDir}
                      className="text-xs text-ide-text-muted/60 hover:text-ide-accent transition-colors"
                    >
                      <FolderOpen size={13} className="inline-block align-[-1px]" />
                    </button>
                    <button
                      type="button"
                      title={`在 vibe ide 打开 ${resolvedConfigDir}`}
                      onClick={openConfigDir}
                      className="text-xs text-ide-text-muted/60 hover:text-ide-accent transition-colors"
                    >{t('Current')}</button>
                  </span>
                </span>
                <input
                  type="text"
                  value={cliConfigDirDraft}
                  onChange={(e) => setCliConfigDirDraft(e.target.value)}
                  onBlur={() => {
                    const val = cliConfigDirDraft.trim()
                    setCliConfigDir(val)
                    try { localStorage.setItem('vibe-ide-ai-config-dir', val) } catch {}
                  }}
                  placeholder="可选: .openclaude, .opencc, .cac"
                  className="w-full px-3 py-2 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
              </label>
              {/* Claude 配置组：多组 model/provider 预设，一键切换写入 ~/.claude/settings.json */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-ide-text-muted">{t('Model Config')}</span>
                  <button
                    onClick={handleClaudeNew}
                    className="text-[11px] text-ide-accent hover:text-ide-accent-hover transition-colors"
                  >+ {t('New')}</button>
                </div>
                {claudeGroups.length === 0 ? (
                  <div className="text-[11px] text-ide-text-muted/60 py-2 text-center border border-dashed border-ide-border rounded">
                    {t('No model config. Click "+ New" to add')}
                  </div>
                ) : (
                  <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                    {claudeGroups.map(g => {
                      const isActive = g.id === activeGroupId
                      return (
                        <div
                          key={g.id}
                          className={`group flex items-center gap-2 px-2 py-1.5 rounded border transition-colors ${isActive ? 'border-ide-accent/60 bg-ide-accent/10' : 'border-ide-border hover:bg-ide-hover/40'}`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-medium text-ide-text truncate">{g.name}</span>
                              {isActive && <span className="text-[10px] text-ide-accent shrink-0">{t('Active')}</span>}
                            </div>
                            <div className="text-[10px] text-ide-text-muted truncate">{groupSummary(g)}</div>
                          </div>
                          <button
                            onClick={() => handleClaudeApply(g)}
                            title={t('Apply (write settings.json, effective after restart)')}
                            className="shrink-0 w-6 h-6 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-accent hover:bg-ide-accent/15 transition-colors"
                          >
                            <Zap size={12} />
                          </button>
                          <button
                            onClick={() => handleClaudeEdit(g)}
                            title={t('Edit')}
                            className="shrink-0 w-6 h-6 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
                          >
                            <EditIcon size={12} />
                          </button>
                          <button
                            onClick={() => handleClaudeDelete(g)}
                            title={t('Delete')}
                            className="shrink-0 w-6 h-6 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-danger hover:bg-ide-hover transition-colors"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
              </>)}
              {cliConfigTab === 'pi' && (<>
              {/* Pi 模型配置组：多组 provider + 模型清单，一键写入 ~/.pi/agent/models.json */}
              <p className="text-[11px] text-ide-text-muted">
                {t('Writes to')}{' '}
                <button
                  type="button"
                  onClick={() => piModelsPath && onOpenRecentFile?.(piModelsPath)}
                  title={piModelsPath}
                  className="text-ide-accent hover:underline cursor-pointer"
                >~/.pi/agent/models.json</button>
                {' · '}{t('effective after pi restarts')}
              </p>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-ide-text-muted">{t('Model Config')}</span>
                  <button
                    onClick={handlePiNew}
                    className="text-[11px] text-ide-accent hover:text-ide-accent-hover transition-colors"
                  >+ {t('New')}</button>
                </div>
                {piGroups.length === 0 ? (
                  <div className="text-[11px] text-ide-text-muted/60 py-2 text-center border border-dashed border-ide-border rounded">
                    {t('No model config. Click "+ New" to add')}
                  </div>
                ) : (
                  <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                    {piGroups.map(g => {
                      const isActive = g.id === piActiveGroupId
                      return (
                        <div
                          key={g.id}
                          className={`group flex items-center gap-2 px-2 py-1.5 rounded border transition-colors ${isActive ? 'border-ide-accent/60 bg-ide-accent/10' : 'border-ide-border hover:bg-ide-hover/40'}`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-medium text-ide-text truncate">{g.providerId}</span>
                              {isActive && <span className="text-[10px] text-ide-accent shrink-0">{t('Active')}</span>}
                            </div>
                            <div className="text-[10px] text-ide-text-muted truncate">{piGroupSummary(g, t('models'))}</div>
                          </div>
                          <button
                            onClick={() => handlePiApply(g)}
                            title={t('Apply (write models.json, effective after pi restarts)')}
                            className="shrink-0 w-6 h-6 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-accent hover:bg-ide-accent/15 transition-colors"
                          >
                            <Zap size={12} />
                          </button>
                          <button
                            onClick={() => handlePiEdit(g)}
                            title={t('Edit')}
                            className="shrink-0 w-6 h-6 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
                          >
                            <EditIcon size={12} />
                          </button>
                          <button
                            onClick={() => handlePiDelete(g)}
                            title={t('Delete')}
                            className="shrink-0 w-6 h-6 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-danger hover:bg-ide-hover transition-colors"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
              </>)}
            </div>
            {(cliConfigTab === 'pi' ? piApplyMsg : claudeApplyMsg) && (
              <div className="absolute left-1/2 -translate-x-1/2 bottom-3 max-w-[90%] px-3 py-1.5 rounded-md bg-ide-hover border border-ide-border shadow-lg text-[11px] text-ide-success break-words">
                {cliConfigTab === 'pi' ? piApplyMsg : claudeApplyMsg}
              </div>
            )}
          </div>
        </ModalOverlay>
      , document.body)}

      {/* Claude 配置组 编辑子弹窗 */}
      {showClaudeGroupEditModal && createPortal(
        <ModalOverlay onClose={() => setShowClaudeGroupEditModal(false)} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50">
          <div className="bg-ide-bg border border-ide-border rounded-lg shadow-2xl w-[460px] max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-ide-border shrink-0">
              <span className="text-sm font-semibold text-ide-text">{editingGroup ? t('Edit Model Config') : t('New Model Config')}</span>
              <button
                className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors text-sm leading-none"
                onClick={() => setShowClaudeGroupEditModal(false)}
              >×</button>
            </div>
            <div className="p-4 flex flex-col gap-3 flex-1 min-h-0 overflow-y-auto">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Name')}</span>
                <input
                  type="text"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  placeholder={t('e.g. Aliyun GLM')}
                  autoFocus
                  className="w-full px-3 py-1.5 text-sm bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
              </label>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-ide-text-muted">{t('Env Variables')}</span>
                  <button
                    onClick={() => setEditEnv(prev => [...prev, { key: '', value: '' }])}
                    className="text-[11px] text-ide-accent hover:text-ide-accent-hover transition-colors"
                  >+ {t('Add')}</button>
                </div>
                <div className="flex flex-col gap-1">
                  {editEnv.map((row, i) => (
                    <div key={i} className="flex items-center gap-1">
                      <input
                        type="text"
                        value={row.key}
                        onChange={e => setEditEnv(prev => prev.map((r, j) => j === i ? { ...r, key: e.target.value } : r))}
                        placeholder="ANTHROPIC_BASE_URL"
                        className="w-[180px] shrink-0 px-2 py-1 text-[11px] font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/40 focus:outline-none focus:border-ide-accent/60"
                      />
                      <input
                        type="text"
                        value={row.value}
                        onChange={e => setEditEnv(prev => prev.map((r, j) => j === i ? { ...r, value: e.target.value } : r))}
                        placeholder={t(CLAUDE_ENV_VALUE_PLACEHOLDERS[row.key.trim()] || 'https://...')}
                        className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/40 focus:outline-none focus:border-ide-accent/60"
                      />
                      <button
                        onClick={() => setEditEnv(prev => prev.filter((_, j) => j !== i))}
                        className="shrink-0 w-5 h-5 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-danger hover:bg-ide-hover transition-colors"
                      ><X size={12} /></button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-4 py-3 border-t border-ide-border shrink-0">
              <button
                className="px-3 py-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded transition-colors"
                onClick={() => setShowClaudeGroupEditModal(false)}
              >{t('Cancel')}</button>
              <button
                className="px-3 py-1.5 text-xs bg-ide-accent hover:bg-ide-accent-hover text-white rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                disabled={!editName.trim()}
                onClick={handleClaudeEditSave}
              >{t('Save')}</button>
            </div>
          </div>
        </ModalOverlay>
      , document.body)}

      {/* Pi 模型配置组 编辑子弹窗 */}
      {showPiGroupEditModal && createPortal(
        <ModalOverlay onClose={() => setShowPiGroupEditModal(false)} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50">
          <div className="bg-ide-bg border border-ide-border rounded-lg shadow-2xl w-[460px] max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-ide-border shrink-0">
              <span className="text-sm font-semibold text-ide-text">{editingPiGroup ? t('Edit Model Config') : t('New Model Config')}</span>
              <button
                className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors text-sm leading-none"
                onClick={() => setShowPiGroupEditModal(false)}
              >×</button>
            </div>
            <div className="p-4 flex flex-col gap-3 flex-1 min-h-0 overflow-y-auto">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Provider ID')}</span>
                <input
                  type="text"
                  value={editProviderId}
                  onChange={e => setEditProviderId(e.target.value)}
                  placeholder={t('e.g. aliyun-token-plan')}
                  autoFocus
                  className="w-full px-3 py-1.5 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Base URL')}</span>
                <input
                  type="text"
                  value={editPiBaseUrl}
                  onChange={e => setEditPiBaseUrl(e.target.value)}
                  placeholder="https://.../v1"
                  className="w-full px-3 py-1.5 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('API Type')}</span>
                <select
                  value={editPiApi}
                  onChange={e => setEditPiApi(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text focus:outline-none focus:border-ide-accent/60"
                >
                  {PI_API_TYPES.map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('API Key')}</span>
                <input
                  type="text"
                  value={editPiApiKey}
                  onChange={e => setEditPiApiKey(e.target.value)}
                  placeholder="$OPENAI_API_KEY"
                  className="w-full px-3 py-1.5 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
              </label>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-ide-text-muted">{t('Models')}</span>
                  <button
                    onClick={() => setEditPiModels(prev => [...prev, { id: '', contextWindow: '', maxTokens: '' }])}
                    className="text-[11px] text-ide-accent hover:text-ide-accent-hover transition-colors"
                  >+ {t('Add')}</button>
                </div>
                {editPiModels.map((row, i) => (
                  <div key={i} className="flex items-center gap-1">
                    <input
                      type="text"
                      value={row.id}
                      onChange={e => setEditPiModels(prev => prev.map((r, j) => j === i ? { ...r, id: e.target.value } : r))}
                      placeholder="deepseek-v3.2"
                      className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/40 focus:outline-none focus:border-ide-accent/60"
                    />
                    <input
                      type="text"
                      value={row.contextWindow}
                      onChange={e => setEditPiModels(prev => prev.map((r, j) => j === i ? { ...r, contextWindow: e.target.value } : r))}
                      placeholder={t('Context Window')}
                      className="w-[92px] shrink-0 px-2 py-1 text-[11px] font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/40 focus:outline-none focus:border-ide-accent/60"
                    />
                    <input
                      type="text"
                      value={row.maxTokens}
                      onChange={e => setEditPiModels(prev => prev.map((r, j) => j === i ? { ...r, maxTokens: e.target.value } : r))}
                      placeholder={t('Max Output')}
                      className="w-[92px] shrink-0 px-2 py-1 text-[11px] font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/40 focus:outline-none focus:border-ide-accent/60"
                    />
                    <button
                      onClick={() => setEditPiModels(prev => prev.filter((_, j) => j !== i))}
                      className="shrink-0 w-5 h-5 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-danger hover:bg-ide-hover transition-colors"
                    ><X size={12} /></button>
                  </div>
                ))}
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Default Model')}</span>
                <input
                  type="text"
                  value={editPiDefaultModel}
                  onChange={e => setEditPiDefaultModel(e.target.value)}
                  placeholder={t('Optional. Leave empty to keep current settings')}
                  className="w-full px-3 py-1.5 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Thinking Level')}</span>
                <select
                  value={editPiThinking}
                  onChange={e => setEditPiThinking(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text focus:outline-none focus:border-ide-accent/60"
                >
                  <option value="">{t('Default')}</option>
                  {PI_THINKING_LEVELS.filter(Boolean).map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 px-4 py-3 border-t border-ide-border shrink-0">
              <button
                className="px-3 py-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded transition-colors"
                onClick={() => setShowPiGroupEditModal(false)}
              >{t('Cancel')}</button>
              <button
                className="px-3 py-1.5 text-xs bg-ide-accent hover:bg-ide-accent-hover text-white rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                disabled={!editProviderId.trim()}
                onClick={handlePiEditSave}
              >{t('Save')}</button>
            </div>
          </div>
        </ModalOverlay>
      , document.body)}

      {/* 追加命令 Modal */}
      {showAppendCmdModal && (
        <ModalOverlay onClose={() => setShowAppendCmdModal(false)} className="fixed inset-0 z-50" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setShowAppendCmdModal(false) } }}>
          <div className="fixed flex flex-col z-[51] w-[230px]" style={{ left: (panelRef.current?.getBoundingClientRect().right ?? 300) + 8, top: appendCmdAnchorYRef.current - 24 }} onClick={e => e.stopPropagation()}>
            <textarea
              className="w-full box-border resize-none max-h-[40vh] px-2 py-1.5 rounded-xl bg-ide-bg border border-ide-border text-ide-text text-[11px] leading-[1.3] outline-none transition-colors duration-[120ms] focus:border-ide-accent/60 placeholder:text-ide-text-muted/60 shadow-[0_2px_6px_rgb(0_0_0_/_0.25)]"
              value={appendCmdDraft}
              onChange={e => setAppendCmdDraft(e.target.value)}
              placeholder={t('Type a command, Enter to send...')}
              rows={3}
              autoFocus
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleSendAppendCmd()
                }
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setShowAppendCmdModal(false)
                }
              }}
            />
            <div className="flex items-center gap-1 mt-1.5 justify-end pr-2">
              <select
                value={appendCmdTimes}
                onChange={e => setAppendCmdTimes(Number(e.target.value))}
                className="px-1 py-0.5 text-xs bg-ide-bg border border-ide-border rounded text-ide-text outline-none focus:border-ide-accent/60"
              >
                {[1, 2, 3, 5, 10].map(n => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
              <span className="text-xs text-ide-text-muted">{t('times send')}</span>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* 关闭工作区确认 */}
      {groupCloseAsk && createPortal(
        <ModalOverlay onClose={() => setGroupCloseAsk(null)} className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50">
          <div
            className="bg-ide-sidebar border border-ide-border rounded-xl p-4 w-[400px] mx-4 shadow-2xl space-y-3"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-sm text-ide-text font-medium truncate">
              {t('Close workspace?')} · {dirNameOf(groupCloseAsk.cwd)}
            </div>
            <div className="text-xs text-ide-text-muted leading-relaxed">
              {t('This closes all {count} sessions in this workspace.').replace('{count}', String(groupCloseAsk.count))}
              <br />
              {t('You can reopen it from Recent Directories by right-clicking the blank area of the session list.')}
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button
                onClick={() => setGroupCloseAsk(null)}
                className="px-3 py-1.5 rounded-md text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
              >
                {t('Cancel')}
              </button>
              <button
                onClick={() => { onCloseGroupSessions?.(groupCloseAsk.cwd); setGroupCloseAsk(null) }}
                className="px-3 py-1.5 rounded-md text-xs text-ide-danger bg-ide-danger/15 border border-ide-danger/40 hover:bg-ide-danger/25 transition-colors"
              >
                {t('Close Workspace')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      , document.body)}

      {/* 定时命令 Modal */}
      {showSchedModal && createPortal(
        <ModalOverlay onClose={() => setShowSchedModal(false)} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50">
          <div className="bg-ide-bg border border-ide-border rounded-lg shadow-2xl w-[340px] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-ide-border shrink-0">
              <span className="text-sm font-semibold text-ide-text flex items-center gap-1.5">⏰ {t('Scheduled Task')}</span>
              <button
                className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors text-sm leading-none"
                onClick={() => setShowSchedModal(false)}
              >×</button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-ide-text-muted">{t('Cron expression')}</span>
                  <button
                    className="w-4 h-4 rounded-full text-ide-text-muted hover:text-ide-text hover:bg-ide-hover flex items-center justify-center transition-colors"
                    title={t('Common cron examples')}
                    onClick={e => { e.preventDefault(); e.stopPropagation(); setShowSchedExamples(v => !v) }}
                  ><HelpCircle size={13} /></button>
                </div>
                {showSchedExamples && (
                  <div className="bg-ide-sidebar border border-ide-border rounded-md shadow-lg py-1 overflow-hidden">
                    {SCHED_EXAMPLES.map(ex => (
                      <button
                        key={ex.cron}
                        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-ide-hover transition-colors"
                        onClick={e => { e.preventDefault(); e.stopPropagation(); setSchedCronDraft(ex.cron); setSchedCronError(''); setShowSchedExamples(false) }}
                      >
                        <span className="font-mono text-xs text-ide-text">{ex.cron}</span>
                        <span className="text-[10px] text-ide-text-muted whitespace-nowrap">{t(ex.desc)}</span>
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  value={schedCronDraft}
                  onChange={e => { setSchedCronDraft(e.target.value); setSchedCronError('') }}
                  placeholder={t('minute hour day month weekday · e.g. */5 * * * *')}
                  className="w-full px-3 py-1.5 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
                {schedCronError && <span className="text-[10px] text-ide-danger">{schedCronError}</span>}
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ide-text-muted">{t('Command')}</span>
                <textarea
                  rows={3}
                  value={schedCmdDraft}
                  onChange={e => setSchedCmdDraft(e.target.value)}
                  placeholder={t('Command to run on schedule')}
                  className="w-full resize-none px-3 py-2 text-sm font-mono bg-ide-sidebar border border-ide-border rounded text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent/60"
                />
              </label>
            </div>
            <div className="flex items-center justify-between px-4 py-3 border-t border-ide-border shrink-0">
              {schedSessionId && schedTasks[schedSessionId] && (
                <button
                  className="px-3 py-1.5 text-xs text-ide-danger hover:bg-ide-danger/10 rounded transition-colors"
                  onClick={handleDeleteSched}
                >{t('Delete')}</button>
              )}
              <div className="flex gap-2 ml-auto">
                <button
                  className="px-3 py-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded transition-colors"
                  onClick={() => setShowSchedModal(false)}
                >{t('Cancel')}</button>
                <button
                  className="px-3 py-1.5 text-xs bg-ide-accent hover:bg-ide-accent-hover text-white rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  disabled={!schedCmdDraft.trim()}
                  onClick={handleSaveSched}
                >{t('Save')}</button>
              </div>
            </div>
          </div>
        </ModalOverlay>
      , document.body)}
    </div>
  )
}))

export default SessionPanel
