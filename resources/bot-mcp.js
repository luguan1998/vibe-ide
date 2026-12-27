'use strict'

// Vibe bot MCP bridge: stdio JSON-RPC (Claude CLI side) <-> named pipe (Electron main side).
// Tool list is selected by VIBE_BOT_KIND, so a bot only sees the tools its role needs.

const net = require('net')
const readline = require('readline')

const PIPE = process.env.VIBE_BOT_PIPE
const TOKEN = process.env.VIBE_BOT_TOKEN
const SESSION = process.env.VIBE_BOT_SESSION
const BOT = process.env.VIBE_BOT_ID
const KIND = process.env.VIBE_BOT_KIND

if (!PIPE || !TOKEN || !SESSION || !KIND) {
  process.stderr.write('vibe-bot-mcp: missing VIBE_BOT_PIPE/TOKEN/SESSION/KIND env\n')
  process.exit(1)
}

const S = (props, required) => ({ type: 'object', properties: props, required: required || [], additionalProperties: false })

const DISPATCH_TOOLS = [
  { name: 'list_sessions', description: 'List every IDE session with id, name, cwd, kind, busy, waiting, botId, lastAt and createdAt (epoch ms), plus workspaces: every directory shown in the IDE left sidebar in panel order (cwd, name, sessionCount), including workspace groups that have no sessions yet; plus recentDirs: directories the user recently opened that are not currently in the sidebar (cwd, name). Always address sessions by id; resolve any directory the user names from workspaces/sessions cwd/recentDirs and never search the filesystem or guess a path. Result includes `now` (current local time); use it to make lastAt/createdAt relative.', inputSchema: S({}) },
  { name: 'read_session', description: 'Read the latest content of a session; the source is chosen automatically by session type. AI sessions (claude/pi) return the last N user turns and the latest assistant text; terminal sessions return the last N lines of raw output (ANSI stripped). limit: AI session user turns (default 5, max 20) or terminal lines (default 80, max 500).', inputSchema: S({ sessionId: { type: 'string' }, limit: { type: 'integer', minimum: 1 } }, ['sessionId']) },
  { name: 'list_history', description: 'List historical Claude/Pi sessions for a working directory. Returns `now` (current local time).', inputSchema: S({ cwd: { type: 'string' } }) },
  { name: 'create_session', description: 'Create a new IDE session and optionally queue its first prompt. Pass a complete self-contained prompt: the new session cannot see this conversation. Set worktree: true when the task will modify the repo concurrently with other sessions, so it runs in an isolated git worktree.', inputSchema: S({ cwd: { type: 'string' }, name: { type: 'string' }, prompt: { type: 'string' }, worktree: { type: 'boolean' } }) },
  { name: 'send_to_session', description: 'Send a message to an existing AI session or write a line to a terminal session. The target is watched automatically.', inputSchema: S({ sessionId: { type: 'string' }, text: { type: 'string' } }, ['sessionId', 'text']) },
  { name: 'interrupt_session', description: 'Interrupt the current turn of an AI session, or send Ctrl+C to a terminal session.', inputSchema: S({ sessionId: { type: 'string' } }, ['sessionId']) },
  { name: 'close_session', description: 'Close a session immediately, including its process and tab.', inputSchema: S({ sessionId: { type: 'string' } }, ['sessionId']) },
  { name: 'resume_history', description: 'Open a historical transcript as a new session and optionally queue its first prompt.', inputSchema: S({ historySessionId: { type: 'string' }, cwd: { type: 'string' }, name: { type: 'string' }, prompt: { type: 'string' } }, ['historySessionId', 'cwd']) },
  { name: 'watch_sessions', description: 'Continuously subscribe to completion, permission, ask-user and process-exit events for sessions you did not create or message. Sessions created or messaged by you are watched automatically; end your turn after dispatching and the event will arrive as a new message.', inputSchema: S({ sessionIds: { type: 'array', items: { type: 'string' } } }, ['sessionIds']) },
  { name: 'unwatch_sessions', description: 'Stop receiving events for sessions.', inputSchema: S({ sessionIds: { type: 'array', items: { type: 'string' } } }, ['sessionIds']) },
]

