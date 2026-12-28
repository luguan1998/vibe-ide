import type { BotEventKind, BotKind } from '@shared/types'

export type { BotKind, BotEventKind }

export type TriggerKind = 'schedule' | 'once' | 'session' | 'external'
export type SchedulePreset = 'minutes' | 'hours' | 'daily' | 'weekdays'

export interface TriggerSchedule {
  preset: SchedulePreset
  interval?: number
  time?: string
  weekdays?: number[]
}

export interface BotTrigger {
  id: string
  kind: TriggerKind
  label: string
  prompt: string
  enabled: boolean
  createdAt: number
  updatedAt?: number
  schedule?: TriggerSchedule
  runAt?: number
  sessionId?: string
  sessionName?: string
  events?: BotEventKind[]
  once?: boolean
  event?: string
  origin?: 'user' | 'bot'
  nextRunAt?: number
  lastRunAt?: number
  lastStatus?: 'running' | 'done' | 'failed' | 'skipped' | 'missed'
  lastMessage?: string
}

export interface BotWait {
  id: string
  botId: string
  sessionId: string
  sessionName: string
  events: BotEventKind[]
  prompt: string
  once: boolean
  enabled: boolean
  origin: 'action' | 'bot' | 'user'
  createdAt: number
}

export interface Bot {
  id: string
  name: string
  kind: BotKind
  avatar?: string
  soul: string
  cwd: string
  projectCwd?: string
  projectPaused?: boolean
  guidanceFiles?: string[]
  model?: string
  resumeSessionId?: string
  createdAt: number
  builtin?: boolean
  triggers?: BotTrigger[]
  automationPaused?: boolean
  disabledCwds?: string[]
}

export const EVENT_LABELS: Record<BotEventKind, string> = {
  turn_end: 'Session finished',
  permission_waiting: 'Waiting for permission',
  ask_user: 'Waiting for an answer',
  process_exit: 'Process exited',
}

export const ALL_EVENTS: BotEventKind[] = ['turn_end', 'permission_waiting', 'ask_user', 'process_exit']

export const REFRESH_HINT_CONTEXT_PERCENT = 60
