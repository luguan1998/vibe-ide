import { app, ipcMain } from 'electron'
import { createServer, type Server, type Socket } from 'net'
import { randomBytes } from 'crypto'
import { writeFileSync, unlinkSync } from 'fs'
import { join } from 'path'
import { IPC_CHANNELS, type BotKind, type BotLatestReply } from '../shared/types'
import { aiSessions, getAiSessionMeta, botTranscriptPath, resolveProjectDir } from './ai'
import { recentBotMemory, searchBotMemory } from './bot-memory'
import { loadBrowserPlaybooks, renderBrowserPlaybook, saveBrowserPlaybook } from './browser-playbooks'
import { hasPiSession, cancelPiTurn, piSessionMeta } from './pi'
import { findPiSessionFile } from './pi/history'
import { readTranscriptDigest } from './transcript-digest'
import { readTerminalTail, writeTerminalSession } from './pty'
import { callRenderer } from './bot-control'
import { getBotEvents } from './bot-events'
import { appendTrpgChronicle, applyTrpgDelta, getTrpgSnapshot, initTrpgWorld, rollTrpgDice, tickTrpgWorld } from './bot-trpg'
import { getAlchemySnapshot, initAlchemyLab, measureAlchemy, stopAlchemyLab } from './bot-alchemy'
import { localTimeInfo } from '../shared/localTime'
import {
  buildSnippetsResult, writeSnippet, toggleSnippet, deleteSnippet,
  notifySnippetsChanged, captureAppWindow, APPEARANCE_GUIDE,
} from './snippets'

interface ToolResult { content: any[]; isError: boolean }

const text = (value: any): ToolResult => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
  isError: false,
})
const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true })

const ALCHEMY_ORCH_TOOLS = new Set([
  'list_sessions', 'read_session', 'create_session', 'send_to_session',
  'interrupt_session', 'watch_sessions', 'unwatch_sessions',
])

let pipeName = ''
let token = ''
let server: Server | null = null

function resolveMcpScriptPath(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'bot-mcp.js')
  return join(app.getAppPath(), 'resources', 'bot-mcp.js')
}

function ensureServer(): void {
  if (server) return
  pipeName = `\\\\.\\pipe\\vibe-bot-${randomBytes(8).toString('hex')}`
  token = randomBytes(16).toString('hex')
  server = createServer((sock: Socket) => {
    let buf = ''
    sock.on('data', (chunk: Buffer) => {
      buf += chunk.toString('utf-8')
      const lines = buf.split('\n')
      buf = lines.pop() || ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) continue
        let msg: any
        try { msg = JSON.parse(trimmed) } catch { continue }
        handleClientMessage(sock, msg).catch(() => {})
      }
    })
    sock.on('error', () => {})
  })
  server.on('error', (e: any) => {
    console.error('[bot-tools] pipe listen error:', e.message)
    try { server?.close() } catch {}
    server = null
  })
  server.listen(pipeName)
}

export function writeBotConfig(sessionId: string, botId: string, kind: BotKind): string | undefined {
  try {
    ensureServer()
    if (!server) return undefined
    const configPath = join(app.getPath('temp'), `vibe-bot-mcp-${sessionId}.json`)
    writeFileSync(configPath, JSON.stringify({
      mcpServers: {
        'vibe-bot': {
          command: process.execPath,
          args: [resolveMcpScriptPath()],
          env: {
            ELECTRON_RUN_AS_NODE: '1',
            VIBE_BOT_PIPE: pipeName,
            VIBE_BOT_TOKEN: token,
            VIBE_BOT_SESSION: sessionId,
            VIBE_BOT_ID: botId,
            VIBE_BOT_KIND: kind,
          },
        },
      },
    }))
    return configPath
  } catch (e) {
    console.error(`[bot-tools:${sessionId}] config write failed:`, e)
    return undefined
  }
}

export function removeBotConfig(sessionId: string): void {
  try { unlinkSync(join(app.getPath('temp'), `vibe-bot-mcp-${sessionId}.json`)) } catch {}
}