const APPEARANCE_TOOLS = [
  { name: 'snippet_context', description: 'Read the snippets folder, current snippets, enabled state, theme tokens and the appearance guide. Call this first.', inputSchema: S({}) },
  { name: 'snippet_list', description: 'List CSS snippets with enabled state and order.', inputSchema: S({}) },
  { name: 'snippet_write', description: 'Create or overwrite a CSS snippet and optionally enable it. Name must match [a-zA-Z0-9._-]+.css.', inputSchema: S({ name: { type: 'string' }, css: { type: 'string' }, enable: { type: 'boolean' } }, ['name', 'css']) },
  { name: 'snippet_toggle', description: 'Enable or disable an existing CSS snippet.', inputSchema: S({ name: { type: 'string' }, enabled: { type: 'boolean' } }, ['name', 'enabled']) },
  { name: 'snippet_delete', description: 'Delete a CSS snippet file and its state.', inputSchema: S({ name: { type: 'string' } }, ['name']) },
  { name: 'snippet_reload', description: 'Reload and apply all enabled snippets immediately.', inputSchema: S({}) },
  { name: 'list_themes', description: 'List the built-in base themes (id and label).', inputSchema: S({}) },
  { name: 'set_theme', description: 'Switch the app base theme by id or label (e.g. vibe-dark, github-light). Use this when a CSS snippet changes the overall palette, since snippets cannot recolor Monaco or the terminal chrome.', inputSchema: S({ id: { type: 'string' } }, ['id']) },
  { name: 'app_capture', description: 'Capture the current app window to a PNG file. Use Read on the returned path to inspect it.', inputSchema: S({}) },
  { name: 'app_guide', description: 'Read the built-in Vibe IDE feature and appearance guide.', inputSchema: S({}) },
]

const BROWSER_TOOLS = [
  { name: 'browser_playbook_get', description: 'Read saved browser automation playbooks for this bot. Pass id for one playbook\'s full definition; pass site to list full playbooks whose site or name contains that text; omit both to read all saved playbooks.', inputSchema: S({ id: { type: 'string' }, site: { type: 'string' } }) },
  { name: 'browser_playbook_save', description: 'Save a reusable browser automation playbook as a NEW entry (always creates a new one; never overwrites). ONLY call when the user explicitly asks to remember/summarize a browser workflow (e.g. clicks 「总结本次操作」 in the right panel, or says to remember the flow in chat). Describe each step by visible text/label or semantic target; never store transient snapshot refs like e12 (they expire); put pitfalls and verification steps in notes.', inputSchema: S({ name: { type: 'string', description: 'short task name' }, site: { type: 'string', description: 'domain (example.com), subdomain wildcard (*.example.com), URL prefix/glob (https://example.com/orders/*) or local path fragment' }, summary: { type: 'string', description: 'when to use this playbook' }, steps: { type: 'array', items: S({ action: { type: 'string' }, tool: { type: 'string', description: 'optional suggested browser tool, e.g. browser_click' } }, ['action']) }, notes: { type: 'string' } }, ['name', 'site', 'steps']) },
]

const TRIGGER_TOOLS = [
  {
    name: 'trigger_list',
    description: 'List this bot\'s automation triggers in the right Automation panel (id, kind, label, enabled, schedule/target, prompt, next/last run epoch ms, last status, paused state). Result includes `now`; use it for relative-time answers.',
    inputSchema: S({}),
  },
  {
    name: 'trigger_create',
    description: 'Create an automation trigger for this bot. When it fires, `prompt` is sent to the bot as a user message, so write it as a complete, self-contained instruction in the user\'s language.\n'
      + 'If required details are missing or ambiguous (time/frequency, what to do, which session or weekday, event name), do not guess — ask the user a short clarifying question in their language first, then create after confirmation.\n'
      + 'For relative times ("in 10 minutes", "tomorrow", "next Monday"), call trigger_list first and compute runAt from its `now`; never guess the date.\n'
      + 'kind: schedule (preset minutes/hours + interval, or daily/weekdays + time "HH:MM" and weekdays 0=Sun..6=Sat) | once (runAt local ISO, e.g. "2026-12-20T09:00") | session (sessionId = id or name; optional events; once default true) | external (event or "*"). Avoid duplicates; confirm the result in 1-2 lines.',
    inputSchema: S({
      kind: { type: 'string', enum: ['schedule', 'once', 'session', 'external'] },
      prompt: { type: 'string', description: 'message sent to this bot when it fires' },
      label: { type: 'string', description: 'short name (optional)' },
      enabled: { type: 'boolean', description: 'default true' },
      schedule: S({
        preset: { type: 'string', enum: ['minutes', 'hours', 'daily', 'weekdays'], description: 'minutes/hours = every N; daily = every day; weekdays = weekly on chosen days' },
        interval: { type: 'integer', minimum: 1, description: '1-1440 for minutes, 1-168 for hours' },
        time: { type: 'string', description: '24-hour HH:MM local time' },
        weekdays: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: '0=Sun .. 6=Sat' },
      }),
      runAt: { type: 'string', description: 'local ISO date-time, e.g. 2026-12-20T09:00' },
      sessionId: { type: 'string', description: 'session id or name' },
      events: { type: 'array', items: { type: 'string', enum: ['turn_end', 'permission_waiting', 'ask_user', 'process_exit'] }, description: 'default all' },
      once: { type: 'boolean', description: 'stop after first turn_end (default true)' },
      event: { type: 'string', description: 'webhook event name, or * for all' },
    }, ['kind', 'prompt']),
  },
]

