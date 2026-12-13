import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  AlertTriangle, ChevronDown, ChevronRight, FileDiff, FolderGit2, Loader2,
  MessageSquare, RefreshCw, Square, TerminalSquare,
} from 'lucide-react'
import type { AiPermissionRequest, BotActivityEvent, GitWorkspaceSummary } from '@shared/types'
import type { SessionTab } from '../../sessionRestore'
import { aiStore } from '../../aiStore'
import { useI18n } from '../../i18n'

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

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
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

function Section({ title, tone, count, defaultOpen = true, action, children }: {
  title: string
  tone?: string
  count?: number
  defaultOpen?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div>
      <div className="flex items-center gap-1 px-1 pb-0.5">
        <button onClick={() => setOpen(v => !v)} className="flex items-center gap-1 min-w-0 text-left">
          {open ? <ChevronDown size={11} className="text-ide-text-muted" /> : <ChevronRight size={11} className="text-ide-text-muted" />}
          <span className={`text-[12px] font-medium ${tone || 'text-ide-text-muted'}`}>{title}</span>
          {count !== undefined && <span className="text-[12px] text-ide-text-muted">· {count}</span>}
        </button>
        <div className="flex-1" />
        {action}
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
    <div className="mx-2.5 mb-2 rounded-md border border-ide-warning/40 bg-ide-warning/5 px-2 py-1.5">
      <div className="flex items-start gap-1.5">
        <AlertTriangle size={11} className="mt-0.5 shrink-0 text-ide-warning" />
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-medium text-ide-warning">{pending.tool}</div>
          {detail && <div className="mt-0.5 text-[12px] text-ide-text-muted break-all line-clamp-2">{detail}</div>}
        </div>
      </div>
      <div className="mt-1.5 flex items-center gap-1">
        {!isQuestion && (
          <>
            <button
              onClick={() => aiStore.handlePermissionResponse(sessionId, pending.requestId, true, pending.tool, pending.toolInput)}
              className="px-2 py-0.5 rounded text-[12px] bg-ide-accent text-white hover:bg-ide-accent-hover transition-colors"
            >
              {t('Allow')}
            </button>
            <button
              onClick={() => aiStore.handlePermissionResponse(sessionId, pending.requestId, false, pending.tool, pending.toolInput)}
              className="px-2 py-0.5 rounded text-[12px] text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors"
            >
              {t('Deny')}
            </button>
          </>
        )}
        <button
          onClick={() => onOpenSession(sessionId)}
          className="px-2 py-0.5 rounded text-[12px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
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
  return (
    <div className="group rounded-lg border border-ide-border/60 bg-ide-bg/30 hover:bg-ide-hover/30 transition-colors overflow-hidden">
      <div className="flex items-start gap-2 px-2 py-1.5">
        <span className="mt-0.5 shrink-0 w-4 flex items-center justify-center">
          {view.status === 'needs'
            ? <AlertTriangle size={12} className="text-ide-warning" />
            : view.status === 'running'
              ? <Loader2 size={12} className="animate-spin text-ide-accent" />
              : first.kind === 'gui'
                ? <MessageSquare size={12} className="text-ide-text-muted" />
                : <TerminalSquare size={12} className="text-ide-text-muted" />}
        </span>
        <button onClick={() => onOpenSession(first.id)} className="flex-1 min-w-0 text-left">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="truncate text-sm text-ide-text">{view.title}</span>
          </div>
          <div className="truncate text-[12px] text-ide-text-muted">
            {repo}{branch ? ` · ${branch}` : ''}
          </div>
          {view.runningTool && (
            <div className="mt-0.5 flex items-center gap-1 text-[12px] text-ide-accent">
              <Loader2 size={9} className="animate-spin" />
              <span className="truncate">{view.runningTool.tool}</span>
              <span className="shrink-0 text-ide-text-muted">{Math.max(1, Math.round(view.runningTool.elapsed))}s</span>
            </div>
          )}
          {(view.filesCount > 0 || view.context !== null || !!formatCost(view.cost)) && (
            <div className="mt-0.5 flex items-center gap-2 text-[12px] text-ide-text-muted">
              {view.filesCount > 0 && (
                <span>
                  {view.filesCount} {t('files')}
                  <span className="text-ide-success"> +{view.additions}</span>
                  <span className="text-ide-danger"> -{view.deletions}</span>
                </span>
              )}
              {view.context !== null && (
                <span className={view.context >= 85 ? 'text-ide-danger' : view.context >= 65 ? 'text-ide-warning' : ''}>
                  {Math.round(view.context)}%
                </span>
              )}
              {formatCost(view.cost) && <span>{formatCost(view.cost)}</span>}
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

function ReviewSection({ summaries, sessions, onOpenSession, onOpenDiff, onRefresh }: {
  summaries: GitWorkspaceSummary[]
  sessions: SessionTab[]
  onOpenSession: (id: string) => void
  onOpenDiff?: (file: { fullPath: string; relPath: string; gitRoot: string; additions: number; deletions: number }) => void
  onRefresh: () => void
}) {
  const { t } = useI18n()
  const rows = summaries.filter(s => !s.error && s.filesCount > 0)
  const owners = new Map<string, Set<string>>()
  for (const sum of rows) {
    for (const f of sum.files) {
      const key = `${normPath(sum.repoRoot)}::${f.path}`
      const set = owners.get(key) || new Set<string>()
      set.add(normPath(sum.cwd))
      owners.set(key, set)
    }
  }
  const conflicts = new Set<string>()
  for (const [key, set] of owners) if (set.size > 1) conflicts.add(key)
  const totalFiles = rows.reduce((n, s) => n + s.filesCount, 0)
  const shared = new Map<string, number>()
  for (const s of sessions) {
    const key = normPath(s.worktreePath || s.cwd)
    shared.set(key, (shared.get(key) || 0) + 1)
  }
  const sharedCount = Array.from(shared.values()).filter(n => n > 1).length
  const sessionForPath = (path: string) => sessions.find(s => normPath(s.worktreePath || s.cwd) === normPath(path))

  return (
    <Section
      title={t('Review changes')}
      count={totalFiles}
      action={
        <button
          onClick={onRefresh}
          title={t('Refresh')}
          className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <RefreshCw size={10} />
        </button>
      }
    >
      <div className="space-y-1">
        {rows.length === 0 && (
          <div className="px-2 py-1 text-[12px] text-ide-text-muted">{t('No changes')}</div>
        )}
        {conflicts.size > 0 && (
          <div className="mx-1 flex items-center gap-1.5 rounded-md border border-ide-warning/40 bg-ide-warning/5 px-2 py-1 text-[12px] text-ide-warning">
            <AlertTriangle size={11} className="shrink-0" />
            {t('{n} files changed in multiple worktrees').replace('{n}', String(conflicts.size))}
          </div>
        )}
        {sharedCount > 0 && (
          <div className="mx-1 flex items-center gap-1.5 rounded-md border border-ide-warning/40 bg-ide-warning/5 px-2 py-1 text-[12px] text-ide-warning">
            <AlertTriangle size={11} className="shrink-0" />
            {t('{n} workspaces shared by multiple sessions').replace('{n}', String(sharedCount))}
          </div>
        )}
        {rows.map(sum => {
          const session = sessionForPath(sum.cwd)
          return (
            <div key={sum.cwd} className="rounded-md border border-ide-border/50 overflow-hidden">
              <button
                onClick={() => session && onOpenSession(session.id)}
                className="w-full flex items-center gap-1.5 px-2 py-1.5 text-left hover:bg-ide-hover transition-colors"
              >
                <FolderGit2 size={11} className="shrink-0 text-ide-text-muted" />
                <span className="truncate text-[12px] text-ide-text">{baseName(sum.repoRoot)}</span>
                {sum.branch && <span className="shrink-0 text-[12px] text-ide-text-muted">{sum.branch}</span>}
                <div className="flex-1" />
                <span className="shrink-0 text-[12px] text-ide-text-muted">
                  {sum.filesCount} {t('files')}
                  <span className="text-ide-success"> +{sum.additions}</span>
                  <span className="text-ide-danger"> -{sum.deletions}</span>
                </span>
              </button>
              {sum.files.slice(0, 6).map(f => {
                const conflict = conflicts.has(`${normPath(sum.repoRoot)}::${f.path}`)
                return (
                  <button
                    key={f.path}
                    onClick={() => onOpenDiff?.({
                      fullPath: `${sum.repoRoot.replace(/\/+$/, '')}/${f.path}`,
                      relPath: f.path,
                      gitRoot: sum.repoRoot,
                      additions: f.additions,
                      deletions: f.deletions,
                    })}
                    disabled={!onOpenDiff}
                    className="w-full flex items-center gap-1.5 pl-5 pr-2 py-0.5 text-left hover:bg-ide-hover transition-colors disabled:cursor-default"
                  >
                    <FileDiff size={10} className="shrink-0 text-ide-text-muted" />
                    <span className="truncate text-[12px] text-ide-text-muted">{f.path}</span>
                    <div className="flex-1" />
                    {f.additions > 0 && <span className="shrink-0 text-[11px] text-ide-success">+{f.additions}</span>}
                    {f.deletions > 0 && <span className="shrink-0 text-[11px] text-ide-danger">-{f.deletions}</span>}
                    {conflict && <span title={t('Conflicting changes')} className="shrink-0 w-1.5 h-1.5 rounded-full bg-ide-warning" />}
                  </button>
                )
              })}
              {sum.filesCount > 6 && (
                <div className="pl-5 pr-2 py-0.5 text-[11px] text-ide-text-muted">+{sum.filesCount - 6}</div>
              )}
            </div>
          )
        })}
      </div>
    </Section>
  )
}

function ActivitySection({ events, sessions }: { events: BotActivityEvent[]; sessions: SessionTab[] }) {
  const { t } = useI18n()
  const [clearedAt, setClearedAt] = useState(0)
  const sessionById = new Map(sessions.map(s => [s.id, s]))
  const rows = events.filter(e => e.ts > clearedAt && sessionById.has(e.sessionId)).slice(-30).reverse()
  const label = (id: string) => {
    const s = sessionById.get(id)
    return s ? (s.name || baseName(s.cwd)) : id
  }
  const text = (ev: BotActivityEvent) => {
    const d = ev.data || {}
    if (ev.kind === 'turn_end') {
      const dur = d.durationMs ? ` · ${Math.round(d.durationMs / 1000)}s` : ''
      return `${t('Turn finished')}${dur}${d.isAborted ? ` · ${t('aborted')}` : ''}`
    }
    if (ev.kind === 'permission_waiting') return `${t('Waiting for permission')} · ${d.toolName || 'tool'}`
    if (ev.kind === 'ask_user') return t('Waiting for your answer')
    return `${t('Process exited')}${d.code !== undefined ? ` · ${d.code}` : ''}`
  }
  return (
    <Section
      title={t('Activity')}
      count={rows.length}
      defaultOpen={false}
      action={rows.length > 0 ? (
        <button
          onClick={() => setClearedAt(Date.now())}
          className="text-[12px] text-ide-text-muted hover:text-ide-text transition-colors"
        >
          {t('Clear')}
        </button>
      ) : undefined}
    >
      <div className="space-y-px">
        {rows.length === 0 && (
          <div className="px-2 py-1 text-[12px] text-ide-text-muted">{t('No activity yet')}</div>
        )}
        {rows.map((ev, i) => (
          <div key={`${ev.ts}-${ev.sessionId}-${i}`} className="flex items-center gap-1.5 px-2 py-0.5 text-[12px]">
            <span className={`w-1 h-1 rounded-full shrink-0 ${
              ev.kind === 'turn_end' ? 'bg-ide-success/60'
                : ev.kind === 'process_exit' ? 'bg-ide-danger/60'
                  : 'bg-ide-warning/70'
            }`} />
            <span className="shrink-0 text-ide-text-muted max-w-[38%] truncate">{label(ev.sessionId)}</span>
            <span className="flex-1 min-w-0 truncate text-ide-text-muted">{text(ev)}</span>
            <span className="shrink-0 text-ide-text-muted font-mono">{formatTime(ev.ts)}</span>
          </div>
        ))}
      </div>
    </Section>
  )
}

export function DispatchBotPanel({ sessions, agentStatus, onOpenSession, onOpenDiff, onBotCommand }: {
  sessions: SessionTab[]
  agentStatus: Record<string, 'running' | 'idle' | 'warn'>
  onOpenSession: (sessionId: string) => void
  onOpenDiff?: (file: { fullPath: string; relPath: string; gitRoot: string; additions: number; deletions: number }) => void
  onBotCommand?: (text: string) => void
}) {
  const { t } = useI18n()
  const [summaries, setSummaries] = useState<GitWorkspaceSummary[]>([])
  const [events, setEvents] = useState<BotActivityEvent[]>([])
  const [summaryTick, setSummaryTick] = useState(0)

  const runtimeKey = useSyncExternalStore(aiStore.subscribe, () => sessions.map(s => {
    if (s.kind !== 'gui') return '000'
    const st = aiStore.getSessionState(s.id)
    return `${st.busy ? 1 : 0}${st.pendingPermission ? 1 : 0}${st.messages.length}${st.contextPercent ?? ''}${Object.values(st.runningTools || {}).map(r => Math.floor(r.elapsed / 5)).join('.')}`
  }).join(','))

  const statusKey = useMemo(
    () => sessions.map(s => `${s.id}:${agentStatus[s.id] || ''}:${s.worktreePath || s.cwd}`).join('|'),
    [sessions, agentStatus]
  )

  useEffect(() => {
    const paths = Array.from(new Set(sessions.map(s => s.worktreePath || s.cwd).filter(Boolean)))
    if (paths.length === 0) { setSummaries([]); return }
    let cancelled = false
    const timer = setTimeout(() => {
      window.api.git.summaryBatch(paths)
        .then(res => { if (!cancelled) setSummaries(res) })
        .catch(() => {})
    }, 500)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [statusKey, summaryTick])

  useEffect(() => {
    let alive = true
    window.api.bot.listEvents()
      .then(list => { if (alive) setEvents(list) })
      .catch(() => {})
    const handler = window.api.bot.onEvent(ev => {
      setEvents(prev => [...prev.slice(-199), ev])
    })
    return () => {
      alive = false
      window.api.bot.removeEventListener(handler)
    }
  }, [])

  const summaryByPath = useMemo(() => {
    const m = new Map<string, GitWorkspaceSummary>()
    for (const s of summaries) m.set(normPath(s.cwd), s)
    return m
  }, [summaries])

  const views = useMemo(() => {
    const list: TaskView[] = sessions.map(s => {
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
  }, [sessions, agentStatus, runtimeKey, summaryByPath])

  const needs = views.filter(v => v.status === 'needs')
  const running = views.filter(v => v.status === 'running')
  const idle = views.filter(v => v.status === 'idle')
  const totalCost = views.reduce((n, v) => n + v.cost, 0)
  const maxContext = views.reduce<number | null>((n, v) => (v.context !== null && (n === null || v.context > n) ? v.context : n), null)

  const stopSession = (session: SessionTab) => {
    if (session.kind === 'gui') window.api.ai.cancel(session.id)
    else window.api.terminal.write(session.id, '\x03')
  }

  const commands: { label: string; prompt: string }[] = [
    { label: t('Summarize'), prompt: t('Summarize progress across all sessions in 3 lines.') },
    { label: t('Who is stuck'), prompt: t('Which sessions are stuck or waiting on me? List them with the reason.') },
    { label: t('Close idle'), prompt: t('Close sessions that have been idle for a long time; explain each one first.') },
  ]

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="shrink-0 flex items-center gap-2.5 px-2.5 py-1.5 border-b border-ide-border/60 text-[12px] text-ide-text-muted">
        <span className="text-ide-warning">{needs.length} {t('Needs you')}</span>
        <span className="text-ide-accent">{running.length} {t('Running')}</span>
        <span>{idle.length} {t('Idle')}</span>
        <div className="flex-1" />
        {maxContext !== null && (
          <span className={maxContext >= 85 ? 'text-ide-danger' : maxContext >= 65 ? 'text-ide-warning' : ''}>
            {Math.round(maxContext)}%
          </span>
        )}
        {formatCost(totalCost) && <span>{formatCost(totalCost)}</span>}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1.5">
        {views.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 gap-2 text-ide-text-muted">
            <MessageSquare size={18} />
            <span className="text-[12px]">{t('No sessions yet')}</span>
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

        <ReviewSection
          summaries={summaries}
          sessions={sessions}
          onOpenSession={onOpenSession}
          onOpenDiff={onOpenDiff}
          onRefresh={() => setSummaryTick(v => v + 1)}
        />
        <ActivitySection events={events} sessions={sessions} />
      </div>

      {onBotCommand && (
        <div className="shrink-0 border-t border-ide-border px-2 py-2">
          <div className="flex flex-wrap items-center gap-1">
            {commands.map(c => (
              <button
                key={c.label}
                onClick={() => onBotCommand(c.prompt)}
                className="px-2 py-1 rounded-md border border-ide-border text-[12px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
