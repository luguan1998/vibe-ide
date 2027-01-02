import { IPC_CHANNELS } from '../shared/types'
import { send } from './ai-shared'

export type BotEventKind = 'turn_end' | 'permission_waiting' | 'ask_user' | 'process_exit'

export interface BotEvent {
  kind: BotEventKind
  sessionId: string
  ts: number
  data?: Record<string, any>
}

export function emitBotEvent(kind: BotEventKind, sessionId: string, data?: Record<string, any>): void {
  const ev: BotEvent = { kind, sessionId, ts: Date.now(), data }
  send(IPC_CHANNELS.BOT_EVENT, ev)
}
