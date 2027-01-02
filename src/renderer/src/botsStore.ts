import { useSyncExternalStore } from 'react'
import type { Bot, BotKind, BotTrigger, SchedulePreset, TriggerKind } from './bots/types'
import { ALL_EVENTS } from './bots/types'
import { DAILY_DREAM_STEP_MINUTES, DEFAULT_BOTS, dailyDreamTrigger, defaultAvatar, defaultSoul, trpgOfflineTrigger } from './bots/defaults'
import { isImageAvatar } from './bots/avatarStore'

const STORAGE_KEY = 'vibe-ide-bots-v1'

export function normalizeCwdKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '')
}

function newId(): string {
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `bot-${uuid}`
}

export function newTriggerId(): string {
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `trg-${uuid}`
}

function normalizeTrigger(raw: any): BotTrigger | null {
  if (!raw || typeof raw.id !== 'string') return null
  const kind: TriggerKind = raw.kind === 'once' || raw.kind === 'session' || raw.kind === 'external' ? raw.kind : 'schedule'
  const preset: SchedulePreset = raw.schedule?.preset === 'hours' || raw.schedule?.preset === 'daily' || raw.schedule?.preset === 'weekdays'
    ? raw.schedule.preset
    : 'minutes'
  const events = Array.isArray(raw.events)
    ? raw.events.filter((e: any) => ALL_EVENTS.includes(e))
    : ALL_EVENTS
  return {
    id: raw.id,
    kind,
    label: typeof raw.label === 'string' ? raw.label : '',
    prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
    enabled: raw.enabled !== false,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : undefined,
    schedule: kind === 'schedule'
      ? {
          preset,
          interval: typeof raw.schedule?.interval === 'number' ? raw.schedule.interval : 30,
          time: typeof raw.schedule?.time === 'string' ? raw.schedule.time : '09:00',
          weekdays: Array.isArray(raw.schedule?.weekdays)
            ? raw.schedule.weekdays.filter((d: any) => Number.isInteger(d) && d >= 0 && d <= 6)
            : [1, 2, 3, 4, 5],
        }
      : undefined,
    runAt: typeof raw.runAt === 'number' ? raw.runAt : undefined,
    sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : undefined,
    sessionName: typeof raw.sessionName === 'string' ? raw.sessionName : undefined,
    event: typeof raw.event === 'string' ? raw.event : undefined,
    events,
    once: raw.once !== false,
    origin: raw.origin === 'bot' ? 'bot' : 'user',
    nextRunAt: typeof raw.nextRunAt === 'number' ? raw.nextRunAt : undefined,
    lastRunAt: typeof raw.lastRunAt === 'number' ? raw.lastRunAt : undefined,
    lastStatus: ['running', 'done', 'failed', 'skipped', 'missed'].includes(raw.lastStatus) ? raw.lastStatus : undefined,
    lastMessage: typeof raw.lastMessage === 'string' ? raw.lastMessage : undefined,
  }
}

function normalize(list: any): Bot[] {
  if (!Array.isArray(list)) return []
  const out: Bot[] = []
  for (const raw of list) {
    if (!raw || typeof raw.id !== 'string' || typeof raw.name !== 'string') continue
    if (raw.kind !== 'dispatch' && raw.kind !== 'appearance' && raw.kind !== 'codegraph' && raw.kind !== 'browser' && raw.kind !== 'trpg' && raw.kind !== 'alchemy' && raw.kind !== 'custom') continue
    if (raw.kind === 'dispatch' && (
      (typeof raw.projectCwd === 'string' && raw.projectCwd) ||
      (typeof raw.soul === 'string' && raw.soul.startsWith('You are the Dispatch Coordinator bot of Vibe IDE'))
    )) continue
    const kind: BotKind = raw.kind
    const soul = typeof raw.soul === 'string' ? raw.soul : defaultSoul(kind)
    const name = kind === 'dispatch' && (raw.name === 'Personal Agent' || raw.name === '宠物') ? '协调者' : raw.name
    out.push({
      id: raw.id,
      name,
      kind,
      avatar: typeof raw.avatar === 'string' && isImageAvatar(raw.avatar) ? raw.avatar : defaultAvatar(kind),
      soul,
      cwd: typeof raw.cwd === 'string' ? raw.cwd : '',
      model: typeof raw.model === 'string' && raw.model ? raw.model : undefined,
      resumeSessionId: typeof raw.resumeSessionId === 'string' ? raw.resumeSessionId : undefined,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
      builtin: raw.builtin === true ? true : undefined,
      triggers: Array.isArray(raw.triggers)
        ? raw.triggers.map(normalizeTrigger).filter(Boolean) as BotTrigger[]
        : [],
      automationPaused: raw.automationPaused === true ? true : undefined,
      disabledCwds: Array.isArray(raw.disabledCwds)
        ? Array.from(new Set(raw.disabledCwds.filter((k: any) => typeof k === 'string' && k).map((k: string) => normalizeCwdKey(k))))
        : undefined,
      focusTold: Array.isArray(raw.focusTold)
        ? Array.from(new Set(raw.focusTold.filter((k: any) => typeof k === 'string' && k).map((k: string) => normalizeCwdKey(k))))
        : undefined,
    })
  }
  return out
}

