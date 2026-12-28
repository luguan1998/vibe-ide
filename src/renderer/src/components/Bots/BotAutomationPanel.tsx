import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle, Bell, Brain, CheckCircle2, Clock3, Mail, Minus,
  MoreHorizontal, Pause, Play, Plus, Radio, RefreshCw, Sparkles, Trash2, Zap,
} from 'lucide-react'
import type { BotMailboxInfo } from '@shared/types'
import type { Bot, BotEventKind, BotTrigger, BotWait, SchedulePreset, TriggerKind, TriggerSchedule } from '../../bots/types'
import { ALL_EVENTS, EVENT_LABELS, REFRESH_HINT_CONTEXT_PERCENT } from '../../bots/types'
import { botsStore, newTriggerId } from '../../botsStore'
import { dailyDreamTrigger } from '../../bots/defaults'
import {
  computeNextRun, removeWait, runTriggerNow, updateWait, useBotWaits,
} from '../../botAutomation'
import type { SessionTab } from '../../sessionRestore'
import { useI18n } from '../../i18n'
import { useAiSession } from '../../aiStore'
import { ModalOverlay } from '../ModalOverlay'
import { ToolIcon } from '../AiTab/tools'
import { Toggle } from './Toggle'
import { BotHistorySearch } from './BotHistorySearch'

const WEEKDAYS = [1, 2, 3, 4, 5]

function pad(n: number): string { return String(n).padStart(2, '0') }