const TRPG_GOAL = S({ text: { type: 'string' }, progress: { type: 'integer', minimum: 0, maximum: 3 }, done: { type: 'boolean' } }, ['text'])
const TRPG_NPC = S({
  name: { type: 'string' },
  role: { type: 'string' },
  desc: { type: 'string' },
  attitude: { type: 'integer', minimum: -3, maximum: 3 },
  goals: { type: 'array', items: TRPG_GOAL },
  knows: { type: 'array', items: { type: 'string' } },
}, ['name'])
const TRPG_PLAYER = S({
  name: { type: 'string' },
  concept: { type: 'string' },
  hp: { type: 'number' },
  maxHp: { type: 'number' },
  stats: { type: 'object', additionalProperties: { type: 'number' } },
  inventory: { type: 'array', items: { type: 'string' } },
  status: { type: 'array', items: { type: 'string' } },
  notes: { type: 'string' },
})
const TRPG_QUEST = S({ title: { type: 'string' }, status: { type: 'string', enum: ['open', 'done', 'failed'] }, desc: { type: 'string' } }, ['title'])
const TRPG_WORLD_FIELDS = {
  title: { type: 'string' },
  system: { type: 'string', description: 'ruleset name or short description, e.g. d20-lite, dnd5e-srd, coc, free' },
  premise: { type: 'string' },
  day: { type: 'integer', minimum: 1 },
  time: { type: 'string', description: '24-hour HH:MM' },
  location: { type: 'string' },
  locations: { type: 'array', items: { type: 'string' } },
  player: TRPG_PLAYER,
  npcs: { type: 'array', items: TRPG_NPC },
  quests: { type: 'array', items: TRPG_QUEST },
  rumors: { type: 'array', items: { type: 'string' } },
  flags: { type: 'object', additionalProperties: { type: ['string', 'number', 'boolean'] } },
}

