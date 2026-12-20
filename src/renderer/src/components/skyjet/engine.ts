export type Phase = 'ready' | 'flying' | 'eject' | 'over'
export type CamMode = 0 | 1 | 2

export interface InputState {
  x: number
  y: number
  boost: boolean
  fire: boolean
  invert: boolean
}

export interface HudInfo {
  phase: Phase
  reason: string
  cam: CamMode
  score: number
  wave: number
  kills: number
  enemies: number
  speed: number
  alt: number
  hp: number
  maxHp: number
  jets: number
}

const TAU = Math.PI * 2
const WORLD = 4096
const HM = 128
const CELL = WORLD / HM
const SEA = 0
const CEILING = 860
const CHASE_ROLL_MAX = 0.2
const SPR_W = 28
const SPR_H = 14
const VOX_MAX = 4096

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= TAU
  while (a < -Math.PI) a += TAU
  return a
}

function wrapDelta(d: number): number {
  return ((((d + WORLD / 2) % WORLD) + WORLD) % WORLD) - WORLD / 2
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash2(x: number, z: number): number {
  let n = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function rgb(r: number, g: number, b: number): number {
  return (255 << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)
}

const SKY_TOP: readonly number[] = [40, 104, 194]
const SKY_HZ: readonly number[] = [190, 224, 240]
const FOG: readonly number[] = [176, 212, 230]
const SUN_COL: readonly number[] = [255, 246, 214]
const SUN_HALO: readonly number[] = [226, 236, 226]
const CLOUD_PAL: readonly number[][] = [
  [255, 255, 255],
  [224, 236, 246],
  [174, 196, 220],
]

function packFog(r: number, g: number, b: number, fog: number): number {
  r += (FOG[0] - r) * fog
  g += (FOG[1] - g) * fog
  b += (FOG[2] - b) * fog
  return rgb(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255))
}

function mulPack(col: number, k: number): number {
  const r = col & 255
  const g = (col >> 8) & 255
  const b = (col >> 16) & 255
  return rgb(r * k, g * k, b * k)
}

function terrainColor(h: number, wx: number, wz: number, light: number, fog: number, patch: number, slope: number): number {
  const dith = hash2(wx, wz)
  const hp = h + (dith - 0.5) * 7
  const pp = patch + (dith - 0.5) * 0.14
  let r: number
  let g: number
  let b: number
  if (h > 7 && Math.abs(slope) > 0.62) {
    const veg = pp * 0.55 + dith * 0.45
    if (veg > 0.64) { r = 74; g = 150; b = 84 } else if (veg > 0.38) { r = 50; g = 114; b = 70 } else if (pp > 0.5) { r = 154; g = 146; b = 132 } else { r = 116; g = 112; b = 110 }
  } else if (hp < 6) {
    if (pp > 0.55) { r = 236; g = 216; b = 160 } else { r = 214; g = 188; b = 132 }
    if (h < 1.4) { r += 10; g += 10; b += 8 }
  } else if (hp < 105) {
    if (pp > 0.62) { r = 146; g = 200; b = 104 } else if (pp > 0.45) { r = 118; g = 180; b = 92 } else if (pp > 0.3) { r = 88; g = 154; b = 84 } else { r = 68; g = 130; b = 78 }
  } else if (hp < 200) {
    if (dith < 0.06) { r = 34; g = 82; b = 58 } else if (pp > 0.52) { r = 66; g = 126; b = 78 } else { r = 46; g = 100; b = 68 }
  } else if (hp < 230) {
    if (pp > 0.52) { r = 156; g = 148; b = 134 } else { r = 116; g = 112; b = 112 }
    if (dith < 0.08) { r -= 18; g -= 18; b -= 16 }
  } else {
    if (pp > 0.42) { r = 240; g = 244; b = 248 } else { r = 216; g = 228; b = 234 }
  }
  return packFog(r * light, g * light, b * light, fog)
}

function waterColor(h: number, wx: number, wz: number, fog: number, time: number, glint: number): number {
  const dith = hash2(wx, wz)
  const depth = clamp(-h / 95, 0, 1)
  let r = lerp(92, 24, depth)
  let g = lerp(188, 80, depth)
  let b = lerp(190, 120, depth)
  const rip = Math.sin(wz * 0.14 + Math.sin(wx * 0.018 + time * 0.25) * 2.4 + time * 1.5)
  if (rip > 0.9 + dith * 0.1 && Math.sin(wx * 0.085 - wz * 0.02 + time * 1.1) > -0.1) { r += 48; g += 40; b += 28 }
  if (h > -3.5) {
    const sh = clamp((h + 3.5) / 3.5, 0, 1) * 0.34
    r += (188 - r) * sh
    g += (230 - g) * sh
    b += (228 - b) * sh
  }
  if (h > -1.3 && dith > 0.4) {
    r = lerp(r, 232, 0.55)
    g = lerp(g, 244, 0.55)
    b = lerp(b, 240, 0.55)
  }
  if (glint > 0.002) {
    r += 26 * glint
    g += 24 * glint
    b += 16 * glint
    const sp = Math.sin(wz * 0.23 + time * 3 + Math.sin(wx * 0.05 + time * 0.4) * 2.6) * Math.sin(wx * 0.19 - wz * 0.05 + time * 2.2)
    if (sp > 0.16) {
      const k = glint * (sp - 0.16) * 2.4
      r += 170 * k
      g += 158 * k
      b += 116 * k
    }
  }
  return packFog(r, g, b, fog)
}

interface Lattice {
  p: number
  d: Float32Array
}

function makeLattice(rnd: () => number, p: number): Lattice {
  const d = new Float32Array(p * p)
  for (let i = 0; i < d.length; i++) d[i] = rnd()
  return { p, d }
}

function sampleLattice(l: Lattice, u: number, v: number): number {
  const p = l.p
  const x = u * p
  const y = v * p
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const ix0 = ((x0 % p) + p) % p
  const ix1 = (ix0 + 1) % p
  const iy0 = ((y0 % p) + p) % p
  const iy1 = (iy0 + 1) % p
  const d = l.d
  const a = d[iy0 * p + ix0]
  const b = d[iy0 * p + ix1]
  const c = d[iy1 * p + ix0]
  const e = d[iy1 * p + ix1]
  return lerp(lerp(a, b, sx), lerp(c, e, sx), sy)
}

class World {
  h: Float32Array
  lats: Lattice[]

  constructor(seed: number) {
    const rnd = mulberry32(seed)
    const periods = [3, 6, 12, 24]
    const amps = [1, 0.5, 0.25, 0.125]
    this.lats = periods.map(p => makeLattice(rnd, p))
    this.h = new Float32Array(HM * HM)
    for (let j = 0; j < HM; j++) {
      for (let i = 0; i < HM; i++) {
        const u = i / HM
        const v = j / HM
        let n = 0
        for (let k = 0; k < 4; k++) n += sampleLattice(this.lats[k], u, v) * amps[k]
        n /= 1.875
        const land = smoothstep(0.56, 0.78, n)
        const detail = sampleLattice(this.lats[3], u, v)
        this.h[j * HM + i] = land > 0 ? Math.pow(land, 1.55) * 226 + land * detail * 16 : (n - 0.56) * 150 - 1
      }
    }
    const srnd = mulberry32(seed ^ 0x2545f491)
    let stacks = 0
    for (let tries = 0; tries < 420 && stacks < 16; tries++) {
      const i = 1 + Math.floor(srnd() * (HM - 2))
      const j = 1 + Math.floor(srnd() * (HM - 2))
      const idx = j * HM + i
      const cur = this.h[idx]
      if (cur > -8 || cur < -48) continue
      let nearLand = false
      for (let dz = -2; dz <= 2 && !nearLand; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (this.h[(j + dz) * HM + (i + dx)] > 8) { nearLand = true; break }
        }
      }
      if (!nearLand) continue
      const peak = 38 + srnd() * 78
      this.h[idx] = peak
      const dz = srnd() < 0.5 ? 1 : -1
      const dx = srnd() < 0.5 ? 1 : 0
      this.h[(j + dz) * HM + (i + dx)] = peak * (0.32 + srnd() * 0.28)
      stacks++
    }
  }

  heightAt(x: number, z: number): number {
    const wx = ((x % WORLD) + WORLD) % WORLD
    const wz = ((z % WORLD) + WORLD) % WORLD
    const fx = wx / CELL
    const fz = wz / CELL
    const ix = Math.floor(fx)
    const iz = Math.floor(fz)
    const tx = fx - ix
    const tz = fz - iz
    const x0 = ix % HM
    const x1 = (ix + 1) % HM
    const z0 = iz % HM
    const z1 = (iz + 1) % HM
    const h = this.h
    const a = h[z0 * HM + x0]
    const b = h[z0 * HM + x1]
    const c = h[z1 * HM + x0]
    const d = h[z1 * HM + x1]
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz)
  }

  patchAt(x: number, z: number): number {
    const wx = ((x % WORLD) + WORLD) % WORLD
    const wz = ((z % WORLD) + WORLD) % WORLD
    return sampleLattice(this.lats[2], wx / WORLD, wz / WORLD)
  }
}

interface Voxel {
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  r: number
  g: number
  b: number
}

interface JetPalette {
  top: readonly number[]
  mid: readonly number[]
  dark: readonly number[]
  deep: readonly number[]
  accent: readonly number[]
  glass: readonly number[]
  glassHi: readonly number[]
  nozzle: readonly number[]
  nozzleIn: readonly number[]
}

const PAL_PLAYER: JetPalette = {
  top: [168, 188, 210],
  mid: [128, 148, 172],
  dark: [74, 88, 106],
  deep: [40, 48, 62],
  accent: [255, 138, 61],
  glass: [104, 222, 240],
  glassHi: [214, 250, 255],
  nozzle: [46, 54, 66],
  nozzleIn: [18, 22, 28],
}

const PAL_ENEMY: JetPalette = {
  top: [236, 92, 82],
  mid: [192, 58, 62],
  dark: [122, 34, 44],
  deep: [64, 20, 28],
  accent: [255, 224, 120],
  glass: [255, 214, 130],
  glassHi: [255, 246, 214],
  nozzle: [66, 42, 44],
  nozzleIn: [28, 16, 18],
}

const PAL_ELITE: JetPalette = {
  top: [186, 120, 226],
  mid: [136, 76, 180],
  dark: [82, 44, 118],
  deep: [40, 22, 64],
  accent: [255, 210, 84],
  glass: [120, 255, 210],
  glassHi: [220, 255, 240],
  nozzle: [56, 40, 70],
  nozzleIn: [24, 16, 34],
}

function buildJet(pal: JetPalette): Voxel[] {
  const COL_TOP = pal.top
  const COL_MID = pal.mid
  const COL_DARK = pal.dark
  const COL_DEEP = pal.deep
  const COL_ACCENT = pal.accent
  const COL_GLASS = pal.glass
  const COL_GLASS_HI = pal.glassHi
  const COL_NOZZLE = pal.nozzle
  const COL_NOZZLE_IN = pal.nozzleIn
  const map = new Map<number, Voxel>()
  const put = (x: number, y: number, z: number, c: readonly number[], nx: number, ny: number, nz: number) => {
    const len = Math.hypot(nx, ny, nz) || 1
    const key = (x + 32) + (y + 32) * 64 + (z + 32) * 4096
    map.set(key, { x, y, z, nx: nx / len, ny: ny / len, nz: nz / len, r: c[0], g: c[1], b: c[2] })
  }
  for (let iz = -14; iz <= 14; iz++) {
    let r: number
    if (iz > 6) r = 3.1 * Math.pow(Math.max(0, 1 - (iz - 6) / 8.8), 0.8)
    else if (iz < -6) r = 3.1 - 0.45 * (-6 - iz) / 8
    else r = 3.1
    const rx = Math.max(0.8, r * 1.2)
    const ry = Math.max(0.6, r * 0.8)
    for (let ix = -4; ix <= 4; ix++) {
      for (let iy = -3; iy <= 3; iy++) {
        const dx = ix
        const dy = iy - 0.5
        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 1) continue
        let c: readonly number[] = dy > 0.9 ? COL_TOP : dy > -0.5 ? COL_MID : COL_DARK
        if (iz >= 13) c = COL_DEEP
        if (iz === -11 || iz === -10) c = COL_ACCENT
        put(ix, iy, iz, c, dx / (rx * rx), dy / (ry * ry), iz > 8 ? (iz - 8) * 0.15 : 0)
      }
    }
  }
  for (let iz = 1; iz <= 9; iz++) {
    for (let ix = -2; ix <= 2; ix++) {
      for (let iy = 2; iy <= 5; iy++) {
        const ex = ix / 1.9
        const ez = (iz - 4.6) / 3.8
        const ey = (iy - 2.0) / 2.5
        if (ex * ex + ez * ez + ey * ey > 1) continue
        const c = iy >= 4 && iz >= 4 ? COL_GLASS_HI : COL_GLASS
        put(ix, iy, iz, c, ex, ey, ez)
      }
    }
  }
  for (const s of [-1, 1]) {
    for (let iz = 1; iz <= 5; iz++) {
      for (let iy = -1; iy <= 0; iy++) put(s * 4, iy, iz, COL_DEEP, s, 0, 0)
    }
  }
  for (let iz = -9; iz <= 4; iz++) {
    const t = clamp((4 - iz) / 13, 0, 1)
    const half = 3 + t * 10.2
    for (let ix = -13; ix <= 13; ix++) {
      const ax = Math.abs(ix)
      if (ax > half || ax < 2) continue
      const c = ax > half - 1.6 ? COL_ACCENT : COL_TOP
      put(ix, -1, iz, c, 0, 1, 0)
      if (ax <= half * 0.72 && ix % 2 === 0) put(ix, 0, iz, COL_MID, 0, 1, 0)
    }
  }
  for (let iz = -15; iz <= -11; iz++) {
    const t = (-11 - iz) / 4
    const half = 2.4 + t * 6.4
    for (let ix = -8; ix <= 8; ix++) {
      const ax = Math.abs(ix)
      if (ax > half || ax < 1) continue
      put(ix, -1, iz, ax > half - 1.4 ? COL_ACCENT : COL_MID, 0, 1, 0)
    }
  }
  for (const s of [-1, 1]) {
    for (let k = 0; k <= 6; k++) {
      const y = 2 + k
      const ix = Math.round(s * (1.8 + k * 0.45))
      const zFront = Math.floor(-9.2 - k * 0.6)
      for (let iz = -15; iz <= zFront; iz++) put(ix, y, iz, k >= 5 ? COL_ACCENT : COL_TOP, s * 0.8, 0.4, 0)
    }
  }
  for (const s of [-1, 1]) {
    const cxs = s * 1.7
    for (let iz = -16; iz <= -15; iz++) {
      for (let ix = -4; ix <= 4; ix++) {
        for (let iy = -2; iy <= 1; iy++) {
          const ddx = ix - cxs
          const ddy = iy + 0.4
          const d2 = ddx * ddx + ddy * ddy
          if (d2 > 1.7 * 1.7) continue
          put(ix, iy, iz, iz === -16 && d2 <= 0.9 ? COL_NOZZLE_IN : COL_NOZZLE, ddx, ddy, -1)
        }
      }
    }
  }
  return [...map.values()]
}