function formatAt(ts?: number): string {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  return sameDay ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function toLocalInput(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function defaultPrompt(): string {
  return 'Summarize what changed since the last run and report in 1-3 lines. If nothing needs attention, say so briefly.'
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

function scheduleText(trigger: BotTrigger, t: (k: string) => string): string {
  const s = trigger.schedule
  if (!s) return ''
  if (s.preset === 'minutes') return t('Every {n} min').replace('{n}', String(s.interval || 30))
  if (s.preset === 'hours') return t('Every {n} h').replace('{n}', String(s.interval || 1))
  if (s.preset === 'daily') return t('Daily at {time}').replace('{time}', s.time || '09:00')
  return t('Weekly at {time}').replace('{time}', s.time || '09:00')
}

function schedulePeriod(s: TriggerSchedule): number {
  if (s.preset === 'minutes') return (s.interval || 30) * 60_000
  if (s.preset === 'hours') return (s.interval || 1) * 3_600_000
  if (s.preset === 'daily') return 86_400_000
  return 7 * 86_400_000
}

function formatRemaining(ms: number): string {
  const mins = Math.ceil(ms / 60000)
  if (mins < 60) return `${Math.max(1, mins)}m`
  const hours = Math.round(mins / 60)
  if (hours < 48) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}

const TRIGGER_TONE: Record<TriggerKind, string> = {
  schedule: 'var(--ide-accent)',
  once: 'var(--ide-warning)',
  session: 'var(--ide-success)',
  external: 'var(--ide-text-muted)',
}

function statusMeta(trigger: BotTrigger, t: (k: string) => string) {
  if (trigger.lastStatus === 'running') return { icon: <span className="bot-status-dot" />, text: t('Running'), tone: 'text-ide-accent' }
  if (trigger.lastStatus === 'done') return { icon: <CheckCircle2 size={10} />, text: t('Done'), tone: 'text-ide-success' }
  if (trigger.lastStatus === 'failed') return { icon: <AlertCircle size={10} />, text: t('Failed'), tone: 'text-ide-danger' }
  if (trigger.lastStatus === 'missed') return { icon: <Clock3 size={10} />, text: t('Missed'), tone: 'text-ide-warning' }
  if (trigger.lastStatus === 'skipped') return { icon: <Minus size={10} />, text: t('Skipped'), tone: 'text-ide-text-muted' }
  return null
}

function TriggerIcon({ kind }: { kind: TriggerKind }) {
  if (kind === 'once') return <Zap size={13} />
  if (kind === 'session') return <Radio size={13} />
  if (kind === 'external') return <Mail size={13} />
  return <Clock3 size={13} />
}

function SectionHeader({ title, count, action }: { title: string; count: number; action?: ReactNode }) {
  return (
    <div className="bot-section-head">
      <span className="bot-section-head__title">{title}</span>
      <span className="section-head__count">{count}</span>
      <div className="flex-1" />
      {action}
    </div>
  )
}

function WaitCard({ wait, onEdit }: { wait: BotWait; onEdit: () => void }) {
  const { t } = useI18n()
  return (
    <div className="bot-quest-card group px-2.5 py-2">
      <span className="bot-quest-card__bar" style={{ background: 'rgb(var(--ide-accent) / 0.85)' }} />
      <div className="flex items-start gap-2">
        <span className={`mt-0.5 shrink-0 w-6 h-6 bot-quest-card__icon${wait.enabled ? ' bot-quest-card__icon--accent' : ''}`}>
          <Radio size={12} className={wait.enabled ? undefined : 'opacity-50'} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-medium text-ide-text truncate">{wait.sessionName}</span>
            <span className="shrink-0 text-[10px] px-1.5 py-px rounded-full bg-ide-accent/10 text-ide-accent">{t('Watching')}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-ide-text-muted truncate">
            {wait.events.map(e => t(EVENT_LABELS[e])).join(' · ')}
          </div>
        </div>
        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
          <button onClick={onEdit} title={t('Edit')} className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors">
            <ToolIcon category="file" className="!w-3 !h-3" />
          </button>
          <button onClick={() => removeWait(wait.botId, wait.id)} title={t('Remove')} className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors">
            <Trash2 size={11} />
          </button>
        </div>
      </div>
      <div className="mt-1 pl-8 text-[11px] text-ide-text-muted/80 line-clamp-2">
        {wait.prompt || t('Default event message')}
      </div>
    </div>
  )
}

function TriggerCard({ bot, trigger, now, onEdit, onDelete }: {
  bot: Bot
  trigger: BotTrigger
  now: number
  onEdit: () => void
  onDelete: () => void
}) {
  const { t } = useI18n()
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null)
  const menuBtnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (menuRef.current?.contains(target) || menuBtnRef.current?.contains(target)) return
      setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    const close = () => setMenuOpen(false)
    document.addEventListener('click', onDocClick, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('click', onDocClick, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [menuOpen])

  const toggleMenu = () => {
    if (!menuOpen && menuBtnRef.current) {
      const rect = menuBtnRef.current.getBoundingClientRect()
      setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right })
    }
    setMenuOpen(v => !v)
  }

  const status = statusMeta(trigger, t)
  const title = trigger.label.trim() || trigger.prompt.split('\n')[0].trim() || t('Untitled')
  const meta = trigger.kind === 'session'
    ? (trigger.sessionName || trigger.sessionId || '')
    : trigger.kind === 'external'
      ? (trigger.event || '')
      : trigger.kind === 'once'
        ? formatAt(trigger.runAt)
        : scheduleText(trigger, t)
  const period = trigger.schedule ? schedulePeriod(trigger.schedule) : 0
  const remainMs = trigger.kind === 'schedule' && trigger.nextRunAt ? trigger.nextRunAt - now : 0
  const showProgress = trigger.enabled && trigger.kind === 'schedule' && !!trigger.nextRunAt && period > 0
  const progress = showProgress ? Math.max(0, Math.min(1, 1 - remainMs / period)) : 0

  return (
    <div className={`bot-quest-card group px-2.5 py-2${trigger.enabled ? '' : ' bot-quest-card--off'}`}>
      <span className="bot-quest-card__bar" style={{ background: `rgb(${TRIGGER_TONE[trigger.kind]} / 0.85)` }} />
      <div className="flex items-start gap-2">
        <span className={`mt-0.5 shrink-0 w-6 h-6 bot-quest-card__icon ${trigger.enabled ? 'bot-quest-card__icon--accent' : ''}`}>
          <TriggerIcon kind={trigger.kind} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-medium text-ide-text truncate">{title}</span>
            {trigger.origin === 'bot' && (
              <span className="shrink-0 text-[10px] px-1.5 py-px rounded-full bg-ide-hover text-ide-text-muted">{t('Bot created')}</span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-ide-text-muted truncate">{meta}</div>
          <div className="mt-1 flex items-center gap-1.5 min-w-0 text-[10px] text-ide-text-muted/70">
            {status ? (
              <span className={`flex items-center gap-1 shrink-0 whitespace-nowrap ${status.tone}`}>{status.icon}{status.text}</span>
            ) : (
              <span className="shrink-0 whitespace-nowrap">{trigger.enabled ? t('Waiting for next run') : t('Paused')}</span>
            )}
            {trigger.enabled && trigger.kind === 'schedule' && trigger.nextRunAt && (
              <span className="min-w-0 truncate">
                · {t('Next {time}').replace('{time}', formatAt(trigger.nextRunAt))}
                {remainMs > 0 ? ` · ${t('in {time}').replace('{time}', formatRemaining(remainMs))}` : ''}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            ref={menuBtnRef}
            onClick={toggleMenu}
            title={t('More')}
            className={`w-6 h-6 rounded items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors ${menuOpen ? 'flex' : 'hidden group-hover:flex'}`}
          >
            <MoreHorizontal size={15} />
          </button>
          <Toggle
            checked={trigger.enabled}
            onChange={v => {
              const next: BotTrigger = { ...trigger, enabled: v, updatedAt: Date.now() }
              if (v && next.kind === 'schedule') next.nextRunAt = computeNextRun(next)
              botsStore.updateTrigger(bot.id, next)
            }}
          />
        </div>
      </div>
      {menuOpen && menuPos && createPortal(
        <div
          ref={menuRef}
          style={{ position: 'fixed', top: menuPos.top, right: menuPos.right }}
          className="z-[1000] min-w-[140px] bg-ide-bg border border-ide-border rounded-lg shadow-lg py-1 animate-fade-in"
          onClick={e => e.stopPropagation()}
        >
          <button
            onClick={() => { setMenuOpen(false); runTriggerNow(bot.id, trigger.id) }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-ide-text hover:bg-ide-hover transition-colors"
          >
            <Play size={13} /> {t('Run now')}
          </button>
          <button
            onClick={() => { setMenuOpen(false); onEdit() }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-ide-text hover:bg-ide-hover transition-colors"
          >
            <ToolIcon category="file" /> {t('Edit')}
          </button>
          <button
            onClick={() => { setMenuOpen(false); onDelete() }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-ide-danger hover:bg-ide-danger/10 transition-colors"
          >
            <Trash2 size={13} /> {t('Delete')}
          </button>
        </div>,
        document.body,
      )}
      {showProgress && (
        <div className="mt-1.5 pl-8">
          <div className="h-0.5 rounded-full bg-ide-border/50 overflow-hidden">
            <div className="h-full rounded-full bg-ide-accent/70 transition-[width] duration-500" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
      )}
      {trigger.lastMessage && (
        <div className="mt-1.5 pl-8 text-[11px] text-ide-text-muted/70 truncate">{trigger.lastMessage}</div>
      )}
    </div>
  )
}

interface Draft {
  kind: TriggerKind
  label: string
  prompt: string
  schedule: TriggerSchedule
  runAt: number
  sessionId: string
  sessionName: string
  events: BotEventKind[]
  once: boolean
  event: string
}

function editorDraft(trigger?: BotTrigger): Draft {
  return {
    kind: trigger?.kind || 'schedule',
    label: trigger?.label || '',
    prompt: trigger?.prompt || '',
    schedule: trigger?.schedule || { preset: 'minutes', interval: 30, time: '09:00', weekdays: WEEKDAYS },
    runAt: trigger?.runAt || Date.now() + 30 * 60_000,
    sessionId: trigger?.sessionId || '',
    sessionName: trigger?.sessionName || '',
    events: trigger?.events || ALL_EVENTS,
    once: trigger?.once !== false,
    event: trigger?.event || '',
  }
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <div className="mb-1 text-xs font-medium text-ide-text-muted">{children}</div>
}

function Segmented<T extends string>({ value, options, onChange }: {
  value: T
  options: { value: T; label: string; icon?: React.ReactNode }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="flex items-center rounded-lg bg-ide-hover p-0.5">
      {options.map(o => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors ${value === o.value ? 'bg-ide-accent/15 text-ide-accent shadow-sm' : 'text-ide-text-muted hover:text-ide-text'}`}
        >
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  )
}

function TriggerEditor({ bot, sessions, trigger, wait, mailbox, onClose }: {
  bot: Bot
  sessions: SessionTab[]
  trigger?: BotTrigger
  wait?: BotWait
  mailbox: BotMailboxInfo | null
  onClose: () => void
}) {
  const { t } = useI18n()
  const isWait = !!wait
  const [draft, setDraft] = useState<Draft>(() => editorDraft(trigger))
  const [waitSessionId, setWaitSessionId] = useState(wait?.sessionId || '')
  const [waitPrompt, setWaitPrompt] = useState(wait?.prompt || '')
  const [waitEvents, setWaitEvents] = useState<BotEventKind[]>(wait?.events || ALL_EVENTS)
  const [waitOnce, setWaitOnce] = useState(wait?.once ?? true)
  const [waitEnabled, setWaitEnabled] = useState(wait?.enabled ?? true)
  const [copiedInstructions, setCopiedInstructions] = useState(false)

  const sessionOptions = useMemo(
    () => sessions.map(s => ({ id: s.id, name: s.name || s.id, cwd: s.cwd })),
    [sessions],
  )

  useEffect(() => {
    if (isWait) return
    setDraft(editorDraft(trigger))
  }, [trigger?.id, isWait])

  const patch = (p: Partial<Draft>) => setDraft(prev => ({ ...prev, ...p }))

  const toggleEvent = (ev: BotEventKind) => {
    setWaitEvents(prev => prev.includes(ev) ? prev.filter(e => e !== ev) : [...prev, ev])
  }

  const toggleDraftEvent = (ev: BotEventKind) => {
    setDraft(prev => ({
      ...prev,
      events: prev.events.includes(ev) ? prev.events.filter(e => e !== ev) : [...prev.events, ev],
    }))
  }

  const eventInput = draft.event.trim()
  const wildcard = eventInput === '*'
  const eventName = wildcard ? 'weekly-report' : eventInput

  const copyInstructions = async () => {
    if (!mailbox || !eventName) return
    const url = `${mailbox.url}/event/${encodeURIComponent(eventName)}`
    const text = [
      '把事件投递到 Vibe IDE 的本地 Webhook（POST，application/json）：',
      '',
      `curl -X POST "${url}" -H "Content-Type: application/json" -H "X-Vibe-Token: ${mailbox.token}" -d '{"title":"简短标题","payload":{"任意字段":"任意 JSON 值"}}'`,
      '',
      '请求体字段：title（字符串，可选）、payload（任意 JSON）、id（字符串，可选；60 秒内相同 event + id 只触发一次）。',
      ...(wildcard ? ['', '当前触发器匹配所有事件（*），上面以 weekly-report 为例。'] : []),
    ].join('\n')
    if (await copyText(text)) {
      setCopiedInstructions(true)
      setTimeout(() => setCopiedInstructions(false), 1600)
    }
  }

  const save = () => {
    if (isWait && wait) {
      const session = sessionOptions.find(x => x.id === waitSessionId)
      updateWait(bot.id, {
        ...wait,
        sessionId: waitSessionId || wait.sessionId,
        sessionName: session?.name || wait.sessionName,
        prompt: waitPrompt,
        events: waitEvents,
        once: waitOnce,
        enabled: waitEnabled,
      })
      onClose()
      return
    }
    const prompt = draft.prompt.trim()
    if (!prompt) return
    const trig: BotTrigger = {
      id: trigger?.id || newTriggerId(),
      kind: draft.kind,
      label: draft.label.trim(),
      prompt,
      enabled: trigger?.enabled ?? true,
      createdAt: trigger?.createdAt || Date.now(),
      updatedAt: Date.now(),
      schedule: draft.kind === 'schedule' ? draft.schedule : undefined,
      runAt: draft.kind === 'once' ? draft.runAt : undefined,
      sessionId: draft.kind === 'session' ? draft.sessionId : undefined,
      sessionName: draft.kind === 'session'
        ? (sessionOptions.find(s => s.id === draft.sessionId)?.name || draft.sessionId)
        : undefined,
      events: draft.kind === 'session' ? draft.events : undefined,
      once: draft.kind === 'session' ? draft.once : undefined,
      event: draft.kind === 'external' ? draft.event.trim() : undefined,
      origin: trigger?.origin || 'user',
      lastRunAt: trigger?.lastRunAt,
      lastStatus: trigger?.lastStatus,
      lastMessage: trigger?.lastMessage,
      nextRunAt: undefined,
    }
    if (trig.kind === 'schedule') trig.nextRunAt = computeNextRun(trig)
    if (trigger) botsStore.updateTrigger(bot.id, trig)
    else botsStore.addTrigger(bot.id, trig)
    onClose()
  }

  const saveDisabled = isWait ? false
    : !draft.prompt.trim()
      || (draft.kind === 'session' && !draft.sessionId)
      || (draft.kind === 'external' && !draft.event.trim())

  const promptPlaceholder = draft.kind === 'external'
    ? 'Webhook event "{{event}}" received.\nTitle: {{title}}\n\n{{payload}}'
    : defaultPrompt()

  return (
    <ModalOverlay onClose={onClose}>
      <div
        className="bg-ide-sidebar border border-ide-border rounded-xl w-[560px] max-w-[94vw] max-h-[88vh] flex flex-col shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-ide-border shrink-0">
          <span className="w-7 h-7 rounded-lg bg-ide-accent/10 text-ide-accent flex items-center justify-center">
            {isWait ? <Radio size={14} /> : <Clock3 size={14} />}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-medium text-ide-text">
              {isWait ? t('Edit watch') : trigger ? t('Edit trigger') : t('New trigger')}
            </div>
            <div className="text-xs text-ide-text-muted truncate">
              {isWait ? wait?.sessionName : t('Send a message to this bot automatically')}
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4">
          {isWait ? (
            <>
              <div>
                <FieldLabel>{t('Session')}</FieldLabel>
                <select
                  value={waitSessionId}
                  onChange={e => setWaitSessionId(e.target.value)}
                  className="w-full h-9 px-2 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
                >
                  {!sessionOptions.some(s => s.id === waitSessionId) && (
                    <option value={waitSessionId}>{wait?.sessionName || waitSessionId}</option>
                  )}
                  {sessionOptions.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabel>{t('Watch events')}</FieldLabel>
                <div className="grid grid-cols-2 gap-1.5">
                  {ALL_EVENTS.map(ev => (
                    <button
                      key={ev}
                      onClick={() => toggleEvent(ev)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-xs transition-colors ${waitEvents.includes(ev) ? 'border-ide-accent/40 bg-ide-accent/10 text-ide-text' : 'border-ide-border bg-ide-bg/40 text-ide-text-muted hover:text-ide-text'}`}
                    >
                      <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${waitEvents.includes(ev) ? 'bg-ide-accent border-ide-accent text-white' : 'border-ide-border'}`}>
                        {waitEvents.includes(ev) && <CheckCircle2 size={9} />}
                      </span>
                      {t(EVENT_LABELS[ev])}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <FieldLabel>{t('Message sent to the bot')}</FieldLabel>
                <textarea
                  value={waitPrompt}
                  onChange={e => setWaitPrompt(e.target.value)}
                  rows={6}
                  placeholder={t('Leave empty to use the default event message. Supports {{session}}, {{event}}, {{tool}}, {{code}}.')}
                  className="w-full px-2.5 py-2 rounded-lg bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent font-mono leading-relaxed resize-y"
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-ide-border bg-ide-bg/40 px-3 py-2">
                <div>
                  <div className="text-xs text-ide-text">{t('Only notify once')}</div>
                  <div className="text-[11px] text-ide-text-muted">{t('Ends the watch after the first finished turn')}</div>
                </div>
                <Toggle checked={waitOnce} onChange={setWaitOnce} />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-ide-border bg-ide-bg/40 px-3 py-2">
                <div className="text-xs text-ide-text">{t('Enabled')}</div>
                <Toggle checked={waitEnabled} onChange={setWaitEnabled} />
              </div>
            </>
          ) : (
            <>
              <div>
                <FieldLabel>{t('When')}</FieldLabel>
                <Segmented<TriggerKind>
                  value={draft.kind}
                  onChange={v => patch({ kind: v })}
                  options={[
                    { value: 'schedule', label: t('Schedule'), icon: <Clock3 size={11} /> },
                    { value: 'once', label: t('Once'), icon: <Zap size={11} /> },
                    { value: 'session', label: t('Session event'), icon: <Bell size={11} /> },
                    { value: 'external', label: t('Local webhook'), icon: <Mail size={11} /> },
                  ]}
                />
              </div>

              {draft.kind === 'schedule' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      ['minutes', t('Every N min')],
                      ['hours', t('Every N h')],
                      ['daily', t('Daily')],
                      ['weekdays', t('Weekly')],
                    ] as [SchedulePreset, string][]).map(([preset, label]) => (
                      <button
                        key={preset}
                        onClick={() => patch({ schedule: { ...draft.schedule, preset } })}
                        className={`px-2.5 py-1 rounded-md border text-xs transition-colors ${draft.schedule.preset === preset ? 'border-ide-accent/40 bg-ide-accent/10 text-ide-accent' : 'border-ide-border text-ide-text-muted hover:text-ide-text'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {(draft.schedule.preset === 'minutes' || draft.schedule.preset === 'hours') ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-ide-text-muted">{t('Every')}</span>
                      <input
                        type="number"
                        min={1}
                        max={draft.schedule.preset === 'minutes' ? 1440 : 168}
                        value={draft.schedule.interval || 1}
                        onChange={e => patch({ schedule: { ...draft.schedule, interval: Math.max(1, Number(e.target.value) || 1) } })}
                        className="w-20 h-9 px-2 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
                      />
                      <span className="text-xs text-ide-text-muted">{draft.schedule.preset === 'minutes' ? t('minutes') : t('hours')}</span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-ide-text-muted">{t('At')}</span>
                        <input
                          type="time"
                          value={draft.schedule.time || '09:00'}
                          onChange={e => patch({ schedule: { ...draft.schedule, time: e.target.value } })}
                          className="h-9 px-2 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
                        />
                      </div>
                      {draft.schedule.preset === 'weekdays' && (
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5, 6, 0].map(day => {
                            const active = (draft.schedule.weekdays || WEEKDAYS).includes(day)
                            return (
                              <button
                                key={day}
                                onClick={() => {
                                  const cur = draft.schedule.weekdays || WEEKDAYS
                                  const next = cur.includes(day) ? cur.filter(d => d !== day) : [...cur, day]
                                  patch({ schedule: { ...draft.schedule, weekdays: next.sort() } })
                                }}
                                className={`w-7 h-7 rounded-md text-xs transition-colors ${active ? 'bg-ide-accent/15 text-ide-accent' : 'bg-ide-hover text-ide-text-muted hover:text-ide-text'}`}
                              >
                                {t(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day])}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {draft.kind === 'once' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {[30, 60, 180].map(min => (
                      <button
                        key={min}
                        onClick={() => patch({ runAt: Date.now() + min * 60_000 })}
                        className="px-2.5 py-1 rounded-md border border-ide-border text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
                      >
                        {t('In {n} min').replace('{n}', String(min))}
                      </button>
                    ))}
                    <button
                      onClick={() => {
                        const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0)
                        patch({ runAt: d.getTime() })
                      }}
                      className="px-2.5 py-1 rounded-md border border-ide-border text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
                    >
                      {t('Tomorrow 09:00')}
                    </button>
                  </div>
                  <input
                    type="datetime-local"
                    value={toLocalInput(draft.runAt)}
                    onChange={e => {
                      const ts = new Date(e.target.value).getTime()
                      if (!Number.isNaN(ts)) patch({ runAt: ts })
                    }}
                    className="h-9 px-2 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
                  />
                </div>
              )}

              {draft.kind === 'session' && (
                <div className="space-y-2">
                  <select
                    value={draft.sessionId}
                    onChange={e => patch({ sessionId: e.target.value })}
                    className="w-full h-9 px-2 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
                  >
                    <option value="">{t('Select a session')}</option>
                    {sessionOptions.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ALL_EVENTS.map(ev => (
                      <button
                        key={ev}
                        onClick={() => toggleDraftEvent(ev)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-xs transition-colors ${draft.events.includes(ev) ? 'border-ide-accent/40 bg-ide-accent/10 text-ide-text' : 'border-ide-border bg-ide-bg/40 text-ide-text-muted hover:text-ide-text'}`}
                      >
                        <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${draft.events.includes(ev) ? 'bg-ide-accent border-ide-accent text-white' : 'border-ide-border'}`}>
                          {draft.events.includes(ev) && <CheckCircle2 size={9} />}
                        </span>
                        {t(EVENT_LABELS[ev])}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-ide-border bg-ide-bg/40 px-3 py-2">
                    <div>
                      <div className="text-xs text-ide-text">{t('Only notify once')}</div>
                      <div className="text-[11px] text-ide-text-muted">{t('Ends after the first finished turn')}</div>
                    </div>
                    <Toggle checked={draft.once} onChange={v => patch({ once: v })} />
                  </div>
                </div>
              )}

              {draft.kind === 'external' && (
                <div className="space-y-2">
                  <div>
                    <FieldLabel>{t('Event name (custom)')}</FieldLabel>
                    <input
                      value={draft.event}
                      onChange={e => patch({ event: e.target.value })}
                      placeholder={t('e.g. weekly-report')}
                      className="w-full h-9 px-2.5 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent font-mono"
                    />
                    <div className="mt-1 text-[11px] leading-relaxed text-ide-text-muted/70">
                      {t('The event name is part of the URL: POST /event/<name>. Use * to match every event.')}
                    </div>
                  </div>
                  {mailbox && (
                    <div className="rounded-lg border border-ide-border bg-ide-bg/40 p-3 space-y-2.5">
                      <div className="flex items-center gap-1.5">
                        <Mail size={12} className="shrink-0 text-ide-accent" />
                        <span className="text-xs font-medium text-ide-text">{t('How to deliver')}</span>
                        <div className="flex-1" />
                        <button
                          onClick={copyInstructions}
                          disabled={!eventName}
                          title={eventName ? undefined : t('Fill in the event name first')}
                          className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${copiedInstructions ? 'text-ide-success bg-ide-success/10' : 'text-ide-accent bg-ide-accent/10 hover:bg-ide-accent/15'}`}
                        >
                          {copiedInstructions ? t('Copied') : t('Copy AI instructions')}
                        </button>
                      </div>

                      <div className="rounded-md border border-ide-accent/20 bg-ide-accent/5 px-2.5 py-2 text-xs text-ide-text break-all">
                        <span className="text-ide-text-muted">POST </span>
                        <code className="text-ide-accent">{mailbox.url}/event/{eventName || '<event-name>'}</code>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-ide-text-muted">{t('JSON example')}</div>
                        <pre className="rounded-md bg-ide-bg border border-ide-border/60 p-2 text-[11px] leading-relaxed text-ide-text-muted overflow-x-auto">{`{\n  "title": "周报已更新",\n  "payload": { "path": "E:/ai/news/report.md" }\n}`}</pre>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div>
                <FieldLabel>{t('Name optional')}</FieldLabel>
                <input
                  value={draft.label}
                  onChange={e => patch({ label: e.target.value })}
                  placeholder={t('e.g. Morning summary')}
                  className="w-full h-9 px-2.5 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
                />
              </div>

              <div>
                <FieldLabel>{t('Message sent to the bot')}</FieldLabel>
                <textarea
                  value={draft.prompt}
                  onChange={e => patch({ prompt: e.target.value })}
                  rows={6}
                  placeholder={promptPlaceholder}
                  className="w-full px-2.5 py-2 rounded-lg bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent font-mono leading-relaxed resize-y"
                />
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-ide-border shrink-0">
          <button onClick={onClose} className="px-3 py-2 rounded-md text-sm text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors">
            {t('Cancel')}
          </button>
          <button
            onClick={save}
            disabled={saveDisabled}
            className="px-3 py-2 rounded-md text-sm bg-ide-accent text-white hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
          >
            {t('Save')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}

export function useBotAutomation(bot: Bot) {
  const waits = useBotWaits(bot.id)
  const triggers = bot.triggers || []
  const paused = !!bot.automationPaused
  const aiState = useAiSession(bot.id)
  const contextPercent = aiState.contextPercent != null ? Math.round(aiState.contextPercent) : null
  const recommendRefresh = contextPercent != null && contextPercent >= REFRESH_HINT_CONTEXT_PERCENT
  const [editing, setEditing] = useState<{ trigger?: BotTrigger; wait?: BotWait } | null>(null)
  const [mailbox, setMailbox] = useState<BotMailboxInfo | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const hasDream = triggers.some(x => x.id === 'daily-dream')
  const activeCount = triggers.filter(x => x.enabled).length + waits.filter(w => w.enabled).length

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    let alive = true
    window.api.bot.mailboxInfo()
      .then(info => { if (alive) setMailbox(info) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  return { waits, triggers, paused, contextPercent, recommendRefresh, editing, setEditing, mailbox, now, hasDream, activeCount }
}

export type BotAutomationState = ReturnType<typeof useBotAutomation>

export function BotAutomationHeader({ bot, auto, embedded }: { bot: Bot; auto: BotAutomationState; embedded?: boolean }) {
  const { t } = useI18n()
  if (embedded) {
    return (
      <div className="flex items-center h-9 pl-3 pr-1.5 gap-2 text-sm text-ide-text-muted">
        <span className="shrink-0 w-4 h-4 flex items-center justify-center"><Clock3 size={14} /></span>
        <span className="flex-1 min-w-0 text-left">{t('Automation')}</span>
        {auto.activeCount > 0 && <span className="section-head__count">{auto.activeCount}</span>}
        <button
          onClick={() => botsStore.setAutomationPaused(bot.id, !auto.paused)}
          title={auto.paused ? t('Resume all') : t('Pause all')}
          className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${auto.paused ? 'text-ide-success bg-ide-success/10 hover:bg-ide-success/15' : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'}`}
        >
          {auto.paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button
          onClick={() => auto.setEditing({})}
          title={t('New trigger')}
          className="shrink-0 h-7 px-2 rounded-md flex items-center gap-1 text-[13px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <Plus size={13} />{t('New trigger')}
        </button>
      </div>
    )
  }
  return (
    <div className="bot-panel-head shrink-0 flex items-center gap-2 px-3 py-2">
      <span className="bot-head-icon">
        <Clock3 size={13} />
      </span>
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-xs font-medium text-ide-text truncate">{t('Home')}</span>
        <span className="bot-kind-chip tabular-nums">{auto.activeCount}</span>
      </div>
      <div className="flex-1" />
      <button
        onClick={() => botsStore.setAutomationPaused(bot.id, !auto.paused)}
        title={auto.paused ? t('Resume all') : t('Pause all')}
        className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${auto.paused ? 'text-ide-success bg-ide-success/10 hover:bg-ide-success/15' : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'}`}
      >
        {auto.paused ? <Play size={12} /> : <Pause size={12} />}
      </button>
      <button
        onClick={() => auto.setEditing({})}
        className="bot-btn-accent h-7 px-2.5 rounded-lg flex items-center gap-1 text-[11px] font-medium"
      >
        <Plus size={12} />{t('New trigger')}
      </button>
    </div>
  )
}

export function BotAutomationBody({ bot, auto, embedded }: { bot: Bot; auto: BotAutomationState; embedded?: boolean }) {
  const { t } = useI18n()
  const { waits, triggers, paused, hasDream, now } = auto
  const canAddDream = !hasDream && bot.kind !== 'trpg'
  return (
    <div className={embedded ? 'shrink-0 max-h-[26vh] overflow-y-auto px-1 pb-2 space-y-1.5' : 'flex-1 min-h-0 overflow-y-auto p-2 space-y-3'}>
      {canAddDream && (embedded ? (
        <button
          onClick={() => botsStore.addTrigger(bot.id, dailyDreamTrigger())}
          className="w-full flex items-center gap-2 h-8 pl-1.5 pr-2 rounded-lg text-[13px] text-left hover:bg-ide-hover/50 transition-colors"
        >
          <span className="shrink-0 w-4 h-4 flex items-center justify-center text-ide-text-muted"><Sparkles size={13} /></span>
          <span className="text-ide-text">{t('Add daily dream')}</span>
        </button>
      ) : (
        <button
          onClick={() => botsStore.addTrigger(bot.id, dailyDreamTrigger())}
          className="w-full flex items-center justify-center gap-1.5 h-7 rounded-lg border border-ide-accent/30 bg-ide-accent/5 text-[11px] text-ide-accent hover:bg-ide-accent/10 transition-colors"
        >
          <Sparkles size={12} />{t('Add daily dream')}
        </button>
      ))}
      {paused && (
        <div className={`rounded-xl border border-ide-warning/30 bg-ide-warning/5 px-3 py-2 text-[11px] text-ide-warning${embedded ? ' mx-1' : ''}`}>
          {t('Automation is paused for this bot. New events are queued until you resume.')}
        </div>
      )}

      {waits.length > 0 && (
        <div className={embedded ? 'px-1' : undefined}>
          <SectionHeader title={t('Watching')} count={waits.length} />
          <div className="space-y-1.5">
            {waits.map(w => (
              <WaitCard key={w.id} wait={w} onEdit={() => auto.setEditing({ wait: w })} />
            ))}
          </div>
        </div>
      )}

      {triggers.length > 0 && (
        <div className={embedded ? 'px-1' : undefined}>
          <SectionHeader title={t('Triggers')} count={triggers.length} />
          <div className="space-y-1.5">
            {triggers.map(x => (
              <TriggerCard
                key={x.id}
                bot={bot}
                trigger={x}
                now={now}
                onEdit={() => auto.setEditing({ trigger: x })}
                onDelete={() => botsStore.removeTrigger(bot.id, x.id)}
              />
            ))}
          </div>
        </div>
      )}

      {!embedded && waits.length === 0 && triggers.length === 0 && (
        <div className="mx-1 mt-2 rounded-2xl border border-dashed border-ide-border/70 bg-ide-bg/20 px-4 py-9 flex flex-col items-center text-center gap-2.5">
          <span className="bot-panel-empty__emblem">
            <Sparkles size={20} />
          </span>
          <div className="text-sm text-ide-text">{t('No automation yet')}</div>
          <div className="max-w-[260px] text-[11px] leading-relaxed text-ide-text-muted">
            {t('Let this bot wake up on a schedule, or when a session it dispatched finishes. Triggers are sent as normal messages.')}
          </div>
          <button
            onClick={() => auto.setEditing({})}
            className="bot-btn-accent mt-1 h-7 px-3 rounded-lg text-[11px] font-medium"
          >
            {t('Create your first trigger')}
          </button>
        </div>
      )}
    </div>
  )
}

export function BotAutomationFooter({ bot, auto, onOpenFile, onRestart, embedded }: {
  bot: Bot
  auto: BotAutomationState
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'auto' | 'edit' | 'diff' | 'text') => void
  onRestart?: () => void
  embedded?: boolean
}) {
  const { t } = useI18n()
  const { contextPercent, recommendRefresh } = auto
  const openMemoryFile = async () => {
    const path = await window.api.bot.memoryFile(bot.id)
    if (path) onOpenFile?.(path, undefined, 'edit')
  }
  const openHistoryFile = async (date?: string | null) => {
    const path = await window.api.bot.historyFile(bot.id, date || undefined)
    if (path) onOpenFile?.(path, undefined, 'edit')
  }
  return (
    <div className="shrink-0 px-3 py-2 space-y-1.5">
      <BotHistorySearch key={bot.id} botId={bot.id} onOpenHistory={(day) => { void openHistoryFile(day) }} />
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => { void openMemoryFile() }}
          title={t('Open and edit MEMORY.md')}
          className="flex-1 flex items-center justify-center gap-1.5 h-7 rounded-lg border border-ide-border bg-ide-bg/40 text-[11px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <Brain size={12} />{t('Memory')}
        </button>
        <button
          onClick={() => onRestart?.()}
          title={recommendRefresh
            ? t('Context {n}% used · History is archived · Start a fresh conversation').replace('{n}', String(contextPercent))
            : t('New conversation')}
          className={`flex-1 flex items-center justify-center gap-1.5 h-7 rounded-lg text-[11px] transition-colors ${
            recommendRefresh
              ? 'bot-btn-accent font-medium'
              : 'border border-ide-border bg-ide-bg/40 text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'
          }`}
        >
          <RefreshCw size={12} className="shrink-0" />
          <span className="truncate">{recommendRefresh ? t('Refresh now') : t('New conversation')}</span>
          {recommendRefresh && <span className="shrink-0 tabular-nums opacity-70">{contextPercent}%</span>}
        </button>
      </div>
    </div>
  )
}

export function BotTriggerEditorModal({ bot, sessions, auto }: { bot: Bot; sessions: SessionTab[]; auto: BotAutomationState }) {
  if (!auto.editing) return null
  return (
    <TriggerEditor
      bot={bot}
      sessions={sessions}
      trigger={auto.editing.trigger}
      wait={auto.editing.wait}
      mailbox={auto.mailbox}
      onClose={() => auto.setEditing(null)}
    />
  )
}

export function BotAutomationPanel({ bot, sessions, onOpenFile, onRestart }: {
  bot: Bot
  sessions: SessionTab[]
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'auto' | 'edit' | 'diff' | 'text') => void
  onRestart?: () => void
}) {
  const auto = useBotAutomation(bot)
  return (
    <div className="flex flex-col h-full min-h-0">
      <BotAutomationHeader bot={bot} auto={auto} />
      <BotAutomationBody bot={bot} auto={auto} />
      <BotAutomationFooter bot={bot} auto={auto} onOpenFile={onOpenFile} onRestart={onRestart} />
      <BotTriggerEditorModal bot={bot} sessions={sessions} auto={auto} />
    </div>
  )
}