const TRPG_TOOLS = [
  {
    name: 'dm_state_get',
    description: 'Read the persistent TRPG world state (title, day, time, location, player, NPCs with goals/attitude/knows, quests, rumors, flags) plus recent dice rolls and recent chronicle entries. Call this before narrating when unsure of current state.',
    inputSchema: S({}),
  },
  {
    name: 'dm_state_init',
    description: 'Create (or replace) the campaign world. Use once at the start of a new adventure after agreeing with the player on world, tone and character. Replaces world, dice rolls and chronicle.',
    inputSchema: S({ ...TRPG_WORLD_FIELDS }, ['title']),
  },
  {
    name: 'dm_roll',
    description: 'Roll dice with the deterministic rules engine. The returned total/success is authoritative: narrate from it, never reroll silently or invent a result. Use for any risky or uncertain action; pass an appropriate modifier and DC.',
    inputSchema: S({
      expr: { type: 'string', description: 'dice expression like 1d20, 1d20+2, 2d6-1, 1d100' },
      label: { type: 'string', description: 'what the roll is for, e.g. Sneak check' },
      dc: { type: 'integer', description: 'difficulty class; when given the result includes success' },
      mode: { type: 'string', enum: ['normal', 'advantage', 'disadvantage'], description: 'advantage/disadvantage rolls 2d20 and keeps the higher/lower (single die only)' },
    }, ['expr']),
  },
  {
    name: 'dm_apply_delta',
    description: 'Persist changes to world state. Only include fields that changed. npcs entries merge by name (new names are added), goals/knows/attitude update in place. quests merge by title. rumors replaces the whole list, so pass the full updated list (old + new). flags merge key by key.',
    inputSchema: S({ ...TRPG_WORLD_FIELDS }),
  },
  {
    name: 'dm_log',
    description: 'Append one short entry to the campaign chronicle (stamped with current day/time/location).',
    inputSchema: S({ text: { type: 'string' } }, ['text']),
  },
  {
    name: 'dm_tick',
    description: 'Advance in-world time and let NPC goals progress: each NPC rolls d20 against DC 12 for its first unfinished goal (3 successes completes a goal). Advances day/time and saves. Returns per-NPC outcomes; then narrate them as rumors/news and persist rumors with dm_apply_delta. Used for offline turns when the player is away.',
    inputSchema: S({ hours: { type: 'integer', minimum: 1, maximum: 720, description: 'hours to advance, default 24' } }),
  },
]

const ALCHEMY_TOOLS = [
  {
    name: 'lab_init',
    description: 'Create a new alchemy lab for one quantifiable goal in a git repository (replaces any previous lab and its ledger). Only call after the user approved the metric command, verify command, target and budget in the chat. metric.command is a non-interactive command run by the engine inside the worker worktree (never in the main checkout); metric.regex must match its output, first capture group is the number; direction "min" (lower is better) or "max"; verifyCommand is the project\'s test/typecheck command whose exit code gates every keep; target stops the lab when reached; maxRounds is the round budget (default 20).',
    inputSchema: S({
      title: { type: 'string' },
      cwd: { type: 'string', description: 'repository root to optimize' },
      metric: S({
        command: { type: 'string' },
        regex: { type: 'string' },
        direction: { type: 'string', enum: ['min', 'max'] },
        unit: { type: 'string' },
      }, ['command', 'regex', 'direction']),
      verifyCommand: { type: 'string' },
      target: { type: 'number' },
      maxRounds: { type: 'integer', minimum: 1, maximum: 200 },
    }, ['title', 'cwd', 'metric']),
  },
  {
    name: 'lab_status',
    description: 'Read the current lab: spec, status, baseline, best and every round (hypothesis, value, delta, verdict, error). Call it before proposing the next hypothesis and to avoid repeating discarded directions. Result includes `now`.',
    inputSchema: S({}),
  },
  {
    name: 'lab_measure',
    description: 'Let the engine measure and judge a round in the worker worktree. The first call (no baseline yet) records the baseline on the clean worktree. For every later call pass the one-line hypothesis of the change the worker just finished: the engine runs verifyCommand then metric.command, parses the number, keeps (commits to the worktree branch) or discards (reverts the worktree), and returns the authoritative verdict, value and delta. Never compute or invent scores yourself.',
    inputSchema: S({
      sessionId: { type: 'string', description: 'worker session created with create_session worktree:true' },
      hypothesis: { type: 'string' },
    }),
  },
  {
    name: 'lab_stop',
    description: 'Stop the current lab loop (status becomes stopped). Does not close the worker session.',
    inputSchema: S({ reason: { type: 'string' } }),
  },
]

const ALCHEMY_ORCH_TOOLS = DISPATCH_TOOLS.filter(t => [
  'list_sessions', 'read_session', 'create_session', 'send_to_session',
  'interrupt_session', 'watch_sessions', 'unwatch_sessions',
].includes(t.name))

const MEMORY_TOOLS = [
  { name: 'memory_search', description: 'Search this bot\'s daily conversation archive (lossless journal of every past user/assistant message) with BM25 keyword full-text search. Use it to recall details not in the current context before saying you do not know. Returns { now, results }; results holds matching messages with date, role, score, snippet and archive file path (Read that path for full context).', inputSchema: S({ query: { type: 'string' }, k: { type: 'integer', minimum: 1, maximum: 20 } }, ['query']) },
  { name: 'memory_recent', description: 'Read this bot\'s most recent journal messages from the last N days (default 3, max 14). Returns { now, messages }.', inputSchema: S({ days: { type: 'integer', minimum: 1, maximum: 14 } }) },
]

