import { useSyncExternalStore } from 'react'
import type { AiMessage, BotActivityEvent, BotEventKind, BotExternalEvent } from '@shared/types'
import type { Bot, BotTrigger, BotWait, SchedulePreset } from './bots/types'
import { ALL_EVENTS, EVENT_LABELS } from './bots/types'
import { botsStore, newTriggerId, normalizeCwdKey } from './botsStore'
import { aiStore } from './aiStore'
import { isLocalAbsPath } from './utils/filePathUtils'
import { localTimeInfo } from '@shared/localTime'

type SourceKind = NonNullable<AiMessage['sourceKind']>

interface QueueItem {
  text: string
  sourceKind: SourceKind
  sourceLabel: string
  sourceDetail?: string
  sourceSessionId?: string
  sourceResumeSessionId?: string
  sourceSessionCwd?: string
  sourceBackend?: 'claude' | 'pi'
  triggerId?: string
  attempts?: number
  manual?: boolean
}

const EMPTY_WAITS: BotWait[] = []
const waitsByBot = new Map<string, BotWait[]>()
const waitsListeners = new Set<() => void>()
const queues = new Map<string, QueueItem[]>()
const flushTimers = new Map<string, ReturnType<typeof setTimeout>>()
const lastDrainAt = new Map<string, number>()
const waking = new Set<string>()
let started = false
let webhookRequested = false
let tickerActive = false
let tickTimer: ReturnType<typeof setInterval> | null = null
let stopBotEvents: (() => void) | null = null
let stopExternal: (() => void) | null = null
let stopAi: (() => void) | null = null
let stopBots: (() => void) | null = null

function emitWaits(): void {
  for (const l of waitsListeners) l()
}

export function subscribeBotWaits(cb: () => void): () => void {
  waitsListeners.add(cb)
  return () => { waitsListeners.delete(cb) }
}

export function getBotWaits(botId: string): BotWait[] {
  return waitsByBot.get(botId) || EMPTY_WAITS
}

export function shortSessionLabel(raw: unknown, max = 48): string {
  const line = String(raw || '').split(/\r?\n/).map(s => s.trim()).find(Boolean) || ''
  return line.length > max ? `${line.slice(0, max)}…` : line
}

export function useBotWaits(botId: string): BotWait[] {
  return useSyncExternalStore(subscribeBotWaits, () => getBotWaits(botId), () => getBotWaits(botId))
}