function load(): Bot[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw == null) {
      const now = Date.now()
      return normalize(DEFAULT_BOTS.map(b => ({ ...b, createdAt: now })))
    }
    return normalize(JSON.parse(raw))
  } catch {
    return normalize(DEFAULT_BOTS)
  }
}

let bots: Bot[] = load()
const listeners = new Set<() => void>()

function persist(next: Bot[]): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
}

function emit(next: Bot[]): void {
  bots = next
  persist(next)
  for (const l of listeners) l()
}

export const botsStore = {
  subscribe(cb: () => void) {
    listeners.add(cb)
    return () => { listeners.delete(cb) }
  },
  getSnapshot(): Bot[] {
    return bots
  },
  getBot(id: string | null | undefined): Bot | undefined {
    if (!id) return undefined
    return bots.find(b => b.id === id)
  },
  create(input: { name: string; kind: BotKind; soul?: string; cwd?: string; avatar?: string; model?: string }): Bot {
    const bot: Bot = {
      id: newId(),
      name: input.name.trim() || 'Bot',
      kind: input.kind,
      avatar: input.avatar || defaultAvatar(input.kind),
      soul: input.soul ?? defaultSoul(input.kind),
      cwd: input.cwd || '',
      model: input.model || undefined,
      createdAt: Date.now(),
      triggers: input.kind === 'trpg'
        ? [trpgOfflineTrigger(bots.length * DAILY_DREAM_STEP_MINUTES)]
        : [dailyDreamTrigger(bots.length * DAILY_DREAM_STEP_MINUTES)],
    }
    emit([...bots, bot])
    return bot
  },
  update(id: string, patch: Partial<Omit<Bot, 'id' | 'createdAt'>>): void {
    const next: Partial<Omit<Bot, 'id' | 'createdAt'>> = { ...patch }
    if ('disabledCwds' in patch) {
      next.disabledCwds = patch.disabledCwds?.length ? Array.from(new Set(patch.disabledCwds.map(normalizeCwdKey).filter(Boolean))) : undefined
    }
    if (Array.isArray(patch.focusTold)) {
      const list = Array.from(new Set(patch.focusTold.map(normalizeCwdKey).filter(Boolean)))
      next.focusTold = list.length ? list : undefined
    }
    emit(bots.map(b => (b.id === id ? { ...b, ...next, id: b.id, createdAt: b.createdAt } : b)))
  },
  remove(id: string): void {
    emit(bots.filter(b => b.id !== id))
  },
  reorder(id: string, targetId: string, before: boolean): void {
    if (id === targetId) return
    const from = bots.findIndex(b => b.id === id)
    if (from < 0) return
    const next = [...bots]
    const [moved] = next.splice(from, 1)
    const target = next.findIndex(b => b.id === targetId)
    if (target < 0) return
    next.splice(before ? target : target + 1, 0, moved)
    emit(next)
  },
  setResumeSessionId(id: string, resumeSessionId: string): void {
    const bot = bots.find(b => b.id === id)
    if (!bot || bot.resumeSessionId) return
    emit(bots.map(b => (b.id === id ? { ...b, resumeSessionId } : b)))
  },
  setCwdIfEmpty(id: string, cwd: string): void {
    const bot = bots.find(b => b.id === id)
    if (!bot || bot.cwd || !cwd) return
    emit(bots.map(b => (b.id === id ? { ...b, cwd } : b)))
  },
  resetConversation(id: string): void {
    emit(bots.map(b => (b.id === id ? { ...b, resumeSessionId: undefined } : b)))
  },
  addTrigger(id: string, trigger: BotTrigger): void {
    emit(bots.map(b => (b.id === id ? { ...b, triggers: [...(b.triggers || []), trigger] } : b)))
  },
  updateTrigger(id: string, trigger: BotTrigger): void {
    emit(bots.map(b => (b.id === id
      ? { ...b, triggers: (b.triggers || []).map(t => (t.id === trigger.id ? trigger : t)) }
      : b)))
  },
  removeTrigger(id: string, triggerId: string): void {
    emit(bots.map(b => (b.id === id
      ? { ...b, triggers: (b.triggers || []).filter(t => t.id !== triggerId) }
      : b)))
  },
  setAutomationPaused(id: string, paused: boolean): void {
    emit(bots.map(b => (b.id === id ? { ...b, automationPaused: paused || undefined } : b)))
  },
}

export function useBots(): Bot[] {
  return useSyncExternalStore(botsStore.subscribe, botsStore.getSnapshot, botsStore.getSnapshot)
}

export function isCwdDisabledForBot(botId: string | null | undefined, cwd: string): boolean {
  const bot = botsStore.getBot(botId)
  if (!bot?.disabledCwds?.length || !cwd) return false
  return bot.disabledCwds.includes(normalizeCwdKey(cwd))
}
