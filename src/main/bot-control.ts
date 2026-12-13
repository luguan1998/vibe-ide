import { ipcMain } from 'electron'
import { randomBytes } from 'crypto'
import { IPC_CHANNELS } from '../shared/types'
import type { BotControlReply } from '../shared/types'
import { send } from './ai-shared'

interface Pending {
  resolve: (value: any) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

const pending = new Map<string, Pending>()

export function registerBotControl(): void {
  ipcMain.on(IPC_CHANNELS.BOT_CONTROL_REPLY, (_event, payload: BotControlReply) => {
    if (!payload || typeof payload.id !== 'string') return
    const entry = pending.get(payload.id)
    if (!entry) return
    pending.delete(payload.id)
    clearTimeout(entry.timer)
    if (payload.ok) entry.resolve(payload.result)
    else entry.reject(new Error(payload.error || 'renderer control failed'))
  })
}

export function callRenderer(op: string, args?: any, timeoutMs = 15000): Promise<any> {
  const id = randomBytes(6).toString('hex')
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`renderer control timeout: ${op}`))
    }, timeoutMs)
    pending.set(id, { resolve, reject, timer })
    send(IPC_CHANNELS.BOT_CONTROL, { id, op, args })
  })
}