async function prepareSessionForDelivery(sessionId: string): Promise<{ ok: boolean; error?: string; kind?: string }> {
  let info: any
  try {
    info = await callRenderer('ensureSessionLoadedForBot', { sessionId }, 30000)
  } catch (e: any) {
    return { ok: false, error: e?.message || `failed to load session: ${sessionId}` }
  }
  if (!info?.found) return { ok: false, error: `no such session: ${sessionId}` }
  return { ok: true, kind: info.kind }
}

async function deliverToSession(sessionId: string, content: string, botId?: string): Promise<ToolResult> {
  if (!content.trim()) return fail('text is required')
  const prep = await prepareSessionForDelivery(sessionId)
  if (!prep.ok) return fail(prep.error || `no live session: ${sessionId}`)
  if (prep.kind === 'terminal') {
    if (writeTerminalSession(sessionId, content + (content.endsWith('\n') ? '' : '\r'))) {
      return text(`written to terminal ${sessionId}`)
    }
    return fail(`no live session: ${sessionId}`)
  }
  if (aiSessions.get(sessionId)?.awaitingUserInput) {
    return fail(`session ${sessionId} is waiting for the user's answer`)
  }
  try {
    const res = await callRenderer('sendToSession', { sessionId, text: content, botId }, 30000)
    if (res?.ok === false) return fail(res.error || `failed to send to ${sessionId}`)
    return text(`sent to ${sessionId}`)
  } catch (e: any) {
    return fail(e?.message || `failed to send to ${sessionId}`)
  }
}

async function readTailAssistant(jsonlPath: string): Promise<string> {
  return (await readTranscriptDigest(jsonlPath, 'claude', 0, 65536))?.lastAssistant || ''
}

async function readPiTail(jsonlPath: string): Promise<{ tail: string }> {
  return { tail: (await readTranscriptDigest(jsonlPath, 'pi', 0, 262144))?.lastAssistant || '' }
}

async function resolveTranscript(sessionId: string, session: any, configDir?: string): Promise<{ backend: 'claude' | 'pi'; jsonlPath: string } | null> {
  if (session.backend === 'pi') {
    const pid = piSessionMeta(sessionId)?.piSessionId || session.resumeSessionId
    const jsonlPath = pid ? await findPiSessionFile(pid) : null
    return jsonlPath ? { backend: 'pi', jsonlPath } : null
  }
  const live = getAiSessionMeta(sessionId)
  const claudeSessionId = live?.claudeSessionId || session.resumeSessionId
  const cwd = live?.cwd || session.resumeCwd || session.cwd
  if (!claudeSessionId || !cwd) return null
  return { backend: 'claude', jsonlPath: botTranscriptPath(cwd, live?.configDir ?? configDir, claudeSessionId) }
}

async function readLatestReply(sessionId: string): Promise<BotLatestReply> {
  const claude = getAiSessionMeta(sessionId)
  if (claude) {
    const projectDir = resolveProjectDir(claude.cwd, claude.configDir)
    if (!projectDir || !claude.claudeSessionId) return { closed: false, text: '' }
    const text = await readTailAssistant(join(projectDir, `${claude.claudeSessionId}.jsonl`))
    return { closed: false, text }
  }
  if (hasPiSession(sessionId)) {
    const meta = piSessionMeta(sessionId)
    if (!meta?.piSessionId) return { closed: false, text: '' }
    const jsonlPath = await findPiSessionFile(meta.piSessionId)
    if (!jsonlPath) return { closed: false, text: '' }
    return { closed: false, text: (await readPiTail(jsonlPath)).tail }
  }
  return { closed: true, text: '' }
}

export function registerBotReplyHandler(): void {
  ipcMain.handle(IPC_CHANNELS.BOT_LATEST_REPLY, (_event, sessionId: string) => readLatestReply(String(sessionId || '')))
}

async function isCwdDisabledForBot(botId: string, cwd: string): Promise<boolean> {
  if (!botId || !cwd) return false
  try { return !!(await callRenderer('isCwdDisabled', { botId, cwd })) } catch { return false }
}

async function isSessionDisabledForBot(botId: string, sessionId: string): Promise<boolean> {
  if (!botId || !sessionId) return false
  try { return !!(await callRenderer('isSessionDisabled', { botId, sessionId })) } catch { return false }
}