function makeCloudSprite(rnd: () => number): Int8Array {
  const s = new Int8Array(SPR_W * SPR_H)
  const blobs: number[][] = []
  const n = 4 + Math.floor(rnd() * 3)
  for (let i = 0; i < n; i++) {
    blobs.push([5 + rnd() * (SPR_W - 10), 6.2 + rnd() * 2.6, 4.5 + rnd() * 5, 2.6 + rnd() * 2.4])
  }
  const mask = new Uint8Array(SPR_W * SPR_H)
  let topAll = SPR_H
  let botAll = 0
  for (let y = 0; y < SPR_H; y++) {
    for (let x = 0; x < SPR_W; x++) {
      let inside = false
      for (const bl of blobs) {
        const ex = (x + 0.5 - bl[0]) / bl[2]
        const ey = (y + 0.5 - bl[1]) / bl[3]
        if (ex * ex + ey * ey <= 1) {
          inside = true
          break
        }
      }
      if (!inside) continue
      mask[y * SPR_W + x] = 1
      if (y < topAll) topAll = y
      if (y > botAll) botAll = y
    }
  }
  const span = Math.max(1, botAll - topAll)
  for (let y = topAll; y <= botAll; y++) {
    for (let x = 0; x < SPR_W; x++) {
      if (!mask[y * SPR_W + x]) continue
      const t = (y - topAll) / span + (rnd() - 0.5) * 0.12
      const v = t < 0.36 ? 1 : t < 0.72 ? 2 : 3
      s[y * SPR_W + x] = v
    }
  }
  return s
}

const CHUTE_W = 29
const CHUTE_H = 24

function makeParachuteSprite(): Int8Array {
  const s = new Int8Array(CHUTE_W * CHUTE_H)
  const px = (x: number, y: number, v: number) => {
    if (x < 0 || x >= CHUTE_W || y < 0 || y >= CHUTE_H) return
    s[y * CHUTE_W + x] = v
  }
  const cx = 14
  const radius = 13
  for (let y = 0; y <= 8; y++) {
    const t = (8 - y) / 9
    const half = radius * Math.sqrt(Math.max(0, 1 - t * t))
    const x0 = Math.round(cx - half)
    const x1 = Math.round(cx + half)
    for (let x = x0; x <= x1; x++) {
      const stripe = Math.floor((x + 1) / 3) % 2 === 0
      px(x, y, stripe ? 1 : 2)
    }
  }
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / Math.max(1, steps))
      const y = Math.round(y0 + ((y1 - y0) * i) / Math.max(1, steps))
      if (!s[y * CHUTE_W + x]) px(x, y, 3)
    }
  }
  line(2, 8, 12, 15)
  line(8, 8, 13, 15)
  line(20, 8, 15, 15)
  line(26, 8, 15, 15)
  px(13, 14, 4)
  px(14, 14, 4)
  px(12, 15, 3)
  px(13, 15, 3)
  px(14, 15, 3)
  px(15, 15, 3)
  px(12, 16, 3)
  px(13, 16, 5)
  px(14, 16, 3)
  px(15, 16, 3)
  px(13, 17, 3)
  px(14, 17, 3)
  px(13, 18, 3)
  px(14, 18, 3)
  px(12, 19, 3)
  px(13, 19, 3)
  px(14, 19, 3)
  px(15, 19, 3)
  px(13, 20, 3)
  px(14, 20, 3)
  px(12, 21, 3)
  px(15, 21, 3)
  return s
}

const CHUTE_COLS: readonly number[][] = [
  [0, 0, 0],
  [230, 70, 70],
  [244, 246, 250],
  [38, 42, 54],
  [232, 190, 140],
  [255, 210, 90],
]

interface Sprite {
  w: number
  h: number
  data: Int8Array
  pal: readonly number[][]
  lod?: Sprite
}

function addLod(spr: Sprite): Sprite {
  const w = Math.ceil(spr.w / 2)
  const h = Math.ceil(spr.h / 2)
  const data = new Int8Array(w * h)
  for (let y = 0; y < spr.h; y++) {
    for (let x = 0; x < spr.w; x++) {
      const v = spr.data[y * spr.w + x]
      if (v) data[(y >> 1) * w + (x >> 1)] = v
    }
  }
  spr.lod = { w, h, data, pal: spr.pal }
  return spr
}

function spriteCanvas(w: number, h: number, pal: readonly number[][]) {
  const data = new Int8Array(w * h)
  const set = (x: number, y: number, c: number) => {
    if (x >= 0 && x < w && y >= 0 && y < h) data[y * w + x] = c
  }
  const rect = (x0: number, y0: number, x1: number, y1: number, c: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, c)
  }
  const spr: Sprite = { w, h, data, pal }
  return { spr, set, rect }
}

function buildTurbines(): Sprite[] {
  const pal: number[][] = [[0, 0, 0], [206, 214, 224], [150, 164, 182], [64, 70, 84], [138, 138, 134], [228, 98, 84]]
  const frames: Sprite[] = []
  for (let f = 0; f < 8; f++) {
    const { spr, set, rect } = spriteCanvas(21, 32, pal)
    for (let y = 10; y <= 31; y++) {
      set(10, y, 1)
      set(11, y, 1)
    }
    rect(9, 9, 12, 9, 3)
    rect(7, 30, 14, 31, 4)
    const a0 = (f / 8) * TAU
    for (let k = 0; k < 3; k++) {
      const a = a0 + (k * TAU) / 3
      for (let r = 2; r <= 9; r++) {
        const x = Math.round(10.5 + Math.cos(a) * r)
        const y = Math.round(9 + Math.sin(a) * r)
        set(x, y, 2)
        set(x + 1, y, 2)
        set(x, y + 1, 2)
        if (r === 9) set(x, y, 5)
      }
    }
    set(10, 9, 3)
    frames.push(addLod(spr))
  }
  return frames
}

function buildRadar(): Sprite[] {
  const palOff: number[][] = [[0, 0, 0], [92, 98, 110], [60, 66, 78], [128, 44, 42], [214, 218, 226], [170, 174, 182]]
  const palOn: number[][] = [[0, 0, 0], [92, 98, 110], [60, 66, 78], [255, 92, 78], [214, 218, 226], [255, 170, 150]]
  const make = (pal: number[][], on: boolean): Sprite => {
    const { spr, set, rect } = spriteCanvas(11, 36, pal)
    rect(1, 32, 9, 35, 2)
    for (let y = 8; y <= 35; y++) {
      const t = (y - 8) / 27
      const half = Math.round(lerp(1, 4, t))
      set(5 - half, y, 1)
      set(5 + half, y, 1)
      if ((y - 8) % 4 === 0) {
        const c = (y - 8) % 8 === 0 ? 4 : 1
        for (let x = 5 - half; x <= 5 + half; x++) set(x, y, c)
      }
    }
    rect(1, 7, 9, 7, 2)
    rect(4, 1, 6, 6, 1)
    rect(2, 3, 8, 3, 4)
    set(2, 2, 4)
    set(8, 2, 4)
    set(2, 4, 4)
    set(8, 4, 4)
    set(5, 3, 1)
    rect(4, 0, 6, 0, on ? 3 : 2)
    if (on) {
      set(3, 0, 5)
      set(7, 0, 5)
    }
    return spr
  }
  return [addLod(make(palOff, false)), addLod(make(palOn, true))]
}

function buildCarrierVoxels(): Voxel[] {
  const map = new Map<number, Voxel>()
  const put = (x: number, y: number, z: number, c: readonly number[], nx: number, ny: number, nz: number) => {
    const len = Math.hypot(nx, ny, nz) || 1
    const key = (x + 32) + (y + 32) * 64 + (z + 32) * 4096
    map.set(key, { x, y, z, nx: nx / len, ny: ny / len, nz: nz / len, r: c[0], g: c[1], b: c[2] })
  }
  const HULL_BOT = [88, 96, 110]
  const HULL_MID = [116, 124, 140]
  const HULL_TOP = [146, 154, 168]
  const SHADOW = [62, 70, 84]
  const DECK = [194, 201, 211]
  const DECK_HI = [212, 218, 226]
  const MARK = [246, 248, 251]
  const RUNWAY = [226, 232, 239]
  const ISLAND = [166, 174, 190]
  const BRIDGE = [212, 218, 226]
  const DARK = [70, 78, 94]
  const hullHalf = (z: number): number => {
    if (z > 14) return Math.max(1, Math.round(7 - (z - 14) * 0.75))
    if (z < -18) return Math.max(1, Math.round(7 - (-18 - z) * 1.1))
    return 7
  }
  for (let z = -22; z <= 22; z++) {
    const hh = hullHalf(z)
    const dh = hh + 1
    for (let y = 0; y <= 2; y++) {
      const c = y === 0 ? HULL_BOT : y === 1 ? HULL_MID : HULL_TOP
      put(-hh, y, z, c, -1, 0, 0)
      put(hh, y, z, c, 1, 0, 0)
    }
    put(-dh, 3, z, SHADOW, -1, 0, 0)
    put(dh, 3, z, SHADOW, 1, 0, 0)
    for (let x = -dh; x <= dh; x++) {
      const ax = Math.abs(x)
      let c = DECK
      if (ax === dh) c = MARK
      else if (ax === dh - 1) c = DECK_HI
      else if (ax === 3 && Math.abs(z) <= 18) c = RUNWAY
      else if (x === 0 && Math.abs(z) <= 16 && Math.abs(z) % 5 < 3) c = MARK
      else if ((z === -17 || z === 17) && ax <= dh - 2) c = MARK
      else if (z >= 6 && z <= 10 && x >= -5 && x <= -2) c = DECK_HI
      put(x, 4, z, c, 0, 1, 0)
    }
  }
  for (let y = 5; y <= 6; y++) {
    for (let z = 2; z <= 11; z++) {
      for (let x = 2; x <= 5; x++) {
        const top = y === 6
        const edge = x === 2 || x === 5 || z === 2 || z === 11
        if (!top && !edge) continue
        const nx = x === 2 ? -1 : x === 5 ? 1 : 0
        const nz = z === 2 ? -1 : z === 11 ? 1 : 0
        put(x, y, z, ISLAND, top ? 0 : nx, top ? 1 : 0, top ? 0 : nz)
      }
    }
  }
  for (let y = 7; y <= 8; y++) {
    for (let z = 4; z <= 8; z++) {
      for (let x = 2; x <= 4; x++) {
        const top = y === 8
        const edge = x === 2 || x === 4 || z === 4 || z === 8
        if (!top && !edge) continue
        const nx = x === 2 ? -1 : x === 4 ? 1 : 0
        const nz = z === 4 ? -1 : z === 8 ? 1 : 0
        const win = z === 8 && y === 7 && x === 3
        put(x, y, z, win ? DARK : BRIDGE, top ? 0 : nx, top ? 1 : 0, top ? 0 : nz)
      }
    }
  }
  put(4, 7, 9, DARK, 1, 0, 0)
  put(4, 8, 9, DARK, 0, 1, 0)
  put(3, 9, 6, DARK, 0, 0, 1)
  put(3, 10, 6, DARK, 0, 0, 1)
  put(2, 10, 6, ISLAND, -1, 0, 0)
  put(4, 10, 6, ISLAND, 1, 0, 0)
  put(3, 11, 6, BRIDGE, 0, 1, 0)
  return [...map.values()]
}

function buildTreeSpr(w: number, h: number, cx: number, cy: number, rx: number, ry: number, trunk: boolean): Sprite {
  const pal: number[][] = [[0, 0, 0], [116, 182, 94], [78, 154, 82], [48, 114, 68], [92, 64, 42]]
  const { spr, set } = spriteCanvas(w, h, pal)
  if (trunk) {
    const tx = Math.round(cx - 0.5)
    const y0 = Math.max(0, Math.round(cy + ry - 1))
    for (let y = y0; y < h; y++) set(tx, y, 4)
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ex = (x + 0.5 - cx) / rx
      const ey = (y + 0.5 - cy) / ry
      const d2 = ex * ex + ey * ey
      if (d2 > 1) continue
      const n = ((x * 13 + y * 7) % 5) / 5
      if (d2 > 0.8 && n < 0.35) continue
      const lv = -ey * 0.65 - ex * 0.25 + (n - 0.5) * 0.55
      const c = lv > 0.2 ? 1 : lv > -0.22 ? 2 : 3
      set(x, y, c)
    }
  }
  return addLod(spr)
}

