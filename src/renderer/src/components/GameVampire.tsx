import React, { useState, useEffect, useCallback, useRef } from 'react'

const W = 400
const H = 700
const DURATION = 360
const PLAYER_R = 13
const GOLEM_BLAST_R = 95
const MAX_LV = 4
const PASSIVE_MAX_LV = 5
const BEST_KEY = 'vampire-best'
const WAVE_SEC = 30
const HUD_MIN_SCALE = 0.6
const EMOJI_FONT = '"Segoe UI Emoji", "Apple Color Emoji", sans-serif'
const DASH_T = 0.16
const DASH_CD = 2.5
const DASH_SPEED = 640
const SOUND_KEY = 'vampire-muted'

interface EnemyDef { name: string; emoji: string; hp: number; speed: number; r: number; dmg: number; xp: number; color: string }
const ENEMY_TYPES: Record<string, EnemyDef> = {
  bat: { name: '蝙蝠', emoji: '🦇', hp: 12, speed: 95, r: 13, dmg: 10, xp: 1, color: '#9c27b0' },
  zombie: { name: '僵尸', emoji: '🧟', hp: 32, speed: 42, r: 16, dmg: 16, xp: 2, color: '#66bb6a' },
  skel: { name: '骷髅', emoji: '💀', hp: 22, speed: 72, r: 14, dmg: 13, xp: 2, color: '#bdbdbd' },
  elite: { name: '精英', emoji: '👹', hp: 110, speed: 52, r: 26, dmg: 32, xp: 25, color: '#ef5350' },
  ghost: { name: '幽灵', emoji: '👻', hp: 14, speed: 120, r: 12, dmg: 8, xp: 1, color: '#e1bee7' },
  boar: { name: '冲锋野猪', emoji: '🐗', hp: 34, speed: 82, r: 14, dmg: 16, xp: 2, color: '#8d6e63' },
  cultist: { name: '邪术师', emoji: '🧙‍♂️', hp: 42, speed: 66, r: 13, dmg: 10, xp: 2, color: '#7e57c2' },
  slime: { name: '爆裂史莱姆', emoji: '🦠', hp: 52, speed: 40, r: 18, dmg: 20, xp: 3, color: '#7cb342' },
  golem: { name: '石魔', emoji: '🗿', hp: 95, speed: 30, r: 22, dmg: 26, xp: 6, color: '#b0bec5' },
  giant: { name: '巨兽', emoji: '🦍', hp: 200, speed: 38, r: 30, dmg: 45, xp: 40, color: '#8d6e63' },
  boss: { name: '恶魔领主', emoji: '👿', hp: 340, speed: 55, r: 30, dmg: 25, xp: 100, color: '#d32f2f' },
  dino: { name: '恐龙领主', emoji: '🦖', hp: 320, speed: 60, r: 30, dmg: 34, xp: 100, color: '#558b2f' },
  vampire: { name: '吸血鬼亲王', emoji: '🧛', hp: 620, speed: 50, r: 30, dmg: 30, xp: 120, color: '#b71c1c' },
}
const BOSS_CYCLE = ['boss', 'dino', 'vampire']

interface WeaponDef { id: string; name: string; desc: string; icon: string }
const WEAPONS: WeaponDef[] = [
  { id: 'wand', name: '魔杖', desc: '自动射击最近的敌人', icon: '✨' },
  { id: 'dagger', name: '飞刀', desc: '扇形散射多枚飞刀', icon: '🗡️' },
  { id: 'holy', name: '圣水', desc: '脚下留下持续法阵', icon: '⚗️' },
  { id: 'orb', name: '雷环', desc: '周期性对周围放电', icon: '⚡' },
  { id: 'blade', name: '环绕之刃', desc: '利刃绕身旋转', icon: '🔪' },
]
interface PassiveDef { id: string; name: string; desc: string; icon: string; maxLv: number }
const PASSIVES: PassiveDef[] = [
  { id: 'magnet', name: '磁铁', desc: '吸取范围 +50%', icon: '🧲', maxLv: PASSIVE_MAX_LV },
  { id: 'boots', name: '疾风靴', desc: '移速 +15%', icon: '👟', maxLv: PASSIVE_MAX_LV },
  { id: 'rage', name: '狂暴', desc: '武器伤害 +15%', icon: '🔥', maxLv: PASSIVE_MAX_LV },
  { id: 'armor', name: '铁壁', desc: '最大生命 +20', icon: '🛡️', maxLv: PASSIVE_MAX_LV },
  { id: 'regen', name: '再生', desc: '每秒回复 1 生命', icon: '💚', maxLv: PASSIVE_MAX_LV },
]

interface EvolutionDef { base: string; passive: string; id: string; name: string; icon: string; desc: string }
const EVOLUTIONS: EvolutionDef[] = [
  { base: 'wand', passive: 'rage', id: 'wandx', name: '神圣魔杖', icon: '🌟', desc: '追踪弹·弹射3次·伤害翻倍' },
  { base: 'dagger', passive: 'armor', id: 'daggerx', name: '千刃', icon: '💫', desc: '数量翻倍·刀刃穿透' },
  { base: 'holy', passive: 'regen', id: 'holyx', name: '血色黎明', icon: '☄️', desc: '法阵跟随移动·范围大增' },
  { base: 'orb', passive: 'magnet', id: 'orbx', name: '雷暴', icon: '🌩️', desc: '范围落雷·伤害翻倍' },
  { base: 'blade', passive: 'boots', id: 'bladex', name: '瓦尔玛努斯', icon: '🌀', desc: '巨型环绕之刃·数量更多' },
]

interface Enemy { id: number; type: string; x: number; y: number; hp: number; maxHp: number; speed: number; r: number; dmg: number; xp: number; emoji: string; color: string; hitFlash: number; kbx: number; kby: number; phase: number; atkCd: number; charge: number; glv: number; wind: number; burrow: number; rage?: boolean; dvx?: number; dvy?: number; dead?: boolean }
interface Shot { x: number; y: number; vx: number; vy: number; dmg: number; kind: 'wand' | 'dagger'; life: number; pierce: number; evo?: boolean }
interface EnemyShot { x: number; y: number; vx: number; vy: number; ttl: number; r: number; dmg: number; rot: number; noGrav?: boolean; emoji?: string }
interface AoE { x: number; y: number; r: number; dmg: number; ttl: number; tickAcc: number; pulse: number; follow?: boolean }
interface Zap { start: { x: number; y: number }; pts: { x: number; y: number }[]; ttl: number; maxTtl: number }
interface Gem { x: number; y: number; v: number; t: number }
interface Blade { angle: number; dist: number; hitCd: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: string; size: number }
interface Trail { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: string; size: number }
interface MistFx { x: number; y: number; tx: number; ty: number; t: number; maxT: number }
interface DeathFx { x: number; y: number; emoji: string; size: number; color: string; t: number; maxT: number; big: boolean }
interface FloatText { x: number; y: number; text: string; color: string; t: number }
interface Decoration { x: number; y: number; emoji: string; size: number; alpha: number; rot: number }

interface Option { kind: 'weapon' | 'passive' | 'evolve'; id: string; name: string; desc: string; icon: string; cur: number; next: number }

type Phase = 'playing' | 'paused' | 'levelup' | 'over' | 'win'

const hexToRgba = (hex: string, a: number) => {
  const m = hex.replace('#', '')
  const v = m.length === 3 ? m.split('').map(c => c + c).join('') : m
  const n = parseInt(v, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

const fmtTime = (s: number) => {
  const m = Math.floor(s / 60)
  const ss = Math.floor(s % 60)
  return `${m}:${ss < 10 ? '0' : ''}${ss}`
}

let audioCtx: AudioContext | null = null
let soundOn = true
try { soundOn = localStorage.getItem(SOUND_KEY) !== '1' } catch {}

const actx = (): AudioContext | null => {
  if (!soundOn) return null
  try {
    if (!audioCtx) audioCtx = new AudioContext()
    if (audioCtx.state === 'suspended') audioCtx.resume()
    return audioCtx
  } catch {
    return null
  }
}

const tone = (freq: number, to: number, dur: number, type: OscillatorType, vol: number, delay = 0) => {
  const ac = actx()
  if (!ac) return
  const t0 = ac.currentTime + delay
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(Math.max(1, freq), t0)
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g)
  g.connect(ac.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.03)
}

const noise = (dur: number, vol: number, freq: number, q = 1, delay = 0, to = freq) => {
  const ac = actx()
  if (!ac) return
  const t0 = ac.currentTime + delay
  const len = Math.max(1, Math.ceil(ac.sampleRate * dur))
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len)
  const src = ac.createBufferSource()
  src.buffer = buf
  const flt = ac.createBiquadFilter()
  flt.type = 'bandpass'
  flt.Q.value = q
  flt.frequency.setValueAtTime(Math.max(20, freq), t0)
  flt.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur)
  const g = ac.createGain()
  g.gain.setValueAtTime(vol, t0)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(flt)
  flt.connect(g)
  g.connect(ac.destination)
  src.start(t0)
}

let lastKillSnd = 0
let lastZapSnd = 0
const sfxKill = (big: boolean) => {
  if (big) {
    tone(220, 55, 0.32, 'sawtooth', 0.1)
    noise(0.25, 0.08, 500, 0.7, 0, 120)
    return
  }
  const now = performance.now()
  if (now - lastKillSnd < 55) return
  lastKillSnd = now
  tone(520 + Math.random() * 140, 190, 0.07, 'square', 0.03)
}
const sfxHurt = () => {
  tone(170, 55, 0.22, 'sawtooth', 0.09)
  noise(0.12, 0.06, 320, 0.8, 0, 150)
}
const sfxLevelUp = () => {
  [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.16, 'triangle', 0.09, i * 0.07))
}
const sfxEvolve = () => {
  [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f, 0.24, 'triangle', 0.1, i * 0.055))
  tone(196, 392, 0.5, 'sine', 0.09)
}
const sfxDash = () => {
  tone(760, 190, 0.15, 'sine', 0.07)
  noise(0.15, 0.05, 1400, 1.2, 0, 350)
}
const sfxZap = () => {
  const now = performance.now()
  if (now - lastZapSnd < 120) return
  lastZapSnd = now
  noise(0.09, 0.045, 2600, 0.8, 0, 900)
}
const sfxBoss = () => {
  tone(130, 94, 0.42, 'sawtooth', 0.08)
  tone(98, 70, 0.5, 'sawtooth', 0.08, 0.3)
}
const sfxWin = () => {
  [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f, 0.34, 'triangle', 0.09, i * 0.1))
}
const sfxOver = () => {
  [392, 330, 262, 196].forEach((f, i) => tone(f, f, 0.3, 'triangle', 0.09, i * 0.14))
}

const SKY_KEYS = [
  { t: 0, mul: [255, 218, 192], glow: [255, 150, 70], ga: 0.1 },
  { t: 0.22, mul: [196, 186, 222], glow: [255, 170, 120], ga: 0.1 },
  { t: 0.52, mul: [142, 156, 214], glow: [140, 185, 255], ga: 0.2 },
  { t: 0.78, mul: [178, 174, 222], glow: [200, 180, 255], ga: 0.14 },
  { t: 1, mul: [255, 222, 180], glow: [255, 200, 110], ga: 0.18 },
]
const skyAt = (t: number) => {
  let a = SKY_KEYS[0]
  let b = SKY_KEYS[SKY_KEYS.length - 1]
  for (let i = 0; i < SKY_KEYS.length - 1; i++) {
    if (t >= SKY_KEYS[i].t && t <= SKY_KEYS[i + 1].t) {
      a = SKY_KEYS[i]
      b = SKY_KEYS[i + 1]
      break
    }
  }
  const k = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t)
  const mix3 = (x: number[], y: number[]) => x.map((v, i) => Math.round(v + (y[i] - v) * k))
  return { mul: mix3(a.mul, b.mul), glow: mix3(a.glow, b.glow), ga: a.ga + (b.ga - a.ga) * k }
}

const MAGE_PALETTE: Record<string, string> = {
  K: '#3f2631', P: '#9b4ca3', p: '#d176d0', b: '#8b9bb4',
  S: '#f7c282', E: '#262b44', W: '#c0cbdc', w: '#aab7cc', n: '#bd6c4a',
  T: '#7a5a48', O: '#ff8f00', o: '#ffe082', x: '#ffffff',
}
// 角色本体 16×16 取自 Kenney Tiny Dungeon（CC0）的法师瓦片，右侧一列是法杖
const MAGE_DOWN = [
  '...KKKKKK........',
  '..KKKKKKKKK......',
  '.KKKPPPPKKKK.....',
  '.KKPKPPPPPKKKKOoO',
  '.KKKKPPPPPPKKKOxO',
  '.KKPppppppppPKOoO',
  '.KKpPKKKKKKPpKKT.',
  '.KKPbSSSSSSbPKKT.',
  '.KKKbSEESEESKKKT.',
  '.KKKKSSWWWSKKK.T.',
  'KKKKPSbSSSbPKKKT.',
  'KKSSPPWWWWWPSSKT.',
  'KKSSPPWWWWWPSSKT.',
  'KKPPKnWWWWWKPPKT.',
  'KKPPKPPWWwPKPPKT.',
  '.KKKPPWWWPPKKKKT.',
]
const MAGE_UP = [
  '...KKKKKK........',
  '..KKKKKKKKK......',
  '.KKKPPPPKKKK.....',
  '.KKPKPPPPPKKKKOoO',
  '.KKKKPPPPPPKKKOxO',
  '.KKPppppppppPKOoO',
  '.KKpPKKKKKKPpKKT.',
  '.KKPbPPPPPPbPKKT.',
  '.KKKbPPPPPPbKKKT.',
  '.KKKKPPPPPPKKK.T.',
  'KKKKPPPPPPPPKKKT.',
  'KKSSPPpppppPSSKT.',
  'KKSSPPpppppPSSKT.',
  'KKPPKPPPPPPKPPKT.',
  'KKPPKPPpppPKPPKT.',
  '.KKKPPpppPPKKKKT.',
]
const MAGE_SIDE = [
  '...KKKKKK........',
  '..KKKKKKKKK......',
  '.KKKPPPPKKKK.....',
  '.KKPKPPPPPKKKKOoO',
  '.KKKKPPPPPPKKKOxO',
  '.KKPppppppppPKOoO',
  '.KKpPKKKKKKPpKKT.',
  '.KKPPPPSSSSSbKKT.',
  '.KKPPPPSESSbKKKT.',
  '.KKKPPSSSSSSSbKT.',
  '.KKKKPSSSSSbKKKT.',
  'KKSSPPWWWWWPSSKT.',
  'KKSSPPWWWWWPSSKT.',
  'KKPPKnWWWWWKPPKT.',
  'KKPPKPPWWwPKPPKT.',
  '.KKKPPWWWPPKKKKT.',
]
const MAGE_GRID_W = MAGE_DOWN[0].length
const MAGE_GRID_H = MAGE_DOWN.length
const MAGE_ANCHOR_X = 8