async function readSession(sessionId: string, limit: number): Promise<ToolResult> {
  const snapshot = await callRenderer('snapshot')
  const session = Array.isArray(snapshot?.sessions)
    ? snapshot.sessions.find((s: any) => s?.id === sessionId)
    : null
  if (!session) return fail(`no such session: ${sessionId}`)
  if (session.kind === 'gui') {
    const lastN = Math.min(Math.max(limit || 5, 1), 20)
    const resolved = await resolveTranscript(sessionId, session, snapshot?.configDir)
    if (!resolved) return fail('session has no transcript yet')
    const digest = await readTranscriptDigest(resolved.jsonlPath, resolved.backend, lastN)
    if (!digest) return fail('session has no transcript yet')
    const turns = digest.turns.slice(-lastN).map(content => ({
      content: content.length > 1200 ? content.slice(0, 1200) + '…' : content,
    }))
    return text({ sessionId, kind: 'ai', backend: resolved.backend, turns, lastAssistant: digest.lastAssistant })
  }
  const lines = Math.min(Math.max(limit || 80, 1), 500)
  return text({ sessionId, kind: 'terminal', lines: readTerminalTail(sessionId, lines) })
}

function idsOf(value: any): string[] {
  return Array.isArray(value) ? value.filter((id: any) => typeof id === 'string' && id) : []
}

async function registerWait(botId: string, sessionId: string, opts: {
  sessionName?: string
  once?: boolean
  origin?: 'action' | 'bot'
} = {}): Promise<void> {
  if (!botId || !sessionId) return
  try {
    await callRenderer('registerWait', { botId, sessionId, ...opts })
  } catch (e: any) {
    console.error('[bot-tools] registerWait failed:', e?.message || e)
  }
}