function buildTrees(): Sprite[] {
  return [
    buildTreeSpr(13, 13, 6.5, 5.6, 6.1, 5.3, true),
    buildTreeSpr(11, 16, 5.5, 5.4, 5.1, 5.4, true),
    buildTreeSpr(13, 10, 6.5, 5.2, 6.2, 4.6, false),
  ]
}

interface Basis {
  fx: number
  fy: number
  fz: number
  rx: number
  ry: number
  rz: number
  ux: number
  uy: number
  uz: number
}

function jetBasis(yaw: number, pitch: number, roll: number): Basis {
  const sy = Math.sin(yaw)
  const cy = Math.cos(yaw)
  const sp = Math.sin(pitch)
  const cp = Math.cos(pitch)
  const sr = Math.sin(roll)
  const cr = Math.cos(roll)
  const fx = sy * cp
  const fy = sp
  const fz = cy * cp
  const u1x = -sy * sp
  const u1y = cp
  const u1z = -cy * sp
  const rhx = cy
  const rhz = -sy
  return {
    fx, fy, fz,
    rx: rhx * cr - u1x * sr,
    ry: -u1y * sr,
    rz: rhz * cr - u1z * sr,
    ux: u1x * cr + rhx * sr,
    uy: u1y * cr,
    uz: u1z * cr + rhz * sr,
  }
}

interface TrailPt {
  x: number
  y: number
  z: number
  t: number
}

interface Cloud {
  x: number
  y: number
  z: number
  size: number
  sp: number
}

interface Enemy {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  roll: number
  speed: number
  hp: number
  alive: boolean
  fireCd: number
  wx: number
  wz: number
  wpAlt: number
  bias: number
  slot: number
  range: number
  breakT: number
  altBias: number
  elite: boolean
}

interface Bullet {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
  friendly: boolean
  homing: number
}

interface Particle {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  life: number
  max: number
  size: number
  r: number
  g: number
  b: number
}

interface Pilot {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  yaw: number
  active: boolean
  landed: boolean
  landT: number
  chuteT: number
}

interface Structure {
  kind: number
  x: number
  y: number
  z: number
  phase: number
}

interface Boat {
  x: number
  z: number
  vx: number
  vz: number
  yaw: number
  phase: number
}

interface Tree {
  x: number
  y: number
  z: number
  phase: number
  variant: number
}

interface Flock {
  cx: number
  cz: number
  alt: number
  radius: number
  speed: number
  count: number
  phase: number
}

interface RawBuf {
  w: number
  h: number
  pad: number
  buf: Uint32Array
  zbuf: Uint16Array
}

const SUN_YAW = 0.85
const SUN_PITCH = 0.52
const SUN_HX = Math.sin(SUN_YAW) * Math.cos(SUN_PITCH)
const SUN_HY = Math.sin(SUN_PITCH)
const SUN_HZ = Math.cos(SUN_YAW) * Math.cos(SUN_PITCH)
const SUN_NX = SUN_HX / Math.hypot(SUN_HX, SUN_HZ)
const SUN_NZ = SUN_HZ / Math.hypot(SUN_HX, SUN_HZ)
const LIGHT_X = -0.45
const LIGHT_Y = 0.78
const LIGHT_Z = 0.44
const ENEMY_COUNT = 8
const PLAYER_HP = 3
const TOP_BACK = 105
const TOP_UP = 105
const TOP_PITCH = -Math.atan2(TOP_UP, TOP_BACK)

