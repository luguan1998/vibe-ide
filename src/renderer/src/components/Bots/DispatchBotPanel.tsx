import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  AlertTriangle, ChevronDown, ChevronRight, Focus, ListTodo, Loader2,
  MessageSquare, Plus, Square, TerminalSquare, X,
} from 'lucide-react'
import type { AiPermissionRequest, GitWorkspaceSummary } from '@shared/types'
import type { Bot } from '../../bots/types'
import type { SessionTab } from '../../sessionRestore'
import { isSshSession, sessionGroupKey } from '../../sessionRestore'
import { orderGroups, useEmptyGroups, useGroupOrder } from '../../cwdStore'
import { aiStore } from '../../aiStore'
import { botsStore } from '../../botsStore'
import { removeWaitsForSession } from '../../botAutomation'
import { useI18n } from '../../i18n'
import { Toggle } from './Toggle'
import { FolderIcon } from '../FileIcons'

const normPath = (p: string | null | undefined) =>
  (p ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

const baseName = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || p

function firstLine(text: string | undefined | null, max = 90): string {
  if (!text) return ''
  const line = text.split('\n').map(l => l.trim()).find(Boolean) || ''
  return line.length > max ? `${line.slice(0, max)}…` : line
}

function formatCost(n: number): string {
  if (!n) return ''
  return n >= 0.01 ? `$${n.toFixed(2)}` : `$${n.toFixed(3)}`
}

function contextMeta(value: number | null): { tone: string; meter: string } {
  if (value === null) return { tone: '', meter: '' }
  if (value >= 85) return { tone: 'text-ide-danger', meter: 'bot-meter--danger' }
  if (value >= 65) return { tone: 'text-ide-warning', meter: 'bot-meter--warn' }
  return { tone: '', meter: '' }
}

function sessionTitle(s: SessionTab): string {
  if (s.kind === 'gui') {
    const st = aiStore.getSessionState(s.id)
    const turn = st.userTurns.find(t => !t.isInternal && t.content.trim())
    if (turn) return firstLine(turn.content) || s.name
    for (const m of st.messages) {
      if (m.type === 'user' && m.content && !m.content.startsWith('[session-events]')) {
        return firstLine(m.content) || s.name
      }
    }
  }
  return s.name
}

const costCache = new WeakMap<object, number>()

function messageCost(messages: { costUsd?: number }[]): number {
  const cached = costCache.get(messages)
  if (cached !== undefined) return cached
  let n = 0
  for (const m of messages) n += m.costUsd || 0
  costCache.set(messages, n)
  return n
}

function sessionRuntime(s: SessionTab) {
  if (s.kind !== 'gui') {
    return { cost: 0, context: null as number | null, pending: null as AiPermissionRequest | null, runningTool: null as { tool: string; elapsed: number } | null }
  }
  const st = aiStore.getSessionState(s.id)
  const cost = messageCost(st.messages)
  const runningTool = Object.values(st.runningTools || {})[0]
  return {
    cost,
    context: st.contextPercent,
    pending: st.pendingPermission,
    runningTool: runningTool ? { tool: runningTool.tool, elapsed: runningTool.elapsed } : null,
  }
}

interface TodoNote {
  id: string
  text: string
}

function loadTodos(key: string): TodoNote[] {
  try {
    const raw = localStorage.getItem(key)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr.filter(n => n && typeof n.id === 'string' && typeof n.text === 'string') : []
  } catch {
    return []
  }
}

interface TaskView {
  key: string
  session: SessionTab
  title: string
  status: 'needs' | 'running' | 'idle'
  cost: number
  context: number | null
  pending: AiPermissionRequest | null
  runningTool: { tool: string; elapsed: number } | null
  filesCount: number
  additions: number
  deletions: number
  createdAt: number
}

function Section({ title, tone, count, defaultOpen = true, children }: {
  title: string
  tone?: string
  count?: number
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div>
      <div className="bot-section-head">
        <button onClick={() => setOpen(v => !v)} className="flex items-center gap-1 min-w-0 text-left">
          {open ? <ChevronDown size={11} className="text-ide-text-muted" /> : <ChevronRight size={11} className="text-ide-text-muted" />}
          <span className={`bot-section-head__title ${tone || ''}`}>{title}</span>
          {count !== undefined && <span className="section-head__count">{count}</span>}
        </button>
      </div>
      {open && children}
    </div>
  )
}

function PermissionBlock({ sessionId, pending, onOpenSession }: {
  sessionId: string
  pending: AiPermissionRequest
  onOpenSession: (id: string) => void
}) {
  const { t } = useI18n()
  const isQuestion = pending.tool === 'AskUserQuestion' || pending.tool === 'ExitPlanMode'
  const detail = pending.command || pending.description || ''
  return (
    <div className="bot-permission mx-2.5 mb-2 px-2.5 py-2">
      <div className="flex items-start gap-1.5">
        <AlertTriangle size={11} className="mt-0.5 shrink-0 text-ide-warning" />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-medium text-ide-warning">{pending.tool}</div>
          {detail && <div className="mt-0.5 text-[11px] text-ide-text-muted break-all line-clamp-2">{detail}</div>}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-1">
        {!isQuestion && (
          <>
            <button
              onClick={() => aiStore.handlePermissionResponse(sessionId, pending.requestId, true, pending.tool, pending.toolInput)}
              className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-ide-accent text-white hover:bg-ide-accent-hover transition-colors"
            >
              {t('Allow')}
            </button>
            <button
              onClick={() => aiStore.handlePermissionResponse(sessionId, pending.requestId, false, pending.tool, pending.toolInput)}
              className="px-2.5 py-1 rounded-md text-[11px] text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors"
            >
              {t('Deny')}
            </button>
          </>
        )}
        <button
          onClick={() => onOpenSession(sessionId)}
          className="px-2.5 py-1 rounded-md text-[11px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          {t('Open')}
        </button>
      </div>
    </div>
  )
}

function TaskCard({ view, agentStatus, summaryByPath, onOpenSession, onStop }: {
  view: TaskView
  agentStatus: Record<string, 'running' | 'idle' | 'warn'>
  summaryByPath: Map<string, GitWorkspaceSummary>
  onOpenSession: (id: string) => void
  onStop: (session: SessionTab) => void
}) {
  const { t } = useI18n()
  const first = view.session
  const stopTarget = agentStatus[first.id] === 'running' ? first : undefined
  const meta = summaryByPath.get(normPath(first.worktreePath || first.cwd))
  const branch = meta?.branch || first.worktreeBranch || ''
  const repo = baseName(meta?.repoRoot || first.cwd)
  const statusCls = view.status === 'needs' ? 'bot-quest-card--needs' : view.status === 'running' ? 'bot-quest-card--running' : ''
  const iconCls = view.status === 'needs' ? 'bot-quest-card__icon--needs' : view.status === 'running' ? 'bot-quest-card__icon--accent' : ''
  const { tone: ctxTone, meter: ctxMeter } = contextMeta(view.context)
  return (
    <div className={`group bot-quest-card ${statusCls}`}>
      <span className="bot-quest-card__bar" style={{ background: `rgb(${view.status === 'needs' ? 'var(--ide-warning)' : view.status === 'running' ? 'var(--ide-accent)' : 'var(--ide-text-muted)'} / ${view.status === 'idle' ? 0.35 : 0.85})` }} />
      <div className="flex items-start gap-2 pl-2.5 pr-2 py-2">
        <span className={`mt-0.5 shrink-0 w-6 h-6 bot-quest-card__icon ${iconCls}`}>
          {view.status === 'needs'
            ? <AlertTriangle size={12} />
            : view.status === 'running'
              ? <Loader2 size={12} className="animate-spin" />
              : first.kind === 'gui'
                ? <MessageSquare size={12} />
                : <TerminalSquare size={12} />}
        </span>
        <button onClick={() => onOpenSession(first.id)} className="flex-1 min-w-0 text-left">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="truncate text-xs font-medium text-ide-text">{view.title}</span>
          </div>
          <div className="truncate text-[11px] text-ide-text-muted">
            {repo}{branch ? ` · ${branch}` : ''}
          </div>
          {view.runningTool && (
            <div className="mt-1 flex items-center gap-1 text-[11px] text-ide-accent">
              <Loader2 size={9} className="animate-spin" />
              <span className="truncate">{view.runningTool.tool}</span>
              <span className="shrink-0 text-ide-text-muted tabular-nums">{Math.max(1, Math.round(view.runningTool.elapsed))}s</span>
            </div>
          )}
          {(view.filesCount > 0 || view.context !== null || !!formatCost(view.cost)) && (
            <div className="mt-1 flex items-center gap-2 text-[11px] text-ide-text-muted">
              {view.filesCount > 0 && (
                <span className="tabular-nums">
                  {view.filesCount} {t('files')}
                  <span className="text-ide-success"> +{view.additions}</span>
                  <span className="text-ide-danger"> -{view.deletions}</span>
                </span>
              )}
              {view.context !== null && (
                <span className="inline-flex items-center gap-1">
                  <span className={`bot-meter ${ctxMeter}`}><span style={{ width: `${Math.min(100, Math.max(0, view.context))}%` }} /></span>
                  <span className={`tabular-nums ${ctxTone}`}>{Math.round(view.context)}%</span>
                </span>
              )}
              {formatCost(view.cost) && <span className="tabular-nums">{formatCost(view.cost)}</span>}
            </div>
          )}
        </button>
        {stopTarget && (
          <div className="hidden group-hover:flex items-center shrink-0">
            <button
              onClick={() => onStop(stopTarget)}
              title={t('Interrupt')}
              className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors"
            >
              <Square size={10} />
            </button>
          </div>
        )}
      </div>

      {view.pending && (
        <PermissionBlock sessionId={first.id} pending={view.pending} onOpenSession={onOpenSession} />
      )}
    </div>
  )
}

export function DispatchBotPanel({ bot, sessions, agentStatus, onOpenSession }: {
  bot: Bot
  sessions: SessionTab[]
  agentStatus: Record<string, 'running' | 'idle' | 'warn'>
  onOpenSession: (sessionId: string) => void
}) {
  const { t } = useI18n()
  const groupOrder = useGroupOrder()
  const emptyGroups = useEmptyGroups()
  const todoKey = `vibe-ide-dispatch-todos-${bot.id}`
  const [todos, setTodos] = useState<TodoNote[]>(() => loadTodos(todoKey))
  const [todoFocusId, setTodoFocusId] = useState<string | null>(null)
  const [summaries, setSummaries] = useState<GitWorkspaceSummary[]>([])
  const [cwdOpen, setCwdOpen] = useState(false)

  useEffect(() => {
    setTodos(loadTodos(`vibe-ide-dispatch-todos-${bot.id}`))
  }, [bot.id])

  const saveTodos = (next: TodoNote[]) => {
    setTodos(next)
    try {
      if (next.length) localStorage.setItem(todoKey, JSON.stringify(next))
      else localStorage.removeItem(todoKey)
    } catch {}
  }

  const addTodo = () => {
    const id = `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    saveTodos([...todos, { id, text: '' }])
    setTodoFocusId(id)
  }

  const updateTodoText = (id: string, text: string) => {
    saveTodos(todos.map(n => (n.id === id ? { ...n, text } : n)))
  }

  const removeTodo = (id: string) => {
    saveTodos(todos.filter(n => n.id !== id))
  }

  const disabled = useMemo(() => new Set(bot.disabledCwds || []), [bot.disabledCwds])
  const trackedSessions = useMemo(
    () => sessions.filter(s => !disabled.has(sessionGroupKey(s))),
    [sessions, disabled]
  )

  const runtimeKey = useSyncExternalStore(aiStore.subscribe, () => trackedSessions.map(s => {
    if (s.kind !== 'gui') return '000'
    const st = aiStore.getSessionState(s.id)
    return `${st.busy ? 1 : 0}${st.pendingPermission ? 1 : 0}${st.messages.length}${st.contextPercent ?? ''}${Object.values(st.runningTools || {}).map(r => Math.floor(r.elapsed / 5)).join('.')}`
  }).join(','))

  const statusKey = useMemo(
    () => trackedSessions.map(s => `${s.id}:${agentStatus[s.id] || ''}:${s.worktreePath || s.cwd}`).join('|'),
    [trackedSessions, agentStatus]
  )

  useEffect(() => {
    const paths = Array.from(new Set(trackedSessions.map(s => s.worktreePath || s.cwd).filter(Boolean)))
    if (paths.length === 0) { setSummaries([]); return }
    let cancelled = false
    const timer = setTimeout(() => {
      window.api.git.summaryBatch(paths)
        .then(res => { if (!cancelled) setSummaries(res) })
        .catch(() => {})
    }, 500)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [statusKey])

  const summaryByPath = useMemo(() => {
    const m = new Map<string, GitWorkspaceSummary>()
    for (const s of summaries) m.set(normPath(s.cwd), s)
    return m
  }, [summaries])

  const views = useMemo(() => {
    const list: TaskView[] = trackedSessions.map(s => {
      const rt = sessionRuntime(s)
      const anyWarn = agentStatus[s.id] === 'warn'
      const running = agentStatus[s.id] === 'running' || (s.kind === 'gui' && aiStore.getSessionState(s.id).busy)
      const sum = summaryByPath.get(normPath(s.worktreePath || s.cwd))
      return {
        key: `session:${s.id}`,
        session: s,
        title: sessionTitle(s),
        status: rt.pending || anyWarn ? 'needs' : running ? 'running' : 'idle',
        cost: rt.cost,
        context: rt.context,
        pending: rt.pending,
        runningTool: rt.runningTool,
        filesCount: sum && !sum.error ? sum.filesCount : 0,
        additions: sum && !sum.error ? sum.additions : 0,
        deletions: sum && !sum.error ? sum.deletions : 0,
        createdAt: s.createdAt,
      }
    })
    const rank = { needs: 0, running: 1, idle: 2 }
    return list.sort((a, b) => rank[a.status] - rank[b.status] || b.createdAt - a.createdAt)
  }, [trackedSessions, agentStatus, runtimeKey, summaryByPath])

  const needs = views.filter(v => v.status === 'needs')
  const running = views.filter(v => v.status === 'running')
  const idle = views.filter(v => v.status === 'idle')

  const stopSession = (session: SessionTab) => {
    if (session.kind === 'gui') window.api.ai.cancel(session.id)
    else window.api.terminal.write(session.id, '\x03')
  }

  const localSessions = useMemo(() => sessions.filter(s => !isSshSession(s)), [sessions])
  const groups = useMemo(() => {
    const keys = orderGroups(localSessions.map(sessionGroupKey), groupOrder, emptyGroups)
    return keys.map(key => ({
      key,
      sessions: localSessions.filter(s => sessionGroupKey(s) === key),
    }))
  }, [localSessions, groupOrder, emptyGroups])

  const toggleCwd = (cwd: string, enabled: boolean) => {
    const next = new Set(disabled)
    if (enabled) next.delete(cwd)
    else next.add(cwd)
    botsStore.update(bot.id, { disabledCwds: next.size ? Array.from(next) : undefined })
    if (!enabled) {
      const ids = new Set(groups.find(g => g.key === cwd)?.sessions.map(s => s.id) || [])
      for (const sid of ids) removeWaitsForSession(bot.id, sid)
      for (const trig of bot.triggers || []) {
        if (trig.kind === 'session' && trig.sessionId && ids.has(trig.sessionId)) {
          botsStore.removeTrigger(bot.id, trig.id)
        }
      }
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="shrink-0 border-b border-ide-border/50">
        <div className="flex items-center h-8 px-3 pr-1.5 gap-2 text-xs text-ide-text-muted">
          <ListTodo size={12} className="shrink-0" />
          <span className="flex-1 text-left">{t('Todo')}</span>
          <button
            type="button"
            onClick={addTodo}
            title={t('Add todo')}
            className="shrink-0 w-6 h-6 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
          >
            <Plus size={13} />
          </button>
        </div>
        {todos.length > 0 && (
          <div className="max-h-[32vh] overflow-y-auto px-2 pb-2 space-y-1.5">
            {todos.map(note => (
              <div key={note.id} className="group relative bot-todo-note">
                <textarea
                  autoFocus={note.id === todoFocusId}
                  value={note.text}
                  onChange={e => updateTodoText(note.id, e.target.value)}
                  placeholder={t('Jot down tasks...')}
                  rows={2}
                  onBlur={() => { if (todoFocusId === note.id) setTodoFocusId(null) }}
                  className="w-full pl-3 pr-7 py-2 rounded-lg bg-transparent text-xs text-ide-text leading-relaxed resize-none outline-none focus:outline-none focus-visible:outline-none placeholder:text-ide-text-muted/50"
                />
                <button
                  type="button"
                  onClick={() => removeTodo(note.id)}
                  title={t('Delete')}
                  className="hidden group-hover:flex absolute top-1.5 right-1.5 w-5 h-5 rounded items-center justify-center text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors"
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2 pt-1 space-y-3">
        {views.length === 0 && (
          <div className="flex flex-col items-center justify-center py-8 gap-2.5 text-center">
            <span className="bot-panel-empty__emblem"><MessageSquare size={20} /></span>
            <span className="text-[11px] text-ide-text-muted/80">{t('No sessions yet')}</span>
          </div>
        )}

        {needs.length > 0 && (
          <Section title={t('Needs you')} tone="text-ide-warning" count={needs.length}>
            <div className="flex flex-col gap-0.5">
              {needs.map(v => (
                <TaskCard
                  key={v.key}
                  view={v}
                  agentStatus={agentStatus}
                  summaryByPath={summaryByPath}
                  onOpenSession={onOpenSession}
                  onStop={stopSession}
                />
              ))}
            </div>
          </Section>
        )}

        {running.length > 0 && (
          <Section title={t('Running')} tone="text-ide-accent" count={running.length}>
            <div className="flex flex-col gap-0.5">
              {running.map(v => (
                <TaskCard
                  key={v.key}
                  view={v}
                  agentStatus={agentStatus}
                  summaryByPath={summaryByPath}
                  onOpenSession={onOpenSession}
                  onStop={stopSession}
                />
              ))}
            </div>
          </Section>
        )}

        {idle.length > 0 && (
          <Section title={t('Idle')} tone="text-ide-text-muted" count={idle.length} defaultOpen={needs.length === 0 && running.length === 0}>
            <div className="flex flex-col gap-0.5">
              {idle.map(v => (
                <TaskCard
                  key={v.key}
                  view={v}
                  agentStatus={agentStatus}
                  summaryByPath={summaryByPath}
                  onOpenSession={onOpenSession}
                  onStop={stopSession}
                />
              ))}
            </div>
          </Section>
        )}
      </div>

      <div className="shrink-0 border-t border-ide-border/50">
        {cwdOpen && (
          <div className="max-h-[30vh] overflow-y-auto p-1.5 space-y-0.5">
            {groups.map(g => {
              const off = disabled.has(g.key)
              return (
                <div key={g.key} className="flex items-center gap-2 h-7 px-2 rounded-lg hover:bg-ide-hover/60 transition-colors">
                  <FolderIcon name={baseName(g.key)} expanded={!off} className={`ft-icon${off ? ' opacity-50' : ''}`} />
                  <span className={`truncate flex-1 text-xs ${off ? 'text-ide-text-muted/60' : 'text-ide-text'}`} title={g.key}>
                    {baseName(g.key)}
                  </span>
                  <Toggle checked={!off} onChange={v => toggleCwd(g.key, v)} />
                </div>
              )
            })}
          </div>
        )}
        <button
          type="button"
          onClick={() => setCwdOpen(v => !v)}
          className="w-full flex items-center gap-2 h-8 px-3 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover/40 transition-colors"
        >
          <Focus size={12} className="shrink-0" />
          <span className="flex-1 text-left">{t('Focus projects')}</span>
          {disabled.size > 0 && <span className="section-head__count">{disabled.size}</span>}
          <ChevronDown size={12} className={`shrink-0 transition-transform ${cwdOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>
    </div>
  )
}
