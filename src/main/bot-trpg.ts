import { BrowserWindow, ipcMain } from 'electron'
import { randomBytes, randomInt } from 'crypto'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import {
  IPC_CHANNELS,
  type TrpgChronicleEntry, type TrpgGoal, type TrpgNpc,
  type TrpgPlayer, type TrpgQuest, type TrpgRoll, type TrpgSnapshot, type TrpgWorld,
} from '../shared/types'
import { botMemoryDir } from './bot-memory'

const GOAL_STEPS = 3
const GOAL_DC = 12

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const newId = (prefix: string): string => `${prefix}-${randomBytes(4).toString('hex')}`
const rollDie = (sides: number): number => randomInt(sides) + 1

function trpgDir(botId: string): string {
  return join(botMemoryDir(botId), 'trpg')
}
function worldFile(botId: string): string {
  return join(trpgDir(botId), 'world.json')
}
function rollsFile(botId: string): string {
  return join(trpgDir(botId), 'rolls.json')
}
function chronicleFile(botId: string): string {
  return join(trpgDir(botId), 'chronicle.json')
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, 'utf-8')) as T
  } catch {
    return fallback
  }
}

function notifyTrpgChanged(botId: string): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC_CHANNELS.BOT_TRPG_CHANGED, botId)
  }
}

async function writeTrpgJson(botId: string, name: string, data: unknown): Promise<void> {
  await mkdir(trpgDir(botId), { recursive: true })
  await writeFile(join(trpgDir(botId), name), JSON.stringify(data, null, 2), 'utf8')
}

function strOf(v: unknown, max = 2000): string | undefined {
  if (typeof v !== 'string') return undefined
  const s = v.trim().slice(0, max)
  return s || undefined
}

function toStringList(v: unknown, maxItem = 500, maxCount = 100): string[] {
  if (!Array.isArray(v)) return []
  return v.map(x => (typeof x === 'string' ? x.trim().slice(0, maxItem) : '')).filter(Boolean).slice(0, maxCount)
}

function safeKey(key: string): boolean {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype'
}

function normalizeFlags(raw: unknown): Record<string, string | number | boolean> {
  if (!isObj(raw)) return {}
  const out: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(raw)) {
    const k = key.trim().slice(0, 60)
    if (!k || !safeKey(k)) continue
    if (typeof value === 'boolean' || typeof value === 'number') out[k] = value
    else if (typeof value === 'string') out[k] = value.slice(0, 300)
  }
  return out
}

function normalizeTime(raw: unknown): string | undefined {
  const s = strOf(raw, 10)
  if (!s) return undefined
  const m = /^(\d{1,2}):(\d{2})$/.exec(s)
  if (!m) throw new Error('time must be HH:MM (24-hour)')
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) throw new Error('time must be HH:MM (24-hour)')
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

function normalizeGoal(raw: unknown): TrpgGoal | null {
  if (typeof raw === 'string') {
    const text = raw.trim().slice(0, 300)
    return text ? { text, progress: 0, done: false } : null
  }
  if (!isObj(raw)) return null
  const text = strOf(raw.text, 300)
  if (!text) return null
  const progress = Math.max(0, Math.min(GOAL_STEPS, Math.floor(Number(raw.progress) || 0)))
  return { text, progress, done: raw.done === true || progress >= GOAL_STEPS }
}

function normalizeNpc(raw: unknown, base?: TrpgNpc): TrpgNpc | null {
  if (!isObj(raw)) return null
  const name = strOf(raw.name, 80) || base?.name
  if (!name) return null
  const attitudeRaw = raw.attitude !== undefined ? Number(raw.attitude) : base?.attitude ?? 0
  const goalsRaw = Array.isArray(raw.goals) ? raw.goals : base?.goals ?? []
  const knowsRaw = Array.isArray(raw.knows) ? raw.knows : base?.knows ?? []
  const role = raw.role !== undefined ? strOf(raw.role, 120) : base?.role
  const desc = raw.desc !== undefined ? strOf(raw.desc, 1000) : base?.desc
  return {
    name,
    ...(role ? { role } : {}),
    ...(desc ? { desc } : {}),
    attitude: Math.max(-3, Math.min(3, Number.isFinite(attitudeRaw) ? Math.round(attitudeRaw) : 0)),
    goals: goalsRaw.map(normalizeGoal).filter((g): g is TrpgGoal => !!g).slice(0, 12),
    knows: toStringList(knowsRaw, 300, 40),
  }
}