export class Game {
  world: World
  voxels: Voxel[]
  enemyVoxels: Voxel[]
  eliteVoxels: Voxel[]
  carrierVoxels: Voxel[]
  sprites: Int8Array[]
  chuteSprite: Int8Array
  clouds: Cloud[]
  enemies: Enemy[] = []
  bullets: Bullet[] = []
  particles: Particle[] = []
  pilot: Pilot = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, active: false, landed: false, landT: 0, chuteT: 0 }
  jet = { x: 0, y: 150, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 150 }
  cam = { x: 0, y: 170, z: -60, yaw: 0, pitch: 0, roll: 0 }
  camMode: CamMode = 0
  phase: Phase = 'ready'
  reason = ''
  score = 0
  kills = 0
  wave = 1
  waveNeed = 3
  waveKills = 0
  wavePending = 0
  nextSpawnAt = 0
  waveClearAt = 0
  jetsLeft = 3
  clock = 0
  hp = PLAYER_HP
  maxHp = PLAYER_HP
  invuln = 0
  hurtFlash = 0
  fireCd = 0
  targetEnemy = -1
  events: string[] = []
  private rnd: () => number
  private raw: RawBuf | null = null
  private trails: TrailPt[][] = [[], []]
  private trailAcc = 0
  private voxOrder: number[] = []
  private vx: Float32Array = new Float32Array(VOX_MAX * 4)
  private vsx: Float32Array = new Float32Array(VOX_MAX * 4)
  private vsy: Float32Array = new Float32Array(VOX_MAX * 4)
  private vcol: Uint32Array = new Uint32Array(VOX_MAX * 4)
  private startSpot = { x: 0, z: 0, yaw: 0 }
  private turbineSprites: Sprite[]
  private radarSprites: Sprite[]
  private treeSprites: Sprite[]
  private structures: Structure[] = []
  private boats: Boat[] = []
  private trees: Tree[] = []
  private flocks: Flock[] = []
  private propRnd: () => number

  constructor(seed = 20261219) {
    this.world = new World(seed)
    this.voxels = buildJet(PAL_PLAYER)
    this.enemyVoxels = buildJet(PAL_ENEMY)
    this.eliteVoxels = buildJet(PAL_ELITE)
    this.carrierVoxels = buildCarrierVoxels()
    this.chuteSprite = makeParachuteSprite()
    this.turbineSprites = buildTurbines()
    this.radarSprites = buildRadar()
    this.treeSprites = buildTrees()
    this.propRnd = mulberry32(seed ^ 0x7f4a7c15)
    const rnd = mulberry32(seed ^ 0x9e3779b9)
    this.rnd = mulberry32(seed ^ 0x51ab3c7)
    this.sprites = [0, 1, 2, 3].map(() => makeCloudSprite(rnd))
    this.clouds = []
    for (let i = 0; i < 54; i++) {
      this.clouds.push({
        x: rnd() * WORLD,
        y: 400 + rnd() * 340,
        z: rnd() * WORLD,
        size: 200 + rnd() * 340,
        sp: Math.floor(rnd() * 4),
      })
    }
    this.findStart()
    this.resetJet()
    this.resetCamera()
    this.buildProps()
    for (let i = 0; i < ENEMY_COUNT; i++) {
      this.enemies.push({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 128, hp: 3, alive: false, fireCd: 1, wx: 0, wz: 0, wpAlt: 150, bias: 0, slot: i, range: 200, breakT: 0, altBias: 0, elite: false })
    }
    this.startWave()
  }

  private buildProps(): void {
    const rnd = this.propRnd
    const cx = this.startSpot.x
    const cz = this.startSpot.z
    const world = this.world
    const place = (kind: number, tries: number, ok: (h: number, x: number, z: number) => boolean, minSpace: number): void => {
      for (let t = 0; t < tries; t++) {
        const a = rnd() * TAU
        const r = 150 + rnd() * 1150
        const x = cx + Math.sin(a) * r
        const z = cz + Math.cos(a) * r
        const h = world.heightAt(x, z)
        if (!ok(h, x, z)) continue
        let okSpace = true
        for (const st of this.structures) {
          const dx = st.x - x
          const dz = st.z - z
          if (dx * dx + dz * dz < minSpace * minSpace) {
            okSpace = false
            break
          }
        }
        if (!okSpace) continue
        this.structures.push({ kind, x, y: h, z, phase: rnd() * TAU })
        return
      }
    }
    for (let i = 0; i < 4; i++) place(1, 300, (h) => h > 20 && h < 190, 130)
    for (let i = 0; i < 7; i++) place(2, 260, (h) => h > 12 && h < 165, 95)
    for (let t = 0, placed = 0; t < 220 && placed < 6; t++) {
      const x = rnd() * WORLD
      const z = rnd() * WORLD
      const h = world.heightAt(x, z)
      if (h < 35 || h > 190) continue
      let ok = true
      for (const st of this.structures) {
        const dx = wrapDelta(st.x - x)
        const dz = wrapDelta(st.z - z)
        if (dx * dx + dz * dz < 140 * 140) {
          ok = false
          break
        }
      }
      if (!ok) continue
      this.structures.push({ kind: t % 3 === 0 ? 1 : 2, x, y: h, z, phase: rnd() * TAU })
      placed++
    }
    this.trees = []
    const placeTree = (x: number, z: number): void => {
      const h = world.heightAt(x, z)
      if (h < 4 || h > 192) return
      const hx = world.heightAt(x + 14, z) - world.heightAt(x - 14, z)
      const hz = world.heightAt(x, z + 14) - world.heightAt(x, z - 14)
      if (Math.hypot(hx, hz) / 28 > 0.85) return
      this.trees.push({ x, y: h, z, phase: rnd() * TAU, variant: Math.floor(rnd() * 3) })
    }
    for (let t = 0; t < 1500 && this.trees.length < 480; t++) {
      const a = rnd() * TAU
      const r = Math.sqrt(rnd()) * 1300
      placeTree(cx + Math.sin(a) * r, cz + Math.cos(a) * r)
    }
    for (let t = 0; t < 1000 && this.trees.length < 660; t++) {
      placeTree(rnd() * WORLD, rnd() * WORLD)
    }
    for (let t = 0; t < 260 && this.boats.length < 3; t++) {
      const a = rnd() * TAU
      const r = 420 + rnd() * 1300
      const x = cx + Math.sin(a) * r
      const z = cz + Math.cos(a) * r
      if (world.heightAt(x, z) > -12) continue
      let ok = true
      for (const b of this.boats) {
        const dx = b.x - x
        const dz = b.z - z
        if (dx * dx + dz * dz < 210 * 210) {
          ok = false
          break
        }
      }
      if (!ok) continue
      const hd = rnd() * TAU
      const sp = 4 + rnd() * 5
      this.boats.push({
        x: ((x % WORLD) + WORLD) % WORLD,
        z: ((z % WORLD) + WORLD) % WORLD,
        vx: Math.sin(hd) * sp,
        vz: Math.cos(hd) * sp,
        yaw: hd,
        phase: rnd() * TAU,
      })
    }
    for (let t = 0; t < 220 && this.flocks.length < 2; t++) {
      const a = rnd() * TAU
      const r = 250 + rnd() * 900
      const x = cx + Math.sin(a) * r
      const z = cz + Math.cos(a) * r
      const h = world.heightAt(x, z)
      if (h < 15 || h > 170) continue
      let ok = true
      for (const f of this.flocks) {
        const dx = f.cx - x
        const dz = f.cz - z
        if (dx * dx + dz * dz < 420 * 420) {
          ok = false
          break
        }
      }
      if (!ok) continue
      this.flocks.push({
        cx: x,
        cz: z,
        alt: h + 72 + rnd() * 45,
        radius: 110 + rnd() * 100,
        speed: (rnd() < 0.5 ? 1 : -1) * (0.35 + rnd() * 0.3),
        count: 5,
        phase: rnd() * TAU,
      })
    }
  }

  private updateProps(dt: number): void {
    for (const b of this.boats) {
      b.x = (((b.x + b.vx * dt) % WORLD) + WORLD) % WORLD
      b.z = (((b.z + b.vz * dt) % WORLD) + WORLD) % WORLD
    }
  }

  private findStart(): void {
    let bestX = WORLD * 0.5
    let bestZ = WORLD * 0.5
    let bestYaw = 0
    let bestScore = -1e9
    for (let r = 1; r <= 34; r++) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU + r * 0.5
        const x = WORLD * 0.5 + Math.cos(a) * r * 52
        const z = WORLD * 0.5 + Math.sin(a) * r * 52
        if (this.world.heightAt(x, z) > -15) continue
        for (let m = 0; m < 16; m++) {
          const ya = (m / 16) * TAU
          const h250 = this.world.heightAt(x + Math.sin(ya) * 250, z + Math.cos(ya) * 250)
          const h460 = this.world.heightAt(x + Math.sin(ya) * 460, z + Math.cos(ya) * 460)
          const hk = this.world.heightAt(x + Math.sin(ya) * 760 + Math.cos(ya) * 420, z + Math.cos(ya) * 760 - Math.sin(ya) * 420)
          const sc = Math.min(hk, 140) * 0.6 - Math.max(0, h250 + 4) * 2.5 - Math.max(0, h460 + 4) * 2.5 - r * 0.3
          if (sc > bestScore) {
            bestScore = sc
            bestX = x
            bestZ = z
            bestYaw = ya
          }
        }
      }
    }
    this.startSpot = { x: bestX, z: bestZ, yaw: bestYaw }
  }

  private resetCamera(): void {
    const j = this.jet
    const b = jetBasis(j.yaw, j.pitch, j.roll)
    if (this.camMode === 1) {
      this.cam.x = j.x + b.rx * 0 + b.ux * 3.4 + b.fx * 3
      this.cam.y = j.y + b.uy * 3.4 + b.fy * 3
      this.cam.z = j.z + b.uz * 3.4 + b.fz * 3
      this.cam.yaw = j.yaw
      this.cam.pitch = j.pitch
      this.cam.roll = clamp(j.roll * 0.35, -CHASE_ROLL_MAX, CHASE_ROLL_MAX)
      return
    }
    if (this.camMode === 2) {
      this.cam.x = j.x - Math.sin(j.yaw) * TOP_BACK
      this.cam.y = j.y + TOP_UP
      this.cam.z = j.z - Math.cos(j.yaw) * TOP_BACK
      this.cam.yaw = j.yaw
      this.cam.pitch = TOP_PITCH
      this.cam.roll = 0
      return
    }
    this.cam.x = j.x - Math.sin(j.yaw) * 56
    this.cam.y = j.y + 20
    this.cam.z = j.z - Math.cos(j.yaw) * 56
    this.cam.yaw = j.yaw
    this.cam.pitch = -0.13
    this.cam.roll = 0
  }

  private resetJet(): void {
    const j = this.jet
    j.x = this.startSpot.x
    j.z = this.startSpot.z
    j.y = 152
    j.yaw = this.startSpot.yaw
    j.pitch = 0
    j.roll = 0
    j.speed = 150
    this.trails = [[], []]
  }

  start(): void {
    this.resetJet()
    this.phase = 'flying'
    this.reason = ''
    this.score = 0
    this.kills = 0
    this.wave = 1
    this.jetsLeft = 3
    this.hp = PLAYER_HP
    this.invuln = 1.8
    this.hurtFlash = 0
    this.fireCd = 0
    this.targetEnemy = -1
    this.bullets = []
    this.particles = []
    this.pilot.active = false
    this.waveClearAt = 0
    this.startWave()
    this.events.push('start')
  }

  restart(): void {
    this.start()
  }

  cycleCam(): void {
    this.camMode = ((this.camMode + 1) % 3) as CamMode
  }

  private maxAlive(): number {
    return Math.min(ENEMY_COUNT, 4 + this.wave)
  }

  private startWave(): void {
    for (const e of this.enemies) {
      e.alive = false
      e.slot = -1
    }
    this.waveNeed = 4 + this.wave
    this.waveKills = 0
    const initial = Math.min(this.waveNeed, this.maxAlive())
    for (let i = 0; i < initial; i++) this.spawnEnemy(this.enemies[i])
    this.wavePending = this.waveNeed - initial
    this.nextSpawnAt = this.clock + 1.4
    this.waveClearAt = 0
  }

  drainEvents(): string[] {
    const e = this.events
    this.events = []
    return e
  }

  hud(): HudInfo {
    let alive = 0
    for (const e of this.enemies) if (e.alive) alive++
    return {
      phase: this.phase,
      reason: this.reason,
      cam: this.camMode,
      score: this.score,
      wave: this.wave,
      kills: this.kills,
      enemies: alive + this.wavePending,
      speed: Math.round(this.jet.speed * 2.1),
      alt: Math.round(this.phase === 'eject' ? this.pilot.y : this.jet.y),
      hp: this.hp,
      maxHp: this.maxHp,
      jets: this.jetsLeft,
    }
  }

  private eliteChance(): number {
    return clamp((this.wave - 2) * 0.07 + this.clock * 0.0025, 0, 0.6)
  }

  private spawnEnemy(e: Enemy): void {
    const rnd = this.rnd
    const elite = rnd() < this.eliteChance()
    e.elite = elite
    const flying = this.phase === 'flying'
    const bx = flying ? this.jet.x : this.startSpot.x
    const bz = flying ? this.jet.z : this.startSpot.z
    const by = flying ? this.jet.y : 160
    const byaw = flying ? this.jet.yaw : this.startSpot.yaw
    const order = [3, 4, 2, 5, 1, 6, 0, 7]
    let slot = order[0]
    for (const cand of order) {
      if (!this.enemies.some(o => o !== e && o.alive && o.slot === cand)) {
        slot = cand
        break
      }
    }
    e.slot = slot
    const altChoices = [-125, -80, -40, 45, 90, 135, -100, 65]
    e.altBias = altChoices[slot % altChoices.length] + (rnd() - 0.5) * 24
    for (let tries = 0; tries < 12; tries++) {
      const a = byaw + (rnd() - 0.5) * 1.15
      const r = 560 + rnd() * 300
      const x = bx + Math.sin(a) * r
      const z = bz + Math.cos(a) * r
      const gh = Math.max(this.world.heightAt(x, z), SEA)
      const y = clamp(Math.max(gh + 50, by + e.altBias * 0.85 + (rnd() - 0.5) * 30), 45, 430)
      if (y < gh + 35) continue
      e.x = x
      e.z = z
      e.y = y
      const toPlayer = Math.atan2(bx - x, bz - z)
      e.yaw = wrapAngle(toPlayer + (rnd() < 0.5 ? 1 : -1) * (1.15 + rnd() * 0.9))
      e.pitch = 0
      e.roll = 0
      e.bias = rnd() * 22
      e.range = (130 + (slot % 4) * 85 + Math.min(80, (this.wave - 1) * 8)) * (elite ? 0.8 : 1)
      e.breakT = elite ? rnd() * 0.8 : rnd() * 1.6
      e.speed = 150 + Math.min(20, (this.wave - 1) * 3) + (elite ? 30 : 0)
      e.hp = elite ? 6 : 3
      e.alive = true
      e.fireCd = (1.0 + rnd() * 1.2) * (elite ? 0.6 : 1)
      e.wx = x
      e.wz = z
      e.wpAlt = y
      return
    }
    e.x = bx + Math.sin(byaw) * 640
    e.z = bz + Math.cos(byaw) * 640
    e.y = clamp(by, 160, 300)
    e.yaw = wrapAngle(byaw + 1.4)
    e.pitch = 0
    e.roll = 0
    e.bias = 10
    e.range = elite ? 176 : 220
    e.breakT = 1
    e.altBias = 40
    e.speed = 150 + Math.min(20, (this.wave - 1) * 3) + (elite ? 30 : 0)
    e.hp = elite ? 6 : 3
    e.alive = true
    e.fireCd = elite ? 1.2 : 2
    e.wx = e.x
    e.wz = e.z
    e.wpAlt = e.y
  }

  private explode(x: number, y: number, z: number, count: number, scale: number): void {
    const cols: readonly number[][] = [
      [255, 252, 216],
      [255, 220, 120],
      [255, 156, 64],
      [242, 98, 46],
      [168, 156, 140],
    ]
    for (let i = 0; i < count; i++) {
      const a = this.rnd() * TAU
      const up = this.rnd() * 2 - 1
      const sp = (14 + this.rnd() * 46) * scale
      const horiz = Math.sqrt(Math.max(0, 1 - up * up))
      const ci = Math.min(cols.length - 1, Math.floor(Math.pow(this.rnd(), 1.8) * cols.length))
      const life = 0.4 + this.rnd() * 0.55
      const c = cols[ci]
      this.particles.push({
        x, y, z,
        vx: Math.cos(a) * horiz * sp,
        vy: up * sp * 0.8 + 10 * scale,
        vz: Math.sin(a) * horiz * sp,
        life,
        max: life,
        size: 1.8 + this.rnd() * 2.4 * scale,
        r: c[0],
        g: c[1],
        b: c[2],
      })
    }
  }

  private updateParticles(dt: number): void {
    const ps = this.particles
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i]
      p.life -= dt
      if (p.life <= 0) {
        ps.splice(i, 1)
        continue
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      p.vy -= 30 * dt
      const drag = Math.max(0, 1 - 1.1 * dt)
      p.vx *= drag
      p.vy *= drag
      p.vz *= drag
    }
  }

  private startEject(reason: string): void {
    if (this.phase !== 'flying') return
    this.phase = 'eject'
    this.reason = ''
    this.targetEnemy = -1
    this.events.push('eject')
    const j = this.jet
    const p = this.pilot
    p.x = j.x
    p.y = Math.max(j.y, Math.max(this.world.heightAt(j.x, j.z), SEA) + 7)
    p.z = j.z
    p.vx = Math.sin(j.yaw) * j.speed * 0.32
    p.vz = Math.cos(j.yaw) * j.speed * 0.32
    p.vy = 34
    p.yaw = j.yaw
    p.active = true
    p.landed = false
    p.landT = 0
    p.chuteT = 0
    this.bullets = []
    this.trails = [[], []]
    this.explode(p.x, p.y, p.z, 42, 1)
    void reason
  }

  private updateEject(dt: number, input: InputState): void {
    const p = this.pilot
    if (!p.active) return
    p.chuteT += dt
    if (!p.landed) {
      const steerX = clamp(input.x, -1, 1)
      const rx = Math.cos(p.yaw)
      const rz = -Math.sin(p.yaw)
      if (p.chuteT < 0.32) {
        p.vy -= 46 * dt
      } else {
        p.vy += (-42 - p.vy) * Math.min(1, dt * 3)
        p.vx += (rx * steerX * 22 - p.vx) * Math.min(1, dt * 1.6)
        p.vz += (rz * steerX * 22 - p.vz) * Math.min(1, dt * 1.6)
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      const surface = Math.max(this.world.heightAt(p.x, p.z), SEA) + 2
      if (p.y <= surface) {
        p.y = surface
        p.landed = true
        p.landT = 0
        p.vx = 0
        p.vy = 0
        p.vz = 0
        this.reason = 'landed'
        this.events.push('land')
      }
    } else {
      p.landT += dt
      if (p.landT > 1.15) this.respawnJet()
    }
  }

  private respawnJet(): void {
    const p = this.pilot
    const j = this.jet
    p.active = false
    this.jetsLeft--
    if (this.jetsLeft <= 0) {
      this.jetsLeft = 0
      this.phase = 'over'
      this.reason = 'downed'
      this.bullets = []
      this.targetEnemy = -1
      this.events.push('down')
      return
    }
    j.x = p.x
    j.z = p.z
    j.y = Math.max(p.y + 95, Math.max(this.world.heightAt(j.x, j.z), SEA) + 95)
    j.yaw = p.yaw
    j.pitch = 0.06
    j.roll = 0
    j.speed = 160
    this.hp = PLAYER_HP
    this.invuln = 2.6
    this.fireCd = 0
    this.hurtFlash = 0
    this.bullets = []
    this.trails = [[], []]
    this.phase = 'flying'
    this.reason = ''
    this.events.push('respawn')
  }

  private hitPlayer(): void {
    if (this.phase !== 'flying' || this.invuln > 0) return
    this.hp--
    this.invuln = 0.8
    this.hurtFlash = 0.35
    this.explode(this.jet.x, this.jet.y, this.jet.z, 8, 0.4)
    this.events.push('hurt')
    if (this.hp <= 0) {
      this.hp = 0
      this.startEject('shot')
    }
  }

  private killEnemy(e: Enemy): void {
    e.alive = false
    this.score += e.elite ? 600 : 250
    this.kills++
    this.waveKills++
    this.explode(e.x, e.y, e.z, e.elite ? 60 : 38, e.elite ? 1.35 : 1)
    this.events.push('kill')
    if (this.waveKills >= this.waveNeed) {
      this.score += this.wave * 150
      this.wave++
      this.waveClearAt = this.clock + 2.2
      this.hp = Math.min(this.maxHp, this.hp + 1)
      this.events.push('waveclear')
    }
  }

  private findTarget(): number {
    const j = this.jet
    const b = jetBasis(j.yaw, j.pitch, 0)
    let best = -1
    let bestDot = 0.972
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i]
      if (!e.alive) continue
      const dx = wrapDelta(e.x - j.x)
      const dy = e.y - j.y
      const dz = wrapDelta(e.z - j.z)
      const dist = Math.hypot(dx, dy, dz)
      if (dist < 20 || dist > 780) continue
      const dot = (dx * b.fx + dy * b.fy + dz * b.fz) / dist
      if (dot > bestDot) {
        bestDot = dot
        best = i
      }
    }
    return best
  }

  private firePlayer(): void {
    this.fireCd = 0.105
    const j = this.jet
    const b = jetBasis(j.yaw, j.pitch, j.roll)
    const nx = j.x + b.fx * 15
    const ny = j.y + b.fy * 15
    const nz = j.z + b.fz * 15
    let dx = b.fx
    let dy = b.fy
    let dz = b.fz
    const ti = this.targetEnemy
    if (ti >= 0) {
      const e = this.enemies[ti]
      if (e.alive) {
        const ex = wrapDelta(e.x - nx)
        const ey = e.y - ny
        const ez = wrapDelta(e.z - nz)
        const t = Math.hypot(ex, ey, ez) / 560
        const ecp = Math.cos(e.pitch)
        const ax = ex + Math.sin(e.yaw) * ecp * e.speed * t
        const ay = ey + Math.sin(e.pitch) * e.speed * t
        const az = ez + Math.cos(e.yaw) * ecp * e.speed * t
        const al = Math.hypot(ax, ay, az) || 1
        dx = ax / al
        dy = ay / al
        dz = az / al
      }
    }
    const spd = 560
    this.bullets.push({ x: nx, y: ny, z: nz, vx: dx * spd, vy: dy * spd, vz: dz * spd, life: 1.6, friendly: true, homing: ti })
    const rnd = this.rnd
    this.particles.push({ x: nx, y: ny, z: nz, vx: b.fx * 20, vy: b.fy * 20, vz: b.fz * 20, life: 0.08, max: 0.08, size: 4.2, r: 255, g: 244, b: 190 })
    for (let i = 0; i < 4; i++) {
      const a = rnd() * TAU
      const sp = 12 + rnd() * 22
      const life = 0.06 + rnd() * 0.08
      const hot = i < 2
      const ca = Math.cos(a) * sp * 0.6
      const sa = Math.sin(a) * sp * 0.6
      this.particles.push({
        x: nx, y: ny, z: nz,
        vx: b.fx * (30 + sp) + b.rx * ca + b.ux * sa,
        vy: b.fy * (30 + sp) + b.ry * ca + b.uy * sa,
        vz: b.fz * (30 + sp) + b.rz * ca + b.uz * sa,
        life,
        max: life,
        size: hot ? 2.4 + rnd() * 1.4 : 1.6 + rnd() * 1.2,
        r: 255,
        g: hot ? 232 : 176,
        b: hot ? 150 : 70,
      })
    }
    this.events.push('shoot')
  }

  private updateBullets(dt: number): void {
    const bs = this.bullets
    for (let i = bs.length - 1; i >= 0; i--) {
      const b = bs[i]
      b.life -= dt
      if (b.friendly && b.homing >= 0) {
        const e = this.enemies[b.homing]
        if (!e || !e.alive) {
          b.homing = -1
        } else {
          const spd = Math.hypot(b.vx, b.vy, b.vz) || 1
          const ex = wrapDelta(e.x - b.x)
          const ey = e.y - b.y
          const ez = wrapDelta(e.z - b.z)
          const tl = Math.hypot(ex, ey, ez) / spd
          const ecp = Math.cos(e.pitch)
          const lx = ex + Math.sin(e.yaw) * ecp * e.speed * tl
          const ly = ey + Math.sin(e.pitch) * e.speed * tl
          const lz = ez + Math.cos(e.yaw) * ecp * e.speed * tl
          const ll = Math.hypot(lx, ly, lz) || 1
          const tx = lx / ll
          const ty = ly / ll
          const tz = lz / ll
          const ux = b.vx / spd
          const uy = b.vy / spd
          const uz = b.vz / spd
          const ang = Math.acos(clamp(ux * tx + uy * ty + uz * tz, -1, 1))
          if (ang > 0.0001) {
            const k = Math.min(1, (9.5 * dt) / ang)
            let nx = ux + (tx - ux) * k
            let ny = uy + (ty - uy) * k
            let nz = uz + (tz - uz) * k
            const nl = Math.hypot(nx, ny, nz) || 1
            nx /= nl
            ny /= nl
            nz /= nl
            b.vx = nx * spd
            b.vy = ny * spd
            b.vz = nz * spd
          }
        }
      }
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.z += b.vz * dt
      let dead = b.life <= 0
      if (!dead) {
        const gh = Math.max(this.world.heightAt(b.x, b.z), SEA)
        if (b.y < gh) dead = true
      }
      if (!dead && b.friendly) {
        for (let ei = 0; ei < this.enemies.length; ei++) {
          const e = this.enemies[ei]
          if (!e.alive) continue
          const dx = wrapDelta(e.x - b.x)
          const dy = e.y - b.y
          const dz = wrapDelta(e.z - b.z)
          const hr = e.elite ? 20 : 16
          if (dx * dx + dy * dy + dz * dz < hr * hr) {
            dead = true
            e.hp--
            if (e.hp <= 0) {
              this.killEnemy(e)
            } else {
              this.explode(b.x, b.y, b.z, 6, 0.35)
              this.events.push('hit')
            }
            break
          }
        }
      } else if (!dead && !b.friendly && this.phase === 'flying' && this.invuln <= 0) {
        const j = this.jet
        const dx = j.x - b.x
        const dy = j.y - b.y
        const dz = j.z - b.z
        if (dx * dx + dy * dy + dz * dz < 8 * 8) {
          dead = true
          this.hitPlayer()
        }
      }
      if (dead) bs.splice(i, 1)
    }
  }

  private updateEnemies(dt: number): void {
    const rnd = this.rnd
    const j = this.jet
    const active = this.phase === 'flying'
    let aliveCount = 0
    for (const e of this.enemies) if (e.alive) aliveCount++
    if (active && this.waveClearAt === 0 && this.wavePending > 0 && aliveCount < this.maxAlive() && this.clock >= this.nextSpawnAt) {
      let slot: Enemy | null = null
      for (const e of this.enemies) {
        if (!e.alive) {
          slot = e
          break
        }
      }
      if (slot) {
        this.spawnEnemy(slot)
        this.wavePending--
        this.nextSpawnAt = this.clock + 1.3
      }
    }
    for (const e of this.enemies) {
      if (!e.alive) continue
      const dxp = wrapDelta(j.x - e.x)
      const dyp = j.y - e.y
      const dzp = wrapDelta(j.z - e.z)
      const d = Math.hypot(dxp, dyp, dzp)
      let tYaw = e.yaw
      let tPitch = 0
      const engage = active
      const enemyAhead = -(dxp * Math.sin(j.yaw) + dzp * Math.cos(j.yaw))
      const forwardX = Math.sin(j.yaw)
      const forwardZ = Math.cos(j.yaw)
      const rightX = Math.cos(j.yaw)
      const rightZ = -Math.sin(j.yaw)
      let sprint = 0
      let attackingNow = false
      if (engage) {
        const reposition = () => {
          e.breakT -= dt
          const lat = ((e.slot % 5) - 2) * 90 + Math.sin(this.clock * 0.4 + e.slot * 1.7) * 70
          const aheadDist = e.range + 520
          const tx = j.x + forwardX * aheadDist + rightX * lat
          const tz = j.z + forwardZ * aheadDist + rightZ * lat
          const tgh = Math.max(this.world.heightAt(tx, tz), SEA) + 50
          const ty = clamp(Math.max(j.y + e.altBias + Math.sin(this.clock * 0.7 + e.slot * 1.3) * 14, tgh), 70, 680)
          const ddx = tx - e.x
          const ddz = tz - e.z
          const hd = Math.hypot(ddx, ddz) || 1
          sprint = clamp(hd * 0.5, 0, 220)
          tYaw = Math.atan2(ddx, ddz)
          tPitch = clamp(Math.atan2(ty - e.y, hd), -0.6, 0.6)
          if (hd < 180 || e.breakT <= 0) e.breakT = 0
        }
        const minDist = Math.max(80, e.range * 0.55)
        if (e.breakT > 0) {
          reposition()
        } else if (enemyAhead > -40 && d > minDist) {
          attackingNow = true
          const leadT = Math.min(1.2, d / 330)
          const pcp = Math.cos(j.pitch)
          const pfx = Math.sin(j.yaw) * pcp
          const pfy = Math.sin(j.pitch)
          const pfz = Math.cos(j.yaw) * pcp
          const ax = dxp + pfx * j.speed * leadT
          const az = dzp + pfz * j.speed * leadT
          const gh2 = Math.max(this.world.heightAt(e.x, e.z), SEA)
          const pull = clamp((d - 170) / 190, 0, 1)
          const wantY = Math.max(j.y + e.altBias * pull * 0.25, gh2 + 42)
          const ay = (wantY - e.y) + pfy * j.speed * leadT
          tYaw = Math.atan2(ax, az)
          tPitch = clamp(Math.atan2(ay, Math.hypot(ax, az)), -0.85, 0.85)
          sprint = clamp((d - e.range) * 0.55, 0, e.elite ? 220 : 160) + (enemyAhead < -20 ? 60 : 0)
        } else {
          e.breakT = e.elite ? 1.2 + rnd() * 0.8 : 2.2 + rnd() * 1.2
          reposition()
        }
      } else {
        const wx = wrapDelta(e.wx - e.x)
        const wz = wrapDelta(e.wz - e.z)
        const hd = Math.hypot(wx, wz)
        if (hd < 90) {
          const a = rnd() * TAU
          const r = 300 + rnd() * 500
          e.wx = this.startSpot.x + Math.sin(a) * r
          e.wz = this.startSpot.z + Math.cos(a) * r
          e.wpAlt = 115 + rnd() * 130
        } else {
          tYaw = Math.atan2(wx, wz)
          tPitch = clamp(Math.atan2(e.wpAlt - e.y, hd), -0.4, 0.4)
        }
      }
      const aheadX = e.x + Math.sin(e.yaw) * 130
      const aheadZ = e.z + Math.cos(e.yaw) * 130
      const minY = Math.max(this.world.heightAt(aheadX, aheadZ), SEA) + 65
      if (e.y < minY) tPitch = Math.max(tPitch, 0.5)
      const gh = Math.max(this.world.heightAt(e.x, e.z), SEA)
      const err = wrapAngle(tYaw - e.yaw)
      const turn = e.elite ? clamp(err * 4.2, -1.95, 1.95) : clamp(err * 3.2, -1.65, 1.65)
      e.yaw = wrapAngle(e.yaw + turn * dt)
      const targetRoll = clamp(err * 1.2, -0.9, 0.9)
      e.roll += (targetRoll - e.roll) * Math.min(1, dt * 4)
      e.pitch += clamp(tPitch - e.pitch, -1.1 * dt, 1.1 * dt)
      const epc = Math.cos(e.pitch)
      const fwdX = Math.sin(e.yaw) * epc
      const fwdY = Math.sin(e.pitch)
      const fwdZ = Math.cos(e.yaw) * epc
      const spd = engage ? 142 + Math.min(14, (this.wave - 1) * 2) + e.bias * 0.4 + sprint + (e.elite ? 42 : 0) : 122
      e.speed += (spd - e.speed) * Math.min(1, dt * 1.5)
      e.x += fwdX * e.speed * dt
      e.y = clamp(e.y + fwdY * e.speed * dt, gh + 12, 680)
      e.z += fwdZ * e.speed * dt
      e.fireCd -= dt
      if (attackingNow && enemyAhead > -80 && d < 680 && e.fireCd <= 0 && this.invuln <= 0) {
        const bspd = 330
        const tl = d / bspd
        const jcp = Math.cos(j.pitch)
        const jfx = Math.sin(j.yaw) * jcp
        const jfy = Math.sin(j.pitch)
        const jfz = Math.cos(j.yaw) * jcp
        const lx = dxp + jfx * j.speed * tl
        const ly = dyp + jfy * j.speed * tl
        const lz = dzp + jfz * j.speed * tl
        const ll = Math.hypot(lx, ly, lz) || 1
        const aimX = lx / ll
        const aimY = ly / ll
        const aimZ = lz / ll
        const align = aimX * fwdX + aimY * fwdY + aimZ * fwdZ
        if (align > (e.elite ? 0.95 : 0.97)) {
          const jitter = e.elite ? 0.03 : 0.02
          const angles = e.elite ? [-0.075, 0, 0.075] : [0]
          const bspdE = e.elite ? 360 : bspd
          for (const ang of angles) {
            const ca = Math.cos(ang)
            const sa = Math.sin(ang)
            const rx = aimX * ca + aimZ * sa
            const rz = aimZ * ca - aimX * sa
            this.bullets.push({
              x: e.x + fwdX * 15,
              y: e.y + fwdY * 15,
              z: e.z + fwdZ * 15,
              vx: (rx + (rnd() - 0.5) * jitter) * bspdE,
              vy: (aimY + (rnd() - 0.5) * jitter) * bspdE,
              vz: (rz + (rnd() - 0.5) * jitter) * bspdE,
              life: 1.7,
              friendly: false,
              homing: -1,
            })
          }
          const baseCd = Math.max(0.55, 1.05 - (this.wave - 1) * 0.06)
          e.fireCd = e.elite ? Math.max(0.32, baseCd * 0.65) + rnd() * 0.45 : baseCd + rnd() * 0.9
        }
      }
    }
  }

  update(dt: number, input: InputState): void {
    dt = Math.min(dt, 0.05)
    this.clock += dt
    this.updateProps(dt)
    this.invuln = Math.max(0, this.invuln - dt)
    this.hurtFlash = Math.max(0, this.hurtFlash - dt)
    this.fireCd -= dt
    if (this.phase === 'over') {
      this.updateEnemies(dt)
      this.updateParticles(dt)
      this.updateCamera(dt)
      return
    }
    if (this.phase === 'eject') {
      this.updateEject(dt, input)
      this.updateEnemies(dt)
      this.updateParticles(dt)
      this.updateCamera(dt)
      return
    }
    const j = this.jet
    const active = this.phase === 'flying'
    let ix = active ? clamp(input.x, -1, 1) : 0
    let iy = active ? clamp(input.y, -1, 1) : 0
    if (input.invert) iy = -iy
    const mag = Math.hypot(ix, iy)
    if (mag < 0.09) {
      ix = 0
      iy = 0
    } else if (mag < 1) {
      const k = (mag - 0.09) / (mag * (1 - 0.09))
      ix *= k
      iy *= k
    }
    const boost = active && input.boost
    const targetRoll = ix * 0.88
    j.roll += (targetRoll - j.roll) * Math.min(1, dt * 6)
    j.yaw = wrapAngle(j.yaw + ix * 1.05 * dt)
    j.pitch = clamp(j.pitch + iy * 1.9 * dt, -1.25, 1.25)
    if (this.phase === 'ready') {
      j.pitch += (0 - j.pitch) * Math.min(1, dt * 2)
      j.roll += (0 - j.roll) * Math.min(1, dt * 2)
    }
    const targetSpeed = Math.max(90, (boost ? 250 : 150) - Math.sin(j.pitch) * 38)
    j.speed += (targetSpeed - j.speed) * Math.min(1, dt * (boost ? 0.9 : 1.4))
    const cpj = Math.cos(j.pitch)
    const fx = Math.sin(j.yaw) * cpj
    const fy = Math.sin(j.pitch)
    const fz = Math.cos(j.yaw) * cpj
    j.x += fx * j.speed * dt
    j.y += fy * j.speed * dt
    j.z += fz * j.speed * dt
    if (j.y > CEILING) {
      j.y = CEILING
      if (j.pitch > -0.1) j.pitch -= 0.7 * dt
    }
    const ground = Math.max(this.world.heightAt(j.x, j.z), SEA)
    if (active && j.y < ground + 4) {
      j.y = ground + 4
      this.startEject('crash')
      this.updateEnemies(dt)
      this.updateParticles(dt)
      this.updateCamera(dt)
      return
    }
    if (this.phase === 'ready' && j.y < ground + 26) j.y += (ground + 26 - j.y) * Math.min(1, dt * 3)
    if (active && this.phase === 'flying') {
      this.targetEnemy = this.findTarget()
      if (input.fire && this.fireCd <= 0) this.firePlayer()
      this.updateBullets(dt)
      if (this.waveClearAt > 0 && this.clock >= this.waveClearAt) {
        this.startWave()
        this.events.push('wave')
      }
    } else {
      this.targetEnemy = -1
    }
    this.updateEnemies(dt)
    this.updateParticles(dt)
    const basis = jetBasis(j.yaw, j.pitch, j.roll)
    this.trailAcc += dt
    if (this.trailAcc > 0.04) {
      this.trailAcc = 0
      for (let w = 0; w < 2; w++) {
        const s = w === 0 ? -1 : 1
        const lx = s * 12.6
        const tr = this.trails[w]
        tr.push({
          x: j.x + basis.rx * lx + basis.ux * -0.5 + basis.fx * -8,
          y: j.y + basis.ry * lx + basis.uy * -0.5 + basis.fy * -8,
          z: j.z + basis.rz * lx + basis.uz * -0.5 + basis.fz * -8,
          t: this.clock,
        })
        while (tr.length > 20) tr.shift()
      }
    }
    for (const tr of this.trails) {
      while (tr.length && this.clock - tr[0].t > 0.8) tr.shift()
    }
    this.updateCamera(dt)
  }

  private updateCamera(dt: number): void {
    const j = this.jet
    let tx: number
    let ty: number
    let tz: number
    let tyaw: number
    let tpitch: number
    let troll: number
    if (this.phase === 'eject') {
      const p = this.pilot
      const fx = Math.sin(p.yaw)
      const fz = Math.cos(p.yaw)
      tx = p.x - fx * 42
      ty = p.y + 17
      tz = p.z - fz * 42
      tyaw = p.yaw
      tpitch = -0.24
      troll = 0
    } else if (this.camMode === 1) {
      const b = jetBasis(j.yaw, j.pitch, j.roll)
      tx = j.x + b.ux * 3.4 + b.fx * 3
      ty = j.y + b.uy * 3.4 + b.fy * 3
      tz = j.z + b.uz * 3.4 + b.fz * 3
      tyaw = j.yaw
      tpitch = j.pitch
      troll = clamp(j.roll * 0.35, -CHASE_ROLL_MAX, CHASE_ROLL_MAX)
    } else if (this.camMode === 2) {
      tx = j.x - Math.sin(j.yaw) * TOP_BACK
      ty = j.y + TOP_UP
      tz = j.z - Math.cos(j.yaw) * TOP_BACK
      tyaw = j.yaw
      tpitch = TOP_PITCH
      troll = 0
    } else {
      const b = jetBasis(j.yaw, j.pitch, 0)
      tx = j.x - b.fx * 56
      ty = j.y - b.fy * 56 + 20
      tz = j.z - b.fz * 56
      tyaw = j.yaw
      tpitch = j.pitch * 0.85 - 0.13
      troll = clamp(j.roll * 0.28, -CHASE_ROLL_MAX, CHASE_ROLL_MAX)
    }
    const kp = 1 - Math.exp(-dt * 11)
    const ka = 1 - Math.exp(-dt * 9)
    const c = this.cam
    c.x += (tx - c.x) * kp
    c.y += (ty - c.y) * kp
    c.z += (tz - c.z) * kp
    c.yaw = wrapAngle(c.yaw + wrapAngle(tyaw - c.yaw) * ka)
    c.pitch += (tpitch - c.pitch) * ka
    c.roll += (troll - c.roll) * ka
    const gh = Math.max(this.world.heightAt(c.x, c.z), SEA)
    if (c.y < gh + 5) c.y = gh + 5
  }

  private ensureRaw(W: number, H: number): RawBuf {
    const pad = Math.ceil(Math.max(W, H) * 0.5 * Math.sin(CHASE_ROLL_MAX + 0.015) + 2)
    const w = W + pad * 2
    const h = H + pad * 2
    if (!this.raw || this.raw.w !== w || this.raw.h !== h || this.raw.pad !== pad) {
      this.raw = { w, h, pad, buf: new Uint32Array(w * h), zbuf: new Uint16Array(w * h) }
    }
    return this.raw
  }

  render(out: Uint32Array, W: number, H: number): void {
    const rb = this.ensureRaw(W, H)
    const rw = rb.w
    const rh = rb.h
    const raw = rb.buf
    const zbuf = rb.zbuf
    zbuf.fill(65535)
    const cx = rb.pad + W / 2
    const cy = rb.pad + H / 2
    const f = (W / 2) / Math.tan((80 * Math.PI) / 360)
    const cam = this.cam
    const syaw = Math.sin(cam.yaw)
    const cyaw = Math.cos(cam.yaw)
    const spitch = Math.sin(cam.pitch)
    const cpitch = Math.cos(cam.pitch)
    this.renderSky(raw, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch)
    this.renderTerrain(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch)
    this.renderClouds(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch)
    this.renderProps(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch)
    this.renderParticles(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch)
    this.renderBullets(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch)
    this.renderTrails(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch)
    if ((this.phase === 'flying' || this.phase === 'ready') && this.camMode !== 1) {
      this.renderCraft(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch, this.jet, this.voxels, this.jet.speed > 190, 1)
    }
    for (const e of this.enemies) {
      if (!e.alive) continue
      const ddx = wrapDelta(e.x - cam.x)
      const ddz = wrapDelta(e.z - cam.z)
      if (ddx * ddx + ddz * ddz > 1700 * 1700) continue
      this.renderCraft(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch, e, e.elite ? this.eliteVoxels : this.enemyVoxels, false, e.elite ? 1.65 : 1.3)
    }
    if (this.phase === 'eject') this.renderParachute(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch)
    if (this.phase === 'flying' && this.targetEnemy >= 0) {
      this.renderReticle(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch)
    }
    this.blitRoll(out, W, H, raw, rw, rh, cx, cy)
    if (this.camMode === 1 && (this.phase === 'flying' || this.phase === 'ready')) this.drawCockpit(out, W, H)
    if (this.hurtFlash > 0) this.drawHurt(out, W, H)
    if (this.phase === 'flying') this.drawEnemyGuides(out, W, H, f)
  }

  private renderSky(raw: Uint32Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number): void {
    const hz = cy + f * Math.tan(Math.max(-1.2, Math.min(1.2, this.cam.pitch)))
    const span = Math.max(1, rh * 0.72)
    for (let y = 0; y < rh; y++) {
      let t = clamp((hz - y) / span, 0, 1)
      t = Math.round(t * 15) / 15
      const col = rgb(lerp(SKY_HZ[0], SKY_TOP[0], t), lerp(SKY_HZ[1], SKY_TOP[1], t), lerp(SKY_HZ[2], SKY_TOP[2], t))
      const off = y * rw
      raw.fill(col, off, off + rw)
    }
    const sdx = SUN_HX
    const sdy = SUN_HY
    const sdz = SUN_HZ
    const xc = sdx * cyaw - sdz * syaw
    const zc0 = sdx * syaw + sdz * cyaw
    const zc = zc0 * cpitch + sdy * spitch
    const yc = sdy * cpitch - zc0 * spitch
    if (zc > 0.05) {
      const sx = Math.round(cx + (xc * f) / zc)
      const sy = Math.round(cy - (yc * f) / zc)
      const rad = Math.max(4, Math.round(Math.min(rw / 2, rh / 2) * 0.075))
      const halo = rad + 3
      for (let py = sy - halo; py <= sy + halo; py++) {
        if (py < 0 || py >= rh) continue
        for (let px = sx - halo; px <= sx + halo; px++) {
          if (px < 0 || px >= rw) continue
          const dd = (px - sx) * (px - sx) + (py - sy) * (py - sy)
          if (dd <= rad * rad) raw[py * rw + px] = rgb(SUN_COL[0], SUN_COL[1], SUN_COL[2])
          else if (dd <= halo * halo && (px + py) % 2 === 0) raw[py * rw + px] = rgb(SUN_HALO[0], SUN_HALO[1], SUN_HALO[2])
        }
      }
    }
  }

  private renderTerrain(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number): void {
    const cam = this.cam
    const world = this.world
    const time = this.clock
    for (let x = 0; x < rw; x++) {
      const r = (x + 0.5 - cx) / f
      const inv = 1 / Math.hypot(r, 1)
      const xc = r * inv
      const zc = inv
      const dx = xc * cyaw + zc * syaw
      const dz = -xc * syaw + zc * cyaw
      const sunDot = dx * SUN_NX + dz * SUN_NZ
      const glint = sunDot > 0 ? Math.pow(sunDot, 44) : 0
      let d = 1.5
      let topY = rh
      for (let step = 0; step < 240 && topY > 0 && d < 3800; step++) {
        const wx = cam.x + dx * d
        const wz = cam.z + dz * d
        const h = world.heightAt(wx, wz)
        const isWater = h < SEA
        const dy = (isWater ? SEA : h) - cam.y
        const fwdD = d * zc
        const zc2 = fwdD * cpitch + dy * spitch
        if (zc2 > 0.1) {
          const yc2 = dy * cpitch - fwdD * spitch
          const row = Math.floor(cy - (yc2 * f) / zc2)
          if (row < topY) {
            let fog = clamp((d - 260) / 3100, 0, 1)
            fog = fog * fog * (3 - 2 * fog) * 0.92
            let col: number
            if (isWater) {
              col = waterColor(h, wx, wz, fog, time, glint)
            } else {
              const stepA = Math.max(6, d * 0.06)
              const h2 = world.heightAt(wx + dx * stepA, wz + dz * stepA)
              const light = clamp(0.86 + (h - h2) * 0.0055, 0.68, 1.14)
              col = terrainColor(h, wx, wz, light, fog, world.patchAt(wx, wz), (h - h2) / stepA)
            }
            if (this.phase !== 'over') {
              const src = this.phase === 'eject' ? this.pilot : this.jet
              const shAlt = src.y - (isWater ? SEA : h)
              if (shAlt > 2 && shAlt < 300) {
                const sdx2 = wrapDelta(wx - src.x)
                const sdz2 = wrapDelta(wz - src.z)
                const rr = (this.phase === 'eject' ? 13 : 24) + shAlt * 0.2
                const dd = (sdx2 * sdx2 + sdz2 * sdz2) / (rr * rr)
                if (dd < 1) col = mulPack(col, 1 - (1 - dd) * 0.5 * clamp(1.25 - shAlt / 300, 0.25, 1))
              }
            }
            const r0 = row < 0 ? 0 : row
            if (r0 < topY) {
              const dq = zc2 > 65534 ? 65534 : Math.max(1, Math.round(zc2))
              for (let py = r0; py < topY; py++) {
                const idx = py * rw + x
                raw[idx] = col
                zbuf[idx] = dq
              }
            }
            topY = row
          }
        }
        d += Math.max(0.55, d * 0.036)
      }
    }
  }

  private drawSpriteRaw(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, sp: number, cp: number, wx: number, wy: number, wz: number, spr: Sprite, worldPerPx: number, bottomAnchor: boolean, swayPx: number, minUnit: number): void {
    const cam = this.cam
    const dx = wrapDelta(wx - cam.x)
    const dy = wy - cam.y
    const dz = wrapDelta(wz - cam.z)
    const xc = dx * cyaw - dz * syaw
    const zc0 = dx * syaw + dz * cyaw
    const zc = zc0 * cp + dy * sp
    if (zc < 6) return
    const yc = dy * cp - zc0 * sp
    const rawUnit = (worldPerPx * f) / zc
    if (rawUnit < minUnit) return
    let use = spr
    let eff = rawUnit
    if (rawUnit < 0.75 && spr.lod) {
      use = spr.lod
      eff = rawUnit * 2
    }
    if (eff < 0.33) return
    const unit = clamp(Math.round(eff), 1, 6)
    const sx = Math.round(cx + (xc * f) / zc + swayPx)
    const sy = Math.round(cy - (yc * f) / zc)
    const x0 = Math.round(sx - (use.w * unit) / 2)
    const y0 = bottomAnchor ? sy - use.h * unit : Math.round(sy - (use.h * unit) / 2)
    if (x0 + use.w * unit <= 0 || x0 >= rw || y0 + use.h * unit <= 0 || y0 >= rh) return
    let fog = clamp((zc - 260) / 3100, 0, 1)
    fog = fog * fog * (3 - 2 * fog) * 0.92
    const pal = use.pal
    const cols: number[] = []
    for (let i = 0; i < pal.length; i++) cols.push(packFog(pal[i][0], pal[i][1], pal[i][2], fog))
    const data = use.data
    for (let py = 0; py < use.h; py++) {
      const by = y0 + py * unit
      if (by + unit <= 0 || by >= rh) continue
      for (let px = 0; px < use.w; px++) {
        const v = data[py * use.w + px]
        if (!v) continue
        const bx = x0 + px * unit
        if (bx + unit <= 0 || bx >= rw) continue
        const col = cols[v]
        for (let oy = 0; oy < unit; oy++) {
          const yy = by + oy
          if (yy < 0 || yy >= rh) continue
          const off = yy * rw
          for (let ox = 0; ox < unit; ox++) {
            const xx = bx + ox
            if (xx < 0 || xx >= rw) continue
            const idx = off + xx
            if (zbuf[idx] < zc - 2) continue
            raw[idx] = col
          }
        }
      }
    }
  }

  private renderProps(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, sp: number, cp: number): void {
    for (const st of this.structures) {
      if (st.kind === 1) {
        const blink = ((this.clock * 1.1 + st.phase) % 1.5) < 0.32
        this.drawSpriteRaw(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, sp, cp, st.x, st.y, st.z, blink ? this.radarSprites[1] : this.radarSprites[0], 1.4, true, 0, 0.18)
      } else {
        const frame = Math.floor(this.clock * 1.5 + st.phase * 3) & 7
        this.drawSpriteRaw(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, sp, cp, st.x, st.y, st.z, this.turbineSprites[frame], 2.0, true, 0, 0.2)
      }
    }
    for (const tr of this.trees) {
      const sway = Math.sin(this.clock * 1.4 + tr.phase) * 0.35
      this.drawSpriteRaw(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, sp, cp, tr.x, tr.y - 1, tr.z, this.treeSprites[tr.variant], 2.1, true, sway, 0.22)
    }
    for (const b of this.boats) {
      const y = 1 + Math.sin(this.clock * 1.3 + b.phase) * 0.8
      const pose = { x: b.x, y, z: b.z, yaw: b.yaw, pitch: Math.sin(this.clock * 0.8 + b.phase) * 0.012, roll: Math.sin(this.clock * 0.6 + b.phase * 1.7) * 0.018, speed: 0 }
      this.renderCraft(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, sp, cp, pose, this.carrierVoxels, false, 4, false)
    }
    const cam = this.cam
    for (const fl of this.flocks) {
      for (let i = 0; i < fl.count; i++) {
        const ang = this.clock * fl.speed + fl.phase + (i / fl.count) * TAU
        const rr = fl.radius * (0.75 + 0.25 * Math.sin(i * 2.3))
        const wx = fl.cx + Math.cos(ang) * rr
        const wz = fl.cz + Math.sin(ang) * rr
        const wy = fl.alt + Math.sin(this.clock * 0.8 + i * 1.7) * 9
        const dx = wrapDelta(wx - cam.x)
        const dy = wy - cam.y
        const dz = wrapDelta(wz - cam.z)
        const xc = dx * cyaw - dz * syaw
        const zc0 = dx * syaw + dz * cyaw
        const zc = zc0 * cp + dy * sp
        if (zc < 8) continue
        const yc = dy * cp - zc0 * sp
        const sx = Math.round(cx + (xc * f) / zc)
        const sy = Math.round(cy - (yc * f) / zc)
        const sz = clamp(Math.round((1.4 * f) / zc), 1, 2)
        const flap = Math.sin(this.clock * 8 + i * 1.3) > 0 ? -1 : 1
        const col = rgb(242, 244, 246)
        const pts: [number, number][] = [
          [sx, sy],
          [sx - sz * 2, sy + flap * sz],
          [sx - sz, sy + (flap > 0 ? sz : 0)],
          [sx + sz, sy + (flap > 0 ? sz : 0)],
          [sx + sz * 2, sy + flap * sz],
        ]
        for (const [px, py] of pts) {
          for (let oy = 0; oy < sz; oy++) {
            for (let ox = 0; ox < sz; ox++) {
              const xx = px + ox
              const yy = py + oy
              if (xx < 0 || xx >= rw || yy < 0 || yy >= rh) continue
              const idx = yy * rw + xx
              if (zbuf[idx] < zc - 2) continue
              raw[idx] = col
            }
          }
        }
      }
    }
  }

  private renderClouds(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number): void {
    const cam = this.cam
    const list: { zc: number; xc: number; yc: number; c: Cloud }[] = []
    for (const c of this.clouds) {
      const dx = wrapDelta(c.x - cam.x)
      const dy = c.y - cam.y
      const dz = wrapDelta(c.z - cam.z)
      const xc = dx * cyaw - dz * syaw
      const zc0 = dx * syaw + dz * cyaw
      const zc = zc0 * cpitch + dy * spitch
      if (zc < 120 || zc > 4200) continue
      const yc = dy * cpitch - zc0 * spitch
      if (Math.abs(xc) > zc * 1.9) continue
      list.push({ zc, xc, yc, c })
    }
    list.sort((a, b) => b.zc - a.zc)
    for (const it of list) {
      const c = it.c
      const scale = f / it.zc
      const unit0 = (c.size / SPR_W) * scale
      if (unit0 < 0.3) continue
      const u = Math.min(4, Math.max(1, Math.round(unit0)))
      const scx = cx + it.xc * scale
      const scy = cy - it.yc * scale
      const x0 = Math.floor(scx - (SPR_W * u) / 2)
      const y0 = Math.floor(scy - (SPR_H * u) / 2)
      const spr = this.sprites[c.sp]
      const fog = clamp((it.zc - 500) / 3200, 0, 1) * 0.8
      const cols = [0, 1, 2].map(k => packFog(CLOUD_PAL[k][0], CLOUD_PAL[k][1], CLOUD_PAL[k][2], fog))
      const dq = clamp(Math.round(it.zc), 1, 65534)
      for (let sy = 0; sy < SPR_H; sy++) {
        const py = y0 + sy * u
        if (py + u <= 0 || py >= rh) continue
        for (let sx = 0; sx < SPR_W; sx++) {
          const v = spr[sy * SPR_W + sx]
          if (!v) continue
          const px = x0 + sx * u
          if (px + u <= 0 || px >= rw) continue
          const colIdx = clamp(px + (u >> 1), 0, rw - 1)
          const rowIdx = clamp(py + (u >> 1), 0, rh - 1)
          if (zbuf[rowIdx * rw + colIdx] < it.zc - 4) continue
          const col = cols[v - 1]
          const py1 = Math.min(rh, py + u)
          const px1 = Math.min(rw, px + u)
          const px0 = Math.max(0, px)
          const py0 = Math.max(0, py)
          for (let yy = py0; yy < py1; yy++) {
            const off = yy * rw
            for (let xx = px0; xx < px1; xx++) {
              raw[off + xx] = col
              zbuf[off + xx] = dq
            }
          }
        }
      }
    }
  }

  private renderTrails(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number): void {
    if (this.camMode === 1) return
    const cam = this.cam
    const now = this.clock
    for (const tr of this.trails) {
      for (const pt of tr) {
        const age = now - pt.t
        if (age > 0.8) continue
        const dx = pt.x - cam.x
        const dy = pt.y - cam.y
        const dz = pt.z - cam.z
        const xc = dx * cyaw - dz * syaw
        const zc0 = dx * syaw + dz * cyaw
        const zc = zc0 * cpitch + dy * spitch
        if (zc < 3) continue
        const yc = dy * cpitch - zc0 * spitch
        const sx = Math.round(cx + (xc * f) / zc)
        const sy = Math.round(cy - (yc * f) / zc)
        const fade = 1 - age / 0.8
        const col = rgb(lerp(150, 248, fade), lerp(196, 252, fade), lerp(226, 255, fade))
        const sz = fade > 0.55 ? 2 : 1
        for (let oy = 0; oy < sz; oy++) {
          for (let ox = 0; ox < sz; ox++) {
            const xx = sx + ox
            const yy = sy + oy
            if (xx < 0 || xx >= rw || yy < 0 || yy >= rh) continue
            const idx = yy * rw + xx
            if (zbuf[idx] < zc - 1.5) continue
            raw[idx] = col
          }
        }
      }
    }
  }

  private renderCraft(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number, pose: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; speed: number }, vlist: Voxel[], boost: boolean, scale: number, exhaust = true): void {
    const cam = this.cam
    const b = jetBasis(pose.yaw, pose.pitch, pose.roll)
    if (exhaust) this.renderFlames(raw, zbuf, rw, rh, cx, cy, f, syaw, cyaw, spitch, cpitch, b, pose, boost, scale)
    const order = this.voxOrder
    order.length = 0
    const vx = this.vx
    const vsx = this.vsx
    const vsy = this.vsy
    const vcol = this.vcol
    let count = 0
    for (let i = 0; i < vlist.length && count < VOX_MAX; i++) {
      const v = vlist[i]
      const wx = pose.x + (b.rx * v.x + b.ux * v.y + b.fx * v.z) * scale
      const wy = pose.y + (b.ry * v.x + b.uy * v.y + b.fy * v.z) * scale
      const wz = pose.z + (b.rz * v.x + b.uz * v.y + b.fz * v.z) * scale
      const dx = wx - cam.x
      const dy = wy - cam.y
      const dz = wz - cam.z
      const xc = dx * cyaw - dz * syaw
      const zc0 = dx * syaw + dz * cyaw
      const zc = zc0 * cpitch + dy * spitch
      if (zc < 4 || zc > 1750) continue
      const yc = dy * cpitch - zc0 * spitch
      const nxw = b.rx * v.nx + b.ux * v.ny + b.fx * v.nz
      const nyw = b.ry * v.nx + b.uy * v.ny + b.fy * v.nz
      const nzw = b.rz * v.nx + b.uz * v.ny + b.fz * v.nz
      const ndl = nxw * LIGHT_X + nyw * LIGHT_Y + nzw * LIGHT_Z
      let shade = 0.68 + 0.55 * Math.max(0, ndl)
      shade = Math.round(clamp(shade, 0.5, 1.32) * 8) / 8
      const sx = cx + (xc * f) / zc
      const sy = cy - (yc * f) / zc
      vx[count] = zc
      vsx[count] = sx
      vsy[count] = sy
      vcol[count] = rgb(clamp(v.r * shade, 0, 255), clamp(v.g * shade, 0, 255), clamp(v.b * shade, 0, 255))
      order.push(count)
      count++
    }
    order.sort((a, c) => vx[c] - vx[a])
    for (const idx of order) {
      const z = vx[idx]
      const size = Math.max(1, Math.ceil((f * scale) / z))
      const px = Math.round(vsx[idx] - size / 2)
      const py = Math.round(vsy[idx] - size / 2)
      const col = vcol[idx]
      const px0 = Math.max(0, px)
      const py0 = Math.max(0, py)
      const px1 = Math.min(rw, px + size)
      const py1 = Math.min(rh, py + size)
      if (px0 >= px1 || py0 >= py1) continue
      const midIdx = clamp(py + (size >> 1), 0, rh - 1) * rw + clamp(px + (size >> 1), 0, rw - 1)
      if (zbuf[midIdx] < z - 1.5) continue
      for (let yy = py0; yy < py1; yy++) {
        const off = yy * rw
        for (let xx = px0; xx < px1; xx++) raw[off + xx] = col
      }
    }
  }

  private renderFlames(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number, b: Basis, pose: { x: number; y: number; z: number }, boost: boolean, scale: number): void {
    const cam = this.cam
    const baseLen = boost ? 15 : 5.5
    const baseSize = boost ? 1.25 : 0.85
    for (let e = 0; e < 2; e++) {
      const lx = (e === 0 ? -1.7 : 1.7) * scale
      const flick = 0.78 + 0.22 * Math.sin(this.clock * 42 + e * 2.4)
      const len = baseLen * flick
      for (let k = 0; k < 6; k++) {
        const t = k / 5
        const lz = (-16.5 - len * t) * scale
        const wx = pose.x + b.rx * lx + b.ux * -0.4 * scale + b.fx * lz
        const wy = pose.y + b.ry * lx + b.uy * -0.4 * scale + b.fy * lz
        const wz = pose.z + b.rz * lx + b.uz * -0.4 * scale + b.fz * lz
        const dx = wx - cam.x
        const dy = wy - cam.y
        const dz = wz - cam.z
        const xc = dx * cyaw - dz * syaw
        const zc0 = dx * syaw + dz * cyaw
        const zc = zc0 * cpitch + dy * spitch
        if (zc < 4) continue
        const yc = dy * cpitch - zc0 * spitch
        const sx = Math.round(cx + (xc * f) / zc)
        const sy = Math.round(cy - (yc * f) / zc)
        const size = Math.max(1, Math.round(((3.4 * (1 - t) + 0.9) * baseSize * scale * f) / (zc * 1.5)))
        let cr: number
        let cg: number
        let cb: number
        if (t < 0.28) { cr = 255; cg = 244; cb = 178 } else if (t < 0.62) { cr = 255; cg = 166; cb = 62 } else { cr = 238; cg = 82; cb = 38 }
        const col = rgb(cr, cg, cb)
        const px0 = Math.max(0, sx - (size >> 1))
        const py0 = Math.max(0, sy - (size >> 1))
        const px1 = Math.min(rw, px0 + size)
        const py1 = Math.min(rh, py0 + size)
        if (px0 >= px1 || py0 >= py1) continue
        if (zbuf[clamp(py0, 0, rh - 1) * rw + clamp(px0, 0, rw - 1)] < zc - 1.5) continue
        for (let yy = py0; yy < py1; yy++) {
          const off = yy * rw
          for (let xx = px0; xx < px1; xx++) raw[off + xx] = col
        }
      }
    }
  }

  private renderParticles(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number): void {
    const cam = this.cam
    for (const p of this.particles) {
      const dx = p.x - cam.x
      const dy = p.y - cam.y
      const dz = p.z - cam.z
      const xc = dx * cyaw - dz * syaw
      const zc0 = dx * syaw + dz * cyaw
      const zc = zc0 * cpitch + dy * spitch
      if (zc < 4) continue
      const yc = dy * cpitch - zc0 * spitch
      const sx = Math.round(cx + (xc * f) / zc)
      const sy = Math.round(cy - (yc * f) / zc)
      const fade = p.life / p.max
      const size = Math.max(1, Math.min(5, Math.round(((p.size * (0.45 + 0.55 * fade)) * f) / (zc * 1.2))))
      let cr = p.r
      let cg = p.g
      let cb = p.b
      if (fade < 0.28) {
        const k = 0.5
        cr = cr * k + 90 * (1 - k)
        cg = cg * k + 86 * (1 - k)
        cb = cb * k + 82 * (1 - k)
      }
      const col = rgb(cr, cg, cb)
      const px0 = Math.max(0, sx - (size >> 1))
      const py0 = Math.max(0, sy - (size >> 1))
      const px1 = Math.min(rw, px0 + size)
      const py1 = Math.min(rh, py0 + size)
      if (px0 >= px1 || py0 >= py1) continue
      if (zbuf[clamp(py0, 0, rh - 1) * rw + clamp(px0, 0, rw - 1)] < zc - 1.5) continue
      for (let yy = py0; yy < py1; yy++) {
        const off = yy * rw
        for (let xx = px0; xx < px1; xx++) raw[off + xx] = col
      }
    }
  }

  private renderBullets(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number): void {
    const cam = this.cam
    for (const b of this.bullets) {
      const col = b.friendly ? rgb(255, 240, 150) : rgb(255, 96, 72)
      let tx: number
      let ty: number
      let hasTail = true
      const tdx = b.x - b.vx * 0.03
      const tdy = b.y - b.vy * 0.03
      const tdz = b.z - b.vz * 0.03
      {
        const dx = tdx - cam.x
        const dy = tdy - cam.y
        const dz = tdz - cam.z
        const xc = dx * cyaw - dz * syaw
        const zc0 = dx * syaw + dz * cyaw
        const zc = zc0 * cpitch + dy * spitch
        if (zc < 2) hasTail = false
        const yc = dy * cpitch - zc0 * spitch
        tx = cx + (xc * f) / Math.max(1, zc)
        ty = cy - (yc * f) / Math.max(1, zc)
      }
      const dx = b.x - cam.x
      const dy = b.y - cam.y
      const dz = b.z - cam.z
      const xc = dx * cyaw - dz * syaw
      const zc0 = dx * syaw + dz * cyaw
      const zc = zc0 * cpitch + dy * spitch
      if (zc < 2) continue
      const yc = dy * cpitch - zc0 * spitch
      const hx = Math.round(cx + (xc * f) / zc)
      const hy = Math.round(cy - (yc * f) / zc)
      const steps = hasTail ? Math.max(1, Math.min(10, Math.round(Math.hypot(hx - tx, hy - ty)))) : 0
      for (let s = 0; s <= steps; s++) {
        const px = Math.round(tx + ((hx - tx) * s) / Math.max(1, steps))
        const py = Math.round(ty + ((hy - ty) * s) / Math.max(1, steps))
        if (px < 0 || px >= rw || py < 0 || py >= rh) continue
        const idx = py * rw + px
        if (zbuf[idx] < zc - 1.5) continue
        const k = steps > 0 ? s / steps : 1
        raw[idx] = b.friendly ? rgb(255, lerp(70, 210, k), lerp(30, 80, k)) : col
      }
      for (let oy = 0; oy < 2; oy++) {
        for (let ox = 0; ox < 2; ox++) {
          const px = hx + ox
          const py = hy + oy
          if (px < 0 || px >= rw || py < 0 || py >= rh) continue
          const idx = py * rw + px
          if (zbuf[idx] < zc - 1.5) continue
          raw[idx] = b.friendly ? rgb(255, 228, 110) : rgb(255, 255, 236)
        }
      }
    }
  }

  private renderReticle(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number): void {
    const e = this.enemies[this.targetEnemy]
    if (!e || !e.alive) return
    const cam = this.cam
    const dx = wrapDelta(e.x - cam.x)
    const dy = e.y - cam.y
    const dz = wrapDelta(e.z - cam.z)
    const xc = dx * cyaw - dz * syaw
    const zc0 = dx * syaw + dz * cyaw
    const zc = zc0 * cpitch + dy * spitch
    if (zc < 6) return
    const yc = dy * cpitch - zc0 * spitch
    const sx = Math.round(cx + (xc * f) / zc)
    const sy = Math.round(cy - (yc * f) / zc)
    const r = clamp(Math.round((7 * f) / zc), 6, 26)
    const col = e.elite ? rgb(255, 210, 84) : rgb(255, 96, 84)
    const blinkOn = Math.floor(this.clock * 8) % 2 === 0
    if (sx < 0 || sx >= rw || sy < 0 || sy >= rh) return
    if (zbuf[sy * rw + sx] < zc - 2) return
    for (const sxSign of [-1, 1]) {
      for (const sySign of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const pxA = sx + sxSign * r
          const pyA = sy + sySign * (r - k)
          drawRawPx(raw, rw, rh, pxA, pyA, col)
          const pxB = sx + sxSign * (r - k)
          const pyB = sy + sySign * r
          drawRawPx(raw, rw, rh, pxB, pyB, col)
        }
      }
    }
    if (blinkOn) drawRawPx(raw, rw, rh, sx, sy, col)
  }

  private renderParachute(raw: Uint32Array, zbuf: Uint16Array, rw: number, rh: number, cx: number, cy: number, f: number, syaw: number, cyaw: number, spitch: number, cpitch: number): void {
    const p = this.pilot
    if (!p.active) return
    const cam = this.cam
    const dx = p.x - cam.x
    const dy = p.y - cam.y
    const dz = p.z - cam.z
    const xc = dx * cyaw - dz * syaw
    const zc0 = dx * syaw + dz * cyaw
    const zc = zc0 * cpitch + dy * spitch
    if (zc < 5) return
    const yc = dy * cpitch - zc0 * spitch
    const sway = p.landed ? 0 : Math.sin(this.clock * 2.2) * 2.2
    const sx = cx + ((xc + sway) * f) / zc
    const sy = cy - (yc * f) / zc
    const unit = clamp(Math.round((f / zc) * 0.72), 1, 3)
    const spr = this.chuteSprite
    const x0 = Math.round(sx - (CHUTE_W * unit) / 2)
    const y0 = Math.round(sy - CHUTE_H * unit + 2)
    const fog = clamp((zc - 120) / 500, 0, 1) * 0.35
    const cols = CHUTE_COLS.map(c => packFog(c[0], c[1], c[2], fog))
    for (let py = 0; py < CHUTE_H; py++) {
      for (let px = 0; px < CHUTE_W; px++) {
        const v = spr[py * CHUTE_W + px]
        if (!v) continue
        const bx = x0 + px * unit
        const by = y0 + py * unit
        const col = cols[v]
        for (let oy = 0; oy < unit; oy++) {
          const yy = by + oy
          if (yy < 0 || yy >= rh) continue
          for (let ox = 0; ox < unit; ox++) {
            const xx = bx + ox
            if (xx < 0 || xx >= rw) continue
            const idx = yy * rw + xx
            if (zbuf[idx] < zc - 2) continue
            raw[idx] = col
          }
        }
      }
    }
  }

  private blitRoll(out: Uint32Array, W: number, H: number, raw: Uint32Array, rw: number, rh: number, cx: number, cy: number): void {
    const roll = clamp(this.cam.roll, -CHASE_ROLL_MAX, CHASE_ROLL_MAX)
    const c = Math.cos(roll)
    const s = Math.sin(roll)
    const hz = rgb(SKY_HZ[0], SKY_HZ[1], SKY_HZ[2])
    let o = 0
    for (let y = 0; y < H; y++) {
      const oy = y + 0.5 - H / 2
      for (let x = 0; x < W; x++) {
        const ox = x + 0.5 - W / 2
        const rx = Math.floor(cx + ox * c + oy * s)
        const ry = Math.floor(cy - ox * s + oy * c)
        out[o++] = rx < 0 || rx >= rw || ry < 0 || ry >= rh ? hz : raw[ry * rw + rx]
      }
    }
  }

  private drawCockpit(out: Uint32Array, W: number, H: number): void {
    const dark = rgb(18, 24, 34)
    const mid = rgb(52, 66, 86)
    const edge = rgb(96, 122, 150)
    const cyan = rgb(132, 240, 236)
    const amber = rgb(255, 186, 78)
    const fillRect = (x0: number, y0: number, x1: number, y1: number, col: number) => {
      const ax = Math.max(0, Math.min(W, Math.floor(x0)))
      const ay = Math.max(0, Math.min(H, Math.floor(y0)))
      const bx = Math.max(0, Math.min(W, Math.ceil(x1)))
      const by = Math.max(0, Math.min(H, Math.ceil(y1)))
      for (let y = ay; y < by; y++) {
        const off = y * W
        for (let x = ax; x < bx; x++) out[off + x] = col
      }
    }
    const dashY = Math.floor(H * 0.84)
    fillRect(0, dashY, W, H, dark)
    fillRect(0, dashY, W, dashY + 1, mid)
    fillRect(W * 0.12, dashY, W * 0.88, dashY + 1, edge)
    const barY = dashY + Math.max(3, Math.floor(H * 0.035))
    const barH = Math.max(2, Math.floor(H * 0.012))
    for (let i = 0; i < 4; i++) {
      const x0 = W * (0.16 + i * 0.13)
      fillRect(x0, barY, x0 + W * 0.08, barY + barH, i === 1 ? amber : mid)
    }
    const strut = Math.max(3, Math.floor(W * 0.024))
    fillRect(0, 0, W, Math.max(2, Math.floor(H * 0.008)), dark)
    for (let y = 0; y < dashY; y++) {
      const t = y / dashY
      const inx = Math.floor(W * 0.23 * (1 - t * 0.62))
      for (let k = 0; k < strut; k++) {
        const xx = Math.max(0, inx - k)
        if (xx < W) out[y * W + xx] = k === strut - 1 ? edge : dark
        const xr = W - 1 - Math.max(0, inx - k)
        if (xr >= 0) out[y * W + xr] = k === strut - 1 ? edge : dark
      }
    }
    const ccx = W >> 1
    const ccy = H >> 1
    for (let k = 4; k <= 11; k++) {
      if (k >= 6 && k <= 8) continue
      out[ccy * W + clamp(ccx + k, 0, W - 1)] = cyan
      out[ccy * W + clamp(ccx - k, 0, W - 1)] = cyan
      if (ccy + k < H) out[(ccy + k) * W + ccx] = cyan
      if (ccy - k >= 0) out[(ccy - k) * W + ccx] = cyan
    }
  }

  private drawEnemyGuides(out: Uint32Array, W: number, H: number, f: number): void {
    const cam = this.cam
    const syaw = Math.sin(cam.yaw)
    const cyaw = Math.cos(cam.yaw)
    const sp = Math.sin(cam.pitch)
    const cp = Math.cos(cam.pitch)
    const cxs = W / 2
    const cys = H / 2
    for (const e of this.enemies) {
      if (!e.alive) continue
      const col = e.elite ? rgb(255, 210, 84) : rgb(255, 96, 84)
      const dx = wrapDelta(e.x - cam.x)
      const dy = e.y - cam.y
      const dz = wrapDelta(e.z - cam.z)
      const xc = dx * cyaw - dz * syaw
      const zc0 = dx * syaw + dz * cyaw
      const zc = zc0 * cp + dy * sp
      const yc = dy * cp - zc0 * sp
      if (zc > 2) {
        const sx = cxs + (xc * f) / zc
        const sy = cys - (yc * f) / zc
        if (sx > 8 && sx < W - 8 && sy > 26 && sy < H - 26) continue
      }
      let dirx = xc
      let diry = -zc0
      const dl = Math.hypot(dirx, diry)
      if (dl < 1) {
        dirx = 0
        diry = 1
      } else {
        dirx /= dl
        diry /= dl
      }
      const tx = dirx !== 0 ? (W / 2 - 9) / Math.abs(dirx) : 1e9
      const ty = diry !== 0 ? (H / 2 - 22) / Math.abs(diry) : 1e9
      const tt = Math.min(tx, ty)
      const ax = cxs + dirx * tt
      const ay = cys + diry * tt
      const tipX = ax + dirx * 2.6
      const tipY = ay + diry * 2.6
      const baseX = ax - dirx * 1.4
      const baseY = ay - diry * 1.4
      const pxx = -diry * 2.1
      const pyy = dirx * 2.1
      const p1x = baseX + pxx
      const p1y = baseY + pyy
      const p2x = baseX - pxx
      const p2y = baseY - pyy
      const minX = Math.max(0, Math.floor(Math.min(tipX, p1x, p2x)) - 1)
      const maxX = Math.min(W - 1, Math.ceil(Math.max(tipX, p1x, p2x)) + 1)
      const minY = Math.max(0, Math.floor(Math.min(tipY, p1y, p2y)) - 1)
      const maxY = Math.min(H - 1, Math.ceil(Math.max(tipY, p1y, p2y)) + 1)
      const ax1 = tipX - p1x
      const ay1 = tipY - p1y
      const bx1 = p2x - p1x
      const by1 = p2y - p1y
      const den = ax1 * by1 - ay1 * bx1
      for (let py = minY; py <= maxY; py++) {
        for (let px = minX; px <= maxX; px++) {
          const qx = px + 0.5 - p1x
          const qy = py + 0.5 - p1y
          const u = (qx * by1 - qy * bx1) / den
          const v = (ax1 * qy - ay1 * qx) / den
          if (u >= 0 && v >= 0 && u + v <= 1) out[py * W + px] = col
        }
      }
    }
  }

  private drawHurt(out: Uint32Array, W: number, H: number): void {
    const t = clamp(this.hurtFlash / 0.35, 0, 1) * 0.72
    const thick = Math.max(2, Math.floor(Math.min(W, H) * 0.018))
    for (let y = 0; y < H; y++) {
      const edge = y < thick || y >= H - thick
      for (let x = 0; x < W; x++) {
        if (!edge && x >= thick && x < W - thick) continue
        const idx = y * W + x
        const v = out[idx]
        const r = v & 255
        const g = (v >> 8) & 255
        const b = (v >> 16) & 255
        out[idx] = rgb(r + (255 - r) * t, g + (46 - g) * t, b + (40 - b) * t)
      }
    }
  }
}

function drawRawPx(raw: Uint32Array, rw: number, rh: number, x: number, y: number, col: number): void {
  if (x < 0 || x >= rw || y < 0 || y >= rh) return
  raw[y * rw + x] = col
}
