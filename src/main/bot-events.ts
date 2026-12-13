import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../shared/types'
import { send } from './ai-shared'

export type BotEventKind = 'turn_end' | 'permission_waiting' | 'ask_user' | 'process_exit'

export interface BotEvent {
  kind: BotEventKind
  sessionId: string
  ts: number
  data?: Record<string, any>
}

const buffer: BotEvent[] = []
const BUFFER_MAX = 500

export function emitBotEvent(kind: BotEventKind, sessionId: string, data?: Record<string, any>): void {
  const ev: BotEvent = { kind, sessionId, ts: Date.now(), data }
  buffer.push(ev)
  if (buffer.length > BUFFER_MAX) buffer.splice(0, buffer.length - BUFFER_MAX)
  send(IPC_CHANNELS.BOT_EVENT, ev)
}

export function getBotEvents(since?: number): BotEvent[] {
  if (!since) return buffer.slice(-100)
  return buffer.filter(e => e.ts > since)
}

export function registerBotEvents(): void {
  ipcMain.handle(IPC_CHANNELS.BOT_EVENTS, (_event, since?: number) =>
    getBotEvents(typeof since === 'number' ? since : undefined))
}