const TOOLS = [
  ...MEMORY_TOOLS,
  ...TRIGGER_TOOLS,
  ...(KIND === 'dispatch'
    ? DISPATCH_TOOLS
    : KIND === 'appearance'
      ? APPEARANCE_TOOLS
      : KIND === 'browser'
        ? BROWSER_TOOLS
        : KIND === 'trpg'
          ? TRPG_TOOLS
          : KIND === 'alchemy'
            ? [...ALCHEMY_TOOLS, ...ALCHEMY_ORCH_TOOLS]
            : []),
]

let sock = null
let connecting = null
let buf = ''
const pendingCalls = new Map()
let nextCallId = 1

function ensurePipe () {
  if (sock && !sock.destroyed) return Promise.resolve(sock)
  if (connecting) return connecting
  connecting = new Promise((resolve, reject) => {
    const s = net.connect(PIPE)
    s.on('connect', () => { sock = s; connecting = null; resolve(s) })
    s.on('data', (chunk) => {
      buf += chunk.toString('utf-8')
      const lines = buf.split('\n')
      buf = lines.pop() || ''
      for (const line of lines) {
        const t = line.trim()
        if (!t) continue
        let msg
        try { msg = JSON.parse(t) } catch { continue }
        const p = pendingCalls.get(msg.id)
        if (!p) continue
        pendingCalls.delete(msg.id)
        if (msg.type === 'error') p.reject(new Error(msg.message || 'main process error'))
        else p.resolve(msg)
      }
    })
    s.on('error', (e) => {
      if (connecting) { connecting = null; reject(e) } else { sock = null }
      for (const [, p] of pendingCalls) p.reject(new Error('pipe error: ' + e.message))
      pendingCalls.clear()
    })
    s.on('close', () => {
      sock = null
      for (const [, p] of pendingCalls) p.reject(new Error('pipe closed'))
      pendingCalls.clear()
    })
  })
  return connecting
}

async function callMain (name, args) {
  const id = `t${nextCallId++}`
  const s = await ensurePipe()
  return new Promise((resolve, reject) => {
    pendingCalls.set(id, { resolve, reject })
    s.write(JSON.stringify({
      id,
      type: 'call',
      name,
      arguments: args || {},
      token: TOKEN,
      session: SESSION,
      bot: BOT,
      kind: KIND,
    }) + '\n')
    setTimeout(() => {
      if (pendingCalls.has(id)) {
        pendingCalls.delete(id)
        reject(new Error('main process call timeout (120s)'))
      }
    }, 120000)
  })
}

function send (obj) { process.stdout.write(JSON.stringify(obj) + '\n') }
function okResult (id, result) { send({ jsonrpc: '2.0', id, result }) }
function errResult (id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }) }

async function handleMessage (req) {
  if (req.method === 'initialize') {
    okResult(req.id, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'vibe-bot', version: '0.1.0' },
    })
    return
  }
  if (req.method === 'notifications/initialized') return
  if (req.method === 'tools/list') {
    okResult(req.id, { tools: TOOLS })
    return
  }
  if (req.method === 'tools/call') {
    const { name, arguments: args } = req.params || {}
    try {
      const r = await callMain(name, args || {})
      okResult(req.id, {
        content: r.content || [{ type: 'text', text: 'ok' }],
        isError: !!r.isError,
      })
    } catch (e) {
      okResult(req.id, {
        content: [{ type: 'text', text: `error: ${e.message}` }],
        isError: true,
      })
    }
    return
  }
  if (req.id !== undefined) errResult(req.id, -32601, `method not found: ${req.method}`)
}

const rl = readline.createInterface({ input: process.stdin, terminal: false })
rl.on('line', (line) => {
  const t = line.trim()
  if (!t) return
  let req
  try { req = JSON.parse(t) } catch { return }
  handleMessage(req).catch((e) => {
    if (req && req.id !== undefined) errResult(req.id, -32603, `internal error: ${e.message}`)
  })
})

process.stderr.write('vibe-bot-mcp ready\n')
