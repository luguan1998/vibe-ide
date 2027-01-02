export { ChatMarkdown, StreamingMarkdown } from './markdown'
export { InlineAnnotationInput } from './permissions'
import React, { useState, useCallback, useMemo, useRef, useEffect, useLayoutEffect, forwardRef, useImperativeHandle } from 'react'
import type { AiSessionState, AiPermissionMode, AiGraphNode, BotKind } from '@shared/types'
import { useI18n } from '../../i18n'
import { loadFilterRules } from '../../utils/fileFilter'
import { aiStore, aiLive, useAiSession, useAiLive, useAiStreaming, EMPTY_SESSION, enrichSlashCommands, SLASH_COMMAND_DESCRIPTIONS, readAiCliConfig, takePendingSend } from '../../aiStore'
import { isDefaultSessionName } from '../../sessionRestore'
import { draftStore, useAiDraft, EMPTY_DRAFT, type DraftAttachment } from '../../draftStore'
import { BOT_EXAMPLE_PROMPTS, EXAMPLE_PROMPTS } from '../examplePrompts'
import { ArrowUp, Square, Check, MessageSquarePlus, Plug, GitBranch, Network, X, Plus, Paperclip, Slash, Send, Monitor, Globe, ChevronDown, Copy, FileText, Sparkles, Loader2, Heading, ClipboardList } from 'lucide-react'
import { formatConversationMarkdown, buildSessionDigest } from '../../utils/aiConversationFormatter'
import { toFileUrl } from '../../utils/filePathUtils'
import { StreamingMarkdown } from './markdown'
import { countLines, isLongText, normalizeNewlines, pastedTextTitle } from './longText'
import ConversationGraph from './ConversationGraph'
import { BusyStatus, TodoListPanel, deriveTodoList, findMessageIndexForUserMessage, countContentOccurrencesBefore, MessageList, isRealUserInput, deriveUserTurns, lastRealUserTurnStartAt, currentTurnToolCount, type RevertTurnRef } from './messages'
import TurnRail from './turnRail'
import { AiAskQuestionCard, AiPermissionCard, AiExitPlanModeCard, AiPermErrorBoundary } from './permissions'
import { SlashCommandAutocomplete, MentionAutocomplete, ContextBar, ModelBadge, PiModelBadge, PiThinkingLevelSelector, ModeSelector, PredictionPanel, PREDICT_PROMPT, parsePredictions, getPredictAuto, setPredictAuto, TITLE_PROMPT, parseTitle } from './inputArea'
import type { MentionItem } from './inputArea'
import { ClaudeLogoIcon } from '../ClaudeLogoIcon'
import { PiLogoIcon } from '../PiLogoIcon'
import { BotAvatar } from '../../bots/BotAvatar'
import { BOT_KIND_TAGLINES } from '../../bots/kindMeta'
import { graphArtifactStore } from '../../bots/graphArtifactStore'
import type { AiBackend } from '@shared/types'
import { CONTENT_MAX_W, PANEL_MAX_W, SIDE_GAP_RATIO_DEFAULT, SIDE_GAP_RATIO_MIN, SIDE_GAP_RATIO_MAX, SIDE_GAP_MIN_PX, CONTENT_MIN_W, CONTENT_W_FALLBACK, MSG_GAP } from './layout'
import { EditIcon } from '../EditIcon'
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico)$/i
const isImageFile = (f: File) => f.type.startsWith('image/') || IMAGE_EXT_RE.test(f.name)