function normalizePlayer(raw: unknown, base?: TrpgPlayer): TrpgPlayer {
  const src = isObj(raw) ? raw : {}
  const maxHpRaw = src.maxHp !== undefined ? Number(src.maxHp) : base?.maxHp ?? 10
  if (!Number.isFinite(maxHpRaw) || maxHpRaw <= 0) throw new Error('player.maxHp must be a positive number')
  const maxHp = Math.round(maxHpRaw)
  const hpRaw = src.hp !== undefined ? Number(src.hp) : base?.hp ?? maxHp
  if (!Number.isFinite(hpRaw)) throw new Error('player.hp must be a number')
  const stats: Record<string, number> = { ...(base?.stats ?? {}) }
  if (src.stats !== undefined) {
    if (!isObj(src.stats)) throw new Error('player.stats must be an object of numbers')
    for (const [key, value] of Object.entries(src.stats)) {
      const n = Number(value)
      const k = key.trim().slice(0, 40)
      if (!k || !safeKey(k) || !Number.isFinite(n)) throw new Error(`player.stats.${key} must be a number`)
      stats[k] = n
    }
  }
  const name = src.name !== undefined ? strOf(src.name, 80) : base?.name
  const concept = src.concept !== undefined ? strOf(src.concept, 200) : base?.concept
  const notes = src.notes !== undefined ? strOf(src.notes, 4000) : base?.notes
  return {
    name: name || base?.name || 'Traveler',
    ...(concept ? { concept } : {}),
    hp: Math.max(0, Math.min(maxHp, Math.round(hpRaw))),
    maxHp,
    stats,
    inventory: src.inventory !== undefined ? toStringList(src.inventory, 120, 100) : base?.inventory ?? [],
    status: src.status !== undefined ? toStringList(src.status, 80, 30) : base?.status ?? [],
    ...(notes ? { notes } : {}),
  }
}

function normalizeQuest(raw: unknown, base?: TrpgQuest): TrpgQuest | null {
  if (!isObj(raw)) return null
  const title = strOf(raw.title, 200) || base?.title
  if (!title) return null
  const status = raw.status === 'done' || raw.status === 'failed' || raw.status === 'open' ? raw.status : base?.status ?? 'open'
  const desc = raw.desc !== undefined ? strOf(raw.desc, 1000) : base?.desc
  return { title, status, ...(desc ? { desc } : {}) }
}

export async function loadTrpgWorld(botId: string): Promise<TrpgWorld | null> {
  const world = await readJson<TrpgWorld | null>(worldFile(botId), null)
  return isObj(world) ? world : null
}

export async function getTrpgSnapshot(botId: string): Promise<TrpgSnapshot> {
  const [world, rolls, chronicle] = await Promise.all([
    loadTrpgWorld(botId),
    readJson<TrpgRoll[]>(rollsFile(botId), []),
    readJson<TrpgChronicleEntry[]>(chronicleFile(botId), []),
  ])
  return {
    world,
    rolls: Array.isArray(rolls) ? rolls : [],
    chronicle: Array.isArray(chronicle) ? chronicle : [],
  }
}

export async function initTrpgWorld(botId: string, raw: unknown): Promise<TrpgWorld> {
  if (!isObj(raw)) throw new Error('world payload must be an object')
  const title = strOf(raw.title, 120)
  if (!title) throw new Error('title is required')
  const dayRaw = raw.day !== undefined ? Number(raw.day) : 1
  if (!Number.isFinite(dayRaw) || dayRaw < 1) throw new Error('day must be a positive integer')
  const locations = toStringList(raw.locations, 120, 100)
  const location = strOf(raw.location, 120) || locations[0] || ''
  if (location && !locations.includes(location)) locations.unshift(location)
  const system = strOf(raw.system, 80)
  const premise = strOf(raw.premise, 2000)
  const world: TrpgWorld = {
    title,
    ...(system ? { system } : {}),
    ...(premise ? { premise } : {}),
    day: Math.round(dayRaw),
    time: normalizeTime(raw.time) || '08:00',
    location,
    locations,
    player: normalizePlayer(raw.player),
    npcs: Array.isArray(raw.npcs) ? raw.npcs.map(x => normalizeNpc(x)).filter((n): n is TrpgNpc => !!n).slice(0, 100) : [],
    quests: Array.isArray(raw.quests) ? raw.quests.map(x => normalizeQuest(x)).filter((q): q is TrpgQuest => !!q).slice(0, 100) : [],
    rumors: toStringList(raw.rumors, 500, 100),
    flags: normalizeFlags(raw.flags),
  }
  await writeTrpgJson(botId, 'world.json', world)
  await writeTrpgJson(botId, 'rolls.json', [])
  await writeTrpgJson(botId, 'chronicle.json', [])
  notifyTrpgChanged(botId)
  return world
}

