import { app, ipcMain } from 'electron'
import { createHash, randomBytes } from 'crypto'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { join } from 'path'
import { IPC_CHANNELS, type BotExternalEvent, type BotMailboxInfo } from '../shared/types'
import { send } from './ai-shared'

const HOST = '127.0.0.1'
const PORT_START = 45917
const PORT_TRIES = 20
const MAX_BYTES = 256 * 1024
const DEDUPE_MS = 60_000

let server: Server | null = null
let info: BotMailboxInfo | null = null
let starting: Promise<BotMailboxInfo | null> | null = null
let token = ''
const recentIds = new Map<string, number>()

function mailboxDir(): string {
  return join(app.getPath('userData'), 'bot-mailbox')
}

async function loadToken(): Promise<string> {
  try {
    const raw = await readFile(join(mailboxDir(), 'endpoint.json'), 'utf-8')
    const saved = JSON.parse(raw)?.token
    if (typeof saved === 'string' && saved.trim()) return saved.trim()
  } catch {}
  return randomBytes(16).toString('hex')
}

function reply(res: ServerResponse, status: number, body?: any): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise(resolve => {
    const chunks: Buffer[] = []
    let size = 0
    let tooLarge = false
    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return
      size += chunk.length
      if (size > MAX_BYTES) {
        tooLarge = true
        chunks.length = 0
      } else {
        chunks.push(chunk)
      }
    })
    req.on('end', () => resolve(tooLarge ? null : Buffer.concat(chunks).toString('utf-8')))
    req.on('error', () => resolve(null))
  })
}

function ingest(event: string, obj: any, raw: string): { id: string; duplicate: boolean } {
  const title = typeof obj.title === 'string' ? obj.title : undefined
  const payload = obj.payload !== undefined ? obj.payload : (raw.trim() ? obj : undefined)
  const provided = typeof obj.id === 'string' ? obj.id : ''
  const id = provided || createHash('sha1').update(`${event}\n${raw}`).digest('hex')
  const now = Date.now()
  for (const [key, at] of recentIds) {
    if (now - at > DEDUPE_MS) recentIds.delete(key)
  }
  const key = `${event}:${id}`
  if (recentIds.has(key)) return { id, duplicate: true }
  recentIds.set(key, now)
  const ev: BotExternalEvent = { id, event, title, payload, source: 'http', receivedAt: now }
  send(IPC_CHANNELS.BOT_EXTERNAL_EVENT, ev)
  return { id, duplicate: false }
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const current = info
  if (!current) return reply(res, 503, { error: 'starting' })
  const port = new URL(current.url).port
  const host = String(req.headers.host || '')
  if (host !== `${HOST}:${port}` && host !== `localhost:${port}`) return reply(res, 403, { error: 'forbidden' })
  if (req.method === 'OPTIONS') return reply(res, 403, { error: 'forbidden' })
  if (req.method !== 'POST') return reply(res, 405, { error: 'method not allowed' })
  if (String(req.headers['x-vibe-token'] || '') !== token) return reply(res, 401, { error: 'unauthorized' })

  let pathname = ''
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname
  } catch {
    return reply(res, 400, { error: 'bad url' })
  }
  const match = /^\/event\/([^/]+)$/.exec(pathname)
  if (!match) return reply(res, 404, { error: 'not found' })
  let event = ''
  try {
    event = decodeURIComponent(match[1]).trim()
  } catch {
    return reply(res, 400, { error: 'bad event' })
  }
  if (!event) return reply(res, 400, { error: 'event is required' })

  const raw = await readBody(req)
  if (raw == null) return reply(res, 413, { error: 'payload too large' })

  let obj: any = {}
  if (raw.trim()) {
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) {
      return reply(res, 415, { error: 'content-type must be application/json' })
    }
    try {
      obj = JSON.parse(raw)
    } catch {
      return reply(res, 400, { error: 'invalid json' })
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return reply(res, 400, { error: 'body must be an object' })
    }
  }

  const result = ingest(event, obj, raw)
  reply(res, 202, { ok: true, id: result.id, duplicate: result.duplicate || undefined })
}

function listen(port: number): Promise<Server | null> {
  return new Promise(resolve => {
    const candidate = createServer((req, res) => {
      handleRequest(req, res).catch(() => {
        try { reply(res, 500, { error: 'internal' }) } catch {}
      })
    })
    const onError = () => resolve(null)
    candidate.once('error', onError)
    candidate.listen(port, HOST, () => {
      candidate.off('error', onError)
      candidate.on('error', () => {})
      resolve(candidate)
    })
  })
}

async function writeEndpoint(current: BotMailboxInfo): Promise<void> {
  try {
    const dir = mailboxDir()
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'endpoint.json'), JSON.stringify(current, null, 2))
  } catch {}
}

async function start(): Promise<BotMailboxInfo | null> {
  token = await loadToken()
  for (let i = 0; i < PORT_TRIES; i++) {
    const port = PORT_START + i
    const candidate = await listen(port)
    if (!candidate) continue
    server = candidate
    info = { url: `http://${HOST}:${port}`, token }
    await writeEndpoint(info)
    return info
  }
  console.error('[bot-mailbox] no free port')
  return null
}

function ensureStarted(): Promise<BotMailboxInfo | null> {
  if (info) return Promise.resolve(info)
  if (!starting) starting = start().finally(() => { starting = null })
  return starting
}

export function registerBotMailbox(): void {
  ipcMain.handle(IPC_CHANNELS.BOT_MAILBOX_INFO, () => ensureStarted())
}

export function stopBotMailbox(): void {
  if (server) {
    try { (server as Server & { closeAllConnections?: () => void }).closeAllConnections?.() } catch {}
    try { server.close() } catch {}
  }
  server = null
  info = null
  starting = null
  recentIds.clear()
}