export function registerWait(input: {
  botId: string
  sessionId: string
  sessionName?: string
  events?: BotEventKind[]
  prompt?: string
  once?: boolean
  origin?: BotWait['origin']
}): void {
  if (!input.botId || !input.sessionId) return
  const label = shortSessionLabel(input.sessionName) || input.sessionId
  const list = waitsByBot.get(input.botId) || []
  const existing = list.find(w => w.sessionId === input.sessionId)
  if (existing) {
    const next = {
      ...existing,
      sessionName: label,
      events: input.events?.length ? input.events : existing.events,
      prompt: input.prompt ?? existing.prompt,
      once: input.once ?? existing.once,
    }
    waitsByBot.set(input.botId, list.map(w => (w.id === existing.id ? next : w)))
  } else {
    const wait: BotWait = {
      id: `wait-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      botId: input.botId,
      sessionId: input.sessionId,
      sessionName: label,
      events: input.events?.length ? input.events : ['turn_end', 'permission_waiting', 'ask_user', 'process_exit'],
      prompt: input.prompt || '',
      once: input.once !== false,
      enabled: true,
      origin: input.origin || 'action',
      createdAt: Date.now(),
    }
    waitsByBot.set(input.botId, [...list, wait])
  }
  emitWaits()
}

export function updateWait(botId: string, wait: BotWait): void {
  const list = waitsByBot.get(botId) || []
  waitsByBot.set(botId, list.map(w => (w.id === wait.id ? wait : w)))
  emitWaits()
}

export function removeWait(botId: string, waitId: string): void {
  const list = waitsByBot.get(botId) || []
  const next = list.filter(w => w.id !== waitId)
  if (next.length === list.length) return
  if (next.length) waitsByBot.set(botId, next)
  else waitsByBot.delete(botId)
  emitWaits()
}

export function removeWaitsForSession(botId: string, sessionId: string): void {
  const list = waitsByBot.get(botId) || []
  const next = list.filter(w => w.sessionId !== sessionId)
  if (next.length === list.length) return
  if (next.length) waitsByBot.set(botId, next)
  else waitsByBot.delete(botId)
  emitWaits()
}

export function setBotDisabledCwds(botId: string, disabledCwds: string[], sessions: { id: string; cwdKey: string }[]): void {
  const bot = botsStore.getBot(botId)
  if (!bot) return
  const prev = new Set(bot.disabledCwds || [])
  const next = Array.from(new Set(disabledCwds.map(normalizeCwdKey).filter(Boolean)))
  if (next.length === prev.size && next.every(k => prev.has(k))) return
  botsStore.update(botId, { disabledCwds: next.length ? next : undefined })
  for (const cwd of next) {
    if (prev.has(cwd)) continue
    const ids = sessions.filter(s => s.cwdKey === cwd).map(s => s.id)
    for (const sid of ids) removeWaitsForSession(botId, sid)
    for (const trig of bot.triggers || []) {
      if (trig.kind === 'session' && trig.sessionId && ids.includes(trig.sessionId)) botsStore.removeTrigger(botId, trig.id)
    }
  }
}

function unitMs(trigger: BotTrigger): number {
  const s = trigger.schedule
  if (!s) return 30 * 60_000
  if (s.preset === 'hours') return Math.max(1, s.interval || 1) * 3_600_000
  return Math.max(1, s.interval || 30) * 60_000
}

function nextOccurrence(trigger: BotTrigger, from: number): number | undefined {
  if (trigger.kind !== 'schedule') return undefined
  const s = trigger.schedule
  if (!s) return from + 30 * 60_000
  if (s.preset === 'minutes' || s.preset === 'hours') return from + unitMs(trigger)
  const [hh, mm] = (s.time || '09:00').split(':').map(Number)
  const base = new Date(from)
  if (s.preset === 'daily') {
    const next = new Date(base)
    next.setHours(hh || 0, mm || 0, 0, 0)
    if (next.getTime() <= from) next.setDate(next.getDate() + 1)
    return next.getTime()
  }
  const days = s.weekdays?.length ? s.weekdays : [1, 2, 3, 4, 5]
  for (let i = 0; i < 8; i++) {
    const next = new Date(base)
    next.setDate(base.getDate() + i)
    next.setHours(hh || 0, mm || 0, 0, 0)
    if (next.getTime() > from && days.includes(next.getDay())) return next.getTime()
  }
  return from + 7 * 86_400_000
}

function formatTemplate(template: string, vars: Record<string, string | number | undefined>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => String(vars[key] ?? ''))
}

function defaultEventPrompt(kind: BotEventKind, vars: Record<string, string | number | undefined>): string {
  if (kind === 'turn_end') {
    return vars.result
      ? `Session ${vars.session} finished its turn.\nResult:\n${vars.result}\nReport the result in 1-3 lines.`
      : `Session ${vars.session} finished its turn. Review what happened and report the result in 1-3 lines.`
  }
  if (kind === 'permission_waiting') {
    return vars.command
      ? `Session ${vars.session} is waiting for permission to use ${vars.tool}: ${vars.command}. Tell the user what is needed.`
      : `Session ${vars.session} is waiting for permission to use ${vars.tool}. Tell the user what is needed.`
  }
  if (kind === 'ask_user') {
    return vars.question
      ? `Session ${vars.session} is waiting for the user answer: ${vars.question}. Summarize the question for the user.`
      : `Session ${vars.session} is waiting for the user answer. Summarize the question for the user.`
  }
  return `Session ${vars.session} exited with code ${vars.code}. Report the outcome.`
}

function eventVars(ev: BotActivityEvent, sessionName: string): Record<string, string | number | undefined> {
  return {
    session: sessionName,
    sessionId: ev.sessionId,
    event: EVENT_LABELS[ev.kind],
    tool: ev.data?.toolName,
    command: ev.data?.command,
    question: ev.data?.question,
    result: ev.data?.result,
    code: ev.data?.code,
    time: new Date(ev.ts).toLocaleTimeString(),
  }
}

function eventSourceMeta(ev: BotActivityEvent): Pick<QueueItem, 'sourceSessionId' | 'sourceResumeSessionId' | 'sourceSessionCwd' | 'sourceBackend'> {
  if (ev.kind !== 'turn_end') return {}
  const cwd = typeof ev.data?.cwd === 'string' ? ev.data.cwd : ''
  const resumeSessionId = typeof ev.data?.resumeSessionId === 'string' ? ev.data.resumeSessionId : ''
  if (!cwd || !resumeSessionId) return {}
  return {
    sourceSessionId: ev.sessionId,
    sourceResumeSessionId: resumeSessionId,
    sourceSessionCwd: cwd,
    sourceBackend: ev.data?.backend === 'pi' ? 'pi' : 'claude',
  }
}

function enqueue(botId: string, item: QueueItem): void {
  const list = queues.get(botId) || []
  list.push(item)
  queues.set(botId, list)
  if (!flushTimers.has(botId)) {
    flushTimers.set(botId, setTimeout(() => {
      flushTimers.delete(botId)
      drain(botId)
    }, 700))
  }
}

function setTriggerResult(botId: string, triggerId: string | undefined, status: 'running' | 'done' | 'failed' | 'skipped', message?: string): void {
  if (!triggerId) return
  const bot = botsStore.getBot(botId)
  const trigger = bot?.triggers?.find(t => t.id === triggerId)
  if (!bot || !trigger) return
  botsStore.updateTrigger(botId, {
    ...trigger,
    lastStatus: status,
    lastRunAt: status === 'running' ? Date.now() : trigger.lastRunAt,
    lastMessage: message || trigger.lastMessage,
  })
}

async function ensureBotReady(botId: string): Promise<boolean> {
  const bot = botsStore.getBot(botId)
  if (!bot) return false
  if (aiStore.getSessionState(botId).ready) return true
  if (waking.has(botId)) return false
  waking.add(botId)
  try {
    let cwd = bot.cwd
    if (bot.kind === 'codegraph') {
      const ok = !!cwd && isLocalAbsPath(cwd) && !!(await window.api.file.exists([cwd]).catch(() => ({} as Record<string, boolean>)))[cwd]
      if (!ok) return false
    } else if (!cwd) {
      cwd = await window.api.appHome()
    }
    if (!cwd) return false
    aiStore.ensureCreated(bot.id, {
      cwd: cwd || '',
      autoApprove: true,
      permissionMode: 'bypassPermissions',
      backend: 'claude',
      ...(bot.resumeSessionId ? { resumeSessionId: bot.resumeSessionId } : {}),
      ...(bot.model ? { model: bot.model } : {}),
      bot: { id: bot.id, kind: bot.kind, soul: bot.soul },
    })
  } catch {
    return false
  } finally {
    waking.delete(botId)
  }
  return false
}

function drain(botId: string): void {
  const list = queues.get(botId)
  if (!list?.length) return
  const bot = botsStore.getBot(botId)
  if (!bot) return
  const eligible = bot.automationPaused ? list.filter(i => i.manual) : list
  if (!eligible.length) return
  const state = aiStore.getSessionState(botId)
  if (!state.ready) { void ensureBotReady(botId); return }
  if (state.busy || state.pendingPermission) return

  const batch = eligible.slice(0, 8)
  for (const item of batch) {
    const idx = list.indexOf(item)
    if (idx >= 0) list.splice(idx, 1)
  }
  if (list.length === 0) queues.delete(botId)

  const text = batch.map(i => i.text).join('\n\n')
  const first = batch[0]
  const sourceKind: SourceKind = batch.length > 1 ? 'batch' : first.sourceKind
  const sourceLabel = batch.length > 1 ? 'Events' : first.sourceLabel
  const sourceDetail = batch.length > 1 ? String(batch.length) : first.sourceDetail
  const meta = batch.length === 1
    ? {
        sessionId: first.sourceSessionId,
        resumeSessionId: first.sourceResumeSessionId,
        cwd: first.sourceSessionCwd,
        backend: first.sourceBackend,
      }
    : undefined

  void aiStore.sendUserMessage(botId, text, { kind: sourceKind, label: sourceLabel, detail: sourceDetail, ...meta })
    .then(ok => {
      if (ok) {
        for (const item of batch) setTriggerResult(botId, item.triggerId, 'done')
        return
      }
      const retry: QueueItem[] = []
      for (const item of batch) {
        item.attempts = (item.attempts || 0) + 1
        if (item.attempts < 3) retry.push(item)
        else setTriggerResult(botId, item.triggerId, 'failed', 'The bot did not accept the message.')
      }
      if (retry.length) {
        const rest = queues.get(botId) || []
        queues.set(botId, [...retry, ...rest])
        setTimeout(() => drain(botId), 2000)
      }
    })

  if (list.length > 0) {
    setTimeout(() => drain(botId), 900)
  }
}

function fireTrigger(bot: Bot, trigger: BotTrigger): void {
  const prompt = trigger.prompt.trim() || trigger.label.trim() || 'Continue.'
  const sourceKind: SourceKind = trigger.kind === 'once' ? 'once' : 'schedule'
  const sourceLabel = trigger.kind === 'once' ? 'One-time' : 'Scheduled'
  const detail = trigger.kind === 'once'
    ? new Date(trigger.runAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : (trigger.schedule?.time || '')
  setTriggerResult(bot.id, trigger.id, 'running')
  enqueue(bot.id, { text: prompt, sourceKind, sourceLabel, sourceDetail: detail || undefined, triggerId: trigger.id })
}

function handleBotEvent(ev: BotActivityEvent): void {
  for (const [botId, list] of waitsByBot) {
    const bot = botsStore.getBot(botId)
    if (!bot) continue
    const matches = list.filter(w => w.enabled && w.sessionId === ev.sessionId && w.events.includes(ev.kind))
    for (const wait of matches) {
      const vars = eventVars(ev, wait.sessionName)
      const text = wait.prompt.trim() ? formatTemplate(wait.prompt.trim(), vars) : defaultEventPrompt(ev.kind, vars)
      enqueue(botId, {
        text,
        sourceKind: 'wait',
        sourceLabel: EVENT_LABELS[ev.kind],
        sourceDetail: wait.sessionName,
        ...eventSourceMeta(ev),
      })
      if (ev.kind === 'process_exit') removeWait(botId, wait.id)
      else if (wait.once && ev.kind === 'turn_end') removeWait(botId, wait.id)
    }
  }

  for (const bot of botsStore.getSnapshot()) {
    for (const trigger of bot.triggers || []) {
      if (trigger.kind !== 'session' || !trigger.enabled || trigger.sessionId !== ev.sessionId) continue
      if (!(trigger.events || []).includes(ev.kind)) continue
      const vars = eventVars(ev, trigger.sessionName || ev.sessionId)
      const text = trigger.prompt.trim() ? formatTemplate(trigger.prompt.trim(), vars) : defaultEventPrompt(ev.kind, vars)
      enqueue(bot.id, {
        text,
        sourceKind: 'session',
        sourceLabel: EVENT_LABELS[ev.kind],
        sourceDetail: trigger.sessionName || ev.sessionId,
        triggerId: trigger.id,
        ...eventSourceMeta(ev),
      })
      if (ev.kind === 'process_exit' || (trigger.once && ev.kind === 'turn_end')) {
        botsStore.updateTrigger(bot.id, {
          ...trigger,
          enabled: false,
          lastStatus: 'done',
          lastRunAt: Date.now(),
        })
      }
    }
  }
}

function defaultExternalPrompt(): string {
  return 'Webhook event "{{event}}" received.\nTitle: {{title}}\n\n{{payload}}'
}

function handleExternalEvent(ev: BotExternalEvent): void {
  if (!ev?.event) return
  const payload = typeof ev.payload === 'string' ? ev.payload : JSON.stringify(ev.payload, null, 2)
  for (const bot of botsStore.getSnapshot()) {
    for (const trigger of bot.triggers || []) {
      if (trigger.kind !== 'external' || !trigger.enabled) continue
      const want = (trigger.event || '').trim()
      if (!want || (want !== '*' && want !== ev.event)) continue
      const text = formatTemplate(trigger.prompt.trim() || defaultExternalPrompt(), {
        event: ev.event,
        title: ev.title || '',
        payload,
        source: 'http',
        time: new Date(ev.receivedAt).toLocaleString(),
      })
      setTriggerResult(bot.id, trigger.id, 'running')
      enqueue(bot.id, {
        text,
        sourceKind: 'external',
        sourceLabel: 'Local webhook',
        sourceDetail: ev.event,
        triggerId: trigger.id,
      })
    }
  }
}

function syncTicker(): void {
  const needed = botsStore.getSnapshot().some(bot =>
    (bot.triggers || []).some(t => t.enabled && (t.kind === 'schedule' || t.kind === 'once')))
  if (needed === tickerActive) return
  tickerActive = needed
  if (needed) {
    tick()
    tickTimer = setInterval(tick, 15_000)
  } else if (tickTimer) {
    clearInterval(tickTimer)
    tickTimer = null
  }
}

function syncWebhook(): void {
  if (webhookRequested) return
  const needed = botsStore.getSnapshot().some(bot =>
    (bot.triggers || []).some(t => t.kind === 'external' && t.enabled))
  if (!needed) return
  webhookRequested = true
  window.api.bot.mailboxInfo()
    .then(info => { if (!info) webhookRequested = false })
    .catch(() => { webhookRequested = false })
}

function tick(): void {
  const now = Date.now()
  for (const bot of botsStore.getSnapshot()) {
    if (bot.automationPaused) continue
    for (const trigger of bot.triggers || []) {
      if (!trigger.enabled) continue
      if (trigger.kind === 'schedule') {
        const next = trigger.nextRunAt || nextOccurrence(trigger, now)
        if (next == null) continue
        if (!trigger.nextRunAt) {
          botsStore.updateTrigger(bot.id, { ...trigger, nextRunAt: next })
          continue
        }
        if (next > now) continue
        const missed = now - next > 5 * 60_000
        const upcoming = nextOccurrence(trigger, now)
        botsStore.updateTrigger(bot.id, {
          ...trigger,
          nextRunAt: upcoming,
          ...(missed ? { lastStatus: 'missed' as const } : {}),
        })
        if (!missed) fireTrigger(bot, trigger)
      } else if (trigger.kind === 'once') {
        if (!trigger.runAt) continue
        if (trigger.runAt > now) continue
        const missed = now - trigger.runAt > 5 * 60_000
        botsStore.updateTrigger(bot.id, {
          ...trigger,
          enabled: false,
          lastStatus: missed ? 'missed' : 'done',
          lastRunAt: missed ? trigger.lastRunAt : now,
          nextRunAt: undefined,
        })
        if (!missed) fireTrigger(bot, trigger)
      }
    }
  }
}

export function startBotAutomation(): void {
  if (started) return
  started = true
  stopBotEvents = window.api.bot.onEvent(handleBotEvent)
  stopExternal = window.api.bot.onExternalEvent(handleExternalEvent)
  stopAi = aiStore.subscribe(() => {
    for (const botId of queues.keys()) {
      const now = Date.now()
      if (now - (lastDrainAt.get(botId) || 0) < 400) continue
      lastDrainAt.set(botId, now)
      drain(botId)
    }
  })
  stopBots = botsStore.subscribe(() => {
    syncWebhook()
    syncTicker()
    for (const botId of queues.keys()) drain(botId)
  })
  syncWebhook()
  syncTicker()
}

export function stopBotAutomation(): void {
  if (!started) return
  started = false
  if (tickTimer) clearInterval(tickTimer)
  tickTimer = null
  stopBotEvents?.()
  stopExternal?.()
  stopAi?.()
  stopBots?.()
  stopBotEvents = null
  stopExternal = null
  stopAi = null
  stopBots = null
}

export function computeNextRun(trigger: BotTrigger, from = Date.now()): number | undefined {
  return nextOccurrence(trigger, from)
}

function resolveTriggerSession(raw: string, sessions: { id: string; name?: string }[]): { id: string; name: string } {
  const wanted = raw.trim()
  if (!wanted) throw new Error('sessionId is required for session triggers; ask the user which session to watch')
  const listed = sessions.map(s => `${s.name || s.id} (${s.id})`).join(', ') || '(none)'
  const byId = sessions.find(s => s.id === wanted)
  if (byId) return { id: byId.id, name: (byId.name || '').trim() || byId.id }
  const lower = wanted.toLowerCase()
  const exact = sessions.filter(s => (s.name || '').trim().toLowerCase() === lower)
  const matches = exact.length ? exact : sessions.filter(s => (s.name || '').toLowerCase().includes(lower))
  if (matches.length === 1) return { id: matches[0].id, name: (matches[0].name || '').trim() || matches[0].id }
  if (matches.length > 1) throw new Error(`multiple sessions match "${wanted}": ${matches.map(s => `${s.name || s.id} (${s.id})`).join(', ')}; ask the user which one`)
  throw new Error(`no open session matches "${wanted}"; open sessions: ${listed}; ask the user which session to watch`)
}

export function createTriggerFromSpec(botId: string, input: any, sessions: { id: string; name?: string }[]): BotTrigger {
  const bot = botsStore.getBot(botId)
  if (!bot) throw new Error(`no such bot: ${botId}`)
  const kind = input?.kind
  if (kind !== 'schedule' && kind !== 'once' && kind !== 'session' && kind !== 'external') {
    throw new Error('kind must be schedule, once, session or external')
  }
  const prompt = String(input?.prompt || '').trim()
  if (!prompt) throw new Error('prompt is required')
  const now = Date.now()
  const trigger: BotTrigger = {
    id: newTriggerId(),
    kind,
    label: String(input?.label || '').trim(),
    prompt,
    enabled: input?.enabled !== false,
    createdAt: now,
    updatedAt: now,
    origin: 'bot',
  }
  if (kind === 'schedule') {
    const s = input?.schedule
    const preset = s?.preset as SchedulePreset
    if (preset !== 'minutes' && preset !== 'hours' && preset !== 'daily' && preset !== 'weekdays') {
      throw new Error('schedule.preset must be minutes, hours, daily or weekdays')
    }
    if (preset === 'minutes' || preset === 'hours') {
      const max = preset === 'minutes' ? 1440 : 168
      const interval = Number(s?.interval)
      if (!Number.isInteger(interval) || interval < 1 || interval > max) {
        throw new Error(`schedule.interval must be an integer from 1 to ${max} for ${preset}`)
      }
      trigger.schedule = { preset, interval }
    } else {
      const time = String(s?.time || '')
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('schedule.time must be HH:MM (24-hour)')
      if (preset === 'daily') {
        trigger.schedule = { preset, time }
      } else {
        const weekdays = Array.isArray(s?.weekdays)
          ? Array.from(new Set<number>(s.weekdays.map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b)
          : []
        if (!weekdays.length) throw new Error('schedule.weekdays is required for the weekdays preset (0=Sun .. 6=Sat)')
        trigger.schedule = { preset, time, weekdays }
      }
    }
    if (trigger.enabled) trigger.nextRunAt = nextOccurrence(trigger, now)
  } else if (kind === 'once') {
    const raw = input?.runAt
    const runAt = typeof raw === 'number' ? raw : Date.parse(String(raw || ''))
    if (!Number.isFinite(runAt)) throw new Error('runAt is required for once triggers (local ISO 8601 date-time, e.g. 2026-12-20T09:00)')
    if (runAt <= now) {
      const cur = localTimeInfo(new Date(now))
      throw new Error(`runAt is in the past (current local time: ${cur.local} ${cur.weekday}); ask the user for the intended future local date and time`)
    }
    trigger.runAt = runAt
  } else if (kind === 'session') {
    const resolved = resolveTriggerSession(String(input?.sessionId || ''), sessions)
    trigger.sessionId = resolved.id
    trigger.sessionName = resolved.name
    const events = Array.isArray(input?.events) && input.events.length
      ? input.events.filter((e: any) => ALL_EVENTS.includes(e))
      : ALL_EVENTS
    if (!events.length) throw new Error(`events must be a subset of: ${ALL_EVENTS.join(', ')}`)
    trigger.events = events
    trigger.once = input?.once !== false
  } else {
    const event = String(input?.event || '').trim()
    if (!event) throw new Error('event is required for external triggers (webhook event name, or * to match every event)')
    if (/\s/.test(event)) throw new Error('event must not contain spaces')
    trigger.event = event
  }
  botsStore.addTrigger(botId, trigger)
  return trigger
}

export function runTriggerNow(botId: string, triggerId: string): void {
  const bot = botsStore.getBot(botId)
  const trigger = bot?.triggers?.find(t => t.id === triggerId)
  if (bot && trigger) fireTrigger(bot, trigger)
}

export function sendBotPlaybookPrompt(botId: string, text: string, detail?: string): void {
  enqueue(botId, { text, sourceKind: 'playbook', sourceLabel: 'Playbook', sourceDetail: detail, manual: true })
}