const DELTA_KEYS = ['title', 'system', 'premise', 'day', 'time', 'location', 'locations', 'player', 'npcs', 'quests', 'rumors', 'flags']

export async function applyTrpgDelta(botId: string, raw: unknown): Promise<{ world: TrpgWorld; updated: string[] }> {
  if (!isObj(raw)) throw new Error('delta must be an object')
  const patch = isObj(raw.patch) ? raw.patch : raw
  const keys = Object.keys(patch).filter(k => k !== 'patch')
  const unknown = keys.filter(k => !DELTA_KEYS.includes(k))
  if (unknown.length) throw new Error(`unknown fields: ${unknown.join(', ')}`)
  if (keys.length === 0) throw new Error('empty delta')
  const world = await loadTrpgWorld(botId)
  if (!world) throw new Error('no campaign yet; call dm_state_init first')
  const next: TrpgWorld = {
    ...world,
    locations: [...world.locations],
    player: { ...world.player, stats: { ...world.player.stats }, inventory: [...world.player.inventory], status: [...world.player.status] },
    npcs: world.npcs.map(n => ({ ...n, goals: n.goals.map(g => ({ ...g })), knows: [...n.knows] })),
    quests: world.quests.map(q => ({ ...q })),
    rumors: [...world.rumors],
    flags: { ...world.flags },
  }
  if (patch.title !== undefined) {
    const title = strOf(patch.title, 120)
    if (!title) throw new Error('title must be a non-empty string')
    next.title = title
  }
  if (patch.system !== undefined) next.system = strOf(patch.system, 80)
  if (patch.premise !== undefined) next.premise = strOf(patch.premise, 2000)
  if (patch.day !== undefined) {
    const day = Number(patch.day)
    if (!Number.isInteger(day) || day < 1) throw new Error('day must be a positive integer')
    next.day = day
  }
  if (patch.time !== undefined) {
    const time = normalizeTime(patch.time)
    if (time) next.time = time
  }
  if (patch.location !== undefined) next.location = strOf(patch.location, 120) || ''
  if (patch.locations !== undefined) next.locations = toStringList(patch.locations, 120, 100)
  if (next.location && !next.locations.includes(next.location)) next.locations.unshift(next.location)
  if (patch.player !== undefined) next.player = normalizePlayer(patch.player, next.player)
  if (patch.npcs !== undefined) {
    if (!Array.isArray(patch.npcs)) throw new Error('npcs must be an array')
    for (const item of patch.npcs) {
      if (!isObj(item)) throw new Error('each npc must be an object')
      const idx = typeof item.name === 'string' ? next.npcs.findIndex(n => n.name === item.name.trim()) : -1
      const merged = normalizeNpc(item, idx >= 0 ? next.npcs[idx] : undefined)
      if (!merged) throw new Error('each npc needs a name')
      if (idx >= 0) next.npcs[idx] = merged
      else next.npcs.push(merged)
    }
  }
  if (patch.quests !== undefined) {
    if (!Array.isArray(patch.quests)) throw new Error('quests must be an array')
    for (const item of patch.quests) {
      if (!isObj(item)) throw new Error('each quest must be an object')
      const idx = typeof item.title === 'string' ? next.quests.findIndex(q => q.title === item.title.trim()) : -1
      const merged = normalizeQuest(item, idx >= 0 ? next.quests[idx] : undefined)
      if (!merged) throw new Error('each quest needs a title')
      if (idx >= 0) next.quests[idx] = merged
      else next.quests.push(merged)
    }
  }
  if (patch.rumors !== undefined) next.rumors = toStringList(patch.rumors, 500, 100)
  if (patch.flags !== undefined) {
    if (!isObj(patch.flags)) throw new Error('flags must be an object')
    next.flags = { ...next.flags, ...normalizeFlags(patch.flags) }
  }
  await writeTrpgJson(botId, 'world.json', next)
  notifyTrpgChanged(botId)
  return { world: next, updated: keys }
}