export const MAGE_SVG_URL = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MAGE_GRID_W} ${MAGE_GRID_H}" shape-rendering="crispEdges">` +
  MAGE_DOWN.map((row, y) => {
    let out = ''
    for (let x = 0; x < row.length;) {
      const ch = row[x]
      let w = 1
      while (x + w < row.length && row[x + w] === ch) w++
      if (ch !== '.') out += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${MAGE_PALETTE[ch]}"/>`
      x += w
    }
    return out
  }).join('') +
  '</svg>'
)

const shuffle = <T,>(arr: T[]): T[] => {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.random() * (i + 1) | 0
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export default function GameVampire({ onBack }: { onBack?: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const hudLeftRef = useRef<HTMLDivElement>(null)
  const hudRightRef = useRef<HTMLDivElement>(null)
  const hintRef = useRef<HTMLDivElement>(null)
  const [hintShown, setHintShown] = useState(false)
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack

  useEffect(() => {
    const check = () => {
      const c = containerRef.current
      const s = stageRef.current
      const h = hintRef.current
      if (!c || !s || !h) return
      const gap = c.getBoundingClientRect().bottom - s.getBoundingClientRect().bottom
      setHintShown(gap >= h.offsetHeight + 32)
    }
    check()
    const ro = new ResizeObserver(check)
    if (containerRef.current) ro.observe(containerRef.current)
    if (stageRef.current) ro.observe(stageRef.current)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const apply = (w: number) => {
      if (!w) return
      const t = `scale(${Math.max(HUD_MIN_SCALE, Math.min(1, w / W))})`
      if (hudLeftRef.current) hudLeftRef.current.style.transform = t
      if (hudRightRef.current) hudRightRef.current.style.transform = t
    }
    apply(el.clientWidth)
    const ro = new ResizeObserver(entries => apply(entries[0].contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const mageSpritesRef = useRef<{ down: HTMLCanvasElement; up: HTMLCanvasElement; side: HTMLCanvasElement } | null>(null)
  useEffect(() => {
    const build = (rows: string[]) => {
      const cv = document.createElement('canvas')
      cv.width = MAGE_GRID_W
      cv.height = MAGE_GRID_H
      const c2 = cv.getContext('2d')
      if (!c2) return cv
      rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
          const ch = row[x]
          if (ch === '.') continue
          c2.fillStyle = MAGE_PALETTE[ch]
          c2.fillRect(x, y, 1, 1)
        }
      })
      return cv
    }
    mageSpritesRef.current = {
      down: build(MAGE_DOWN),
      up: build(MAGE_UP),
      side: build(MAGE_SIDE),
    }
  }, [])

  const keysRef = useRef<Set<string>>(new Set())
  const dashReqRef = useRef(false)
  const enemiesRef = useRef<Enemy[]>([])
  const shotsRef = useRef<Shot[]>([])
  const enemyShotsRef = useRef<EnemyShot[]>([])
  const aoeRef = useRef<AoE[]>([])
  const zapsRef = useRef<Zap[]>([])
  const gemsRef = useRef<Gem[]>([])
  const bladesRef = useRef<Blade[]>([])
  const partsRef = useRef<Particle[]>([])
  const trailsRef = useRef<Trail[]>([])
  const mistsRef = useRef<MistFx[]>([])
  const deathsRef = useRef<DeathFx[]>([])
  const textsRef = useRef<FloatText[]>([])
  const animRef = useRef(0)
  const enemyIdRef = useRef(1)
  const deadAnyRef = useRef(false)

  const playerRef = useRef({
    x: W / 2, y: H / 2, hp: 100, maxHp: 100, speed: 150,
    level: 1, xp: 0, xpNext: 14, invuln: 0, facing: 0,
    dir: 'down' as 'down' | 'up' | 'left' | 'right', walkT: 0, walkAmp: 0, dustAcc: 0,
    weaponTimers: {} as Record<string, number>,
    regenAcc: 0, hitFlash: 0, dashT: 0, dashCd: 0, dashVx: 0, dashVy: 0,
  })
  const weaponsRef = useRef<Record<string, number>>({ wand: 1 })
  const passivesRef = useRef<Record<string, number>>({})

  const waveRef = useRef({ n: 1, t: 2.2 })
  const elapsedRef = useRef(0)
  const spawnAccRef = useRef(0)
  const eliteAccRef = useRef(35)
  const giantAccRef = useRef(0)
  const killsRef = useRef(0)
  const shakeRef = useRef(0)
  const flashRedRef = useRef(0)
  const phaseRef = useRef<Phase>('playing')
  const lastWaveRef = useRef(0)
  const bossAccRef = useRef(70)
  const bossCountRef = useRef(0)
  const bossBannerRef = useRef(0)
  const endlessBannerRef = useRef(0)
  const endlessRef = useRef(false)
  const finalBossAccRef = useRef(0)
  const finalBannerRef = useRef(0)

  const [phase, setPhase] = useState<Phase>('playing')
  const [hp, setHp] = useState(100)
  const [level, setLevel] = useState(1)
  const [xp, setXp] = useState(0)
  const [xpNext, setXpNext] = useState(14)
  const [kills, setKills] = useState(0)
  const [time, setTime] = useState(0)
  const [options, setOptions] = useState<Option[]>([])
  const optionsRef = useRef<Option[]>([])
  optionsRef.current = options
  const [selectedIndex, setSelectedIndex] = useState(0)
  const selectedIndexRef = useRef(0)
  const [best, setBest] = useState(() => {
    try { return parseInt(localStorage.getItem(BEST_KEY) ?? '0', 10) || 0 } catch { return 0 }
  })
  const bestRef = useRef(best)
  const hpStateRef = useRef(100)
  const [muted, setMuted] = useState(!soundOn)
  const toggleMuted = useCallback(() => {
    soundOn = !soundOn
    setMuted(!soundOn)
    try { localStorage.setItem(SOUND_KEY, soundOn ? '0' : '1') } catch {}
  }, [])

  const decorationsRef = useRef<Decoration[] | null>(null)
  if (!decorationsRef.current) {
    const decos: Decoration[] = []
    const emojis = ['🪦', '🌲', '🪨', '🌿', '🍄', '🌾']
    for (let i = 0; i < 16; i++) {
      decos.push({
        x: 20 + Math.random() * (W - 40),
        y: 20 + Math.random() * (H - 40),
        emoji: emojis[Math.random() * emojis.length | 0],
        size: 14 + Math.random() * 18,
        alpha: 0.45 + Math.random() * 0.25,
        rot: (Math.random() - 0.5) * 0.28,
      })
    }
    decorationsRef.current = decos
  }

  const themeRef = useRef<{ grassBase: string; grassDark: string; grassBlade: string; darkRgb: number[]; lightRgb: number[]; deepRgb: number[]; dirtRgb: number[]; sunRgb: number[] } | null>(null)
  if (!themeRef.current) {
    const cs = getComputedStyle(document.documentElement)
    const parse = (s: string) => {
      const parts = s.trim().split(/\s+/).map(Number)
      return parts.length === 3 && parts.every(n => !isNaN(n)) ? parts : null
    }
    const bg = parse(cs.getPropertyValue('--ide-bg')) ?? [13, 17, 23]
    const lum = (bg[0] + bg[1] + bg[2]) / 3
    const darkF = lum > 110 ? 0.45 : 1
    const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t))
    const shade = (rgb: number[], f: number) => rgb.map(v => Math.round(Math.min(255, v * f)))
    const grassBase = mix(shade(bg, 0.62 * darkF), [46, 125, 50], 0.5)
    const grassDark = shade(grassBase, 0.84)
    const grassBlade = shade(grassBase, 1.32)
    const grassLight = shade(grassBase, 1.14)
    themeRef.current = {
      grassBase: `rgb(${grassBase.join(',')})`,
      grassDark: `rgb(${grassDark.join(',')})`,
      grassBlade: `rgb(${grassBlade.join(',')})`,
      darkRgb: grassDark,
      lightRgb: grassLight,
      deepRgb: shade(grassBase, 0.66),
      dirtRgb: mix(grassBase, [126, 98, 64], 0.62),
      sunRgb: mix(grassBase, [255, 240, 170], 0.45),
    }
  }

  const grassRef = useRef<{ x: number; y: number; len: number; lean: number; ph: number }[] | null>(null)
  if (!grassRef.current) {
    grassRef.current = Array.from({ length: 64 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      len: 4 + Math.random() * 7,
      lean: (Math.random() - 0.5) * 0.9,
      ph: Math.random() * Math.PI * 2,
    }))
  }

  const groundRef = useRef<HTMLCanvasElement | null>(null)
  if (!groundRef.current) {
    const theme = themeRef.current!
    const gcv = document.createElement('canvas')
    gcv.width = W + 24
    gcv.height = H + 24
    const g2 = gcv.getContext('2d')
    if (g2) {
      g2.translate(12, 12)
      const rnd = Math.random
      g2.fillStyle = theme.grassBase
      g2.fillRect(-12, -12, W + 24, H + 24)
      const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
      const blob = (x: number, y: number, rx: number, ry: number, c: number[], a: number) => {
        g2.save()
        g2.translate(x, y)
        g2.scale(1, ry / rx)
        const gr = g2.createRadialGradient(0, 0, 0, 0, 0, rx)
        gr.addColorStop(0, rgba(c, a))
        gr.addColorStop(0.6, rgba(c, a * 0.8))
        gr.addColorStop(1, rgba(c, 0))
        g2.fillStyle = gr
        g2.fillRect(-rx, -rx, rx * 2, rx * 2)
        g2.restore()
      }
      for (let i = 0; i < 55; i++) {
        const c = rnd() < 0.6 ? theme.darkRgb : theme.lightRgb
        blob(rnd() * W, rnd() * H, 24 + rnd() * 70, 18 + rnd() * 50, c, 0.3 + rnd() * 0.3)
      }
      for (let i = 0; i < 4; i++) {
        blob(rnd() * W, rnd() * H, 55 + rnd() * 55, 32 + rnd() * 42, theme.dirtRgb, 0.5 + rnd() * 0.2)
      }
      for (let i = 0; i < 16; i++) {
        blob(rnd() * W, rnd() * H, 20 + rnd() * 34, 16 + rnd() * 26, theme.sunRgb, 0.16 + rnd() * 0.16)
      }
      for (let i = 0; i < 420; i++) {
        const x = rnd() * W, y = rnd() * H
        const c = rnd() < 0.62 ? theme.darkRgb : theme.lightRgb
        g2.fillStyle = rgba(c, 0.14 + rnd() * 0.24)
        g2.beginPath()
        g2.ellipse(x, y, 1 + rnd() * 3, 0.8 + rnd() * 1.8, rnd() * Math.PI, 0, Math.PI * 2)
        g2.fill()
      }
      for (let i = 0; i < 1300; i++) {
        const x = rnd() * W, y = rnd() * H
        const c = rnd() < 0.5 ? theme.deepRgb : theme.lightRgb
        g2.fillStyle = rgba(c, 0.12 + rnd() * 0.24)
        g2.fillRect(x, y, 1 + (rnd() < 0.25 ? 1 : 0), 1)
      }
      const tuft = (x: number, y: number, h: number, c: number[], a: number) => {
        g2.strokeStyle = rgba(c, a)
        g2.beginPath()
        g2.moveTo(x, y)
        g2.lineTo(x - h * 0.4, y - h)
        g2.moveTo(x + 1.2, y)
        g2.lineTo(x + 1.2 + h * 0.12, y - h * 0.9)
        g2.moveTo(x + 2.2, y)
        g2.lineTo(x + 2.2 + h * 0.45, y - h * 0.78)
        g2.stroke()
      }
      g2.lineCap = 'round'
      g2.lineWidth = 1
      for (let i = 0; i < 180; i++) {
        const c = rnd() < 0.45 ? theme.deepRgb : theme.lightRgb
        tuft(rnd() * W, rnd() * H, 3 + rnd() * 5, c, 0.35 + rnd() * 0.3)
      }
      for (let i = 0; i < 14; i++) {
        const cx = rnd() * W, cy = rnd() * H
        const n = 5 + (rnd() * 6 | 0)
        for (let j = 0; j < n; j++) {
          tuft(cx + (rnd() - 0.5) * 26, cy + (rnd() - 0.5) * 16, 5 + rnd() * 6, rnd() < 0.5 ? theme.deepRgb : theme.lightRgb, 0.4 + rnd() * 0.3)
        }
      }
      for (let i = 0; i < 26; i++) {
        const x = 8 + rnd() * (W - 16), y = 8 + rnd() * (H - 16)
        const r = 1.6 + rnd() * 2.6
        g2.fillStyle = 'rgba(0,0,0,0.22)'
        g2.beginPath()
        g2.ellipse(x + 0.8, y + 1.2, r, r * 0.65, 0, 0, Math.PI * 2)
        g2.fill()
        g2.fillStyle = rgba([150, 154, 158], 0.55 + rnd() * 0.2)
        g2.beginPath()
        g2.ellipse(x, y, r, r * 0.7, rnd() * Math.PI, 0, Math.PI * 2)
        g2.fill()
        g2.fillStyle = 'rgba(255,255,255,0.3)'
        g2.beginPath()
        g2.ellipse(x - r * 0.3, y - r * 0.25, r * 0.45, r * 0.28, rnd() * Math.PI, 0, Math.PI * 2)
        g2.fill()
      }
      for (let i = 0; i < 34; i++) {
        const x = 10 + rnd() * (W - 20), y = 10 + rnd() * (H - 20)
        const cols = ['#f8f0d8', '#ffe066', '#f7a8c4', '#c9b6f2', '#a8d8f0']
        g2.strokeStyle = rgba(theme.deepRgb, 0.6)
        g2.lineWidth = 1
        g2.beginPath()
        g2.moveTo(x, y)
        g2.lineTo(x, y + 3)
        g2.stroke()
        g2.globalAlpha = 0.75
        g2.fillStyle = cols[rnd() * cols.length | 0]
        g2.beginPath()
        g2.arc(x, y, 1.4, 0, Math.PI * 2)
        g2.fill()
        g2.fillStyle = 'rgba(255,214,64,0.9)'
        g2.beginPath()
        g2.arc(x, y, 0.6, 0, Math.PI * 2)
        g2.fill()
        g2.globalAlpha = 1
      }
      for (let i = 0; i < 10; i++) {
        const cx = rnd() * W, cy = rnd() * H
        const r = 7 + rnd() * 8
        g2.fillStyle = 'rgba(0,0,0,0.2)'
        g2.beginPath()
        g2.ellipse(cx + 1.5, cy + r * 0.55, r * 1.1, r * 0.42, 0, 0, Math.PI * 2)
        g2.fill()
        const lobes = 4 + (rnd() * 3 | 0)
        for (let j = 0; j < lobes; j++) {
          const a = j / lobes * Math.PI * 2
          const lx = cx + Math.cos(a) * r * 0.48
          const ly = cy + Math.sin(a) * r * 0.32
          g2.fillStyle = rgba(theme.deepRgb, 0.88)
          g2.beginPath()
          g2.arc(lx, ly, r * 0.55, 0, Math.PI * 2)
          g2.fill()
        }
        g2.fillStyle = rgba(theme.lightRgb, 0.55)
        g2.beginPath()
        g2.arc(cx - r * 0.25, cy - r * 0.3, r * 0.42, 0, Math.PI * 2)
        g2.fill()
      }
      for (const d of decorationsRef.current!) {
        g2.save()
        g2.globalAlpha = d.alpha
        g2.translate(d.x, d.y)
        g2.rotate(d.rot)
        g2.font = `${d.size}px ${EMOJI_FONT}`
        g2.textAlign = 'center'
        g2.textBaseline = 'middle'
        g2.shadowColor = 'rgba(0,0,0,0.35)'
        g2.shadowBlur = 4
        g2.shadowOffsetY = 2
        g2.fillText(d.emoji, 0, 0)
        g2.restore()
      }
      const lg = g2.createLinearGradient(0, 0, W, H)
      lg.addColorStop(0, 'rgba(255,255,230,0.07)')
      lg.addColorStop(0.5, 'rgba(255,255,230,0)')
      lg.addColorStop(1, 'rgba(0,0,0,0.14)')
      g2.fillStyle = lg
      g2.fillRect(-12, -12, W + 24, H + 24)
      const vg = g2.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.72)
      vg.addColorStop(0, 'rgba(0,0,0,0)')
      vg.addColorStop(1, 'rgba(0,0,0,0.22)')
      g2.fillStyle = vg
      g2.fillRect(-12, -12, W + 24, H + 24)
      groundRef.current = gcv
    }
  }

  const setPhaseBoth = useCallback((p: Phase) => {
    phaseRef.current = p
    setPhase(p)
  }, [])

  const setHpBoth = useCallback((v: number) => {
    playerRef.current.hp = v
    hpStateRef.current = v
    setHp(v)
  }, [])

  const saveBest = useCallback((secs: number) => {
    if (secs > bestRef.current) {
      bestRef.current = secs
      setBest(secs)
      try { localStorage.setItem(BEST_KEY, String(secs)) } catch {}
    }
  }, [])

  const spawnEnemy = useCallback((type: string, at?: { x: number; y: number }) => {
    const def = ENEMY_TYPES[type]
    const wave = waveRef.current.n
    const mul = 1 + Math.max(0, wave - 1) * 0.18
    const pad = 50
    let x = 0, y = 0
    if (at) {
      x = at.x
      y = at.y
    } else {
      const side = Math.random() * 4 | 0
      if (side === 0) { x = Math.random() * W; y = -pad }
      else if (side === 1) { x = Math.random() * W; y = H + pad }
      else if (side === 2) { x = -pad; y = Math.random() * H }
      else { x = W + pad; y = Math.random() * H }
    }
    const hpMul = type === 'elite' || type === 'boss' || type === 'dino' || type === 'vampire' ? 1 + Math.max(0, wave - 1) * 0.22 : mul
    let hp = def.hp * hpMul
    let speed = def.speed * (1 + wave * 0.02)
    let r = def.r
    let dmg = def.dmg
    let xp = def.xp
    let glv = 0
    if (type === 'boss' || type === 'dino' || type === 'vampire') {
      glv = bossCountRef.current++
      const g = Math.min(7, glv)
      hp *= 1 + 0.25 * g
      speed += 4 * g
      r = Math.min(44, def.r + 2.5 * g)
      dmg = def.dmg + 2 * g
    }
    enemiesRef.current.push({
      id: enemyIdRef.current++,
      type, x, y,
      hp,
      maxHp: hp,
      speed,
      r, dmg, xp, emoji: def.emoji, color: def.color,
      hitFlash: 0, kbx: 0, kby: 0, phase: Math.random() * Math.PI * 2, atkCd: type === 'dino' ? 1.3 : type === 'vampire' ? 2.4 : 1.5 + Math.random() * 1.5, charge: type === 'vampire' ? 2.5 : 0, glv, wind: 0, burrow: 0,
    })
  }, [])

  const dropGems = useCallback((x: number, y: number, total: number) => {
    const gems = gemsRef.current
    const n = total <= 2 ? 1 : Math.min(6, Math.ceil(total / 2))
    for (let i = 0; i < n; i++) {
      const gv = total / n
      gems.push({ x: x + (Math.random() - 0.5) * 20, y: y + (Math.random() - 0.5) * 20, v: gv, t: Math.random() * Math.PI * 2 })
    }
  }, [])

  const addParts = useCallback((x: number, y: number, color: string, n: number, speed: number) => {
    const parts = partsRef.current
    const room = 320 - parts.length
    if (room <= 0) return
    const count = Math.min(n, room)
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const s = speed * (0.3 + Math.random() * 0.9)
      parts.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: 25 + Math.random() * 20 | 0, maxLife: 45, color, size: 1.5 + Math.random() * 2.5,
      })
    }
  }, [])

  const addText = useCallback((x: number, y: number, text: string, color: string) => {
    if (textsRef.current.length >= 32) return
    textsRef.current.push({ x, y, text, color, t: 0.8 })
  }, [])

  const gemSpriteRef = useRef<HTMLCanvasElement | null>(null)
  if (!gemSpriteRef.current) {
    const cv = document.createElement('canvas')
    cv.width = 44
    cv.height = 44
    const g2 = cv.getContext('2d')
    if (g2) {
      const glow = g2.createRadialGradient(22, 22, 1, 22, 22, 12)
      glow.addColorStop(0, 'rgba(255,215,64,0.12)')
      glow.addColorStop(1, 'rgba(255,215,64,0)')
      g2.fillStyle = glow
      g2.fillRect(0, 0, 44, 44)
      g2.translate(22, 22)
      g2.rotate(Math.PI / 4)
      g2.fillStyle = 'rgba(0,0,0,0.35)'
      g2.fillRect(-5, -5, 10, 10)
      g2.fillStyle = '#e8bf3c'
      g2.fillRect(-4.5, -4.5, 9, 9)
      g2.fillStyle = 'rgba(255,255,255,0.6)'
      g2.fillRect(-2.5, -2.5, 3.5, 3.5)
    }
    gemSpriteRef.current = cv
  }

  const emojiSpritesRef = useRef(new Map<string, HTMLCanvasElement>())
  const emojiSprite = useCallback((emoji: string, size: number) => {
    const s = Math.max(6, Math.round(size))
    const key = `${emoji}@${s}`
    const cache = emojiSpritesRef.current
    let cv = cache.get(key)
    if (!cv) {
      const pad = Math.ceil(s * 0.5) + 2
      cv = document.createElement('canvas')
      cv.width = s + pad * 2
      cv.height = s + pad * 2
      const c2 = cv.getContext('2d')
      if (c2) {
        c2.font = `${s}px ${EMOJI_FONT}`
        c2.textAlign = 'center'
        c2.textBaseline = 'middle'
        c2.fillText(emoji, cv.width / 2, cv.height / 2)
      }
      cache.set(key, cv)
    }
    return cv
  }, [])

  const hurtPlayer = useCallback((dmg: number, fromX: number, fromY: number) => {
    const p = playerRef.current
    if (p.invuln > 0 || p.dashT > 0 || phaseRef.current !== 'playing') return
    p.invuln = 1.2
    p.hitFlash = 0.25
    flashRedRef.current = 0.4
    shakeRef.current = 8
    const newHp = p.hp - dmg
    setHpBoth(newHp)
    const dx = p.x - fromX, dy = p.y - fromY
    const dl = Math.hypot(dx, dy) || 1
    p.x += dx / dl * 10
    p.y += dy / dl * 10
    addParts(p.x, p.y, '#ff5252', 10, 3)
    addText(p.x, p.y - 22, `-${dmg}`, '#ff5252')
    sfxHurt()
    if (newHp <= 0) {
      saveBest(elapsedRef.current)
      sfxOver()
      setPhaseBoth('over')
    }
  }, [addParts, addText, saveBest, setHpBoth, setPhaseBoth])

  const killEnemy = useCallback((e: Enemy) => {
    if (e.dead) return
    e.dead = true
    deadAnyRef.current = true
    killsRef.current++
    setKills(killsRef.current)
    dropGems(e.x, e.y, e.xp)
    if (e.type === 'slime') {
      const blastR = 70
      addParts(e.x, e.y, '#aed581', 22, 6)
      addParts(e.x, e.y, '#ffd54f', 12, 4.5)
      if (deathsRef.current.length < 40) {
        deathsRef.current.push({ x: e.x, y: e.y, emoji: '💥', size: 26, color: '#ffd54f', t: 0.35, maxT: 0.35, big: false })
      }
      shakeRef.current = Math.max(shakeRef.current, 3)
      const p = playerRef.current
      if (Math.hypot(p.x - e.x, p.y - e.y) < blastR + PLAYER_R) hurtPlayer(e.dmg, e.x, e.y)
    }
    const boss = e.type === 'elite' || e.type === 'giant' || e.type === 'boss' || e.type === 'dino' || e.type === 'vampire'
    addParts(e.x, e.y, e.color, boss ? (e.type === 'boss' ? 44 : 26) : 12, boss ? (e.type === 'boss' ? 7 : 5) : 3.5)
    addParts(e.x, e.y, '#ffffff', boss ? (e.type === 'boss' ? 22 : 14) : 6, boss ? (e.type === 'boss' ? 8 : 6.5) : 4.5)
    if (e.type !== 'slime' && deathsRef.current.length < 40) {
      deathsRef.current.push({ x: e.x, y: e.y, emoji: e.emoji, size: e.r * 2.3, color: e.color, t: boss ? (e.type === 'boss' ? 0.8 : 0.6) : 0.42, maxT: boss ? (e.type === 'boss' ? 0.8 : 0.6) : 0.42, big: boss })
    }
    if (boss) shakeRef.current = Math.max(shakeRef.current, e.type === 'boss' || e.type === 'vampire' ? 6 : 3)
    sfxKill(boss)
  }, [addParts, dropGems, hurtPlayer])

  const dmgEnemy = useCallback((e: Enemy, dmg: number, kbx: number, kby: number) => {
    if (e.dead || e.burrow > 0) return
    e.hp -= dmg
    e.hitFlash = 0.12
    e.kbx += kbx
    e.kby += kby
    if (textsRef.current.length < 24) addText(e.x + (Math.random() - 0.5) * 14, e.y - e.r - 4, `${Math.round(dmg)}`, '#ffe082')
    if (e.hp <= 0) killEnemy(e)
  }, [addText, killEnemy])

  const fireWand = useCallback(() => {
    const p = playerRef.current
    const evo = !!weaponsRef.current.wandx
    const lv = evo ? 5 : (weaponsRef.current.wand || 0)
    const dmg = (evo ? 26 : 10 + 4 * lv) * (1 + 0.15 * (passivesRef.current.rage || 0))
    let target: Enemy | null = null
    let bestD = 300
    for (const e of enemiesRef.current) {
      if (e.dead || e.burrow > 0) continue
      const d = Math.hypot(e.x - p.x, e.y - p.y)
      if (d < bestD) { bestD = d; target = e }
    }
    if (target) {
      const a = Math.atan2(target.y - p.y, target.x - p.x)
      shotsRef.current.push({ x: p.x, y: p.y, vx: Math.cos(a) * (evo ? 490 : 430), vy: Math.sin(a) * (evo ? 490 : 430), dmg, kind: 'wand', life: 1.6, pierce: evo ? 3 : lv >= 3 ? 1 : 0, evo })
      p.facing = a
      for (let j = 0; j < 4; j++) {
        const fa = Math.random() * Math.PI * 2
        trailsRef.current.push({ x: p.x, y: p.y, vx: Math.cos(fa) * 55, vy: Math.sin(fa) * 55, life: 0.16, maxLife: 0.16, color: evo ? '#ffd54f' : '#fff59d', size: evo ? 3 : 2.4 })
      }
    }
  }, [])

  const fireDagger = useCallback(() => {
    const p = playerRef.current
    const evo = !!weaponsRef.current.daggerx
    const lv = evo ? 5 : (weaponsRef.current.dagger || 0)
    const dmg = (evo ? 24 : 9 + 3.5 * lv) * (1 + 0.15 * (passivesRef.current.rage || 0))
    const n = evo ? 12 : 2 + lv
    for (let i = 0; i < n; i++) {
      const a = p.facing + (Math.random() - 0.5) * (evo ? 2 : 1)
      shotsRef.current.push({ x: p.x, y: p.y, vx: Math.cos(a) * 380, vy: Math.sin(a) * 380, dmg, kind: 'dagger', life: 1.2, pierce: evo ? 1 : 0, evo })
      for (let j = 0; j < 2; j++) {
        const fa = Math.random() * Math.PI * 2
        trailsRef.current.push({ x: p.x, y: p.y, vx: Math.cos(fa) * 70, vy: Math.sin(fa) * 70, life: 0.13, maxLife: 0.13, color: evo ? '#ffe082' : '#cfd8dc', size: 2.1 })
      }
    }
  }, [])

  const skelThrow = useCallback((e: Enemy) => {
    const p = playerRef.current
    const dx = p.x - e.x, dy = p.y - e.y
    const d = Math.hypot(dx, dy) || 1
    enemyShotsRef.current.push({
      x: e.x, y: e.y - e.r * 0.5,
      vx: dx / d * 175,
      vy: dy / d * 175 - 135,
      ttl: 3, r: 6, dmg: e.dmg, rot: Math.random() * Math.PI * 2,
    })
  }, [])

  const dropHoly = useCallback(() => {
    const p = playerRef.current
    const evo = !!weaponsRef.current.holyx
    const lv = evo ? 5 : (weaponsRef.current.holy || 0)
    aoeRef.current.push({ x: p.x, y: p.y, r: (62 + 10 * lv) * (evo ? 1.6 : 1), dmg: (evo ? 20 : 6 + 2 * lv) * (1 + 0.15 * (passivesRef.current.rage || 0)), ttl: evo ? 3.4 : 3, tickAcc: 0, pulse: 0, follow: evo })
  }, [])

  const zapOrb = useCallback(() => {
    const p = playerRef.current
    const evo = !!weaponsRef.current.orbx
    const lv = evo ? 5 : (weaponsRef.current.orb || 0)
    const dmg = (evo ? 40 : 12 + 4.5 * lv) * (1 + 0.15 * (passivesRef.current.rage || 0))
    const radius = evo ? 400 : 150 + 22 * lv
    const hits: Enemy[] = []
    for (const e of enemiesRef.current) {
      if (e.dead) continue
      if (Math.hypot(e.x - p.x, e.y - p.y) < radius + e.r) hits.push(e)
    }
    if (hits.length === 0) return
    sfxZap()
    const zaps: Zap[] = []
    for (const e of hits) {
      if (zaps.length < 24) {
        const start = evo ? { x: e.x, y: e.y - 90 } : { x: p.x, y: p.y }
        const pts: { x: number; y: number }[] = []
        if (evo) {
          for (let i = 1; i < 4; i++) {
            pts.push({ x: e.x + (Math.random() - 0.5) * 24, y: e.y - 90 * (1 - i / 4) + (Math.random() - 0.5) * 12 })
          }
        } else {
          const segs = 3
          for (let i = 1; i < segs; i++) {
            pts.push({
              x: p.x + (e.x - p.x) * (i / segs) + (Math.random() - 0.5) * 26,
              y: p.y + (e.y - p.y) * (i / segs) + (Math.random() - 0.5) * 26,
            })
          }
        }
        zaps.push({ start, pts, ttl: 0.14, maxTtl: 0.14 })
      }
      dmgEnemy(e, dmg, 0, 0)
    }
    zapsRef.current.push(...zaps)
  }, [dmgEnemy])

  const bladeHits = useCallback(() => {
    const p = playerRef.current
    const evo = !!weaponsRef.current.bladex
    const lv = evo ? 5 : (weaponsRef.current.blade || 0)
    const dmg = (evo ? 28 : 9 + 2 * lv) * (1 + 0.15 * (passivesRef.current.rage || 0))
    const hitR = evo ? 24 : 12
    const blades = bladesRef.current
    for (const b of blades) {
      b.hitCd -= 1 / 60
      const bx = p.x + Math.cos(b.angle) * b.dist
      const by = p.y + Math.sin(b.angle) * b.dist
      for (const e of enemiesRef.current) {
        if (e.dead) continue
        if (Math.hypot(e.x - bx, e.y - by) < e.r + hitR) {
          if (b.hitCd <= 0) {
            b.hitCd = evo ? 0.38 : 0.5
            const a = Math.atan2(e.y - p.y, e.x - p.x)
            dmgEnemy(e, dmg, Math.cos(a) * (evo ? 100 : 60), Math.sin(a) * (evo ? 100 : 60))
          }
          break
        }
      }
    }
  }, [dmgEnemy])

  const buildOptions = useCallback((): Option[] => {
    const evolves: Option[] = []
    const normal: Option[] = []
    for (const w of WEAPONS) {
      if (EVOLUTIONS.some(e => e.base === w.id && weaponsRef.current[e.id])) continue
      const lv = weaponsRef.current[w.id] || 0
      if (lv < MAX_LV) {
        normal.push({ kind: 'weapon', id: w.id, name: w.name, desc: w.desc, icon: w.icon, cur: lv, next: lv + 1 })
      } else {
        const evo = EVOLUTIONS.find(e => e.base === w.id)
        if (evo && passivesRef.current[evo.passive]) {
          evolves.push({ kind: 'evolve', id: evo.id, name: evo.name, desc: evo.desc, icon: evo.icon, cur: MAX_LV, next: MAX_LV })
        }
      }
    }
    for (const pd of PASSIVES) {
      const lv = passivesRef.current[pd.id] || 0
      if (lv < pd.maxLv) normal.push({ kind: 'passive', id: pd.id, name: pd.name, desc: pd.desc, icon: pd.icon, cur: lv, next: lv + 1 })
    }
    const result: Option[] = []
    if (evolves.length > 0) result.push(shuffle(evolves)[0])
    result.push(...shuffle(normal).slice(0, 3 - result.length))
    return result
  }, [])

  const gainXp = useCallback((v: number) => {
    const p = playerRef.current
    p.xp += v
    let leveled = false
    while (p.xp >= p.xpNext) {
      p.xp -= p.xpNext
      p.level++
      p.xpNext = 8 + p.level * 6
      leveled = true
    }
    setXp(p.xp)
    setLevel(p.level)
    setXpNext(p.xpNext)
    if (leveled) {
      sfxLevelUp()
      const opts = buildOptions()
      if (opts.length > 0) {
        setOptions(opts)
        selectedIndexRef.current = 0
        setSelectedIndex(0)
        setPhaseBoth('levelup')
      } else {
        addText(p.x, p.y - 28, '已达上限', '#ffd740')
      }
    }
  }, [addText, buildOptions, setPhaseBoth])

  const update = useCallback((dt: number) => {
    if (phaseRef.current !== 'playing') return
    if (deadAnyRef.current) {
      deadAnyRef.current = false
      enemiesRef.current = enemiesRef.current.filter(e => !e.dead)
    }
    const p = playerRef.current
    elapsedRef.current += dt
    setTime(Math.floor(elapsedRef.current))

    const waveN = Math.floor(elapsedRef.current / WAVE_SEC) + 1
    if (waveN !== lastWaveRef.current) {
      lastWaveRef.current = waveN
      waveRef.current = { n: waveN, t: 2.2 }
    }
    if (waveRef.current.t > 0) waveRef.current.t -= dt

    const k = keysRef.current
    let mx = 0, my = 0
    if (k.has('w') || k.has('arrowup')) my -= 1
    if (k.has('s') || k.has('arrowdown')) my += 1
    if (k.has('a') || k.has('arrowleft')) mx -= 1
    if (k.has('d') || k.has('arrowright')) mx += 1
    const moveL = Math.hypot(mx, my)
    if (dashReqRef.current) {
      dashReqRef.current = false
      if (p.dashCd <= 0) {
        const a = moveL > 0 ? Math.atan2(my, mx) : p.facing
        p.dashT = DASH_T
        p.dashCd = DASH_CD
        p.dashVx = Math.cos(a) * DASH_SPEED
        p.dashVy = Math.sin(a) * DASH_SPEED
        if (moveL > 0) p.dir = mx !== 0 ? (mx > 0 ? 'right' : 'left') : (my > 0 ? 'down' : 'up')
        sfxDash()
        addParts(p.x, p.y, '#80deea', 8, 2.4)
      }
    }
    if (p.dashCd > 0) p.dashCd -= dt
    if (p.dashT > 0) {
      p.dashT -= dt
      p.x += p.dashVx * dt
      p.y += p.dashVy * dt
      if (trailsRef.current.length < 320) {
        trailsRef.current.push({ x: p.x, y: p.y, vx: 0, vy: 0, life: 0.22, maxLife: 0.22, color: '#80deea', size: 4.2 })
      }
    } else if (moveL > 0) {
      const speed = p.speed * (1 + 0.15 * (passivesRef.current.boots || 0))
      p.x += mx / moveL * speed * dt
      p.y += my / moveL * speed * dt
      p.facing = Math.atan2(my, mx)
      p.dir = mx !== 0 ? (mx > 0 ? 'right' : 'left') : (my > 0 ? 'down' : 'up')
    }
    p.walkT += moveL > 0 ? dt : 0
    p.walkAmp += ((moveL > 0 ? 1 : 0) - p.walkAmp) * Math.min(1, dt * 9)
    if (moveL > 0) {
      p.dustAcc += dt
      if (p.dustAcc >= 0.22) {
        p.dustAcc = 0
        const ddx = p.dir === 'left' ? 7 : p.dir === 'right' ? -7 : 0
        addParts(p.x + ddx, p.y + PLAYER_R * 0.5, '#e0e0e0', 2, 1.1)
      }
    } else {
      p.dustAcc = 0
    }
    p.x = Math.max(PLAYER_R, Math.min(W - PLAYER_R, p.x))
    p.y = Math.max(PLAYER_R, Math.min(H - PLAYER_R, p.y))

    if (p.invuln > 0) p.invuln -= dt
    if (p.hitFlash > 0) p.hitFlash -= dt
    if (flashRedRef.current > 0) flashRedRef.current -= dt
    if (shakeRef.current > 0) shakeRef.current *= Math.pow(0.02, dt)

    const regen = passivesRef.current.regen || 0
    if (regen > 0 && p.hp < p.maxHp) {
      p.regenAcc += dt * regen
      if (p.regenAcc >= 1) {
        const n = Math.floor(p.regenAcc)
        p.regenAcc -= n
        setHpBoth(Math.min(p.maxHp, p.hp + n))
      }
    }

    const finalPhase = !endlessRef.current && elapsedRef.current >= DURATION - 30 && elapsedRef.current < DURATION
    const noSpawn = !endlessRef.current && elapsedRef.current >= DURATION - 5
    if (finalPhase && finalBannerRef.current <= 0) finalBannerRef.current = 2.2
    if (finalBannerRef.current > 0) finalBannerRef.current -= dt
    if (finalPhase && !noSpawn) {
      finalBossAccRef.current += dt
      if (finalBossAccRef.current >= 8) {
        finalBossAccRef.current = 0
        spawnEnemy(BOSS_CYCLE[bossCountRef.current % BOSS_CYCLE.length])
        sfxBoss()
        bossBannerRef.current = 2
        shakeRef.current = Math.max(shakeRef.current, 5)
      }
    }
    spawnAccRef.current += dt
    const baseInterval = Math.max(0.28, 1.15 - waveRef.current.n * 0.075)
    const interval = finalPhase ? baseInterval * 0.5 : baseInterval
    if (spawnAccRef.current >= interval && !noSpawn) {
      spawnAccRef.current = 0
      const r = Math.random()
      let type = 'bat'
      const wv = waveRef.current.n
      if (wv <= 2) type = 'bat'
      else if (wv <= 4) type = r < 0.55 ? 'bat' : 'zombie'
      else if (wv <= 6) type = r < 0.3 ? 'bat' : r < 0.6 ? 'zombie' : r < 0.85 ? 'boar' : 'ghost'
      else if (wv <= 9) type = r < 0.25 ? 'bat' : r < 0.5 ? 'zombie' : r < 0.65 ? 'skel' : r < 0.8 ? 'boar' : r < 0.92 ? 'cultist' : r < 0.98 ? 'slime' : 'ghost'
      else type = r < 0.18 ? 'bat' : r < 0.35 ? 'zombie' : r < 0.5 ? 'skel' : r < 0.62 ? 'boar' : r < 0.72 ? 'cultist' : r < 0.82 ? 'ghost' : r < 0.9 ? 'slime' : r < 0.97 ? 'golem' : 'elite'
      spawnEnemy(type)
      if (wv >= 5 && Math.random() < 0.3) {
        const extra = Math.random()
        spawnEnemy(extra < 0.4 ? 'zombie' : extra < 0.7 ? 'boar' : extra < 0.9 ? 'cultist' : 'skel')
      }
    }
    eliteAccRef.current += dt
    if (eliteAccRef.current >= 40 && !noSpawn) {
      eliteAccRef.current = 0
      spawnEnemy('elite')
    }
    // 巨兽：wave 6 起每 60 秒一只，作为后期硬怪
    if (waveRef.current.n >= 6 && !noSpawn) {
      giantAccRef.current += dt
      if (giantAccRef.current >= 60) {
        giantAccRef.current = 0
        spawnEnemy('giant')
      }
    }
    bossAccRef.current += dt
    if (bossAccRef.current >= 90 && !noSpawn) {
      bossAccRef.current = 0
      spawnEnemy(BOSS_CYCLE[bossCountRef.current % BOSS_CYCLE.length])
      sfxBoss()
      bossBannerRef.current = 2.2
      shakeRef.current = Math.max(shakeRef.current, 6)
    }
    if (bossBannerRef.current > 0) bossBannerRef.current -= dt
    if (endlessBannerRef.current > 0) endlessBannerRef.current -= dt

    const timers = p.weaponTimers
    const wandEvo = !!weaponsRef.current.wandx
    if (weaponsRef.current.wand || wandEvo) {
      timers.wand = (timers.wand || 0) - dt
      if (timers.wand <= 0) {
        timers.wand = wandEvo ? 0.32 : Math.max(0.35, 0.9 - 0.12 * (weaponsRef.current.wand || 0))
        fireWand()
      }
    }
    const daggerEvo = !!weaponsRef.current.daggerx
    if (weaponsRef.current.dagger || daggerEvo) {
      timers.dagger = (timers.dagger || 0) - dt
      if (timers.dagger <= 0) {
        timers.dagger = daggerEvo ? 0.45 : Math.max(0.5, 1.4 - 0.15 * (weaponsRef.current.dagger || 0))
        fireDagger()
      }
    }
    const holyEvo = !!weaponsRef.current.holyx
    if (weaponsRef.current.holy || holyEvo) {
      timers.holy = (timers.holy || 0) - dt
      if (timers.holy <= 0) {
        timers.holy = holyEvo ? 0.8 : Math.max(0.7, 1.8 - 0.13 * (weaponsRef.current.holy || 0))
        dropHoly()
      }
    }
    const orbEvo = !!weaponsRef.current.orbx
    if (weaponsRef.current.orb || orbEvo) {
      timers.orb = (timers.orb || 0) - dt
      if (timers.orb <= 0) {
        timers.orb = orbEvo ? 0.95 : Math.max(0.7, 2.1 - 0.16 * (weaponsRef.current.orb || 0))
        zapOrb()
      }
    }
    const bladeEvo = !!weaponsRef.current.bladex
    if (weaponsRef.current.blade || bladeEvo) {
      if (bladesRef.current.length === 0) {
        const count = bladeEvo ? 8 : Math.min(6, 2 + (weaponsRef.current.blade || 0))
        const dist = bladeEvo ? 92 : 52 + 6 * (weaponsRef.current.blade || 0)
        for (let i = 0; i < count; i++) {
          bladesRef.current.push({ angle: i / count * Math.PI * 2, dist, hitCd: 0 })
        }
      }
      for (const b of bladesRef.current) b.angle += (bladeEvo ? 3.9 : 3.4) * dt
      bladeHits()
    }

    const enemies = enemiesRef.current
    for (const e of enemies) {
      if (e.dead) continue
      const dx = p.x - e.x, dy = p.y - e.y
      const d = Math.hypot(dx, dy) || 1
      const sway = Math.sin(elapsedRef.current * 3 + e.phase) * 0.4
      let sp = e.speed
      let approach = 1
      if (e.type === 'boss' && e.charge > 0) sp = 235 + 5 * Math.min(7, e.glv)
      else if (e.type === 'vampire') sp = e.wind > 0 ? 0 : e.speed * (e.rage ? 1.35 : 1)
      else if (e.type === 'boar' && (e.wind > 0 || e.charge > 0)) sp = 0
      else if (e.type === 'golem' && e.wind > 0) sp = 0
      else if (e.type === 'cultist') {
        if (e.wind > 0) sp = 0
        else if (d > 240) approach = 1
        else if (d < 140) approach = -1
        else approach = 0
      }
      e.x += (dx / d * approach + sway * -dy / d) * sp * dt
      e.y += (dy / d * approach + sway * dx / d) * sp * dt
      if (e.type === 'boss' && e.charge > 0) {
        e.charge -= dt
        if (trailsRef.current.length < 320) {
          trailsRef.current.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.28, maxLife: 0.28, color: '#ff5252', size: 4.5 })
        }
      }
      e.kbx *= Math.pow(0.001, dt)
      e.kby *= Math.pow(0.001, dt)
      e.x += e.kbx * dt
      e.y += e.kby * dt
      if (e.hitFlash > 0) e.hitFlash -= dt
      if (e.type === 'skel') {
        e.atkCd -= dt
        if (e.atkCd <= 0 && d < 280) {
          e.atkCd = 2.4 + Math.random() * 0.8
          skelThrow(e)
        }
      }
      if (e.type === 'boss') {
        e.atkCd -= dt
        if (e.charge <= 0 && e.atkCd <= 0 && d < 250) {
          e.charge = 0.6
          e.atkCd = Math.max(2, 3 + Math.random() * 1.2 - 0.25 * Math.min(7, e.glv))
        }
      }
      if (e.type === 'dino') {
        if (e.burrow > 0) {
          e.burrow -= dt
          if (e.burrow > 0.7) {
            const bx = p.x - e.x, by = p.y - e.y
            const bd = Math.hypot(bx, by) || 1
            e.x += bx / bd * 280 * dt
            e.y += by / bd * 280 * dt
            if (trailsRef.current.length < 320) {
              trailsRef.current.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.22, maxLife: 0.22, color: '#8d6e63', size: 3.5 })
            }
          }
          if (e.burrow <= 0) {
            e.atkCd = 4 + Math.random() * 1.5
            addParts(e.x, e.y, '#8d6e63', 18, 6)
            addParts(e.x, e.y, '#ffffff', 6, 5)
            shakeRef.current = Math.max(shakeRef.current, 5)
            if (Math.hypot(p.x - e.x, p.y - e.y) < e.r + 36) hurtPlayer(e.dmg, e.x, e.y)
          }
        } else if (e.wind > 0) {
          e.wind -= dt
          if (e.wind <= 0) {
            e.burrow = 2.4
          }
        } else {
          e.atkCd -= dt
          if (e.atkCd <= 0) {
            e.wind = 0.7
          }
        }
      }
      if (e.type === 'boar') {
        if (e.wind > 0) {
          e.wind -= dt
          if (e.wind <= 0) {
            const a = Math.atan2(p.y - e.y, p.x - e.x)
            e.dvx = Math.cos(a) * 340
            e.dvy = Math.sin(a) * 340
            e.charge = 0.5
            addParts(e.x, e.y, '#a1887f', 8, 3)
          }
        } else if (e.charge > 0) {
          e.charge -= dt
          e.x += (e.dvx || 0) * dt
          e.y += (e.dvy || 0) * dt
          if (trailsRef.current.length < 320) {
            trailsRef.current.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.2, maxLife: 0.2, color: '#d7ccc8', size: 3 })
          }
        } else {
          e.atkCd -= dt
          if (e.atkCd <= 0 && d < 260) {
            e.wind = 0.55
            e.atkCd = 3.6 + Math.random() * 1.2
          }
        }
      }
      if (e.type === 'golem') {
        if (e.wind > 0) {
          e.wind -= dt
          if (e.wind <= 0) {
            addParts(e.x, e.y, '#b0bec5', 20, 6)
            addParts(e.x, e.y, '#8d6e63', 14, 4)
            addParts(e.x, e.y, '#ffffff', 6, 5)
            deathsRef.current.push({ x: e.x, y: e.y, emoji: '', size: GOLEM_BLAST_R / 2, color: '#ffb74d', t: 0.4, maxT: 0.4, big: false })
            shakeRef.current = Math.max(shakeRef.current, 6)
            if (Math.hypot(p.x - e.x, p.y - e.y) < GOLEM_BLAST_R + PLAYER_R) hurtPlayer(e.dmg, e.x, e.y)
          }
        } else {
          e.atkCd -= dt
          if (e.atkCd <= 0 && d < 180) {
            e.wind = 0.9
            e.atkCd = 3.6 + Math.random() * 1.4
            addText(e.x, e.y - e.r - 14, '震地!', '#ffb74d')
          }
        }
      }
      if (e.type === 'cultist') {
        if (e.wind > 0) {
          e.wind -= dt
          if (e.wind <= 0) {
            const a = Math.atan2(p.y - e.y, p.x - e.x)
            enemyShotsRef.current.push({ x: e.x, y: e.y, vx: Math.cos(a) * 130, vy: Math.sin(a) * 130, ttl: 4, r: 7, dmg: e.dmg, rot: 0, noGrav: true, emoji: '🔮' })
            addParts(e.x, e.y, '#b39ddb', 6, 3)
            e.atkCd = 2.6 + Math.random() * 0.8
          }
        } else {
          e.atkCd -= dt
          if (e.atkCd <= 0 && d < 300) e.wind = 0.55
        }
      }
      if (e.type === 'vampire') {
        if (!e.rage && e.hp <= e.maxHp * 0.5) {
          e.rage = true
          addText(e.x, e.y - e.r - 18, '狂暴!', '#ff5252')
          addParts(e.x, e.y, '#ff5252', 18, 5)
          shakeRef.current = Math.max(shakeRef.current, 4)
        }
        e.charge -= dt
        if (e.charge <= 0) {
          e.charge = e.rage ? 5.5 : 7
          const ox = e.x, oy = e.y
          const ta = Math.random() * Math.PI * 2
          const td = 150 + Math.random() * 80
          e.x = Math.max(40, Math.min(W - 40, p.x + Math.cos(ta) * td))
          e.y = Math.max(70, Math.min(H - 70, p.y + Math.sin(ta) * td))
          mistsRef.current.push({ x: ox, y: oy, tx: e.x, ty: e.y, t: 0.45, maxT: 0.45 })
          addParts(ox, oy, '#b39ddb', 22, 7)
          addParts(ox, oy, '#7e57c2', 14, 3.5)
          addParts(e.x, e.y, '#b39ddb', 22, 7)
          addParts(e.x, e.y, '#7e57c2', 14, 3.5)
          addText(ox, oy - e.r - 10, '血雾!', '#ce93d8')
          shakeRef.current = Math.max(shakeRef.current, 2.5)
          for (let i = 0; i < 2; i++) {
            spawnEnemy('bat', { x: e.x + (Math.random() - 0.5) * 50, y: e.y + (Math.random() - 0.5) * 50 })
          }
          e.wind = 0
          e.atkCd = Math.max(e.atkCd, 0.6)
        } else if (e.wind > 0) {
          e.wind -= dt
          if (e.wind <= 0) {
            const n = e.rage ? 16 : 12
            const base = Math.random() * Math.PI * 2
            for (let i = 0; i < n; i++) {
              const va = base + i / n * Math.PI * 2
              enemyShotsRef.current.push({ x: e.x, y: e.y, vx: Math.cos(va) * 165, vy: Math.sin(va) * 165, ttl: 3.2, r: 6, dmg: Math.round(e.dmg * 0.5), rot: Math.random() * Math.PI * 2, noGrav: true, emoji: '🦇' })
            }
            addParts(e.x, e.y, '#b39ddb', 12, 5)
            e.atkCd = e.rage ? 2.4 : 3.4
          }
        } else {
          e.atkCd -= dt
          if (e.atkCd <= 0) e.wind = e.rage ? 0.6 : 0.8
        }
      }
      if (!(e.type === 'dino' && e.burrow > 0) && Math.hypot(p.x - e.x, p.y - e.y) < e.r + PLAYER_R) {
        hurtPlayer(e.dmg, e.x, e.y)
        e.x -= dx / d * 8
        e.y -= dy / d * 8
      }
    }

    const eShots = enemyShotsRef.current
    for (let i = eShots.length - 1; i >= 0; i--) {
      const es = eShots[i]
      if (!es.noGrav) es.vy += 320 * dt
      es.x += es.vx * dt
      es.y += es.vy * dt
      es.ttl -= dt
      es.rot += 6 * dt
      if (Math.hypot(p.x - es.x, p.y - es.y) < PLAYER_R + es.r) {
        hurtPlayer(es.dmg, es.x, es.y)
        eShots.splice(i, 1)
        continue
      }
      if (es.ttl <= 0 || es.x < -30 || es.x > W + 30 || es.y < -30 || es.y > H + 30) eShots.splice(i, 1)
    }

    const shots = shotsRef.current
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i]
      if (s.evo && s.kind === 'wand') {
        let tgt: Enemy | null = null
        let bd = 1e9
        for (const e of enemies) {
          if (e.dead || e.burrow > 0) continue
          const d = Math.hypot(e.x - s.x, e.y - s.y)
          if (d < bd) { bd = d; tgt = e }
        }
        if (tgt) {
          const a = Math.atan2(tgt.y - s.y, tgt.x - s.x)
          const sp = Math.hypot(s.vx, s.vy)
          s.vx = Math.cos(a) * sp
          s.vy = Math.sin(a) * sp
        }
      }
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.life -= dt
      if (trailsRef.current.length < 320) {
        trailsRef.current.push({
          x: s.x, y: s.y, vx: 0, vy: 0,
          life: s.evo ? 0.32 : 0.22, maxLife: s.evo ? 0.32 : 0.22,
          color: s.kind === 'wand' ? (s.evo ? '#ffd54f' : '#fff59d') : (s.evo ? '#ffe082' : '#cfd8dc'),
          size: s.evo ? 3.6 : (s.kind === 'wand' ? 2.6 : 2.2),
        })
      }
      let dead = s.life <= 0 || s.x < -20 || s.x > W + 20 || s.y < -20 || s.y > H + 20
      if (!dead) {
        for (const e of enemies) {
          if (e.dead) continue
          if (Math.hypot(e.x - s.x, e.y - s.y) < e.r + 5) {
            if (trailsRef.current.length < 320) {
              for (let j = 0; j < 3; j++) {
                const fa = Math.random() * Math.PI * 2
                trailsRef.current.push({ x: s.x, y: s.y, vx: Math.cos(fa) * 75, vy: Math.sin(fa) * 75, life: 0.15, maxLife: 0.15, color: '#fff176', size: 1.8 })
              }
            }
            dmgEnemy(e, s.dmg, Math.cos(Math.atan2(s.vy, s.vx)) * 40, Math.sin(Math.atan2(s.vy, s.vx)) * 40)
            if (s.pierce > 0 && s.pierce < 99) {
              s.pierce--
              s.dmg *= 0.85
            } else if (s.pierce === 0) {
              dead = true
            }
            break
          }
        }
      }
      if (dead) shots.splice(i, 1)
    }

    const aoeList = aoeRef.current
    for (let i = aoeList.length - 1; i >= 0; i--) {
      const a = aoeList[i]
      if (a.follow) { a.x = p.x; a.y = p.y }
      a.ttl -= dt
      a.tickAcc += dt
      a.pulse += dt
      if (a.tickAcc >= 0.4) {
        a.tickAcc = 0
        a.pulse = 0
        for (const e of enemies) {
          if (e.dead) continue
          if (Math.hypot(e.x - a.x, e.y - a.y) < a.r + e.r) dmgEnemy(e, a.dmg, 0, 0)
        }
      }
      if (a.ttl <= 0) aoeList.splice(i, 1)
    }

    const zaps = zapsRef.current
    for (let i = zaps.length - 1; i >= 0; i--) {
      zaps[i].ttl -= dt
      if (zaps[i].ttl <= 0) zaps.splice(i, 1)
    }

    const gems = gemsRef.current
    const magnetR = 45 + 30 * (passivesRef.current.magnet || 0)
    let pickedXp = 0
    let w = 0
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i]
      g.t += dt * 3
      const d = Math.hypot(p.x - g.x, p.y - g.y)
      if (d < magnetR) {
        const sp = 340 * dt
        g.x += (p.x - g.x) / d * sp
        g.y += (p.y - g.y) / d * sp
      }
      if (d < 16) {
        pickedXp += g.v
      } else {
        gems[w++] = g
      }
    }
    gems.length = w
    if (pickedXp > 0) gainXp(pickedXp)

    const parts = partsRef.current
    for (let i = parts.length - 1; i >= 0; i--) {
      const pt = parts[i]
      pt.x += pt.vx * dt * 60
      pt.y += pt.vy * dt * 60
      pt.vy += 0.2 * dt * 60
      if (--pt.life <= 0) parts.splice(i, 1)
    }

    const trails = trailsRef.current
    for (let i = trails.length - 1; i >= 0; i--) {
      const tr = trails[i]
      tr.x += tr.vx * dt
      tr.y += tr.vy * dt
      tr.life -= dt
      if (tr.life <= 0) trails.splice(i, 1)
    }

    const mists = mistsRef.current
    for (let i = mists.length - 1; i >= 0; i--) {
      mists[i].t -= dt
      if (mists[i].t <= 0) mists.splice(i, 1)
    }

    const deaths = deathsRef.current
    for (let i = deaths.length - 1; i >= 0; i--) {
      deaths[i].t -= dt
      if (deaths[i].t <= 0) deaths.splice(i, 1)
    }

    const texts = textsRef.current
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i]
      t.t -= dt
      t.y -= 40 * dt
      if (t.t <= 0) texts.splice(i, 1)
    }

    if (!endlessRef.current && elapsedRef.current >= DURATION) {
      saveBest(elapsedRef.current)
      sfxWin()
      setPhaseBoth('win')
    }
  }, [addParts, addText, bladeHits, dmgEnemy, dropHoly, fireDagger, fireWand, gainXp, hurtPlayer, saveBest, setHpBoth, setPhaseBoth, skelThrow, spawnEnemy, zapOrb])

  const render = useCallback(() => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    const p = playerRef.current

    ctx.save()
    if (shakeRef.current > 0) {
      ctx.translate((Math.random() - 0.5) * shakeRef.current, (Math.random() - 0.5) * shakeRef.current)
    }

    const theme = themeRef.current!
    const ground = groundRef.current
    if (ground) {
      ctx.drawImage(ground, -12, -12)
    } else {
      ctx.fillStyle = theme.grassBase
      ctx.fillRect(-12, -12, W + 24, H + 24)
    }
    ctx.strokeStyle = theme.grassBlade
    ctx.lineWidth = 1
    ctx.beginPath()
    for (const g of grassRef.current!) {
      const sway = Math.sin(elapsedRef.current * 1.5 + g.ph) * 0.05
      const a = g.lean + sway
      ctx.moveTo(g.x, g.y)
      ctx.quadraticCurveTo(g.x + Math.sin(a) * g.len * 0.45, g.y - g.len * 0.6, g.x + Math.sin(a) * g.len, g.y - g.len)
    }
    ctx.stroke()

    for (const a of aoeRef.current) {
      ctx.fillStyle = a.follow ? 'rgba(183,28,28,0.32)' : 'rgba(103,58,183,0.28)'
      ctx.beginPath()
      ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = a.follow ? 'rgba(255,82,82,0.55)' : 'rgba(186,104,200,0.5)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(a.x, a.y, a.r * (0.8 + 0.2 * a.pulse / 0.4), 0, Math.PI * 2)
      ctx.stroke()
      const aosp = emojiSprite(a.follow ? '☠' : '✝', 14)
      ctx.globalAlpha = 0.35 * (0.5 + 0.3 * Math.sin(elapsedRef.current * 4))
      ctx.drawImage(aosp, a.x - aosp.width / 2, a.y - aosp.height / 2)
      ctx.globalAlpha = 1
    }

    const gemSprite = gemSpriteRef.current
    if (gemSprite) {
      for (const g of gemsRef.current) {
        const bob = Math.sin(g.t) * 3
        ctx.drawImage(gemSprite, g.x - 22, g.y + bob - 22)
      }
    }

    const bladeEvo = !!weaponsRef.current.bladex
    for (const b of bladesRef.current) {
      const bx = p.x + Math.cos(b.angle) * b.dist
      const by = p.y + Math.sin(b.angle) * b.dist
      const scale = bladeEvo ? 1.8 : 1
      ctx.save()
      ctx.translate(bx, by)
      ctx.rotate(b.angle + Math.PI / 4)
      ctx.scale(scale, scale)
      ctx.fillStyle = 'rgba(0,0,0,0.4)'
      ctx.beginPath()
      ctx.ellipse(1, 1, 14, 4, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = bladeEvo ? '#ffd54f' : '#e0e0e0'
      ctx.beginPath()
      ctx.ellipse(0, 0, 14, 4, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.ellipse(2, 0, 8, 2.2, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    for (const e of enemiesRef.current) {
      if (e.type !== 'golem' || e.wind <= 0) continue
      const k = 1 - e.wind / 0.9
      ctx.fillStyle = `rgba(255,183,77,${0.08 + 0.18 * k})`
      ctx.beginPath()
      ctx.arc(e.x, e.y, GOLEM_BLAST_R, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = `rgba(255,82,82,${0.35 + 0.45 * k})`
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(e.x, e.y, GOLEM_BLAST_R * (0.4 + 0.6 * k), 0, Math.PI * 2)
      ctx.stroke()
    }

    for (const e of enemiesRef.current) {
      if (e.dead) continue
      if (e.type === 'dino' && e.burrow > 0) {
        const hsp = emojiSprite('🕳️', e.r * 1.9)
        ctx.drawImage(hsp, e.x - hsp.width / 2, e.y - hsp.height / 2)
        if (e.burrow <= 0.7) {
          ctx.fillStyle = '#ff9800'
          ctx.font = 'bold 14px "Segoe UI", sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText('!', e.x, e.y - e.r * 0.9)
        }
        continue
      }
      ctx.save()
      const jx = e.type === 'dino' && e.wind > 0 ? (Math.random() - 0.5) * 6 : 0
      const jy = e.type === 'dino' && e.wind > 0 ? (Math.random() - 0.5) * 6 : 0
      ctx.translate(jx, jy)
      ctx.globalAlpha = e.hitFlash > 0 ? 0.45 : (e.type === 'dino' && e.wind > 0 ? 0.5 + 0.5 * Math.sin(elapsedRef.current * 22) : 1)
      const esp = emojiSprite(e.emoji, e.r * 2.3)
      ctx.drawImage(esp, e.x - esp.width / 2, e.y - esp.height / 2)
      ctx.restore()
      if (e.type === 'boar' && e.wind > 0) {
        ctx.fillStyle = '#ffb74d'
        ctx.font = 'bold 15px "Segoe UI", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('!', e.x, e.y - e.r - 14)
      }
      if (e.type === 'cultist' && e.wind > 0) {
        ctx.strokeStyle = `rgba(179,157,219,${0.5 + 0.4 * Math.sin(elapsedRef.current * 20)})`
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(e.x, e.y, e.r + 6 + 3 * (1 - e.wind / 0.55), 0, Math.PI * 2)
        ctx.stroke()
      }
      if (e.type === 'vampire' && (e.rage || e.wind > 0)) {
        const pulse = e.wind > 0
          ? 0.45 + 0.45 * Math.sin(elapsedRef.current * 18)
          : 0.25 + 0.15 * Math.sin(elapsedRef.current * 4)
        ctx.strokeStyle = e.wind > 0 ? `rgba(179,157,219,${pulse})` : `rgba(255,82,82,${pulse})`
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(e.x, e.y, e.r + 7 + Math.max(0, 1 - e.wind / 0.8) * 4, 0, Math.PI * 2)
        ctx.stroke()
      }
      if (e.type === 'vampire' && e.wind > 0) {
        ctx.fillStyle = '#ce93d8'
        ctx.font = 'bold 14px "Segoe UI", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('血咒!', e.x, e.y - e.r - 16)
      }
      if (e.type === 'dino' && e.wind > 0) {
        ctx.fillStyle = '#ffb74d'
        ctx.font = 'bold 14px "Segoe UI", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('⚠ 钻地!', e.x, e.y - e.r - 16)
      }
      if (e.hp < e.maxHp) {
        const bw = e.r * 2
        ctx.fillStyle = 'rgba(0,0,0,0.55)'
        ctx.fillRect(e.x - bw / 2, e.y - e.r - 9, bw, 3.5)
        const boss = e.type === 'elite' || e.type === 'giant'
        ctx.fillStyle = boss ? '#ef5350' : '#4caf50'
        ctx.fillRect(e.x - bw / 2, e.y - e.r - 9, bw * Math.max(0, e.hp / e.maxHp), 3.5)
      }
    }

    const bossE = enemiesRef.current.find(en => !en.dead && (en.type === 'boss' || en.type === 'dino' || en.type === 'vampire'))
    if (bossE) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)'
      ctx.fillRect(W / 2 - 120, H - 34, 240, 10)
      ctx.fillStyle = '#d32f2f'
      ctx.fillRect(W / 2 - 120, H - 34, 240 * Math.max(0, bossE.hp / bossE.maxHp), 10)
      ctx.fillStyle = '#ffcdd2'
      ctx.font = 'bold 10px "Segoe UI", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(`${bossE.emoji} ${ENEMY_TYPES[bossE.type].name} Lv.${bossE.glv + 1}`, W / 2, H - 46)
    }

    ctx.font = 'bold 13px "Segoe UI", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'
    ctx.lineWidth = 3
    const killText = `💀 击杀 ${killsRef.current}`
    ctx.strokeText(killText, W / 2, 26)
    ctx.fillStyle = '#ffd740'
    ctx.fillText(killText, W / 2, 26)

    for (const d of deathsRef.current) {
      const k = 1 - d.t / d.maxT
      ctx.strokeStyle = hexToRgba(d.color, (1 - k) * 0.85)
      ctx.lineWidth = 2 + 2.5 * (1 - k)
      ctx.beginPath()
      ctx.arc(d.x, d.y, d.size * (0.35 + k * (d.big ? 2.4 : 1.6)), 0, Math.PI * 2)
      ctx.stroke()
      ctx.globalAlpha = (1 - k) * 0.9
      ctx.fillStyle = '#ffffff'
      ctx.font = `${d.size * (1 + k * 0.9)}px ${EMOJI_FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(d.emoji, d.x, d.y)
    }
    ctx.globalAlpha = 1

    for (const m of mistsRef.current) {
      const k = Math.max(0, m.t / m.maxT)
      ctx.save()
      ctx.lineCap = 'round'
      ctx.globalAlpha = k * 0.45
      ctx.strokeStyle = '#7e57c2'
      ctx.lineWidth = 4 + 20 * k
      ctx.beginPath()
      ctx.moveTo(m.x, m.y)
      ctx.lineTo(m.tx, m.ty)
      ctx.stroke()
      ctx.globalAlpha = k * 0.85
      ctx.strokeStyle = '#ce93d8'
      ctx.lineWidth = 2 + 6 * k
      ctx.beginPath()
      ctx.moveTo(m.x, m.y)
      ctx.lineTo(m.tx, m.ty)
      ctx.stroke()
      for (const [px, py] of [[m.x, m.y], [m.tx, m.ty]]) {
        ctx.globalAlpha = k * 0.9
        ctx.strokeStyle = '#e1bee7'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(px, py, 8 + (1 - k) * 46, 0, Math.PI * 2)
        ctx.stroke()
        ctx.globalAlpha = k * 0.22
        ctx.fillStyle = '#7e57c2'
        ctx.beginPath()
        ctx.arc(px, py, 18 + (1 - k) * 20, 0, Math.PI * 2)
        ctx.fill()
      }
      const bsp = emojiSprite('🦇', 26)
      for (let i = 1; i <= 3; i++) {
        const bp = Math.min(1, (1 - k) * 1.4 + i * 0.15)
        const px = m.x + (m.tx - m.x) * bp
        const py = m.y + (m.ty - m.y) * bp
        ctx.globalAlpha = k * 0.9
        ctx.drawImage(bsp, px - bsp.width / 2, py - bsp.height / 2)
      }
      ctx.restore()
    }

    const invulnBlink = p.invuln > 0 && Math.floor(p.invuln * 12) % 2 === 0
    if (!invulnBlink) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)'
      ctx.beginPath()
      ctx.ellipse(p.x + 2, p.y + 3, PLAYER_R + 1, PLAYER_R * 0.8, 0, 0, Math.PI * 2)
      ctx.fill()
      const ki = mageSpritesRef.current
      if (ki) {
        const ks = PLAYER_R * 2.6
        const bob = -Math.abs(Math.sin(p.walkT * 11)) * 2.6 * p.walkAmp
        const cv = p.dir === 'up' ? ki.up : p.dir === 'down' ? ki.down : ki.side
        ctx.save()
        ctx.translate(p.x, p.y + bob)
        if (p.dir === 'left') ctx.scale(-1, 1)
        ctx.imageSmoothingEnabled = false
        const cell = ks / MAGE_GRID_H
        ctx.drawImage(cv, -MAGE_ANCHOR_X * cell, -ks / 2, MAGE_GRID_W * cell, MAGE_GRID_H * cell)
        ctx.restore()
      } else {
        ctx.fillStyle = '#ffffff'
        ctx.font = `${PLAYER_R * 2.4}px ${EMOJI_FONT}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('🧙', p.x, p.y)
      }
    }

    for (const s of shotsRef.current) {
      if (s.evo) {
        ctx.fillStyle = 'rgba(255,213,79,0.25)'
        ctx.beginPath()
        ctx.arc(s.x, s.y, 11, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = s.evo ? '#ffd54f' : (s.kind === 'wand' ? '#ffffff' : '#b0bec5')
      ctx.strokeStyle = s.evo ? '#fff8e1' : (s.kind === 'wand' ? '#fff59d' : '#78909c')
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(s.x, s.y, s.evo ? 6 : (s.kind === 'wand' ? 4 : 5), 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = 'rgba(255,255,255,0.5)'
      ctx.beginPath()
      ctx.arc(s.x - s.vx * 0.012, s.y - s.vy * 0.012, 2, 0, Math.PI * 2)
      ctx.fill()
    }

    for (const es of enemyShotsRef.current) {
      ctx.save()
      ctx.translate(es.x, es.y)
      ctx.fillStyle = 'rgba(0,0,0,0.3)'
      ctx.beginPath()
      ctx.arc(0, 1.5, 10, 0, Math.PI * 2)
      ctx.fill()
      ctx.rotate(es.rot)
      const bsp = emojiSprite(es.emoji ?? '🦴', 22)
      ctx.drawImage(bsp, -bsp.width / 2, -bsp.height / 2)
      ctx.restore()
    }

    for (const z of zapsRef.current) {
      const a = z.ttl / z.maxTtl
      ctx.strokeStyle = `rgba(255,235,59,${a})`
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(z.start.x, z.start.y)
      for (const pt of z.pts) ctx.lineTo(pt.x, pt.y)
      ctx.stroke()
      ctx.strokeStyle = `rgba(255,255,255,${a * 0.9})`
      ctx.lineWidth = 1.2
      ctx.stroke()
    }

    for (const tr of trailsRef.current) {
      const k = tr.life / tr.maxLife
      ctx.globalAlpha = Math.max(0, k) * 0.8
      ctx.fillStyle = tr.color
      ctx.beginPath()
      ctx.arc(tr.x, tr.y, tr.size * (0.5 + 0.5 * k), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    for (const pt of partsRef.current) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife)
      ctx.fillStyle = pt.color
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, pt.size * Math.max(0.3, pt.life / pt.maxLife), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    const skyT = Math.max(0, Math.min(1, elapsedRef.current / DURATION))
    const sky = skyAt(skyT)
    ctx.save()
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = `rgb(${sky.mul[0]},${sky.mul[1]},${sky.mul[2]})`
    ctx.fillRect(-12, -12, W + 24, H + 24)
    ctx.globalCompositeOperation = 'screen'
    const glow = ctx.createRadialGradient(p.x, p.y, 10, p.x, p.y, 190)
    glow.addColorStop(0, `rgba(${sky.glow[0]},${sky.glow[1]},${sky.glow[2]},${sky.ga})`)
    glow.addColorStop(1, `rgba(${sky.glow[0]},${sky.glow[1]},${sky.glow[2]},0)`)
    ctx.fillStyle = glow
    ctx.fillRect(-12, -12, W + 24, H + 24)
    if (skyT > 0.78) {
      const da = (skyT - 0.78) / 0.22
      const dg = ctx.createLinearGradient(0, -12, 0, H * 0.55)
      dg.addColorStop(0, `rgba(255,170,80,${0.28 * da})`)
      dg.addColorStop(1, 'rgba(255,170,80,0)')
      ctx.fillStyle = dg
      ctx.fillRect(-12, -12, W + 24, H + 24)
    }
    ctx.restore()

    for (const t of textsRef.current) {
      const a = Math.max(0, Math.min(1, t.t / 0.3))
      ctx.globalAlpha = a
      ctx.font = `bold 13px "Segoe UI", sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'
      ctx.lineWidth = 3
      ctx.strokeText(t.text, t.x, t.y)
      ctx.fillStyle = t.color
      ctx.fillText(t.text, t.x, t.y)
    }
    ctx.globalAlpha = 1

    if (waveRef.current.t > 0 && elapsedRef.current > 1) {
      const a = Math.min(1, waveRef.current.t / 0.8)
      ctx.globalAlpha = a
      ctx.font = `bold 44px "Segoe UI", sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.strokeStyle = 'rgba(0,0,0,0.7)'
      ctx.lineWidth = 6
      ctx.strokeText(`WAVE ${waveRef.current.n}`, W / 2, H * 0.32)
      ctx.fillStyle = '#ff8a65'
      ctx.fillText(`WAVE ${waveRef.current.n}`, W / 2, H * 0.32)
      ctx.globalAlpha = 1
    }

    if (bossBannerRef.current > 0) {
      const bE = enemiesRef.current.find(en => !en.dead && (en.type === 'boss' || en.type === 'dino' || en.type === 'vampire'))
      if (bE) {
        const bName = `⚠ ${ENEMY_TYPES[bE.type].name} Lv.${bE.glv + 1} 来袭 ⚠`
        const a = Math.min(1, bossBannerRef.current / 0.8)
        ctx.globalAlpha = a
        ctx.font = `bold 30px "Segoe UI", sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.strokeStyle = 'rgba(0,0,0,0.75)'
        ctx.lineWidth = 5
        ctx.strokeText(bName, W / 2, H * 0.42)
        ctx.fillStyle = '#ff5252'
        ctx.fillText(bName, W / 2, H * 0.42)
        ctx.globalAlpha = 1
      }
    }

    if (endlessBannerRef.current > 0) {
      const a = Math.min(1, endlessBannerRef.current / 0.8)
      ctx.globalAlpha = a
      ctx.font = `bold 34px "Segoe UI", sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.lineWidth = 5
      ctx.strokeText('∞ 无尽模式 ∞', W / 2, H * 0.3)
      ctx.fillStyle = '#ffd54f'
      ctx.fillText('∞ 无尽模式 ∞', W / 2, H * 0.3)
      ctx.globalAlpha = 1
    }

    if (finalBannerRef.current > 0) {
      const a = Math.min(1, finalBannerRef.current / 0.8)
      ctx.globalAlpha = a
      ctx.font = `bold 34px "Segoe UI", sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.lineWidth = 5
      ctx.strokeText('⚠ 最终决战 ⚠', W / 2, H * 0.22)
      ctx.fillStyle = '#ff7043'
      ctx.fillText('⚠ 最终决战 ⚠', W / 2, H * 0.22)
      ctx.globalAlpha = 1
    }

    const hpRatio = p.hp / p.maxHp
    if (hpRatio < 0.35 && phaseRef.current === 'playing') {
      const pulse = 0.22 + Math.abs(Math.sin(elapsedRef.current * 5)) * 0.2
      const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.72)
      vg.addColorStop(0, 'rgba(200,0,0,0)')
      vg.addColorStop(1, `rgba(200,0,0,${pulse * (1 - hpRatio / 0.35)})`)
      ctx.fillStyle = vg
      ctx.fillRect(-12, -12, W + 24, H + 24)
    }

    if (flashRedRef.current > 0) {
      ctx.fillStyle = `rgba(255,40,40,${flashRedRef.current * 0.45})`
      ctx.fillRect(-12, -12, W + 24, H + 24)
    }

    ctx.restore()
  }, [])

  const lastTimeRef = useRef(performance.now())
  const loop = useCallback((now: number) => {
    const last = lastTimeRef.current
    const dt = Math.min(0.05, (now - last) / 1000)
    lastTimeRef.current = now
    const el = containerRef.current
    if (el && el.offsetParent) {
      update(dt)
      render()
    }
    animRef.current = requestAnimationFrame(loop)
  }, [render, update])

  useEffect(() => {
    animRef.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(animRef.current)
  }, [loop])

  const applyOption = useCallback((opt: Option) => {
    const p = playerRef.current
    const isEvo = opt.kind === 'evolve'
    addParts(p.x, p.y, isEvo ? '#ffd54f' : '#fff59d', isEvo ? 26 : 14, isEvo ? 6 : 3.5)
    addParts(p.x, p.y, '#ffffff', isEvo ? 12 : 6, isEvo ? 8 : 5)
    if (opt.kind === 'evolve') {
      sfxEvolve()
      const evo = EVOLUTIONS.find(e => e.id === opt.id)
      if (evo) {
        delete weaponsRef.current[evo.base]
        weaponsRef.current[evo.id] = 1
        if (evo.id === 'bladex') bladesRef.current = []
        playerRef.current.weaponTimers = {}
      }
      setPhaseBoth('playing')
      return
    }
    if (opt.kind === 'weapon') {
      weaponsRef.current[opt.id] = opt.next
      if (opt.id === 'blade') bladesRef.current = []
      if (opt.id === 'wand') playerRef.current.weaponTimers.wand = 0
      if (opt.id === 'dagger') playerRef.current.weaponTimers.dagger = 0
      if (opt.id === 'holy') playerRef.current.weaponTimers.holy = 0
      if (opt.id === 'orb') playerRef.current.weaponTimers.orb = 0
    } else {
      passivesRef.current[opt.id] = opt.next
      if (opt.id === 'armor') {
        const p = playerRef.current
        p.maxHp += 20
        setHpBoth(Math.min(p.maxHp, p.hp + 20))
      }
    }
    setPhaseBoth('playing')
  }, [addParts, setHpBoth, setPhaseBoth])

  const startEndless = useCallback(() => {
    endlessRef.current = true
    endlessBannerRef.current = 2.4
    setPhaseBoth('playing')
  }, [setPhaseBoth])

  const reset = useCallback(() => {
    const p = playerRef.current
    p.x = W / 2
    p.y = H / 2
    p.hp = 100
    p.maxHp = 100
    p.speed = 150
    p.level = 1
    p.xp = 0
    p.xpNext = 14
    p.invuln = 0
    p.dashT = 0
    p.dashCd = 0
    p.dashVx = 0
    p.dashVy = 0
    dashReqRef.current = false
    p.weaponTimers = {}
    p.regenAcc = 0
    enemiesRef.current = []
    deadAnyRef.current = false
    shotsRef.current = []
    enemyShotsRef.current = []
    aoeRef.current = []
    zapsRef.current = []
    gemsRef.current = []
    bladesRef.current = []
    partsRef.current = []
    trailsRef.current = []
    mistsRef.current = []
    deathsRef.current = []
    textsRef.current = []
    weaponsRef.current = { wand: 1 }
    passivesRef.current = {}
    waveRef.current = { n: 1, t: 2.2 }
    elapsedRef.current = 0
    spawnAccRef.current = 0
    eliteAccRef.current = 35
    giantAccRef.current = 0
    killsRef.current = 0
    shakeRef.current = 0
    flashRedRef.current = 0
    lastWaveRef.current = 0
    bossAccRef.current = 70
    bossCountRef.current = 0
    bossBannerRef.current = 0
    endlessBannerRef.current = 0
    endlessRef.current = false
    finalBossAccRef.current = 0
    finalBannerRef.current = 0
    keysRef.current.clear()
    setHpBoth(100)
    setLevel(1)
    setXp(0)
    setXpNext(14)
    setKills(0)
    setTime(0)
    setPhaseBoth('playing')
  }, [setHpBoth, setPhaseBoth])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = containerRef.current
      if (!el || !el.offsetParent) return
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (phaseRef.current === 'playing') setPhaseBoth('paused')
        else if (phaseRef.current === 'paused') setPhaseBoth('playing')
        return
      }
      if (phaseRef.current === 'levelup') {
        if (k === 'arrowup' || k === 'arrowdown') {
          e.preventDefault()
          e.stopImmediatePropagation()
          const n = optionsRef.current.length
          if (n === 0) return
          selectedIndexRef.current = (selectedIndexRef.current + (k === 'arrowdown' ? 1 : n - 1)) % n
          setSelectedIndex(selectedIndexRef.current)
        } else if (k === ' ') {
          e.preventDefault()
          e.stopImmediatePropagation()
          const opt = optionsRef.current[selectedIndexRef.current]
          if (opt) applyOption(opt)
        }
        return
      }
      if (k === ' ') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!e.repeat && phaseRef.current === 'playing') dashReqRef.current = true
        return
      }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        keysRef.current.add(k)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      const el = containerRef.current
      if (!el || !el.offsetParent) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        keysRef.current.delete(k)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
    }
  }, [setPhaseBoth, applyOption])

  const unlockedWeapons = [
    ...WEAPONS.filter(w => weaponsRef.current[w.id]).map(w => ({ id: w.id, name: w.name, icon: w.icon, lv: weaponsRef.current[w.id]! })),
    ...EVOLUTIONS.filter(e => weaponsRef.current[e.id]).map(e => ({ id: e.id, name: e.name, icon: e.icon, lv: -1 })),
  ]
  const evoReady = EVOLUTIONS.filter(ev => !weaponsRef.current[ev.id] && weaponsRef.current[ev.base] === MAX_LV && passivesRef.current[ev.passive] > 0)
  const fmtOptDesc = (opt: Option) => {
    if (opt.kind === 'evolve') return `合成武器：${opt.desc}`
    if (opt.kind === 'weapon' && opt.cur === 0) return `解锁 ${opt.desc}`
    return `${opt.desc}（Lv.${opt.cur} → ${opt.next}）`
  }

  return (
    <div ref={containerRef} className="flex-1 flex flex-col overflow-hidden outline-none focus:outline-none">
      <div className="flex items-center justify-between px-4 py-2 bg-ide-hover/50 border-b border-ide-border shrink-0 select-none">
        <div className="flex items-center gap-2">
          {onBack && (
            <button onClick={onBack} className="text-ide-text-muted hover:text-ide-text transition-colors" title="Back to menu">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-4 h-4">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
          )}
          <img src={MAGE_SVG_URL} alt="" className="w-5 h-5" />
          <span className="text-xs font-bold text-ide-text-muted tracking-wider">Survivors</span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <button onClick={toggleMuted} className="text-sm leading-none text-ide-text-muted hover:text-ide-text transition-colors" title={muted ? '开启音效' : '静音'}>
            {muted ? '🔇' : '🔊'}
          </button>
          <div className="text-center">
            <div className="text-[10px] text-ide-text-muted/60 uppercase tracking-wider">Level</div>
            <div className="text-ide-accent font-bold tabular-nums">{level}</div>
          </div>
          <div className="text-center">
            <div className="text-[10px] text-ide-text-muted/60 uppercase tracking-wider">Time</div>
            <div className="text-ide-text font-bold tabular-nums">{fmtTime(time)}</div>
          </div>
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center p-2 bg-ide-bg/40 overflow-hidden min-h-0">
        <div ref={stageRef} className="relative shrink-0 max-w-full max-h-full" style={{ aspectRatio: `${W} / ${H}` }}>
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            className="block w-full h-full"
            style={{ borderRadius: 8, outline: '1px solid rgba(255,255,255,0.06)' }}
          />
          <div className="absolute inset-x-2 top-2 flex items-center gap-2 pointer-events-none z-10">
            <div ref={hudLeftRef} className="bg-black/45 rounded-lg px-2.5 py-1.5 backdrop-blur-[2px] w-36 origin-top-left">
              <div className="flex items-center gap-2">
                <span className="text-xs leading-none">❤️</span>
                <div className="flex-1 min-w-14 h-2 bg-black/60 rounded-full overflow-hidden border border-white/10">
                  <div
                    className="h-full rounded-full transition-[width] duration-150"
                    style={{ width: `${Math.max(0, Math.min(100, hp / (playerRef.current.maxHp || 100)) * 100)}%`, background: hp > 30 ? 'linear-gradient(90deg,#e53935,#ff8a65)' : 'linear-gradient(90deg,#b71c1c,#ff1744)' }}
                  />
                </div>
                <span className="text-[9px] text-ide-text-muted tabular-nums min-w-0 truncate">{Math.max(0, Math.ceil(hp))}/{playerRef.current.maxHp}</span>
              </div>
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-xs leading-none">💰</span>
                <div className="flex-1 min-w-14 h-1.5 bg-black/60 rounded-full overflow-hidden border border-white/10">
                  <div className="h-full bg-gradient-to-r from-amber-400 to-yellow-300 transition-[width] duration-200" style={{ width: `${Math.min(100, xp / xpNext * 100)}%` }} />
                </div>
                <span className="text-[9px] text-ide-text-muted tabular-nums min-w-0 truncate">{Math.round(xp)}/{xpNext}</span>
              </div>
            </div>
            <div className="flex-1" />
            <div ref={hudRightRef} className="flex items-start gap-2 bg-black/35 rounded-lg px-2 py-1.5 backdrop-blur-[2px] origin-top-right">
              {unlockedWeapons.map(w => {
                const ready = w.lv === MAX_LV && evoReady.some(e => e.base === w.id)
                const evo = EVOLUTIONS.find(e => e.base === w.id)
                const passive = evo ? PASSIVES.find(p => p.id === evo.passive) : null
                const hasPassive = evo ? !!passivesRef.current[evo.passive] : null
                const sub = w.lv === -1 ? EVOLUTIONS.find(e => e.id === w.id)?.icon : passive?.icon
                const subTip = w.lv === -1 ? '已合成' : passive ? `${passive.name}${hasPassive ? '（已持有）' : '（未持有）'}` : ''
                return (
                  <div key={w.id} className="flex flex-col items-center gap-1 min-w-0">
                    <span className={`text-sm leading-none ${ready ? 'animate-pulse' : ''}`} title={`${w.name}${w.lv === -1 ? '（已合成）' : ` Lv.${w.lv}`}${ready ? ' · 可合成！' : ''}`}>
                      {w.icon}
                      <sup className={`text-[9px] ml-0.5 ${ready ? 'text-ide-accent' : 'text-ide-warning'}`}>{w.lv === -1 ? '✦' : w.lv}</sup>
                    </span>
                    <span className={`text-xs leading-none ${w.lv === -1 ? '' : hasPassive ? '' : 'opacity-30 grayscale'}`} title={subTip}>
                      {sub}
                    </span>
                  </div>
                )
              })}
              {unlockedWeapons.length === 0 && <span className="text-[10px] text-ide-text-muted">无武器</span>}
            </div>
          </div>

          {phase === 'paused' && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-ide-bg/70 backdrop-blur-sm">
              <div className="flex flex-col items-center gap-3 bg-ide-sidebar border border-ide-border rounded-xl px-8 py-6 shadow-2xl">
                <div className="text-sm font-bold text-ide-text">已暂停</div>
                <button onClick={() => setPhaseBoth('playing')} className="px-5 py-1.5 text-xs bg-ide-accent hover:bg-ide-accent-hover text-white rounded-lg transition-colors">继续</button>
                <button onClick={reset} className="px-5 py-1.5 text-xs bg-ide-hover hover:bg-ide-hover/70 text-ide-text rounded-lg transition-colors">重新开始</button>
                <button onClick={() => onBackRef.current?.()} className="px-5 py-1.5 text-xs bg-ide-hover hover:bg-ide-hover/70 text-ide-text-muted rounded-lg transition-colors">返回菜单</button>
              </div>
            </div>
          )}

          {phase === 'levelup' && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-ide-bg/60 backdrop-blur-sm">
              <div className="text-sm font-bold text-ide-warning">升级！选择一个强化</div>
              <div className="flex flex-col gap-2 px-3 w-full max-w-[240px]">
                {options.map((opt, i) => (
                  <button
                    key={opt.id}
                    onClick={() => applyOption(opt)}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-lg bg-ide-sidebar border transition-colors text-left pointer-events-auto ${i === selectedIndex ? 'border-ide-accent bg-ide-accent/15 ring-2 ring-ide-accent/40 shadow-[0_0_16px_rgba(255,179,0,0.2)]' : 'border-ide-border hover:border-ide-accent/60 hover:bg-ide-hover'}`}
                  >
                    {i === selectedIndex && <span className="text-base text-ide-accent shrink-0 font-bold">{'>'}</span>}
                    <span className="text-2xl leading-none shrink-0">{opt.icon}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-ide-text">{opt.name}</div>
                      <div className="text-[10px] text-ide-text-muted truncate">{fmtOptDesc(opt)}</div>
                    </div>
                    {i === selectedIndex && <span className="text-base text-ide-accent shrink-0 font-bold">{'<'}</span>}
                  </button>
                ))}
              </div>
              <div className="text-[10px] text-ide-text-muted">↑ ↓ 切换 · 空格 选择</div>
            </div>
          )}

          {phase === 'over' && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-ide-bg/70 backdrop-blur-sm">
              <div className="flex flex-col items-center gap-3 bg-ide-sidebar border border-ide-border rounded-xl px-10 py-6 shadow-2xl">
                <div className="text-base font-bold text-ide-danger">Game Over</div>
                <div className="text-xs text-ide-text tabular-nums">存活 {fmtTime(time)} / {fmtTime(DURATION)}</div>
                <div className="text-xs text-ide-text-muted">等级 {level} · 击杀 {kills}</div>
                <div className="text-xs text-ide-warning">最佳 {fmtTime(Math.max(best, time))}</div>
                <button onClick={reset} className="mt-1 px-5 py-1.5 text-xs bg-ide-accent hover:bg-ide-accent-hover text-white rounded-lg transition-colors">再战一局</button>
                <button onClick={() => onBackRef.current?.()} className="px-5 py-1.5 text-xs bg-ide-hover hover:bg-ide-hover/70 text-ide-text-muted rounded-lg transition-colors">返回菜单</button>
              </div>
            </div>
          )}

          {phase === 'win' && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-ide-bg/70 backdrop-blur-sm">
              <div className="flex flex-col items-center gap-3 bg-ide-sidebar border border-ide-border rounded-xl px-10 py-6 shadow-2xl">
                <div className="text-base font-bold text-ide-accent">🎉 黎明降临，你活下来了！ 🎉</div>
                <div className="text-xs text-ide-text tabular-nums">存活 {fmtTime(time)} · 等级 {level} · 击杀 {kills}</div>
                <div className="text-xs text-ide-warning">最佳 {fmtTime(Math.max(best, time))}</div>
                <button onClick={startEndless} className="mt-1 px-5 py-1.5 text-xs bg-ide-accent hover:bg-ide-accent-hover text-white rounded-lg transition-colors">无尽模式</button>
                <button onClick={reset} className="px-5 py-1.5 text-xs bg-ide-hover hover:bg-ide-hover/70 text-ide-text rounded-lg transition-colors">再来一局</button>
                <button onClick={() => onBackRef.current?.()} className="px-5 py-1.5 text-xs bg-ide-hover hover:bg-ide-hover/70 text-ide-text-muted rounded-lg transition-colors">返回菜单</button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div ref={hintRef} className="absolute inset-x-4 bottom-8 flex items-center justify-center pointer-events-none z-10" style={{ visibility: hintShown ? 'visible' : 'hidden' }}>
        <div className="bg-ide-sidebar border border-ide-border rounded-lg px-4 py-2 text-[13px] text-ide-text select-none">{'↑↓←→'} 移动 · <span className="text-ide-accent">空格</span> 冲刺 / 选择升级 · ESC 暂停</div>
      </div>
    </div>
  )
}