function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`
  if (n < 1000000) return `${(n / 1000).toFixed(1)} kB`
  return `${(n / 1000000).toFixed(1)} MB`
}

interface AiTabProps {
  activeSessionId: string | null
  workspacePath: string | null
  sessionName?: string
  isActive: boolean
  autoApprove: boolean
  permissionMode: AiPermissionMode
  variant?: 'session' | 'bot'
  bot?: { id: string; kind: BotKind; soul: string; name?: string }
  botHeader?: React.ReactNode
  botAvatar?: string
  cwdSelector?: React.ReactNode
  quickPrompts?: { label: string; prompt: string }[]
  botPromptActions?: { label: string; onClick: () => void }[]
  onPermissionModeChange: (mode: AiPermissionMode) => void
  backend: AiBackend
  onViewAi: () => void
  onRenameSession: (name: string, force?: boolean) => void
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'diff' | 'edit') => void
  onRestoreSession?: (info: import('@shared/types').BotSessionRestoreInfo) => void | Promise<void>
  onForkSession?: (target: RevertTurnRef, occurrence: number) => void
  onGraphForkSend?: (node: AiGraphNode, text: string) => Promise<boolean>
  onGraphSendToBranch?: (claudeSessionId: string, cwd: string, text: string) => boolean
  onGraphOpenBranch?: (claudeSessionId: string, cwd: string) => void
  onGraphForkWorktree?: (node: AiGraphNode) => Promise<string | null>
  // 图开着与否提升到 App：分支=会话，切分支必然切会话，状态放本组件就会随实例一起消失
  graphOpen?: boolean
  onGraphOpenChange?: (open: boolean) => void
  // 右栏够宽时图由 App 挂到右栏 overlay（开时定侧），本组件不再就地整屏替换
  graphDockedRight?: boolean
  onAgentStatusChange?: (sessionId: string, status: 'running' | 'idle') => void
  resumeSessionId?: string
  brushActive?: boolean
  // worktree 是会话属性而非本组件状态：enableWorktree=意图，worktreePath=已落地的那棵树
  initialWorktreeEnabled?: boolean
  worktreePath?: string
  worktreeBranch?: string
  worktreeOriginalPath?: string
  branchRevision?: number
  onWorktreeChange?: (next: { enableWorktree?: boolean; worktreePath?: string; worktreeBranch?: string; worktreeOriginalPath?: string }) => void
  worktreeNav?: { originalPath: string; worktreePath: string; originalBranch: string } | null
  onWorktreeNavChange?: React.Dispatch<React.SetStateAction<Record<string, { originalPath: string; worktreePath: string; originalBranch: string }>>>
}

export interface AiTabHandle {
  focus: () => void
  setValue: (text: string) => void
  appendText: (text: string) => void
  sendText: (text: string) => void
  getInputValue: () => string
  // 加入对话：引用以气泡挂在输入框上方，发送时拼回 @rel:start-end
  addRef: (rel: string, start?: number, end?: number) => void
  // 图挂在右栏时按 content+occurrence 滚到该轮（本组件持有消息态与滚动容器）
  revealTurn: (content: string, occurrence: number) => void
  // session hover 弹窗按轮次下标滚到该轮
  revealTurnIndex: (turnIdx: number) => void
}
const EDGE_HOVER_PX = 48

function LiveStreamArea({ sessionId, isActive, workspacePath, onOpenFile }: {
  sessionId: string | null
  isActive: boolean
  workspacePath: string | null
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'diff' | 'edit') => void
}) {
  const live = useAiLive(sessionId)
  if (!isActive || !live.streamBuffer) return null
  return (
    <div className={`ai-tab__busy w-full ${CONTENT_MAX_W} mx-auto ${MSG_GAP}`}>
      <div>
        <StreamingMarkdown text={live.streamBuffer} fast={live.fast} workspacePath={workspacePath} onOpenFile={onOpenFile} />
      </div>
    </div>
  )
}
const AiTab = forwardRef<AiTabHandle, AiTabProps>(function AiTab({ activeSessionId, workspacePath, sessionName, isActive, autoApprove, permissionMode, variant = 'session', bot, botHeader, botAvatar, cwdSelector, quickPrompts, botPromptActions, onPermissionModeChange, backend, onViewAi, onRenameSession, onOpenFile, onRestoreSession, onForkSession, onGraphForkSend, onGraphSendToBranch, onGraphOpenBranch, onGraphForkWorktree, graphOpen, onGraphOpenChange, graphDockedRight, onAgentStatusChange, resumeSessionId, brushActive, initialWorktreeEnabled, worktreePath, worktreeBranch, worktreeOriginalPath, branchRevision, onWorktreeChange, worktreeNav, onWorktreeNavChange }, ref) {
  const { t } = useI18n()
  const containerRef = useRef<HTMLDivElement>(null)
  const isActiveRef = useRef(isActive)
  isActiveRef.current = isActive

  // AI session state — shared singleton store (进程级单例,消除 N 倍冗余)
  const state = useAiSession(activeSessionId)
  const liveStreaming = useAiStreaming(activeSessionId)

  // Stop button two-stage: 点过一次软中断后 5s 内仍 busy 才升级强杀，未点击不自动武装
  const [interruptTried, setInterruptTried] = useState(false)
  const [forceArmed, setForceArmed] = useState(false)
  const stopPrevBusyRef = useRef(state.busy)
  useEffect(() => {
    const wasBusy = stopPrevBusyRef.current
    stopPrevBusyRef.current = state.busy
    if (!state.busy) {
      // busy 可能因中断切轮/排队短暂闪 false；延迟确认再复位，避免"插话后停不下来"
      const t = setTimeout(() => { setInterruptTried(false); setForceArmed(false) }, 1500)
      return () => clearTimeout(t)
    }
    // 软中断后 busy 掉下又快速回升 = 用户已发起新一轮，上一轮的中断意图作废；
    // 否则复位定时器被清理后 interruptTried 残留，5s 后会误武装强杀
    if (!wasBusy && interruptTried) {
      setInterruptTried(false)
      setForceArmed(false)
      return
    }
    if (!interruptTried) return
    const t = setTimeout(() => setForceArmed(true), 5000)
    return () => clearTimeout(t)
  }, [state.busy, interruptTried])

  // Sync AI busy state to parent agentStatus (OR with terminal detection)
  useEffect(() => {
    if (!activeSessionId || !onAgentStatusChange) return
    onAgentStatusChange(activeSessionId, state.busy ? 'running' : 'idle')
  }, [activeSessionId, state.busy, onAgentStatusChange])

  // Auto-rename session from first user message — store 只设 state.name,
  // 副作用(持久化 rename)在此触发。用 ref 持有 onRenameSession,避免
  // 内联 prop 引用变化导致 effect 频繁重跑(只在 name 真正变化时触发)。
  const onRenameSessionRef = useRef(onRenameSession)
  onRenameSessionRef.current = onRenameSession
  useEffect(() => {
    if (!activeSessionId || !state.name) return
    onRenameSessionRef.current?.(state.name)
  }, [activeSessionId, state.name])

  // Session history
  const [sessionHistoryOpen, setSessionHistoryOpen] = useState(false)
  const [sessionHistoryList, setSessionHistoryList] = useState<any[]>([])
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number } | null>(null)
  const [conversationCopied, setConversationCopied] = useState(false)
  const contextMenuRef = useRef<HTMLDivElement>(null)
  const [graphSentTick, setGraphSentTick] = useState(0)
  const [worktreeEnabled, setWorktreeEnabled] = useState(initialWorktreeEnabled ?? false)
  const historyRef = useRef<HTMLDivElement>(null)

  // 后端在建会话时定死（新会话菜单选 Pi 类型），头像只作标识
  const isPi = backend === 'pi'

  // Close session history on outside click + Escape
  useEffect(() => {
    if (!sessionHistoryOpen) return
    const handleClick = (e: MouseEvent) => {
      if (historyRef.current && !historyRef.current.contains(e.target as Node)) {
        setSessionHistoryOpen(false)
        setSessionHistoryList([])
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSessionHistoryOpen(false)
        setSessionHistoryList([])
      }
    }
    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKey)
    }
  }, [sessionHistoryOpen])

  // AiTab 右键菜单：mousedown 外部关闭 + ESC
  useEffect(() => {
    if (!tabContextMenu) return
    const handle = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) setTabContextMenu(null)
    }
    const timer = setTimeout(() => document.addEventListener('mousedown', handle), 0)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setTabContextMenu(null) }
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mousedown', handle)
      window.removeEventListener('keydown', onKey)
    }
  }, [tabContextMenu])

  const handleCopyConversation = useCallback(() => {
    setTabContextMenu(null)
    const text = formatConversationMarkdown(
      state.messages, state.userTurns, state.name, false, false
    )
    if (!text) return
    navigator.clipboard.writeText(text).then(() => {
      setConversationCopied(true)
      setTimeout(() => setConversationCopied(false), 1500)
    })
  }, [state.messages, state.userTurns, state.name])

  const handleCopySessionPath = useCallback(async () => {
    setTabContextMenu(null)
    if (!activeSessionId) return
    const filePath = await window.api.ai.sessionFilePath(activeSessionId)
    if (filePath) await navigator.clipboard.writeText(filePath)
  }, [activeSessionId])

  // Input
  // Per-session draft keyed by sessionId — survives session switching.
  // Uses activeSessionIdRef so setInputValue identity stays stable across sessionId
  // changes (matters for memoized child components consuming the setter).
  const activeSessionIdRef = useRef(activeSessionId)
  activeSessionIdRef.current = activeSessionId
  const draft = useAiDraft(activeSessionId)
  const inputValue = draft.text
  const attachments = draft.attachments
  const setInputValue = useCallback((v: string) => {
    const sid = activeSessionIdRef.current
    if (!sid) return
    draftStore.update(sid, d => (d.text === v ? d : { ...d, text: v }))
  }, [])

  // 输入框气泡：快捷提示词/图片以 chip 展示，textarea 只留手打文字；发送时再拼回完整文本
  const addAttachment = useCallback((att: DraftAttachment) => {
    const sid = activeSessionIdRef.current
    if (!sid) return
    draftStore.update(sid, d => {
      const list = d.attachments
      if (att.kind === 'prompt' && list.some(a => a.kind === 'prompt' && a.text === att.text)) return d
      if (att.kind === 'ref' && list.some(a => a.kind === 'ref' && a.text === att.text)) return d
      return { ...d, attachments: [...list, att] }
    })
  }, [])

  // 「加入对话」引用：气泡显示文件名+行号（hover 见完整路径），发送时以 @rel:start-end 拼回文本
  const addRef = useCallback((rel: string, start?: number, end?: number) => {
    const range = start != null && end != null ? (start === end ? `:${start}` : `:${start}-${end}`) : ''
    const text = `@${rel}${range}`
    const base = rel.split(/[\\\/]/).pop() || rel
    addAttachment({ id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, kind: 'ref', label: base + range, text })
  }, [addAttachment])
  const removeAttachment = useCallback((id: string) => {
    const sid = activeSessionIdRef.current
    if (!sid) return
    const att = draftStore.get(sid).attachments.find(a => a.id === id)
    // 仅清理本应用落盘的粘贴图；拖拽/粘贴进来的外部原图只移除气泡，绝不删用户文件
    if (att?.kind === 'image' && att.ephemeral) {
      window.api.file.delete(att.path).catch(() => {})
    }
    draftStore.update(sid, d => d.attachments.some(a => a.id === id)
      ? { ...d, attachments: d.attachments.filter(a => a.id !== id) }
      : d)
  }, [])
  // 摘要等长文本 chip：点击主体展开到输入框二次编辑（chip 文本前插 textarea，编辑落回 chip）
  const expandAttachmentToInput = useCallback((id: string) => {
    const sid = activeSessionIdRef.current
    if (!sid) return
    const curDraft = draftStore.get(sid)
    const att = curDraft.attachments.find(a => a.id === id)
    if (!att || att.kind === 'image') return
    draftStore.update(sid, d => ({
      text: `${att.text}\n${d.text}`,
      attachments: d.attachments.filter(a => a.id !== id),
    }))
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus({ preventScroll: true })
      el.selectionStart = el.selectionEnd = att.text.length
    })
  }, [])
  const [dragOverInput, setDragOverInput] = useState(false)
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const plusMenuRef = useRef<HTMLDivElement>(null)
  const [slashMenuOpen, setSlashMenuOpen] = useState(false)
  const [slashFilter, setSlashFilter] = useState('')
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const scrollContentRef = useRef<HTMLDivElement>(null)
  const userScrolledUpRef = useRef(false)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  // 网状视图/空会话会把消息区整块卸载重挂,单靠 messages.length/streaming 无法感知
  // → 用 callback ref 把实际的滚动元素提升为 state,驱动下面几个监听 effect 重绑
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const attachScrollContainer = useCallback((el: HTMLDivElement | null) => {
    scrollContainerRef.current = el
    setScrollEl(el)
  }, [])
  // 同理:输入框在网状视图分支不渲染,关图后是新节点,autoGrow effect 需靠 inputEl 重跑
  const [inputEl, setInputEl] = useState<HTMLTextAreaElement | null>(null)
  const attachInput = useCallback((el: HTMLTextAreaElement | null) => {
    inputRef.current = el
    setInputEl(el)
  }, [])

  // 触发式扫描：/ 或 + 打开命令菜单时才扫 skill/command 目录（与模型下拉展开即刷新同型）
  useEffect(() => {
    if (slashMenuOpen) aiStore.fetchSlashCommands(activeSessionId ?? '')
  }, [slashMenuOpen, activeSessionId])

  const [mentionMenuOpen, setMentionMenuOpen] = useState(false)
  const [mentionFilter, setMentionFilter] = useState('')
  const [mentionSelectedIndex, setMentionSelectedIndex] = useState(0)
  const [mentionResults, setMentionResults] = useState<MentionItem[]>([])
  const mentionTriggerStartRef = useRef(0)
  const mentionReqIdRef = useRef(0)

  // 预测下一条输入：sideQuestion 生成，点选只填入输入框；自动模式按会话单独开启
  const [predictOpen, setPredictOpen] = useState(false)
  const [predictions, setPredictions] = useState<string[]>([])
  const [predictLoading, setPredictLoading] = useState(false)
  const [predictError, setPredictError] = useState<string | null>(null)
  const [predictAuto, setPredictAutoState] = useState(() => getPredictAuto(activeSessionId))
  const [titleLoading, setTitleLoading] = useState(false)
  const [titleError, setTitleError] = useState<string | null>(null)
  const predictReqRef = useRef(0)
  const predictAutoRef = useRef(predictAuto)
  predictAutoRef.current = predictAuto
  const busyRef = useRef(state.busy)
  busyRef.current = state.busy

  const canPredict = !!activeSessionId && state.ready && !state.busy && !isPi && state.messages.length > 0
  const canPredictRef = useRef(canPredict)
  canPredictRef.current = canPredict
  const canGenerateTitle = !!activeSessionId && state.ready && !isPi && state.messages.length > 0
  const canGenerateTitleRef = useRef(canGenerateTitle)
  canGenerateTitleRef.current = canGenerateTitle
  const titleHint = isPi
    ? t('Title generation is not available on the pi backend')
    : !state.ready
      ? t('AI is not ready')
      : state.messages.length === 0
        ? t('Send a message first')
        : ''
  const predictHint = isPi
    ? t('Prediction is not available on the pi backend')
    : !state.ready
      ? t('AI is not ready')
      : state.busy
        ? t('AI is replying')
        : state.messages.length === 0
          ? t('Send a message first')
          : ''

  const predictSuggestions = useCallback(async (autoOpen: boolean) => {
    const sid = activeSessionIdRef.current
    if (!sid || !canPredictRef.current) return
    const req = ++predictReqRef.current
    setPredictLoading(true)
    setPredictError(null)
    setPredictions([])
    if (!autoOpen) setPredictOpen(true)
    try {
      const r = await window.api.ai.sideQuestion(sid, PREDICT_PROMPT)
      if (req !== predictReqRef.current || activeSessionIdRef.current !== sid) return
      if (busyRef.current) return
      if (!r?.success) {
        setPredictions([])
        setPredictError(r?.error || t('Prediction failed'))
        return
      }
      const list = parsePredictions(r.response || '')
      if (!list.length) {
        setPredictions([])
        setPredictError(t('No predictions yet'))
        return
      }
      setPredictions(list)
      setPredictOpen(true)
    } catch (e: any) {
      if (req === predictReqRef.current) setPredictError(e?.message || t('Prediction failed'))
    } finally {
      if (req === predictReqRef.current) setPredictLoading(false)
    }
  }, [t])

  const pickPrediction = useCallback((text: string) => {
    predictReqRef.current++
    setInputValue(text)
    setPredictLoading(false)
    setPredictOpen(false)
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus({ preventScroll: true })
      el.selectionStart = el.selectionEnd = el.value.length
    })
  }, [setInputValue])

  const closePredictions = useCallback(() => {
    predictReqRef.current++
    setPredictLoading(false)
    setPredictOpen(false)
  }, [])

  const togglePredictAuto = useCallback(() => {
    const sid = activeSessionIdRef.current
    if (!sid) return
    const next = !predictAutoRef.current
    predictAutoRef.current = next
    setPredictAutoState(next)
    setPredictAuto(sid, next)
    if (next) void predictSuggestions(false)
    else closePredictions()
  }, [predictSuggestions, closePredictions])

  const generateTitle = useCallback(async () => {
    const sid = activeSessionIdRef.current
    if (!sid || !canGenerateTitleRef.current) return
    setTitleLoading(true)
    setTitleError(null)
    try {
      const r = await window.api.ai.sideQuestion(sid, TITLE_PROMPT)
      if (activeSessionIdRef.current !== sid) return
      if (!r?.success) {
        setTitleError(r?.error || t('Title generation failed'))
        return
      }
      const title = parseTitle(r.response || '')
      if (!title) {
        setTitleError(t('No title generated'))
        return
      }
      aiStore.updateSession(sid, s => ({ ...s, name: title }))
      onRenameSessionRef.current?.(title, true)
    } catch (e: any) {
      if (activeSessionIdRef.current === sid) setTitleError(e?.message || t('Title generation failed'))
    } finally {
      setTitleLoading(false)
    }
  }, [t])

  const prevPredictBusyRef = useRef(state.busy)
  useEffect(() => {
    const wasBusy = prevPredictBusyRef.current
    prevPredictBusyRef.current = state.busy
    if (!wasBusy || state.busy || !predictAutoRef.current || !isActiveRef.current) return
    // busy 可能因中断/排队短暂闪 false，等一拍再确认仍是空闲
    const timer = setTimeout(() => {
      if (busyRef.current || !predictAutoRef.current || !isActiveRef.current) return
      void predictSuggestions(true)
    }, 800)
    return () => clearTimeout(timer)
  }, [state.busy, predictSuggestions])

  useEffect(() => {
    predictReqRef.current++
    setPredictOpen(false)
    setPredictions([])
    setPredictError(null)
    setPredictLoading(false)
    setPredictAutoState(getPredictAuto(activeSessionId))
    setTitleLoading(false)
    setTitleError(null)
  }, [activeSessionId])

  useEffect(() => {
    if (!isActive) setPredictOpen(false)
  }, [isActive])

  useEffect(() => {
    if (!plusMenuOpen) return
    const onClick = (e: MouseEvent) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node)) setPlusMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setPlusMenuOpen(false); e.stopPropagation() }
    }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [plusMenuOpen])

  useEffect(() => {
    if (!state.busy) return
    setPredictOpen(false)
    setPredictions([])
  }, [state.busy])

  useEffect(() => {
    if (slashMenuOpen || mentionMenuOpen) setPredictOpen(false)
  }, [slashMenuOpen, mentionMenuOpen])

  useEffect(() => {
    if (!predictOpen) return
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      closePredictions()
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [predictOpen, closePredictions])

  const predictRootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!predictOpen) return
    const handler = (e: MouseEvent) => {
      if (predictRootRef.current?.contains(e.target as Node)) return
      closePredictions()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [predictOpen, closePredictions])

  const closeMention = useCallback(() => {
    setMentionMenuOpen(false)
    setMentionFilter('')
    setMentionResults([])
    setMentionSelectedIndex(0)
  }, [])

  const selectMention = useCallback((item: MentionItem) => {
    const el = inputRef.current
    if (el) {
      const start = mentionTriggerStartRef.current
      const end = el.selectionStart ?? el.value.length
      const insert = `@${item.relativePath} `
      el.setRangeText(insert, start, end, 'end')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.focus({ preventScroll: true })
    }
    closeMention()
  }, [closeMention])

  // 拖拽/粘贴文件 → @path 插入：workspace 内用相对路径(与 mention 一致)，外部/跨盘兜底绝对路径
  const toAtPath = useCallback((absPath: string): string => {
    const ws = workspacePath ? workspacePath.replace(/\\/g, '/').replace(/\/+$/, '') : ''
    const norm = absPath.replace(/\\/g, '/')
    if (ws && norm.startsWith(ws + '/')) return '@' + norm.slice(ws.length + 1)
    return '@' + absPath
  }, [workspacePath])

  const insertTextAtCursor = useCallback((text: string) => {
    const el = inputRef.current
    if (!el) return
    el.focus({ preventScroll: true })
    const start = el.selectionStart ?? el.value.length
    const end = el.selectionEnd ?? el.value.length
    el.setRangeText(text, start, end, 'end')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }, [])

  const insertPathsAtCursor = useCallback((paths: string[]) => {
    if (paths.length === 0) return
    insertTextAtCursor(paths.map(toAtPath).join(' ') + ' ')
  }, [insertTextAtCursor, toAtPath])

  const addImagePaths = useCallback((files: { path: string; name: string }[], ephemeral = false) => {
    for (const f of files) {
      addAttachment({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind: 'image',
        label: f.name,
        text: toAtPath(f.path),
        src: toFileUrl(f.path),
        path: f.path,
        ephemeral,
      })
    }
  }, [addAttachment, toAtPath])

  const insertDroppedPaths = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setDragOverInput(false)
    const files = e.dataTransfer?.files
    if (!files || files.length === 0) return
    const paths: string[] = []
    const images: { path: string; name: string }[] = []
    for (const f of Array.from(files)) {
      const p = window.api.file.getPathForFile(f) || ((f as any).path as string | undefined)
      if (!p) continue
      if (isImageFile(f)) images.push({ path: p, name: f.name })
      else paths.push(p)
    }
    addImagePaths(images)
    insertPathsAtCursor(paths)
  }, [insertPathsAtCursor, addImagePaths])

  const pickFiles = useCallback(async () => {
    const res = await window.api.file.pickFiles(workspacePath || undefined)
    const paths = res?.paths || []
    if (paths.length === 0) return
    const images: { path: string; name: string }[] = []
    const others: string[] = []
    for (const p of paths) {
      const name = p.split(/[\\/]/).pop() || p
      if (IMAGE_EXT_RE.test(name)) images.push({ path: p, name })
      else others.push(p)
    }
    addImagePaths(images)
    insertPathsAtCursor(others)
  }, [workspacePath, insertPathsAtCursor, addImagePaths])

  // 剪贴板图片（截图工具）没有磁盘路径 → 存到 userData/pasted-images 再转 @path 文本，界面只显示缩略气泡
  const saveClipboardImage = useCallback(async (file: File) => {
    const buffer = new Uint8Array(await file.arrayBuffer())
    const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')
    const res = await window.api.ai.savePastedImage({ buffer, ext })
    if (res?.path) addImagePaths([{ path: res.path, name: file.name || `paste.${ext}` }], true)
  }, [addImagePaths])

  const addPastedText = useCallback((raw: string) => {
    const text = normalizeNewlines(raw)
    addAttachment({
      id: `text-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: 'text',
      label: pastedTextTitle(text),
      text,
    })
    inputRef.current?.focus({ preventScroll: true })
  }, [addAttachment])

  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.files || [])
    const withPaths = files
      .map(f => ({ file: f, path: window.api.file.getPathForFile(f) }))
      .filter((x): x is { file: File; path: string } => !!x.path)
    if (withPaths.length > 0) {
      e.preventDefault()
      addImagePaths(withPaths.filter(x => isImageFile(x.file)).map(x => ({ path: x.path, name: x.file.name })))
      insertPathsAtCursor(withPaths.filter(x => !isImageFile(x.file)).map(x => x.path))
      return
    }
    // 长文本改为气泡；其余文本让浏览器默认粘贴；纯图片剪贴板（截图）落盘后插入 @path
    const plainText = e.clipboardData?.getData('text/plain') || ''
    if (plainText.trim()) {
      if (isLongText(plainText)) {
        e.preventDefault()
        addPastedText(plainText)
      }
      return
    }
    const image = Array.from(e.clipboardData?.items || [])
      .find(it => it.kind === 'file' && it.type.startsWith('image/'))
      ?.getAsFile()
    if (!image) return
    e.preventDefault()
    saveClipboardImage(image).catch(() => {})
  }, [insertPathsAtCursor, addImagePaths, saveClipboardImage, addPastedText])

  // 右键菜单粘贴（无 ClipboardEvent，走 async clipboard API）
  const pasteFromClipboard = useCallback(async (): Promise<boolean> => {
    try {
      const items = await navigator.clipboard.read()
      for (const item of items) {
        const type = item.types.find(t => t.startsWith('image/'))
        if (!type) continue
        const blob = await item.getType(type)
        await saveClipboardImage(new File([blob], `clipboard.${type.split('/')[1] || 'png'}`, { type }))
        return true
      }
    } catch {}
    return false
  }, [saveClipboardImage])

  useEffect(() => {
    if (!mentionMenuOpen || !workspacePath) { setMentionResults([]); return }
    const query = mentionFilter
    if (!query) { setMentionResults([]); return }
    const reqId = ++mentionReqIdRef.current
    const timer = setTimeout(async () => {
      try {
        const res = await window.api.file.searchByName(workspacePath, query, loadFilterRules())
        if (mentionReqIdRef.current !== reqId) return
        if (res && !res.error) {
          setMentionResults(res.matches || [])
          setMentionSelectedIndex(0)
        } else {
          setMentionResults([])
        }
      } catch {
        if (mentionReqIdRef.current === reqId) setMentionResults([])
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [mentionMenuOpen, mentionFilter, workspacePath])

  useEffect(() => { closeMention() }, [activeSessionId, closeMention])

  const dispatchMessageRef = useRef<((message: string) => Promise<void>) | null>(null)
  const revealTurnRef = useRef<((content: string, occurrence: number) => void) | null>(null)
  const revealTurnIndexRef = useRef<((turnIdx: number) => void) | null>(null)

  useImperativeHandle(ref, () => ({
    focus: () => { inputRef.current?.focus({ preventScroll: true }) },
    setValue: (text: string) => { setInputValue(text) },
    appendText: (text: string) => {
      const sid = activeSessionIdRef.current
      if (!sid) return
      draftStore.update(sid, d => ({ ...d, text: d.text + (d.text.trim() ? ';\n' : '') + text }))
      requestAnimationFrame(() => {
        const el = inputRef.current
        if (!el) return
        el.style.height = 'auto'
        el.style.height = el.scrollHeight + 'px'
        el.focus({ preventScroll: true })
        el.selectionStart = el.selectionEnd = el.value.length
        el.scrollTop = el.scrollHeight
      })
    },
    sendText: (text: string) => {
      if (!text.trim()) return
      dispatchMessageRef.current?.(text.trim())
    },
    getInputValue: () => {
      const sid = activeSessionIdRef.current
      return sid ? draftStore.get(sid).text : ''
    },
    addRef: (rel: string, start?: number, end?: number) => {
      addRef(rel, start, end)
      requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
    },
    revealTurn: (content: string, occurrence: number) => {
      revealTurnRef.current?.(content, occurrence)
    },
    revealTurnIndex: (turnIdx: number) => {
      revealTurnIndexRef.current?.(turnIdx)
    },
  }), [setInputValue, addRef])

  const autoGrow = useCallback(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    const maxH = 200
    const newH = Math.min(el.scrollHeight, maxH)
    el.style.height = `${newH}px`
    el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden'
  }, [])

  useEffect(() => { autoGrow() }, [inputValue, autoGrow, inputEl, variant])

  // ── Update session state helper(委托给单例 store)──
  const updateSession = useCallback((sessionId: string, updater: (s: AiSessionState) => AiSessionState) => {
    aiStore.updateSession(sessionId, updater)
  }, [])

  // ── IPC listeners(sessionStates / onMessage / onStreamToken / onPermission /
  // onReady / onError)已上提到 aiStore 单例,此处不再重复注册。──

  // 已落地的 worktree 直接复用它当工作目录；只有「想进 worktree 但还没有」才让 CLI 建，
  // 否则重启恢复时会在原 worktree 里再套一层新 worktree
  const spawnCwd = worktreePath || workspacePath || ''
  const worktreeSpawnOpts = useMemo(
    () => (worktreePath ? { worktreePath } : (worktreeEnabled && !isPi ? { enableWorktree: true } : {})),
    [worktreePath, worktreeEnabled, isPi],
  )

  // ── Session lifecycle: check availability then auto-create AI session ──
  useEffect(() => {
    if (!activeSessionId || !workspacePath) return
    const { cliCommand, configDir } = readAiCliConfig()
    aiStore.ensureCreated(activeSessionId, {
      cwd: spawnCwd,
      name: sessionName,
      ...(worktreePath ? { worktreePath } : {}),
      autoApprove,
      permissionMode,
      backend,
      ...(resumeSessionId ? { resumeSessionId } : {}),
      cliCommand,
      configDir,
      ...worktreeSpawnOpts,
      computerUse: state.computerUse,
      browserUse: state.browserUse,
      ...(bot ? { bot } : {}),
    })
  }, [activeSessionId, workspacePath, worktreeEnabled, backend, isPi, bot?.id])

  // ── 网状视图投递：分支会话就绪后把它携带的文本发出去 ──
  useEffect(() => {
    if (!activeSessionId || !state.ready || state.busy) return
    const text = takePendingSend(activeSessionId)
    if (text) dispatchMessageRef.current?.(text)
  }, [activeSessionId, state.ready, state.busy, state.pendingSendTick])

  // ── Cleanup destroyed sessions ──
  const handleDestroySession = useCallback((sessionId: string) => {
    window.api.ai.destroy(sessionId)
    aiStore.clearSession(sessionId)
    onWorktreeNavChange?.(prev => {
      if (!prev[sessionId]) return prev
      const next = { ...prev }
      delete next[sessionId]
      return next
    })
  }, [onWorktreeNavChange])

  const toggleGuiTool = useCallback((flag: 'computerUse' | 'browserUse') => {
    if (!activeSessionId || !workspacePath) return
    const next = !state[flag]
    aiStore.updateSession(activeSessionId, (s) => ({ ...s, [flag]: next }))
    handleDestroySession(activeSessionId)
    const { cliCommand, configDir } = readAiCliConfig()
    aiStore.ensureCreated(activeSessionId, {
      cwd: spawnCwd,
      name: sessionName,
      autoApprove,
      permissionMode,
      backend,
      cliCommand,
      configDir,
      ...worktreeSpawnOpts,
      computerUse: flag === 'computerUse' ? next : state.computerUse,
      browserUse: flag === 'browserUse' ? next : state.browserUse,
    })
  }, [activeSessionId, workspacePath, spawnCwd, worktreeSpawnOpts, autoApprove, permissionMode, backend, isPi, worktreeEnabled, state.computerUse, state.browserUse, handleDestroySession])

  const toggleWorktreeSession = useCallback(() => {
    if (!activeSessionId || !workspacePath) return
    const next = !worktreeEnabled
    setWorktreeEnabled(next)
    onWorktreeChange?.({ enableWorktree: next })
    handleDestroySession(activeSessionId)
    const { cliCommand, configDir } = readAiCliConfig()
    aiStore.ensureCreated(activeSessionId, {
      cwd: spawnCwd,
      name: sessionName,
      autoApprove,
      permissionMode,
      backend,
      cliCommand,
      configDir,
      ...(next && !worktreePath && !isPi ? { enableWorktree: true } : {}),
      computerUse: state.computerUse,
      browserUse: state.browserUse,
    })
    onViewAi()
  }, [activeSessionId, workspacePath, spawnCwd, worktreePath, autoApprove, permissionMode, backend, isPi, worktreeEnabled, state.computerUse, state.browserUse, handleDestroySession, onViewAi, onWorktreeChange])

  // CLI 建好（或晚轮询补发的 ready 送达）的 worktree 落回会话属性：重启后按它 resume，不再重复创建；
  // 会话列表归组 / AiTab 分支标签 / GitTab 返回都从 tab 字段读取
  useEffect(() => {
    if (!activeSessionId || !workspacePath || !state.worktreePath) return
    const wtp = state.worktreePath
    const next: { enableWorktree?: boolean; worktreePath?: string; worktreeBranch?: string; worktreeOriginalPath?: string } = {}
    if (wtp !== worktreePath) { next.worktreePath = wtp; next.enableWorktree = true }
    if (state.worktreeBranch && state.worktreeBranch !== worktreeBranch) next.worktreeBranch = state.worktreeBranch
    if (!worktreeOriginalPath) next.worktreeOriginalPath = workspacePath
    if (Object.keys(next).length) onWorktreeChange?.(next)
  }, [activeSessionId, workspacePath, state.worktreePath, state.worktreeBranch, worktreePath, worktreeBranch, worktreeOriginalPath, onWorktreeChange])

  // ── Smart auto-scroll: passive listener + threshold ──
  // scrollContainer 在空会话/网状视图时不渲染,靠 scrollEl 感知重挂;漏绑监听时
  // userScrolledUpRef 恒为初值 false → 流式刷新永远把用户拉回底部。
  // atBottom 与 userScrolledUpRef 共用这一个监听(轮次高亮在 TurnRail 内自己监听)
  useEffect(() => {
    const el = scrollContainerRef.current
    if (!el) return
    const onScroll = () => {
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
      userScrolledUpRef.current = distFromBottom > 40
      setAtBottom(distFromBottom <= 40)
    }
    onScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [scrollEl, state.messages.length, liveStreaming])

  // 轮次导航已外移到 session hover 弹窗,本组件只保留滚到某轮的能力
  // 右侧轮次导航：hover 时展开成卡片，平时只留线条。滚动高亮状态下沉在 TurnRail 内
  const railTurns = useMemo(() => deriveUserTurns(state.messages), [state.messages])
  const lastTurnIdx = railTurns.length - 1

  const [bottomBarHover, setBottomBarHover] = useState(false)
  const [atBottom, setAtBottom] = useState(true)
  // mouse 距下缘 < EDGE_HOVER_PX 即浮现跳到底部条;检测挂在 wrap 上
  const onScrollWrapMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const distFromBottom = e.currentTarget.getBoundingClientRect().bottom - e.clientY
    setBottomBarHover(prev => {
      const hover = distFromBottom < EDGE_HOVER_PX
      return hover === prev ? prev : hover
    })
  }, [])

  // 跳转到指定 user turn:手动 scrollTo 居中(scrollIntoView 会级联滚动 ai-tab 祖先)
  const jumpToUserTurn = useCallback((turnIdx: number) => {
    const container = scrollContainerRef.current
    if (!container) return
    const el = container.querySelector<HTMLElement>(`[data-user-turn="${turnIdx}"]`)
    if (!el) return
    const cRect = container.getBoundingClientRect()
    const eRect = el.getBoundingClientRect()
    const top = eRect.top - cRect.top + container.scrollTop - container.clientHeight / 2 + eRect.height / 2
    // 跳到最新轮且原在底部 → 保持流式跟随;否则停住防止 auto-scroll 拉回
    userScrolledUpRef.current = turnIdx === lastTurnIdx ? false : true
    container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }, [lastTurnIdx])
  revealTurnIndexRef.current = jumpToUserTurn

  // 跳到底部:瞬时滚动（平滑滚动中途 scroll 事件会把 atBottom 翻回 false 致按钮闪跳），并恢复流式跟随,焦点落到输入框
  const jumpToBottom = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el) return
    userScrolledUpRef.current = false
    setAtBottom(true)
    el.scrollTop = el.scrollHeight
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  // ── 流式跟随:观察实际高度变化,而不是只在 flush 事件上滚一次 ──
  // 打字机逐帧揭示、shiki 着色回调、mermaid SVG 注入、图片加载、折叠动画过渡
  // 都会在 flush 滚动之后继续改变内容高度,漏掉这些后发变化就表现为"渲染完
  // 没贴底,要手动滚下去"。ResizeObserver 覆盖所有高度变化来源。
  // 只滚 messages 自身,不用 scrollIntoView —— scrollIntoView 在提交瞬间
  // 内容空窗期会级联滚动 overflow:hidden 的 ai-tab 祖先(整屏被推走,输入框上弹)
  useEffect(() => {
    const el = scrollContainerRef.current
    const content = scrollContentRef.current
    if (!el || !content) return
    const ro = new ResizeObserver(() => {
      if (userScrolledUpRef.current) return
      if (!el.offsetParent) return
      el.scrollTop = el.scrollHeight
    })
    ro.observe(content)
    ro.observe(el)
    return () => ro.disconnect()
  }, [scrollEl, state.messages.length, liveStreaming])

  // ── 内容列宽度:左右留白按面板宽等比(默认 10%),留白由输入区两侧 hover 拖拽微调,存在 localStorage;
  //    面板窄时等比留白让位给内容列(保底 CONTENT_MIN_W),只留 SIDE_GAP_MIN_PX 的微小空隙 ──
  const SIDE_GAP_KEY = 'vibe-ide-ai-side-gap-ratio'
  const [sideGapRatio, setSideGapRatio] = useState(() => {
    try {
      const v = Number(localStorage.getItem(SIDE_GAP_KEY))
      return v >= SIDE_GAP_RATIO_MIN && v <= SIDE_GAP_RATIO_MAX ? v : SIDE_GAP_RATIO_DEFAULT
    } catch { return SIDE_GAP_RATIO_DEFAULT }
  })
  const sideGapRatioRef = useRef(sideGapRatio)
  sideGapRatioRef.current = sideGapRatio
  // 面板宽度随拖动右侧栏/窗口缩放变化;layoutEffect 首帧测一次,避免按 0 宽渲染
  const [panelW, setPanelW] = useState(0)
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    setPanelW(el.clientWidth)
    const ro = new ResizeObserver(() => setPanelW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const effectiveGap = panelW > 0
    ? Math.max(SIDE_GAP_MIN_PX, Math.min(panelW * sideGapRatio, (panelW - 16 - CONTENT_MIN_W) / 2))
    : 0
  const contentW = panelW > 0 ? Math.max(0, panelW - effectiveGap * 2 - 16) : CONTENT_W_FALLBACK
  const startContentResize = useCallback((e: React.PointerEvent, side: 1 | -1) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startRatio = sideGapRatioRef.current
    const panelWidth = containerRef.current?.clientWidth ?? 0
    let latest = startRatio
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(SIDE_GAP_RATIO_MIN, Math.min(SIDE_GAP_RATIO_MAX, startRatio - (ev.clientX - startX) * side / (panelWidth || 1)))
      if (next === latest) return
      latest = next
      setSideGapRatio(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      try { localStorage.setItem(SIDE_GAP_KEY, String(latest)) } catch {}
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }, [])

  // ── Focus input when tab becomes active ──
  // ready 前 textarea 是 disabled 无法聚焦,克隆的新 session 需等 ready 后再聚焦
  useEffect(() => {
    if (isActive && state.ready && inputRef.current) {
      inputRef.current.focus({ preventScroll: true })
      autoGrow()
    }
  }, [isActive, state.ready, autoGrow])

  // ── 兜底:overflow:hidden 的 ai-tab 不该有滚动位置;scrollIntoView 级联
  // 残留时强制归零(修复焦点必须 capture,滚动事件在 ai-tab 自身才处理)──
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const fix = (e: Event) => {
      if (e.target === el && el.scrollTop !== 0) el.scrollTop = 0
    }
    el.addEventListener('scroll', fix, true)
    return () => el.removeEventListener('scroll', fix, true)
  }, [])

  // ── Dispatch a message to the subprocess (shared core) ──
  // Immediate send and piped auto-send both funnel through here.
  const dispatchMessage = useCallback(async (message: string) => {
    if (!activeSessionId || !message.trim()) return
    const isSlash = message.startsWith('/')
    const isClear = message.startsWith('/clear')
    const userMsg = { sessionId: activeSessionId, type: 'user' as const, role: 'user' as const, content: message, timestamp: Date.now(), isRealUserTurn: true }
    updateSession(activeSessionId, (s) => {
      const firstLine = message.split(/\r?\n/).map(l => l.trim()).find(Boolean) || message
      const newName = !isSlash && (!s.name || isDefaultSessionName(s.name)) ? firstLine.slice(0, 60) : s.name
      return {
        // busy 时发送 = 插话：打点标记，isAborted result 在此后 5s 内保持 busy 不断（停止按钮两段式不被重置）
        ...s, busy: true, name: newName, pipedPrompt: '',
        interjectingAt: s.busy ? Date.now() : undefined,
        messages: isClear ? [] : [...s.messages, userMsg],
        ...(isClear ? { userTurns: [] } : {}),
      }
    })
    // pi 没有 /clear 命令：等价的用户语义 = 丢掉当前 pi 会话，换一个全新进程/会话
    if (isPi && isClear) {
      handleDestroySession(activeSessionId)
      const { cliCommand, configDir } = readAiCliConfig()
      aiStore.ensureCreated(activeSessionId, {
        cwd: workspacePath || '',
        autoApprove,
        permissionMode,
        backend: 'pi',
        cliCommand,
        configDir,
      })
      return
    }
    const sent = await window.api.ai.send(activeSessionId, message)
    // 待答期间键入的文字被主进程当成答案回给 CLI（control_response），问答卡随之收掉
    if (sent?.success && !isPi) {
      updateSession(activeSessionId, (s) => s.pendingPermission?.tool === 'AskUserQuestion'
        ? { ...s, pendingPermission: null }
        : s)
    }
    if (!sent?.success && !isClear) {
      // 发送失败（会话未就绪/进程已死，常见于 pause 强杀后的 respawn 窗口）：这条消息
      // 不会写入 JSONL 报文，必须回滚本地回显，否则凭空多出的用户轮次让回退节点全部错位
      updateSession(activeSessionId, (s) => ({
        ...s,
        busy: false,
        messages: s.messages.filter(m => m !== userMsg),
      }))
    }
  }, [activeSessionId, updateSession, isPi, handleDestroySession, workspacePath, autoApprove, permissionMode])

  dispatchMessageRef.current = dispatchMessage

  // 图只在轮次落定后重扫盘：busy 期间钉住不变，避免每条 assistant 分段都重读 JSONL；
  // graphSentTick 让"就在图里发的这条"触发重读（CLI 落盘滞后，由 ConversationGraph 重试到图真的变了）
  const graphRefreshSignal = useMemo(
    () => (state.busy ? 0 : state.messages.length) + ':' + (branchRevision ?? 0) + ':' + graphSentTick,
    [state.busy, state.messages.length, branchRevision, graphSentTick],
  )

  // ── 网状视图：在选中轮上分叉/续聊/跳转 ──
  const handleGraphForkSend = useCallback(async (node: AiGraphNode, text: string) => {
    return onGraphForkSend ? await onGraphForkSend(node, text) : false
  }, [onGraphForkSend])

  const handleGraphSendHere = useCallback((text: string) => {
    setGraphSentTick(v => v + 1)
    dispatchMessage(text)
  }, [dispatchMessage])

  const handleGraphSendToBranch = useCallback(async (claudeSessionId: string, cwd: string, text: string) => {
    return onGraphSendToBranch ? onGraphSendToBranch(claudeSessionId, cwd, text) : false
  }, [onGraphSendToBranch])

  const handleGraphOpenBranch = useCallback((claudeSessionId: string, cwd: string) => {
    onGraphOpenBranch?.(claudeSessionId, cwd)
  }, [onGraphOpenBranch])

  const handleGraphForkWorktree = useCallback(async (node: AiGraphNode) => {
    return onGraphForkWorktree ? await onGraphForkWorktree(node) : 'Unsupported'
  }, [onGraphForkWorktree])

  // 双击活跃路径上的节点 → 滚到该轮（按 content+occurrence 定位真实 user 轮）
  const revealTurnInMessages = useCallback((content: string, occurrence: number) => {
    const want = content.trim()
    let realIdx = 0
    let seen = 0
    let target = -1
    for (let i = 0; i < state.messages.length; i++) {
      if (!isRealUserInput(state.messages, i)) continue
      if ((state.messages[i].content || '').trim() === want) {
        if (seen === occurrence) { target = realIdx; break }
        seen++
      }
      realIdx++
    }
    if (target < 0) return
    setTimeout(() => jumpToUserTurn(target), 0)
  }, [state.messages, jumpToUserTurn])
  revealTurnRef.current = revealTurnInMessages

  // 图就地铺在本组件时，双击要连带退出网状视图；挂在右栏时由 App 直接调 revealTurn（图不关）
  const handleGraphRevealTurn = useCallback((content: string, occurrence: number) => {
    // 先退出网状视图：即使这一轮定位不到，双击也该回到普通对话，不能卡在图上
    onGraphOpenChange?.(false)
    revealTurnInMessages(content, occurrence)
  }, [revealTurnInMessages, onGraphOpenChange])

  // ── Piped chip: interject send (stdin write while busy, same as pet) + inline edit ──
  const [editingPiped, setEditingPiped] = useState<string | null>(null)
  const pipedEditRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (editingPiped === null) return
    const el = pipedEditRef.current
    if (!el) return
    // editingPiped 每敲一个字都会变，本 effect 随之重跑；若不守门会把光标反复拽回末尾、无法编辑前文。
    // 仅在刚进入编辑态（尚未聚焦）时聚焦并把光标置末，之后交由用户自由定位。
    if (document.activeElement === el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editingPiped])

  useEffect(() => { setEditingPiped(null) }, [activeSessionId])

  // 排队文本被消费/撤销后，编辑态一并复位，避免 stale editingPiped 卡住视图切换
  useEffect(() => {
    if (!state.pipedPrompt) setEditingPiped(null)
  }, [state.pipedPrompt])

  const handleInterjectPiped = useCallback(() => {
    const sid = activeSessionId
    const text = (editingPiped !== null ? editingPiped : state.pipedPrompt || '').trim()
    if (!sid || !text) return
    dispatchMessageRef.current?.(text)
  }, [activeSessionId, editingPiped, state.pipedPrompt])

  const handleSavePipedEdit = useCallback(() => {
    const sid = activeSessionId
    if (!sid) return
    updateSession(sid, s => ({ ...s, pipedPrompt: (editingPiped || '').trim() }))
    setEditingPiped(null)
  }, [activeSessionId, editingPiped, updateSession])

  // 气泡文本 + 手打文本 = 真正发送的内容（气泡在前，与快捷提示词原先前置追加的行为一致）
  const composeDraft = useCallback((text: string, atts: DraftAttachment[]) => {
    const refs = atts.filter(a => a.kind === 'ref').map(a => a.text)
    const parts = refs.length > 0 ? [refs.join('; ')] : []
    for (const a of atts) if (a.kind !== 'ref') parts.push(a.text)
    const body = text.trim()
    if (body) parts.push(body)
    return parts.join('\n')
  }, [])

  // ── 立即派发输入框内容（busy 时即插话，不排队）──
  const dispatchInput = useCallback(async () => {
    if (!activeSessionId) return
    const message = composeDraft(inputValue, draftStore.get(activeSessionId).attachments).trim()
    if (!message) return
    draftStore.update(activeSessionId, () => EMPTY_DRAFT)
    closePredictions()
    setPredictions([])
    await dispatchMessage(message)
  }, [activeSessionId, inputValue, composeDraft, dispatchMessage, closePredictions])

  // ── Send handler (immediate, idle only) ──
  const handleSend = useCallback(async () => {
    if (state.busy) return
    await dispatchInput()
  }, [state.busy, dispatchInput])

  // ── Enter key: pipe while busy, send when idle ──
  // While the agent is running, Enter appends the draft to a per-session
  // pipedPrompt buffer (shown as a "piped" chip) instead of sending; the
  // buffer is auto-dispatched when the session returns to idle.
  const handleEnter = useCallback(() => {
    if (!activeSessionId) return
    const atts = draftStore.get(activeSessionId).attachments
    const text = composeDraft(inputValue, atts).trim()
    if (!text) return
    if (state.busy) {
      draftStore.update(activeSessionId, () => EMPTY_DRAFT)
      updateSession(activeSessionId, (s) => {
        const prev = s.pipedPrompt || ''
        const sep = prev ? '\n' : ''
        return { ...s, pipedPrompt: prev + sep + text }
      })
      return
    }
    handleSend()
  }, [activeSessionId, inputValue, state.busy, composeDraft, updateSession, handleSend])

  // ── Auto-dispatch piped prompt when session returns to idle ──
  // busy true→false (turn done) and no pending permission → flush piped.
  const prevBusyRef = useRef(state.busy)
  useEffect(() => {
    const wasBusy = prevBusyRef.current
    prevBusyRef.current = state.busy
    if (!wasBusy || state.busy || state.pendingPermission || !activeSessionId) return
    const piped = (state.pipedPrompt || '').trim()
    if (!piped) return
    dispatchMessage(piped)
  }, [state.busy, state.pendingPermission, activeSessionId, dispatchMessage, state.pipedPrompt])

  // ── ExitPlanMode "Clear & Execute": kill plan-mode subprocess, respawn in bypassPermissions,
  // re-inject plan from disk as first message. onDeny 委托 aiStore.handlePlanDeny;
  // onClearExecute 需切 UI permission mode 故留组件内(被调先于主调)。
  const modelRef = useRef(state.model)
  modelRef.current = state.model
  const handlePlanClearExecute = useCallback(async (sessionId: string, planFilePath: string, modelOverride?: string) => {
    if (!planFilePath) return
    updateSession(sessionId, (s) => ({
      ...s,
      pendingPermission: null,
      busy: true,
      ready: false,
    }))
    aiLive.clear(sessionId)
    onPermissionModeChange('bypassPermissions')
    const model = modelOverride || modelRef.current
    await window.api.ai.clearAndExecutePlan(sessionId, planFilePath, model)
  }, [updateSession, onPermissionModeChange])

  // ── ExitPlanMode "Continue": kill + --resume respawn → restore full context ──
  const handlePlanContinue = useCallback(async (sessionId: string, requestId: string, modelOverride?: string) => {
    if (!requestId) return
    updateSession(sessionId, (s) => ({
      ...s,
      pendingPermission: null,
      busy: true,
      ready: false,
    }))
    aiLive.clear(sessionId)
    onPermissionModeChange('bypassPermissions')
    const model = modelOverride || modelRef.current
    await window.api.ai.clearAndExecutePlan(sessionId, '', model, true)
  }, [updateSession, onPermissionModeChange])

  // ── Revert / Fork handlers ──────────────────────────────────────

  // turn 由 MessageList 按 userTurns 绑定；回退点只认报文 lineIdx，气泡序号只用来切显示。
  // pi 没有 userTurns（lineIdx = -1），退回渲染层轮次下标 + content/occurrence。
  const handleRevert = useCallback(async (turn: RevertTurnRef, bubbleMsgIdx: number, scope: 'conversation' | 'both' = 'conversation') => {
    if (!activeSessionId || !workspacePath) return

    const savedMessages = state.messages
    const truncatedMessages = state.messages.slice(0, bubbleMsgIdx)

    if (turn.content) setInputValue(turn.content)

    updateSession(activeSessionId, (s) => ({
      ...s,
      messages: truncatedMessages,
      busy: false,
      pendingPermission: null,
    }))
    aiLive.clear(activeSessionId)

    const result = await window.api.ai.revert({
      sessionId: activeSessionId,
      scope,
      cwd: workspacePath,
      ...(turn.lineIdx >= 0
        ? { lineIdx: turn.lineIdx, content: turn.content }
        : { userMessageIndex: turn.turnIdx, content: turn.content, occurrence: countContentOccurrencesBefore(state.messages, bubbleMsgIdx, turn.content) }),
    })

    if (!result.success) {
      updateSession(activeSessionId, (s) => ({
        ...s,
        messages: savedMessages,
        busy: false,
      }))
    }
    // 成功失败都刷新：失败可能是 stale（轮次快照已过期），下次点击必须基于最新报文
    aiStore.refreshUserTurns(activeSessionId)
    return result.success
  }, [activeSessionId, workspacePath, state.messages, updateSession, setInputValue])

  const handleRevertAndCode = useCallback((turn: RevertTurnRef, bubbleMsgIdx: number) =>
    handleRevert(turn, bubbleMsgIdx, 'both'), [handleRevert])

  const handleFork = useCallback(async (turnIdx: number) => {
    if (!activeSessionId || !onForkSession) return
    const turn = state.userTurns[turnIdx]
    if (turn) {
      onForkSession({ turnIdx, lineIdx: turn.lineIdx, content: turn.content, isInternal: turn.isInternal }, 0)
      return
    }
    // pi 无 userTurns / 报文轮次未回：退回渲染层下标
    const targetMsgIdx = findMessageIndexForUserMessage(state.messages, turnIdx)
    const targetContent = (targetMsgIdx >= 0 ? state.messages[targetMsgIdx]?.content : undefined) ?? ''
    const occurrence = countContentOccurrencesBefore(state.messages, targetMsgIdx, targetContent)
    onForkSession({ turnIdx, lineIdx: -1, content: targetContent, isInternal: false }, occurrence)
  }, [activeSessionId, onForkSession, state.userTurns, state.messages])

  // ── Todo list ──
  const todoItems = useMemo(() => deriveTodoList(state.messages), [state.messages])

  // 分支/恢复会话的首屏：历史还没读回来时别渲染空态（大图标+居中输入），
  // 否则新开的分支会话会先闪一帧空页面再跳到对话
  const awaitingHistory = variant !== 'bot' && !state.ready && !!resumeSessionId && state.messages.length === 0
  const showEmptyCenter = state.messages.length === 0 && !liveStreaming
  const emptyExamplePrompts = variant === 'bot' ? BOT_EXAMPLE_PROMPTS : EXAMPLE_PROMPTS
  const botPromptItems = variant === 'bot' ? [...emptyExamplePrompts, ...(quickPrompts || [])] : []
  const pickExamplePrompt = (item: (typeof emptyExamplePrompts)[number]) => {
    if (variant === 'bot') {
      setInputValue(t(item.prompt))
      requestAnimationFrame(() => {
        const el = inputRef.current
        if (!el) return
        el.focus({ preventScroll: true })
        el.setSelectionRange(el.value.length, el.value.length)
      })
      return
    }
    addAttachment({
      id: `prompt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: 'prompt',
      label: t(item.label),
      text: t(item.prompt),
    })
    inputRef.current?.focus({ preventScroll: true })
  }
  // pi 的 select/input/editor 复用问答卡，但回执走 extension_ui_response（普通权限通道）；
  // claude 的 AskUserQuestion 只有「拒绝」需要特殊处理（实测回 deny 后模型仍会继续干活，
  // 所以拒绝要走暂停），其余权限一律走普通 control_response。
  const answerResponder = state.pendingPermission?.toolInput?.piUiId != null || state.pendingPermission?.tool !== 'AskUserQuestion'
    ? aiStore.handlePermissionResponse
    : aiStore.handleAskUserQuestion

  const composerTextarea = (
    <textarea
      ref={attachInput}
      rows={variant === 'bot' ? 1 : undefined}
      value={inputValue}
      onChange={(e) => {
        const val = e.target.value
        if (predictOpen) closePredictions()
        setInputValue(val)
        const isSlash = val.startsWith('/')
        const slashMatch = /^\/([^\s]*)$/.exec(val)
        if (slashMatch) {
          setSlashMenuOpen(true)
          setSlashFilter(slashMatch[1])
          setSlashSelectedIndex(0)
        } else {
          setSlashMenuOpen(false)
          setSlashFilter('')
        }
        const el = e.target as HTMLTextAreaElement
        const caret = el.selectionStart ?? val.length
        const before = val.slice(0, caret)
        const m = before.match(/(^|\s)@([^\s@]*)$/)
        if (m && !isSlash) {
          mentionTriggerStartRef.current = caret - m[2].length - 1
          setMentionFilter(m[2])
          setMentionMenuOpen(true)
          setMentionSelectedIndex(0)
        } else if (!m) {
          setMentionMenuOpen(false)
        }
      }}
      onKeyDown={(e) => {
        if (mentionMenuOpen) {
          if (e.key === 'ArrowDown' && mentionResults.length) {
            e.preventDefault()
            setMentionSelectedIndex(prev => (prev + 1) % mentionResults.length)
            return
          }
          if (e.key === 'ArrowUp' && mentionResults.length) {
            e.preventDefault()
            setMentionSelectedIndex(prev => (prev - 1 + mentionResults.length) % mentionResults.length)
            return
          }
          if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault()
            const item = mentionResults[mentionSelectedIndex]
            if (item) selectMention(item)
            else closeMention()
            return
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            closeMention()
            return
          }
        }
        if (slashMenuOpen) {
          const activeCommands = state.slashCommands.length > 0 || isPi ? state.slashCommands : enrichSlashCommands(Object.keys(SLASH_COMMAND_DESCRIPTIONS))
          const filtered = activeCommands.filter(c => c.name.toLowerCase().startsWith(slashFilter.toLowerCase()))
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setSlashSelectedIndex(prev => (prev + 1) % filtered.length)
            return
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault()
            setSlashSelectedIndex(prev => (prev - 1 + filtered.length) % filtered.length)
            return
          }
          if (e.key === 'Enter' || e.key === 'Tab') {
            const cmd = filtered[slashSelectedIndex]
            if (cmd) {
              e.preventDefault()
              setInputValue(`/${cmd.name} `)
              setSlashMenuOpen(false)
              setSlashFilter('')
              setSlashSelectedIndex(0)
              return
            }
            setSlashMenuOpen(false)
            setSlashFilter('')
            setSlashSelectedIndex(0)
            if (e.key === 'Tab') {
              e.preventDefault()
              return
            }
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            setSlashMenuOpen(false)
            setSlashFilter('')
            setSlashSelectedIndex(0)
            return
          }
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          if (e.ctrlKey || e.metaKey) void dispatchInput()
          else handleEnter()
        }
      }}
      placeholder={state.ready ? t('Type a message...') : t('Initializing...')}
      disabled={!state.ready}
      onPaste={handlePaste}
      onContextMenu={async (e) => {
        e.preventDefault()
        e.stopPropagation()
        const el = e.currentTarget as HTMLTextAreaElement
        el.focus()
        if (await pasteFromClipboard()) return
        let clipText = ''
        try { clipText = await navigator.clipboard.readText() } catch {}
        if (clipText && isLongText(clipText)) {
          addPastedText(clipText)
          return
        }
        if (document.execCommand('paste')) return
        if (clipText) {
          el.setRangeText(clipText, el.selectionStart, el.selectionEnd, 'end')
          el.dispatchEvent(new Event('input', { bubbles: true }))
        }
      }}
      className={`ai-tab__textarea block w-full text-sm bg-transparent px-0 text-ide-text
                 placeholder:text-ide-text-muted/50 resize-none
                 focus:outline-none disabled:opacity-50 leading-relaxed ${
                   variant === 'bot' ? 'py-0.5 min-h-[1.5rem]' : 'pt-0.5 pb-px min-h-[3rem]'
                 }`}
    />
  )

  const plusButton = (
    <div ref={plusMenuRef} className="ai-tab__plus relative shrink-0">
      <button
        type="button"
        onClick={() => { setPlusMenuOpen(v => !v) }}
        className={`ai-tab__plus-btn w-7 h-7 flex items-center justify-center rounded-lg transition-colors ${
          plusMenuOpen
            ? 'bg-ide-accent/15 text-ide-accent'
            : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'
        }`}
        title={t('Commands')}
      >
        <Plus size={14} strokeWidth={2} />
      </button>
      {plusMenuOpen && (
        <div className="ai-tab__plus-menu absolute bottom-full left-0 mb-1.5 z-30
                        bg-ide-sidebar border border-ide-border rounded-lg
                        shadow-lg min-w-[130px] py-0.5 animate-fade-in">
          <button
            type="button"
            onClick={() => { setPlusMenuOpen(false); void pickFiles() }}
            className="ai-tab__plus-menu-item w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-ide-text hover:bg-ide-hover transition-colors"
            title={t('Attach files')}
          >
            <Paperclip size={13} strokeWidth={2} className="shrink-0" />
            <span className="truncate">{t('Attach files')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPlusMenuOpen(false)
              if (inputValue === '') setInputValue('/')
              setSlashMenuOpen(true)
              setSlashFilter('')
              setSlashSelectedIndex(0)
              inputRef.current?.focus({ preventScroll: true })
            }}
            className="ai-tab__plus-menu-item w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-ide-text hover:bg-ide-hover transition-colors"
            title={t('Commands')}
          >
            <Slash size={13} strokeWidth={2} className="shrink-0" />
            <span className="truncate">{t('Commands')}</span>
          </button>
        </div>
      )}
    </div>
  )

  const sendStopButton = state.busy ? (
    <button
      type="button"
      onClick={() => {
        if (!activeSessionId) return
        if (forceArmed) aiStore.forceStop(activeSessionId)
        else {
          setInterruptTried(true)
          window.api.ai.cancel(activeSessionId)
        }
      }}
      className={`ai-tab__stop-btn w-7 h-7 shrink-0 flex items-center justify-center ${variant === 'bot' ? 'rounded-full' : 'rounded-lg'} transition-colors ${
        forceArmed
          ? 'bg-ide-danger text-white hover:bg-ide-danger/90'
          : 'bg-ide-danger/20 hover:bg-ide-danger/30 text-ide-danger'
      }`}
      title={forceArmed ? t('Force Stop') : t('Cancel')}
    >
      <Square size={13} strokeWidth={2.5} />
    </button>
  ) : (
    <button
      type="button"
      onClick={handleSend}
      disabled={(!inputValue.trim() && attachments.length === 0) || !state.ready}
      className={`ai-tab__send-btn w-7 h-7 shrink-0 flex items-center justify-center ${variant === 'bot' ? 'rounded-full' : 'rounded-lg'}
                 bg-ide-accent hover:bg-ide-accent-hover text-white
                 transition-colors disabled:opacity-30 disabled:cursor-not-allowed`}
      title={t('Send')}
    >
      <ArrowUp size={15} strokeWidth={2.5} />
    </button>
  )

  const inputArea = (
      <div className={`ai-tab__input-area relative shrink-0 w-full ${PANEL_MAX_W} mx-auto px-2 py-2`}>
        <div
          onPointerDown={(e) => startContentResize(e, -1)}
          title={t('Resize width')}
          className="ai-tab__resize-handle absolute left-0 top-1/2 -translate-y-1/2 w-2 h-14 -ml-1 cursor-col-resize group flex items-center justify-center"
        >
          <span className="w-0.5 h-8 rounded-full bg-ide-accent/60 opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>
        <div
          onPointerDown={(e) => startContentResize(e, 1)}
          title={t('Resize width')}
          className="ai-tab__resize-handle absolute right-0 top-1/2 -translate-y-1/2 w-2 h-14 -mr-1 cursor-col-resize group flex items-center justify-center"
        >
          <span className="w-0.5 h-8 rounded-full bg-ide-accent/60 opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>
        <div className="relative" ref={predictRootRef}>
          {slashMenuOpen && (
            <div className="absolute bottom-full left-0 right-0 mb-1 z-20">
              <SlashCommandAutocomplete
                commands={state.slashCommands.length > 0 || isPi ? state.slashCommands : enrichSlashCommands(Object.keys(SLASH_COMMAND_DESCRIPTIONS))}
                filter={slashFilter}
                selectedIndex={slashSelectedIndex}
                onSelect={(cmd) => {
                  setInputValue(`/${cmd.name} `)
                  setSlashMenuOpen(false)
                  setSlashFilter('')
                  setSlashSelectedIndex(0)
                  inputRef.current?.focus({ preventScroll: true })
                }}
                onClose={() => {
                  setSlashMenuOpen(false)
                  setSlashFilter('')
                  setSlashSelectedIndex(0)
                }}
              />
            </div>
          )}
          {mentionMenuOpen && (
            <div className="absolute bottom-full left-0 right-0 mb-1 z-20">
              <MentionAutocomplete
                items={mentionResults}
                selectedIndex={mentionSelectedIndex}
                onSelect={selectMention}
              />
            </div>
          )}
          {predictOpen && (
            <div className="absolute bottom-full left-0 right-0 mb-1 z-20">
              <PredictionPanel
                suggestions={predictions}
                loading={predictLoading}
                error={predictError}
                canPredict={canPredict}
                hint={predictHint}
                onPredict={() => { void predictSuggestions(false) }}
                onPick={pickPrediction}
                onClose={closePredictions}
              />
            </div>
          )}

          {/* Pill container */}
          <div
            className={`ai-tab__input-pill border bg-white/10 shadow-sm
                        transition-colors duration-200 ${variant === 'bot' ? 'rounded-3xl' : 'rounded-2xl'} ${
                          dragOverInput
                            ? 'border-ide-accent'
                            : 'border-ide-border focus-within:border-ide-accent'
                        }`}
            onDragOver={(e) => {
              if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return
              e.preventDefault()
              e.stopPropagation()
              e.dataTransfer.dropEffect = 'copy'
              setDragOverInput(true)
            }}
            onDragLeave={() => setDragOverInput(false)}
            onDrop={insertDroppedPaths}
          >

            {/* Attachment chips — 气泡只做展示，完整文本在发送时拼回 */}
            {attachments.length > 0 && (
              <div className="ai-tab__input-chips flex flex-wrap gap-1.5 px-3 pt-2">
                {attachments.map((att) => (
                  att.kind === 'ref' ? (
                    <span
                      key={att.id}
                      className="ai-tab__input-chip ai-tab__input-chip--ref group inline-flex items-center gap-1.5 h-7 pl-2 pr-1 rounded-full
                                 border border-ide-accent/40 bg-ide-accent/10 max-w-[220px] animate-fade-in"
                      title={att.text}
                    >
                      <Plug size={11} strokeWidth={2} className="shrink-0 text-ide-accent/80" />
                      <span className="truncate text-[11px] text-ide-text">{att.label}</span>
                      <button
                        type="button"
                        onClick={() => removeAttachment(att.id)}
                        className="shrink-0 w-5 h-5 grid place-items-center rounded-full text-ide-text-muted opacity-60
                                   group-hover:opacity-100 hover:bg-ide-hover hover:text-ide-text transition-all"
                        title={t('Remove')}
                      >
                        <X size={11} strokeWidth={2} />
                      </button>
                    </span>
                  ) : att.kind === 'image' ? (
                    <span key={att.id} className="ai-tab__input-chip ai-tab__input-chip--image group relative inline-flex shrink-0 animate-fade-in">
                      <img src={att.src} alt={att.label} className="w-14 h-14 rounded-lg object-cover" />
                      <button
                        type="button"
                        onClick={() => removeAttachment(att.id)}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 grid place-items-center rounded-full
                                   bg-ide-sidebar border border-ide-border text-ide-text-muted opacity-0
                                   group-hover:opacity-100 hover:text-ide-text transition-opacity"
                        title={t('Remove')}
                      >
                        <X size={11} strokeWidth={2.5} />
                      </button>
                    </span>
                  ) : att.kind === 'text' ? (
                    <span
                      key={att.id}
                      className="ai-tab__input-chip ai-tab__input-chip--text group inline-flex items-center gap-1.5 h-7 pl-2 pr-1 rounded-full
                                 border border-ide-accent/30 bg-ide-accent/10 max-w-[260px] animate-fade-in"
                    >
                      <button
                        type="button"
                        onClick={() => expandAttachmentToInput(att.id)}
                        className="flex items-center gap-1.5 min-w-0 h-full cursor-text"
                        title={t('Click to edit in the input box')}
                      >
                        <ClipboardList size={13} strokeWidth={2} className="shrink-0 text-ide-accent" />
                        <span className="truncate text-[11px] leading-none text-ide-text">{att.label || t('Pasted text')}</span>
                        <span className="shrink-0 text-[10px] leading-none text-ide-text-muted tabular-nums">
                          {t('{n} lines').replace('{n}', String(countLines(att.text)))}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeAttachment(att.id)}
                        className="shrink-0 w-5 h-5 grid place-items-center rounded-full text-ide-text-muted opacity-60
                                   group-hover:opacity-100 hover:bg-ide-hover hover:text-ide-text transition-all"
                        title={t('Remove')}
                      >
                        <X size={11} strokeWidth={2} />
                      </button>
                    </span>
                  ) : (
                    <span
                      key={att.id}
                      className="ai-tab__input-chip ai-tab__input-chip--prompt group inline-flex items-center gap-1.5 h-7 pl-2 pr-1 rounded-full
                                 border border-ide-accent/30 bg-ide-accent/10 max-w-[220px] animate-fade-in"
                    >
                      <button
                        type="button"
                        onClick={() => expandAttachmentToInput(att.id)}
                        className="flex items-center gap-1.5 min-w-0 cursor-text"
                        title={t('Click to edit in the input box')}
                      >
                        <Sparkles size={11} strokeWidth={2} className="shrink-0 text-ide-accent" />
                        <span className="truncate text-[11px] text-ide-accent">{att.label}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeAttachment(att.id)}
                        className="shrink-0 w-5 h-5 grid place-items-center rounded-full text-ide-accent/70 opacity-60
                                   group-hover:opacity-100 hover:bg-ide-accent/15 hover:text-ide-accent transition-all"
                        title={t('Remove')}
                      >
                        <X size={11} strokeWidth={2} />
                      </button>
                    </span>
                  )
                ))}
              </div>
            )}

            {variant === 'bot' ? (
              <div className="flex items-center gap-1 px-2 py-1.5">
                {plusButton}
                <div className="flex-1 min-w-0">{composerTextarea}</div>
                <div className="flex items-center">{sendStopButton}</div>
              </div>
            ) : (
            <>
            {/* Textarea zone */}
            <div className="ai-tab__input-zone px-4 pt-1.5 pb-0">
              {composerTextarea}
            </div>

            {/* Bottom toolbar */}
            <div className="ai-tab__input-toolbar flex items-center gap-2 px-3 pt-0 pb-1.5
                            border-t border-ide-border/30">
              {/* LEFT: plus + mode selector + predict */}
              <div className="ai-tab__toolbar-left flex items-center gap-1 min-w-0">
                <div className="ai-tab__toolbar-controls flex items-center gap-1 min-w-0">
                  {plusButton}
                  {isPi ? (
                    <PiThinkingLevelSelector
                      value={state.thinkingLevel}
                      sessionId={activeSessionId}
                      onChange={(level) => {
                        if (activeSessionId) aiStore.updateSession(activeSessionId, (s) => ({ ...s, thinkingLevel: level }))
                      }}
                    />
                  ) : (
                    <ModeSelector
                      value={permissionMode}
                      onChange={onPermissionModeChange}
                    />
                  )}
                </div>
                <button
                  type="button"
                  onClick={togglePredictAuto}
                  className={`ai-tab__predict items-center justify-center w-7 h-7 rounded-lg shrink-0
                             transition-colors ${
                               predictAuto
                                 ? 'ai-tab__predict--on text-ide-accent bg-ide-accent/15'
                                 : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'
                             }`}
                  title={predictAuto ? t('Auto predict on, click to turn off') : t('Turn on auto predict after each reply')}
                >
                  {predictLoading
                    ? <Loader2 size={14} className="shrink-0 animate-spin" />
                    : <Sparkles size={14} strokeWidth={2} fill={predictAuto ? 'currentColor' : 'none'} className="shrink-0" />}
                </button>
                <button
                  type="button"
                  onClick={() => { void generateTitle() }}
                  disabled={!canGenerateTitle || titleLoading}
                  className={`ai-tab__title-btn items-center justify-center w-7 h-7 rounded-lg shrink-0
                             transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                               titleError
                                 ? 'text-ide-danger'
                                 : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'
                             }`}
                  title={titleError || (canGenerateTitle ? t('Generate title from conversation') : titleHint)}
                >
                  {titleLoading
                    ? <Loader2 size={14} className="shrink-0 animate-spin" />
                    : <Heading size={14} strokeWidth={2} className="shrink-0" />}
                </button>
              </div>

              {/* CENTER: flex spacer */}
              <div className="flex-1" />

              {/* RIGHT: model badge + context bar + Send/Cancel */}
              <div className="ai-tab__toolbar-right flex items-center gap-1 min-w-0">
                {isPi
                  ? <PiModelBadge model={state.model} sessionId={activeSessionId} />
                  : <ModelBadge model={state.model} sessionId={activeSessionId} />}
                <ContextBar key={activeSessionId ?? 'none'} percent={state.contextPercent} sessionId={activeSessionId} />
                {sendStopButton}
              </div>
            </div>
            </>
            )}
          </div>
        </div>
        {(variant === 'bot' ? !showEmptyCenter : (cwdSelector || quickPrompts)) && (
          <div className="ai-tab__cwd-row flex items-center gap-1.5 min-w-0 mt-1.5">
            <div className="flex-1 min-w-0 flex items-center">{cwdSelector}</div>
            <div className="shrink-0 flex items-center gap-1.5">
              {(variant === 'bot' ? botPromptItems : []).map((item, i) => (
                <button
                  key={`${i}-${item.label}`}
                  type="button"
                  onClick={() => pickExamplePrompt(item)}
                  className="ai-tab__example-btn shrink-0 px-2 py-0.5 text-[11px] border border-ide-border rounded-full text-ide-text-muted hover:text-ide-text hover:bg-ide-hover hover:border-ide-accent/30 transition-colors"
                >
                  {t(item.label)}
                </button>
              ))}
              {(variant === 'bot' ? (botPromptActions || []) : []).map((item, i) => (
                <button
                  key={`action-${i}-${item.label}`}
                  type="button"
                  onClick={item.onClick}
                  className="ai-tab__example-btn shrink-0 px-2 py-0.5 text-[11px] border border-ide-border rounded-full text-ide-text-muted hover:text-ide-text hover:bg-ide-hover hover:border-ide-accent/30 transition-colors"
                >
                  {t(item.label)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

  )

  const runningTool = Object.values(state.runningTools)[0]
  const busyStatusTool = runningTool ? { name: runningTool.tool, elapsed: runningTool.elapsed } : null
  // 与回合结束后的耗时同源：最近一条真实用户输入的 timestamp
  const busyStartAt = lastRealUserTurnStartAt(state.messages)
  const busyToolCount = currentTurnToolCount(state.messages)

  return (
    <div ref={containerRef} tabIndex={-1} style={{ '--ai-content-w': `${contentW}px` } as React.CSSProperties}
      onContextMenu={(e) => {
        if (variant === 'bot') return
        const t = e.target as HTMLElement
        if (t.closest('textarea')) return
        e.preventDefault()
        setTabContextMenu({ x: e.clientX, y: e.clientY })
      }}
      className="ai-tab relative flex-1 flex flex-col overflow-hidden outline-none focus:outline-none focus:ring-0">
      {/* Header */}
      {botHeader ?? (
      <div className="ai-tab__header flex items-center justify-between px-2 py-1 border-b border-ide-border shrink-0 acrylic-titlebar-clean">
        <div className="ai-tab__header-left flex items-center gap-1.5 min-w-0">
            {isPi
              ? <PiLogoIcon size={14} className="shrink-0 text-ide-accent" />
              : <ClaudeLogoIcon size={14} className="shrink-0" />}
            <span className="ai-tab__session-name text-xs font-medium text-ide-text truncate">{state.name || 'untitled'}</span>
            {/* 工作树标签跟标题走，不跟右侧图标挤 */}
            {worktreePath && (
              <span
                className="ai-tab__worktree-chip flex items-center gap-0.5 px-1 h-4 rounded bg-ide-accent/20 text-ide-accent max-w-[160px] shrink min-w-0"
                title={worktreeBranch ? `${worktreeBranch}\n${worktreePath}` : worktreePath}
              >
                <GitBranch size={10} className="shrink-0" />
                <span className="text-[10px] truncate">{(worktreeBranch || worktreePath.split(/[\\/]/).filter(Boolean).pop() || '').replace(/^worktree-/, '')}</span>
              </span>
            )}
          </div>
        <div className="ai-tab__header-actions flex items-center gap-1">
          {state.messages.length > 0 && (
            <>
              {state.computerUse && (
                <span className="w-5 h-5 rounded flex items-center justify-center bg-ide-accent/20 text-ide-accent" title={t('Computer Use')}>
                  <Monitor size={14} />
                </span>
              )}
              {state.browserUse && (
                <span className="w-5 h-5 rounded flex items-center justify-center bg-ide-accent/20 text-ide-accent" title={t('Browser Control')}>
                  <Globe size={14} />
                </span>
              )}
              {!worktreePath && worktreeEnabled && (
                <span className="w-5 h-5 rounded flex items-center justify-center bg-ide-accent/20 text-ide-accent" title={t('Isolate in worktree')}>
                  <GitBranch size={14} />
                </span>
              )}
            </>
          )}
          {/* Branch graph view — claude 与 pi 都有（pi 的分支血缘走 parentSession） */}
          <button
            onClick={() => onGraphOpenChange?.(!graphOpen)}
            disabled={state.messages.length === 0}
            className={`ai-tab__header-btn w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${graphOpen ? 'ai-tab__header-btn--active bg-ide-active' : ''}`}
            title={t('Branch Graph')}
          >
            <Network size={14} />
          </button>
          {/* Session history — Claude JSONL only */}
          {!isPi && (
            <button
              onClick={async () => {
                const { configDir } = readAiCliConfig()
                const result = await window.api.ai.listSessions(workspacePath || undefined, configDir)
                if (result.sessions?.length > 0) {
                  setSessionHistoryList(result.sessions)
                  setSessionHistoryOpen(true)
                }
              }}
              className="ai-tab__header-btn w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors"
              title={t('Session History')}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5">
                <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
              </svg>
            </button>
          )}
          {/* Continue in new session — 销毁重建，输入框挂摘要 chip（用户轮/末轮回复/改动文件/完整转录路径），免整读 JSONL */}
          <button
            onClick={async () => {
              if (!activeSessionId || !workspacePath) return
              // 路径要在 destroy 前取：销毁后主进程 aiSessions 条目即失效
              const prevPath = state.messages.length > 0
                ? await window.api.ai.sessionFilePath(activeSessionId)
                : null
              // pi 无 userTurns、claude 首轮进行中 turns 未刷新，都从 messages 派生兜底；闭包持有点击时的 state 快照
              const prevTurns = (!isPi && state.userTurns.length > 0)
                ? state.userTurns
                : deriveUserTurns(state.messages).map(turn => ({ lineIdx: 0, content: turn.content, isInternal: false }))
              const digest = state.messages.length > 0
                ? buildSessionDigest(state.messages, prevTurns, prevPath, t)
                : ''
              handleDestroySession(activeSessionId)
              const { cliCommand, configDir } = readAiCliConfig()
              aiStore.ensureCreated(activeSessionId, {
                cwd: spawnCwd,
                autoApprove,
                permissionMode,
                backend,
                cliCommand,
                configDir,
                ...worktreeSpawnOpts,
                computerUse: state.computerUse,
                browserUse: state.browserUse,
              })
              if (digest) {
                addAttachment({ id: `prompt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, kind: 'prompt', label: t('Previous session summary'), text: digest })
                setInputValue(t('Continue based on the attached previous-session summary:'))
              }
              onViewAi()
            }}
            className="ai-tab__header-btn w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors"
            title={t('Continue in new session')}
          >
            <MessageSquarePlus size={14} />
          </button>
        </div>
      </div>
      )}
      {/* Session history dropdown */}
      {sessionHistoryOpen && sessionHistoryList.length > 0 && (
        <div ref={historyRef} className="ai-tab__history-dropdown absolute top-8 right-2 bg-ide-sidebar border border-ide-border rounded-lg shadow-lg z-20 max-h-[28rem] overflow-y-auto w-80 animate-fade-in">
          {sessionHistoryList.map((s: any) => {
            const timeStr = s.timestamp ? new Date(s.timestamp).toLocaleString() : ''
            return (
              <button
                key={s.session_id || s.id}
                onClick={async () => {
                  setSessionHistoryOpen(false)
                  setSessionHistoryList([])
                  if (activeSessionId) {
                    const { cliCommand, configDir } = readAiCliConfig()
                    const history = await window.api.ai.loadSessionMessages(s.session_id || s.id, workspacePath || '', configDir)
                    const historyName = s.name && s.name !== s.session_id ? s.name : ''
                    const computerUse = history.computerUse === true
                    const browserUse = history.browserUse === true
                    await window.api.ai.destroy(activeSessionId)
                    await window.api.ai.create({
                      sessionId: activeSessionId,
                      cwd: workspacePath || '',
                      ...(historyName ? { name: historyName } : {}),
                      autoApprove,
                      permissionMode,
                      backend: 'claude',
                      resumeSessionId: s.session_id || s.id,
                      ...(cliCommand ? { cliCommand } : {}),
                      ...(configDir ? { configDir } : {}),
                      computerUse,
                      browserUse,
                      lazy: true,
                    })
                    aiLive.clear(activeSessionId)
                    updateSession(activeSessionId, () => ({
                      ...EMPTY_SESSION,
                      messages: history.messages,
                      model: history.model || '',
                      slashCommands: enrichSlashCommands(history.slashCommands || []),
                      name: historyName,
                      cwd: workspacePath || '',
                      ready: true,
                      computerUse,
                      browserUse,
                    }))
                    aiStore.refreshUserTurns(activeSessionId)
                  }
                }}
                className="ai-tab__history-item w-full px-2.5 py-2 text-xs text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors text-left"
              >
                <div className="ai-tab__history-item-name truncate">{s.name || s.session_id || s.id}</div>
                {timeStr && (
                  <div className="ai-tab__history-item-meta flex items-center justify-between text-[10px] text-ide-text-muted/50 mt-1">
                    <span className="truncate mr-2">{timeStr}</span>
                    {s.sizeBytes > 0 && <span className="shrink-0">{formatBytes(s.sizeBytes)}</span>}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      )}
      {/* New conversation: 输入框居中,上方 icon + prompts 保持原位置 */}
      {awaitingHistory ? (
        <div className="flex-1 flex items-center justify-center min-h-0 gap-2 text-xs text-ide-text-muted animate-fade-in">
          <span className="h-3.5 w-3.5 rounded-full border-2 border-ide-accent/30 border-t-ide-accent animate-spin shrink-0" />
          <span>{t('Resuming session...')}</span>
        </div>
      ) : graphOpen && !graphDockedRight && !showEmptyCenter ? (
        <ConversationGraph
          sessionId={activeSessionId}
          workspacePath={workspacePath || ''}
          isActive={isActive}
          refreshSignal={graphRefreshSignal}
          busy={state.busy}
          onForkSend={handleGraphForkSend}
          onSendInThisSession={handleGraphSendHere}
          onSendToBranch={handleGraphSendToBranch}
          onOpenBranch={handleGraphOpenBranch}
          onRevealTurn={handleGraphRevealTurn}
          onForkWorktree={isPi ? undefined : handleGraphForkWorktree}
        />
      ) : showEmptyCenter ? (
        <>
        <div className={`ai-tab__empty flex-1 flex flex-col items-center justify-center min-h-0 px-2 ${variant === 'bot' ? 'bot-empty-fade gap-2.5' : 'animate-fade-in gap-3'}`}>
            <div className={`ai-tab__empty-icon text-ide-accent ${variant === 'bot' ? '' : 'animate-zap-glow'}`}>
              {variant === 'bot' ? (
                <div className="bot-empty__avatar">
                  <BotAvatar avatar={botAvatar} className="w-full h-full rounded-[14px] object-cover" emojiClassName="text-6xl select-none" />
                </div>
              ) : isPi ? (
                <PiLogoIcon size={64} />
              ) : (
              <svg
                fill="currentColor"
                fillRule="evenodd"
                height={64}
                width={64}
                viewBox="0 0 24 24"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  clipRule="evenodd"
                  d="M20.998 10.949H24v3.102h-3v3.028h-1.487V20H18v-2.921h-1.487V20H15v-2.921H9V20H7.488v-2.921H6V20H4.487v-2.921H3V14.05H0V10.95h3V5h17.998v5.949zM6 10.949h1.488V8.102H6v2.847zm10.51 0H18V8.102h-1.49v2.847z"
                />
              </svg>
              )}
            </div>
            {variant === 'bot' ? (
            <>
              {bot?.name && <div className="bot-empty__name">{bot.name}</div>}
              {bot && <div className="bot-empty__tagline">{t(BOT_KIND_TAGLINES[bot.kind])}</div>}
              {cwdSelector && <div className="flex items-center justify-center">{cwdSelector}</div>}
            </>
            ) : (
            <div className="ai-tab__empty-gui flex items-center gap-2">
              <button
                onClick={() => toggleGuiTool('computerUse')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border rounded-full transition-colors ${
                  state.computerUse
                    ? 'border-ide-accent/40 bg-ide-accent/10 text-ide-accent'
                    : 'border-ide-border text-ide-text-muted hover:text-ide-text hover:bg-ide-hover hover:border-ide-accent/30'
                }`}
              >
                <Monitor size={13} />
                <span>{t('Enable Computer Use')}</span>
              </button>
              <button
                onClick={() => toggleGuiTool('browserUse')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border rounded-full transition-colors ${
                  state.browserUse
                    ? 'border-ide-accent/40 bg-ide-accent/10 text-ide-accent'
                    : 'border-ide-border text-ide-text-muted hover:text-ide-text hover:bg-ide-hover hover:border-ide-accent/30'
                }`}
              >
                <Globe size={13} />
                <span>{t('Enable Browser Use')}</span>
              </button>
              {!isPi && !worktreeNav?.worktreePath && (
                <button
                  onClick={toggleWorktreeSession}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border rounded-full transition-colors ${
                    worktreeEnabled
                      ? 'border-ide-accent/40 bg-ide-accent/10 text-ide-accent'
                      : 'border-ide-border text-ide-text-muted hover:text-ide-text hover:bg-ide-hover hover:border-ide-accent/30'
                  }`}
                >
                  <GitBranch size={13} />
                  <span>{t('Enable Worktree')}</span>
                </button>
              )}
            </div>
            )}
            {inputArea}
            {variant === 'bot' ? (
              (botPromptItems.length > 0 || (botPromptActions?.length || 0) > 0) && (
                <div className="bot-prompt-cards">
                  {botPromptItems.map((item, i) => (
                    <button
                      key={`${i}-${item.label}`}
                      type="button"
                      onClick={() => pickExamplePrompt(item)}
                      title={t(item.prompt)}
                      className="bot-prompt-card"
                    >
                      <Sparkles size={11} className="shrink-0 text-ide-accent" />
                      <span className="truncate text-[11px] font-medium text-ide-text">{t(item.label)}</span>
                    </button>
                  ))}
                  {(botPromptActions || []).map((item, i) => (
                    <button
                      key={`action-${i}-${item.label}`}
                      type="button"
                      onClick={item.onClick}
                      className="bot-prompt-card"
                    >
                      <Sparkles size={11} className="shrink-0 text-ide-accent" />
                      <span className="truncate text-[11px] font-medium text-ide-text">{t(item.label)}</span>
                    </button>
                  ))}
                </div>
              )
            ) : (
            emptyExamplePrompts.length > 0 && (
            <div className={`ai-tab__empty-prompts flex flex-wrap justify-center gap-1.5 ${PANEL_MAX_W}`}>
              {emptyExamplePrompts.map((item, i) => (
                <button
                  key={i}
                  onClick={() => pickExamplePrompt(item)}
                  className="ai-tab__example-btn px-3 py-1.5 text-xs border border-ide-border rounded-full text-ide-text-muted hover:text-ide-text hover:bg-ide-hover hover:border-ide-accent/30 transition-colors"
                >
                  {t(item.label)}
                </button>
              ))}
            </div>
            )
            )}
          </div>
        </>
      ) : (
        <>
        <div className="ai-tab__scroll-wrap relative flex-1 min-h-0" onMouseMove={onScrollWrapMouseMove} onMouseLeave={() => setBottomBarHover(false)}>
        <div ref={attachScrollContainer} onClick={(e) => {
          if (variant !== 'bot' || !activeSessionId) return
          if ((e.target as Element).closest?.('[data-graph-artifact]')) return
          graphArtifactStore.clear(activeSessionId)
        }} className={`ai-tab__messages h-full min-h-0 overflow-y-auto overflow-x-hidden px-2 pt-2 ${!atBottom ? 'pb-9' : 'pb-2'}`}>
        <div ref={scrollContentRef} className={MSG_GAP}>
        <MessageList
          messages={state.messages}
          userTurns={state.userTurns}
          busy={state.busy}
          pendingPermission={!!state.pendingPermission}
          workspacePath={workspacePath}
          onOpenFile={onOpenFile}
          onRestoreSession={onRestoreSession}
          onRevert={handleRevert}
          onRevertAndCode={handleRevertAndCode}
          onFork={handleFork}
          allowRevertCode={!isPi}
          turnIndexFallback={isPi}
          isActive={isActive}
          botSummaryAvatar={variant === 'bot' ? (botAvatar || '🤖') : undefined}
          botGraphCard={variant === 'bot'}
          graphSessionId={activeSessionId}
          liveSessionId={activeSessionId}
        />
        {!state.ready && state.messages.length > 0 && (
          <div className={`ai-tab__resume flex items-center gap-2 w-full ${CONTENT_MAX_W} mx-auto px-3 py-2 rounded-lg bg-ide-sidebar border border-ide-border/50 text-xs text-ide-text-muted animate-fade-in`}>
            <span className="h-3.5 w-3.5 rounded-full border-2 border-ide-accent/30 border-t-ide-accent animate-spin shrink-0" />
            <span>{t('Resuming session...')}</span>
          </div>
        )}
        {/* Live 区 — 正在生成的正文；提交后由 MessageList 原位接管，不做淡出交接 */}
        {/* isActive=false 的 AiTab 挂在 DOM 里但 display:none：不挂载 live 区，后台会话每次 flush 不再
            产生 markdown/thinking 渲染、动画与滚动量测（store 仍是唯一真相源，切回即补全 live 视图） */}
        <LiveStreamArea sessionId={activeSessionId} isActive={isActive} workspacePath={workspacePath} onOpenFile={onOpenFile} />
        {/* Busy status — 跟随流式输出末尾，不贴输入框；回合结束后由用户气泡下的 cooked 摘要行接管 */}
        {state.busy && isActive && busyStartAt != null && (
          <div className={`w-full ${CONTENT_MAX_W} mx-auto`}>
            <BusyStatus startAt={busyStartAt} backend={isPi ? 'pi' : 'claude'} tool={busyStatusTool} toolCount={busyToolCount} />
          </div>
        )}
        <div ref={messagesEndRef} />
        </div>
        </div>

        <TurnRail turns={railTurns} scrollEl={scrollEl} contentW={contentW} onPick={jumpToUserTurn} />

        {/* 跳到底部:通栏横线 + 中部圆形把手,未贴底且鼠标靠近下缘时显示,整条可点(线宽对齐内容列) */}
        {!atBottom && bottomBarHover && (
          <button
            type="button"
            onClick={jumpToBottom}
            title={t('Jump to Bottom')}
            className="ai-tab__to-bottom absolute inset-x-0 bottom-0 z-10 h-6 flex items-center justify-center group"
          >
            <div className={`relative w-full ${CONTENT_MAX_W} mx-auto flex items-center justify-center`}>
              <span className="absolute inset-x-0 top-1/2 h-px bg-ide-border" />
              <span className="relative h-6 w-6 flex items-center justify-center rounded-full border border-ide-border bg-ide-sidebar text-ide-text-muted group-hover:text-ide-text group-hover:bg-ide-hover transition-colors">
                <ChevronDown size={14} />
              </span>
            </div>
          </button>
        )}
        </div>

      {/* Permission popup — floats above input, not inside scroll area */}
      {state.pendingPermission && activeSessionId && (
        <AiPermErrorBoundary
          key={state.pendingPermission.requestId}
          perm={state.pendingPermission}
          sessionId={activeSessionId}
          onRespond={answerResponder}
        >
          {state.pendingPermission.tool === 'AskUserQuestion' ? (
            <AiAskQuestionCard
              perm={state.pendingPermission}
              sessionId={activeSessionId}
              onRespond={answerResponder}
            />
          ) : (
            <AiPermissionCard
              perm={state.pendingPermission}
              sessionId={activeSessionId}
              onRespond={aiStore.handlePermissionResponse}
            />
          )}
        </AiPermErrorBoundary>
      )}

      {/* Todo list — pins above input so it stays visible */}
      {todoItems.length > 0 && <TodoListPanel items={todoItems} />}

      {/* Piped prompt — queued while busy, auto-sent when idle; 样式对齐 QueueDock（36px 行高 / 14px 图标 / 28px 圆形动作） */}
      {state.pipedPrompt && activeSessionId && editingPiped === null && (
        <div className={`w-full ${PANEL_MAX_W} mx-auto mb-1 px-2`}>
        <div className="ai-tab__piped w-full h-9 flex items-center gap-2.5 px-3 rounded-xl bg-ide-accent/10 border border-ide-accent/30 animate-fade-in">
          <Plug size={14} className="shrink-0 text-ide-text-muted" />
          <span className="text-xs font-medium text-ide-accent/80 shrink-0">{t('Queued')}</span>
          <span className="text-[13px] text-ide-text/80 truncate flex-1 min-w-0" title={state.pipedPrompt}>{state.pipedPrompt}</span>
          <button
            type="button"
            onClick={() => setEditingPiped(state.pipedPrompt ?? '')}
            className="ai-tab__piped-edit shrink-0 w-7 h-7 flex items-center justify-center rounded-full text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors"
            title={t('Edit')}
          >
            <EditIcon size={14} />
          </button>
          <button
            type="button"
            onClick={() => updateSession(activeSessionId, s => ({ ...s, pipedPrompt: '' }))}
            className="ai-tab__piped-dismiss shrink-0 w-7 h-7 flex items-center justify-center rounded-full text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors"
            title={t('Remove')}
          >
            <X size={14} />
          </button>
          <button
            type="button"
            onClick={handleInterjectPiped}
            className="ai-tab__piped-send shrink-0 w-7 h-7 flex items-center justify-center rounded-full text-ide-accent/80 hover:bg-ide-accent/15 hover:text-ide-accent transition-colors"
            title={t('Interject')}
          >
            <Send size={14} />
          </button>
        </div>
        </div>
      )}

      {/* Piped prompt edit mode — textarea 对齐 editor（28px 高/描边/焦点主题色），Enter 保存 / Esc 取消 */}
      {state.pipedPrompt && activeSessionId && editingPiped !== null && (
        <div className={`w-full ${PANEL_MAX_W} mx-auto mb-1 px-2`}>
        <div className="ai-tab__piped w-full min-h-9 flex items-center gap-2.5 px-3 py-1 rounded-xl bg-ide-accent/10 border border-ide-accent/30 animate-fade-in">
          <Plug size={14} className="shrink-0 text-ide-text-muted" />
          <span className="text-xs font-medium text-ide-accent/80 shrink-0">{t('Queued')}</span>
          <textarea
            ref={pipedEditRef}
            value={editingPiped}
            onChange={(e) => setEditingPiped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSavePipedEdit() }
              else if (e.key === 'Escape') { e.preventDefault(); setEditingPiped(null) }
            }}
            rows={Math.max(1, Math.min(3, editingPiped.split('\n').length))}
            className="ai-tab__piped-edit flex-1 min-w-0 min-h-7 px-2 py-0.5 text-[13px] leading-5 text-ide-text bg-transparent rounded-md border border-ide-border/60 resize-none outline-none focus:border-ide-accent/60 transition-colors"
          />
          <button
            type="button"
            onClick={handleInterjectPiped}
            className="ai-tab__piped-send shrink-0 w-7 h-7 flex items-center justify-center rounded-full text-ide-accent/80 hover:bg-ide-accent/15 hover:text-ide-accent transition-colors"
            title={t('Interject')}
          >
            <Send size={14} />
          </button>
          <button
            type="button"
            onClick={handleSavePipedEdit}
            className="ai-tab__piped-save shrink-0 w-7 h-7 flex items-center justify-center rounded-full text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors"
            title={t('Save')}
          >
            <Check size={14} />
          </button>
          <button
            type="button"
            onClick={() => setEditingPiped(null)}
            className="ai-tab__piped-cancel shrink-0 w-7 h-7 flex items-center justify-center rounded-full text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors"
            title={t('Cancel')}
          >
            <X size={14} />
          </button>
        </div>
        </div>
      )}

      {inputArea}
        </>
      )}

      {/* AiTab 右键菜单 */}
      {tabContextMenu && (
        <div
          ref={contextMenuRef}
          style={{ position: 'fixed', left: Math.min(tabContextMenu.x, window.innerWidth - 180), top: Math.min(tabContextMenu.y, window.innerHeight - 120), zIndex: 100 }}
          className="ai-tab__context-menu bg-ide-sidebar border border-ide-border rounded-md shadow-2xl py-1 min-w-[160px] animate-fade-in"
        >
          <button
            disabled={state.messages.length === 0}
            onClick={handleCopyConversation}
            className="ai-tab__context-menu-item w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
          >
            {conversationCopied ? <Check size={12} className="shrink-0 text-ide-accent" /> : <Copy size={12} className="shrink-0" />}
            {t('Copy as Markdown')}
          </button>
          <button
            disabled={!activeSessionId}
            onClick={handleCopySessionPath}
            className="ai-tab__context-menu-item w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
          >
            <FileText size={12} className="shrink-0" />
            {t('Copy Session Path')}
          </button>
          <button
            disabled={state.messages.length === 0}
            onClick={() => { setTabContextMenu(null); onGraphOpenChange?.(!graphOpen) }}
            className="ai-tab__context-menu-item w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent whitespace-nowrap"
          >
            <Network size={12} className="shrink-0" />
            {t('Branch Graph')}
          </button>
        </div>
      )}

      {/* Plan overlay — covers entire dialog */}
      {state.pendingPermission && activeSessionId && state.pendingPermission.tool === 'ExitPlanMode' && (
        <AiExitPlanModeCard
          perm={state.pendingPermission}
          sessionId={activeSessionId}
          onContinue={handlePlanContinue}
          onClearExecute={handlePlanClearExecute}
          onDeny={aiStore.handlePlanDeny}
          workspacePath={workspacePath}
          onOpenFile={onOpenFile}
          brushActive={brushActive}
        />
      )}
    </div>
  )
})

export default AiTab