export async function rollTrpgDice(botId: string, args: any): Promise<TrpgRoll> {
  const expr = String(args?.expr ?? '').trim().toLowerCase().replace(/\s+/g, '')
  const m = /^(\d{0,2})d(\d{1,4})([+-]\d{1,4})?$/.exec(expr)
  if (!m) throw new Error('expr must look like 1d20, 2d6+1 or 1d100-5')
  const count = m[1] ? Number(m[1]) : 1
  const sides = Number(m[2])
  const modifier = m[3] ? Number(m[3]) : 0
  if (count < 1 || count > 20) throw new Error('dice count must be 1-20')
  if (sides < 2 || sides > 1000) throw new Error('dice sides must be 2-1000')
  const modeRaw = String(args?.mode ?? 'normal')
  const mode = modeRaw === 'advantage' || modeRaw === 'disadvantage' ? modeRaw : 'normal'
  const dice: number[] = []
  if (mode !== 'normal' && count === 1) {
    const a = rollDie(sides)
    const b = rollDie(sides)
    dice.push(mode === 'advantage' ? Math.max(a, b) : Math.min(a, b))
  } else {
    for (let i = 0; i < count; i++) dice.push(rollDie(sides))
  }
  const total = dice.reduce((sum, n) => sum + n, 0) + modifier
  const dcRaw = args?.dc !== undefined && args?.dc !== null && args?.dc !== '' ? Number(args.dc) : NaN
  const dc = Number.isFinite(dcRaw) ? Math.round(dcRaw) : undefined
  const label = strOf(args?.label, 120)
  const roll: TrpgRoll = {
    id: newId('roll'),
    ts: Date.now(),
    ...(label ? { label } : {}),
    expr,
    ...(mode !== 'normal' ? { mode } : {}),
    dice,
    modifier,
    total,
    ...(dc !== undefined ? { dc, success: total >= dc } : {}),
  }
  const rolls = await readJson<TrpgRoll[]>(rollsFile(botId), [])
  await writeTrpgJson(botId, 'rolls.json', [...(Array.isArray(rolls) ? rolls : []), roll].slice(-60))
  notifyTrpgChanged(botId)
  return roll
}

export async function appendTrpgChronicle(botId: string, textRaw: unknown): Promise<TrpgChronicleEntry> {
  const text = String(textRaw ?? '').trim().slice(0, 1200)
  if (!text) throw new Error('text is required')
  const world = await loadTrpgWorld(botId)
  const entry: TrpgChronicleEntry = {
    id: newId('log'),
    ts: Date.now(),
    day: world?.day ?? 1,
    time: world?.time ?? '',
    location: world?.location ?? '',
    text,
  }
  const list = await readJson<TrpgChronicleEntry[]>(chronicleFile(botId), [])
  await writeTrpgJson(botId, 'chronicle.json', [...(Array.isArray(list) ? list : []), entry].slice(-200))
  notifyTrpgChanged(botId)
  return entry
}

function parseClock(time: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time || '')
  if (!m) return 8 * 60
  return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]))
}

function formatClock(mins: number): string {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export interface TrpgTickResult {
  day: number
  time: string
  hours: number
  results: { npc: string; goal: string; roll: number; success: boolean; progress: number; done: boolean }[]
}

export async function tickTrpgWorld(botId: string, args: any): Promise<TrpgTickResult> {
  const world = await loadTrpgWorld(botId)
  if (!world) throw new Error('no campaign yet; call dm_state_init first')
  const hoursRaw = args?.hours !== undefined ? Number(args.hours) : 24
  if (!Number.isFinite(hoursRaw) || hoursRaw <= 0) throw new Error('hours must be a positive number')
  const hours = Math.max(1, Math.min(24 * 30, Math.round(hoursRaw)))
  const totalMin = parseClock(world.time) + hours * 60
  world.day += Math.floor(totalMin / 1440)
  world.time = formatClock(totalMin % 1440)
  const results: TrpgTickResult['results'] = []
  for (const npc of world.npcs) {
    const goal = npc.goals.find(g => !g.done)
    if (!goal) continue
    const roll = rollDie(20)
    const success = roll >= GOAL_DC
    if (success) {
      goal.progress = Math.min(GOAL_STEPS, goal.progress + 1)
      if (goal.progress >= GOAL_STEPS) goal.done = true
    }
    results.push({ npc: npc.name, goal: goal.text, roll, success, progress: goal.progress, done: goal.done })
  }
  await writeTrpgJson(botId, 'world.json', world)
  notifyTrpgChanged(botId)
  return { day: world.day, time: world.time, hours, results }
}

export function registerTrpgHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.BOT_TRPG_STATE, (_event, botId: string) => getTrpgSnapshot(String(botId || '')))
}