async function handleCall(botSessionId: string, botId: string, kind: BotKind, name: string, args: any): Promise<ToolResult> {
  if (name === 'memory_search') {
    if (!botId) return fail('bot id is missing')
    const query = String(args?.query || '').trim()
    if (!query) return fail('query is required')
    return text({ now: localTimeInfo(), results: await searchBotMemory(botId, query, Number(args?.k) || 5) })
  }
  if (name === 'memory_recent') {
    if (!botId) return fail('bot id is missing')
    return text({ now: localTimeInfo(), messages: await recentBotMemory(botId, Number(args?.days) || 3) })
  }
  if (name === 'trigger_list') {
    if (!botId) return fail('bot id is missing')
    return text(await callRenderer('listTriggers', { botId }))
  }
  if (name === 'trigger_create') {
    if (!botId) return fail('bot id is missing')
    const res = await callRenderer('createTrigger', { botId, trigger: args || {} })
    return text({ created: res?.created, now: res?.now, note: 'Trigger created and shown in the Automation panel. Confirm to the user in 1-2 lines what it does and when it fires.' })
  }
  if (name === 'browser_playbook_get') {
    if (!botId) return fail('bot id is missing')
    if (kind !== 'browser') return fail('playbooks are only available to the browser bot')
    const playbooks = await loadBrowserPlaybooks(botId)
    const id = String(args?.id || '').trim()
    if (id) {
      const pb = playbooks.find(p => p.id === id)
      return pb ? text(renderBrowserPlaybook(pb)) : fail(`no playbook with id: ${id}`)
    }
    const site = String(args?.site || '').trim().toLowerCase()
    if (site) {
      const list = playbooks.filter(p => p.site.toLowerCase().includes(site) || p.name.toLowerCase().includes(site))
      return text(list.length ? list.map(renderBrowserPlaybook).join('\n\n') : `no playbook matching "${site}"`)
    }
    return text(playbooks.length ? playbooks.map(renderBrowserPlaybook).join('\n\n') : 'no playbooks saved yet')
  }
  if (name === 'browser_playbook_save') {
    if (!botId) return fail('bot id is missing')
    if (kind !== 'browser') return fail('playbooks are only available to the browser bot')
    try {
      const { entry } = await saveBrowserPlaybook(botId, {
        name: args?.name,
        site: args?.site,
        summary: args?.summary,
        steps: args?.steps,
        notes: args?.notes,
      })
      return text({ saved: entry, note: 'Saved as a new playbook. Summarize what was saved for the user in 1-2 lines.' })
    } catch (e: any) {
      return fail(e?.message || String(e))
    }
  }
  if (kind === 'trpg') {
    switch (name) {
      case 'dm_state_get': {
        const snap = await getTrpgSnapshot(botId)
        return text({
          now: localTimeInfo(),
          world: snap.world,
          recentRolls: snap.rolls.slice(-10),
          recentChronicle: snap.chronicle.slice(-10),
          ...(snap.world ? {} : { hint: 'No campaign yet. Ask the player what kind of adventure they want, then call dm_state_init.' }),
        })
      }
      case 'dm_state_init': {
        const world = await initTrpgWorld(botId, args || {})
        return text({ world })
      }
      case 'dm_roll':
        return text(await rollTrpgDice(botId, args || {}))
      case 'dm_apply_delta': {
        const res = await applyTrpgDelta(botId, args || {})
        return text({ updated: res.updated, world: res.world })
      }
      case 'dm_log':
        return text(await appendTrpgChronicle(botId, args?.text))
      case 'dm_tick': {
        const res = await tickTrpgWorld(botId, args || {})
        return text(res)
      }
      default:
        return fail(`unknown tool: ${name}`)
    }
  }
  if (kind === 'appearance') {
    switch (name) {
      case 'snippet_context':
        return text({ ...buildSnippetsResult(), guide: APPEARANCE_GUIDE })
      case 'snippet_list':
        return text(buildSnippetsResult().snippets)
      case 'snippet_write': {
        const result = writeSnippet(String(args?.name || ''), String(args?.css || ''), args?.enable !== false)
        notifySnippetsChanged()
        return text(result.snippets)
      }
      case 'snippet_toggle': {
        const result = toggleSnippet(String(args?.name || ''), args?.enabled !== false)
        notifySnippetsChanged()
        return text(result.snippets)
      }
      case 'snippet_delete': {
        const result = deleteSnippet(String(args?.name || ''))
        notifySnippetsChanged()
        return text(result.snippets)
      }
      case 'snippet_reload': {
        const result = buildSnippetsResult()
        notifySnippetsChanged()
        return text({ reloaded: true, snippets: result.snippets })
      }
      case 'list_themes':
        return text(await callRenderer('listThemes'))
      case 'set_theme':
        return text(await callRenderer('setTheme', { id: String(args?.id || '') }))
      case 'app_capture':
        return text({ path: await captureAppWindow() })
      case 'app_guide':
        return text(APPEARANCE_GUIDE)
      default:
        return fail(`unknown tool: ${name}`)
    }
  }
  if (kind === 'alchemy') {
    switch (name) {
      case 'lab_init':
        if (!botId) return fail('bot id is missing')
        return text(await initAlchemyLab(botId, args || {}))
      case 'lab_status': {
        if (!botId) return fail('bot id is missing')
        const snap = await getAlchemySnapshot(botId)
        const lab = snap.lab
          ? { ...snap.lab, rounds: snap.lab.rounds.map(r => ({ ...r, outputTail: undefined })) }
          : null
        return text({ now: localTimeInfo(), lab, tsvPath: snap.tsvPath })
      }
      case 'lab_measure':
        if (!botId) return fail('bot id is missing')
        return text(await measureAlchemy(botId, args || {}))
      case 'lab_stop':
        if (!botId) return fail('bot id is missing')
        return text(await stopAlchemyLab(botId, args?.reason))
    }
  }
  if (kind !== 'dispatch' && kind !== 'alchemy') {
    return fail(`tool ${name} is not available for ${kind} bots`)
  }
  if (kind === 'alchemy' && !ALCHEMY_ORCH_TOOLS.has(name)) {
    return fail(`tool ${name} is not available for alchemy bots`)
  }
  switch (name) {
    case 'list_sessions': {
      const snapshot = await callRenderer('snapshot', { botId })
      return text({ now: localTimeInfo(), ...snapshot })
    }
    case 'read_session': {
      const target = String(args?.sessionId || '')
      if (!target) return fail('sessionId is required')
      if (await isSessionDisabledForBot(botId, target)) return fail(`session ${target} is in a disabled workspace`)
      return readSession(target, Number(args?.limit) || 0)
    }
    case 'list_history': {
      const res = await callRenderer('listHistory', { cwd: args?.cwd, configDir: args?.configDir, botId }, 30000)
      return text({ now: localTimeInfo(), ...res })
    }
    case 'create_session': {
      if (args?.cwd && await isCwdDisabledForBot(botId, String(args.cwd))) return fail(`workspace ${args.cwd} is disabled`)
      const created = await callRenderer('createSession', {
        cwd: args?.cwd,
        name: args?.name || args?.title,
        prompt: args?.prompt,
        worktree: args?.worktree === true,
        activate: false,
        requestedBy: botSessionId,
      }, 60000)
      return text(created)
    }
    case 'send_to_session': {
      const target = String(args?.sessionId || '')
      if (!target) return fail('sessionId is required')
      if (target === botSessionId) return fail('cannot send to itself')
      if (await isSessionDisabledForBot(botId, target)) return fail(`session ${target} is in a disabled workspace`)
      const result = await deliverToSession(target, String(args?.text || ''), botId)
      if (!result.isError) await registerWait(botSessionId, target, { once: true, origin: 'action' })
      return result
    }
    case 'interrupt_session': {
      const target = String(args?.sessionId || '')
      if (!target) return fail('sessionId is required')
      if (await isSessionDisabledForBot(botId, target)) return fail(`session ${target} is in a disabled workspace`)
      if (hasPiSession(target)) return cancelPiTurn(target) ? text(`interrupted ${target}`) : fail(`no live pi session: ${target}`)
      const session = aiSessions.get(target)
      if (session?.process.stdin?.writable) {
        session.cancelRequested = true
        session.process.stdin.write(JSON.stringify({
          type: 'control_request',
          request_id: `bot-${Date.now()}`,
          request: { subtype: 'interrupt' },
        }) + '\n')
        return text(`interrupted ${target}`)
      }
      if (writeTerminalSession(target, '\x03')) return text(`sent Ctrl+C to ${target}`)
      return fail(`no live session: ${target}`)
    }
    case 'close_session': {
      const target = String(args?.sessionId || '')
      if (target && await isSessionDisabledForBot(botId, target)) return fail(`session ${target} is in a disabled workspace`)
      await callRenderer('closeSession', { sessionId: args?.sessionId }, 30000)
      callRenderer('removeSessionWaits', { sessionId: args?.sessionId }).catch(() => {})
      return text(`closed ${args?.sessionId}`)
    }
    case 'resume_history': {
      const res = await callRenderer('resumeHistory', {
        historySessionId: args?.historySessionId,
        cwd: args?.cwd,
        name: args?.name,
        prompt: args?.prompt,
        requestedBy: botSessionId,
      }, 60000)
      return text(res)
    }
    case 'watch_sessions': {
      const ids = idsOf(args?.sessionIds)
      if (ids.length === 0) return fail('sessionIds is required')
      for (const id of ids) {
        if (await isSessionDisabledForBot(botId, id)) return fail(`session ${id} is in a disabled workspace`)
      }
      for (const id of ids) await registerWait(botSessionId, id, { once: false, origin: 'bot' })
      return text(`watching ${ids.join(', ')}`)
    }
    case 'unwatch_sessions': {
      const ids = idsOf(args?.sessionIds)
      for (const id of ids) {
        callRenderer('removeWait', { botId: botSessionId, sessionId: id }).catch(() => {})
      }
      return text(`stopped watching ${ids.join(', ')}`)
    }
    case 'get_events':
      return text({ now: localTimeInfo(), events: getBotEvents(Number(args?.since) || undefined) })
    default:
      return fail(`unknown tool: ${name}`)
  }
}

async function handleClientMessage(sock: Socket, msg: any): Promise<void> {
  if (msg.type !== 'call') return
  if (msg.token !== token) {
    sock.write(JSON.stringify({ id: msg.id, type: 'error', message: 'bad token' }) + '\n')
    return
  }
  try {
    const result = await handleCall(
      String(msg.session || ''),
      String(msg.bot || ''),
      msg.kind as BotKind,
      String(msg.name || ''),
      msg.arguments || {},
    )
    sock.write(JSON.stringify({ id: msg.id, type: 'result', content: result.content, isError: result.isError }) + '\n')
  } catch (e: any) {
    sock.write(JSON.stringify({ id: msg.id, type: 'result', content: [{ type: 'text', text: `error: ${e.message}` }], isError: true }) + '\n')
  }
}

export function stopBotTools(): void {
  try { server?.close() } catch {}
  server = null
}
