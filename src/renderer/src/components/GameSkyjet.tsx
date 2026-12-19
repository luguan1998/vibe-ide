import { useState, useEffect, useCallback, useRef } from 'react'
import { Game, type CamMode, type Phase } from './skyjet/engine'

const BEST_KEY = 'vibe-ide-skyjet-best-v1'
const MUTED_KEY = 'vibe-ide-skyjet-muted-v1'
const CAM_NAMES = ['CHASE', 'COCKPIT', 'TOP']

interface AudioRig {
  ctx: AudioContext
  master: GainNode
  osc1: OscillatorNode
  osc2: OscillatorNode
  filter: BiquadFilterNode
  engGain: GainNode
}

function beep(rig: AudioRig, freq: number, dur: number, vol: number, delay = 0, slide = 1.4): void {
  const t = rig.ctx.currentTime + delay
  const osc = rig.ctx.createOscillator()
  const gain = rig.ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(freq, t)
  osc.frequency.exponentialRampToValueAtTime(freq * slide, t + dur)
  gain.gain.setValueAtTime(vol, t)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(gain)
  gain.connect(rig.master)
  osc.start(t)
  osc.stop(t + dur + 0.03)
}

function noiseBurst(rig: AudioRig, dur: number, vol: number): void {
  const ctx = rig.ctx
  const len = Math.floor(ctx.sampleRate * dur)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len)
  const src = ctx.createBufferSource()
  src.buffer = buf
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  const t = ctx.currentTime
  filter.frequency.setValueAtTime(1400, t)
  filter.frequency.exponentialRampToValueAtTime(140, t + dur)
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(vol, t)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(filter)
  filter.connect(gain)
  gain.connect(rig.master)
  src.start(t)
}

interface HudState {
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

export default function GameSkyjet({ onBack }: { onBack?: () => void }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null)
  const gameRef = useRef<Game | null>(null)
  const imgRef = useRef<ImageData | null>(null)
  const viewRef = useRef<Uint32Array | null>(null)
  const sizeRef = useRef({ W: 0, H: 0 })
  const pointerRef = useRef({ x: 0, y: 0 })
  const boostPtrRef = useRef(false)
  const firePtrRef = useRef(false)
  const keysRef = useRef({ up: false, down: false, left: false, right: false, shift: false, fire: false })
  const audioRef = useRef<AudioRig | null>(null)
  const mutedRef = useRef(false)
  const phaseRef = useRef<Phase>('ready')
  const bestRef = useRef(0)

  const [phase, setPhase] = useState<Phase>('ready')
  const [camMode, setCamMode] = useState<CamMode>(0)
  const [muted, setMuted] = useState(false)
  const [best, setBest] = useState(0)
  const [hud, setHud] = useState<HudState>({ score: 0, wave: 1, kills: 0, enemies: 5, speed: 315, alt: 152, hp: 3, maxHp: 3, jets: 3 })

  const ensureAudio = useCallback((): AudioRig | null => {
    if (audioRef.current) {
      if (audioRef.current.ctx.state === 'suspended') void audioRef.current.ctx.resume()
      return audioRef.current
    }
    try {
      const AC = window.AudioContext
      if (!AC) return null
      const ctx = new AC()
      const master = ctx.createGain()
      master.gain.value = mutedRef.current ? 0 : 1
      master.connect(ctx.destination)
      const filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 420
      filter.Q.value = 1.1
      const engGain = ctx.createGain()
      engGain.gain.value = 0
      const osc1 = ctx.createOscillator()
      osc1.type = 'sawtooth'
      osc1.frequency.value = 60
      const osc2 = ctx.createOscillator()
      osc2.type = 'triangle'
      osc2.frequency.value = 90
      osc1.connect(filter)
      osc2.connect(filter)
      filter.connect(engGain)
      engGain.connect(master)
      osc1.start()
      osc2.start()
      const rig: AudioRig = { ctx, master, osc1, osc2, filter, engGain }
      audioRef.current = rig
      if (ctx.state === 'suspended') void ctx.resume()
      return rig
    } catch {
      return null
    }
  }, [])

  const toggleMute = useCallback(() => {
    setMuted(m => {
      const next = !m
      mutedRef.current = next
      try { localStorage.setItem(MUTED_KEY, next ? '1' : '0') } catch { }
      if (audioRef.current) audioRef.current.master.gain.value = next ? 0 : 1
      return next
    })
  }, [])

  const cycleCam = useCallback(() => {
    ensureAudio()
    const g = gameRef.current
    if (!g) return
    g.cycleCam()
    setCamMode(g.camMode)
  }, [ensureAudio])

  const startRun = useCallback(() => {
    ensureAudio()
    gameRef.current?.start()
  }, [ensureAudio])

  useEffect(() => {
    const g = new Game()
    gameRef.current = g
    let storedBest = 0
    try {
      storedBest = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0
      const m = localStorage.getItem(MUTED_KEY)
      if (m === '1') {
        mutedRef.current = true
        setMuted(true)
      }
    } catch { }
    bestRef.current = storedBest
    setBest(storedBest)

    const applySize = () => {
      const el = wrapRef.current
      const canvas = canvasRef.current
      if (!el || !canvas) return
      const cw = el.clientWidth
      const ch = el.clientHeight
      if (cw < 24 || ch < 24) return
      const short = 132
      let W = cw <= ch ? short : Math.round((short * cw) / ch)
      let H = cw <= ch ? Math.round((short * ch) / cw) : short
      const k = Math.min(1, 320 / W, 440 / H)
      W = Math.max(48, Math.round(W * k))
      H = Math.max(48, Math.round(H * k))
      if (sizeRef.current.W === W && sizeRef.current.H === H) return
      canvas.width = W
      canvas.height = H
      sizeRef.current = { W, H }
      const img = new ImageData(W, H)
      imgRef.current = img
      viewRef.current = new Uint32Array(img.data.buffer)
      ctxRef.current = canvas.getContext('2d', { alpha: false })
    }

    applySize()
    const ro = new ResizeObserver(applySize)
    if (wrapRef.current) ro.observe(wrapRef.current)

    let raf = 0
    let last = performance.now()
    let hudAcc = 0
    let lastCam = g.camMode
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      const el = wrapRef.current
      const visible = !!el && !!el.offsetParent && !document.hidden
      if (!visible) {
        const rig = audioRef.current
        if (rig) rig.engGain.gain.setTargetAtTime(0, rig.ctx.currentTime, 0.05)
        return
      }
      const ks = keysRef.current
      let ix = (ks.right ? 1 : 0) - (ks.left ? 1 : 0)
      let iy = (ks.up ? 1 : 0) - (ks.down ? 1 : 0)
      if (!ix && !iy) {
        ix = pointerRef.current.x
        iy = pointerRef.current.y
      }
      const boosting = boostPtrRef.current || ks.shift
      const firing = firePtrRef.current || ks.fire
      g.update(dt, { x: ix, y: iy, boost: boosting, fire: firing, invert: false })
      for (const ev of g.drainEvents()) {
        const rig = audioRef.current
        if (!rig) continue
        if (ev === 'shoot') {
          noiseBurst(rig, 0.05, 0.09)
        } else if (ev === 'hit') {
          beep(rig, 520, 0.05, 0.08, 0, 1.2)
        } else if (ev === 'kill') {
          beep(rig, 660, 0.1, 0.16)
          beep(rig, 990, 0.16, 0.15, 0.08)
          beep(rig, 1320, 0.2, 0.12, 0.16)
          noiseBurst(rig, 0.4, 0.22)
        } else if (ev === 'hurt') {
          noiseBurst(rig, 0.14, 0.16)
          beep(rig, 180, 0.14, 0.12, 0, 0.6)
        } else if (ev === 'eject') {
          noiseBurst(rig, 0.75, 0.34)
          beep(rig, 420, 0.5, 0.12, 0.06, 0.4)
        } else if (ev === 'land') {
          noiseBurst(rig, 0.18, 0.12)
        } else if (ev === 'respawn') {
          beep(rig, 520, 0.1, 0.12)
          beep(rig, 780, 0.14, 0.12, 0.08)
        } else if (ev === 'waveclear') {
          beep(rig, 660, 0.12, 0.14)
          beep(rig, 880, 0.14, 0.14, 0.1)
          beep(rig, 1180, 0.22, 0.13, 0.2)
        } else if (ev === 'wave') {
          beep(rig, 320, 0.14, 0.12, 0, 0.8)
          beep(rig, 320, 0.18, 0.12, 0.16, 0.8)
        } else if (ev === 'down') {
          noiseBurst(rig, 0.7, 0.3)
          beep(rig, 360, 0.3, 0.14, 0, 0.5)
          beep(rig, 200, 0.45, 0.13, 0.22, 0.55)
        }
      }
      const rig = audioRef.current
      if (rig) {
        const t = rig.ctx.currentTime
        const spd = (g.jet.speed - 150) / 100
        const base = 56 + spd * 10 + (g.phase === 'flying' ? 18 : 0)
        rig.osc1.frequency.setTargetAtTime(base + (boosting ? 16 : 0), t, 0.08)
        rig.osc2.frequency.setTargetAtTime(base * 1.5, t, 0.08)
        rig.filter.frequency.setTargetAtTime(300 + spd * 260 + (boosting ? 520 : 0), t, 0.1)
        rig.engGain.gain.setTargetAtTime(g.phase === 'flying' || g.phase === 'ready' ? 0.045 + (boosting ? 0.04 : 0) : 0, t, 0.1)
      }
      if (g.camMode !== lastCam) {
        lastCam = g.camMode
        setCamMode(g.camMode)
      }
      if (g.phase !== phaseRef.current) {
        phaseRef.current = g.phase
        setPhase(g.phase)
        if (g.phase === 'over') {
          if (g.score > bestRef.current) {
            bestRef.current = g.score
            setBest(g.score)
            try { localStorage.setItem(BEST_KEY, String(g.score)) } catch { }
          }
        }
      }
      hudAcc += dt
      if (hudAcc > 0.1) {
        hudAcc = 0
        const h = g.hud()
        setHud({ score: h.score, wave: h.wave, kills: h.kills, enemies: h.enemies, speed: h.speed, alt: h.alt, hp: h.hp, maxHp: h.maxHp, jets: h.jets })
      }
      const img = imgRef.current
      const view = viewRef.current
      const ctx = ctxRef.current
      if (img && view && ctx) {
        g.render(view, img.width, img.height)
        ctx.putImageData(img, 0, 0)
      }
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      const rig = audioRef.current
      if (rig) {
        audioRef.current = null
        try { void rig.ctx.close() } catch { }
      }
      gameRef.current = null
    }
  }, [])

  useEffect(() => {
    const isVisible = () => {
      const el = wrapRef.current
      return !!el && !!el.offsetParent && !document.hidden
    }
    const clearKeys = () => {
      const ks = keysRef.current
      ks.up = false
      ks.down = false
      ks.left = false
      ks.right = false
      ks.shift = false
      ks.fire = false
      boostPtrRef.current = false
      firePtrRef.current = false
    }
    const onDown = (e: KeyboardEvent) => {
      if (!isVisible()) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key.toLowerCase()
      const ks = keysRef.current
      let used = true
      if (k === 'arrowup' || k === 'w') ks.up = true
      else if (k === 'arrowdown' || k === 's') ks.down = true
      else if (k === 'arrowleft' || k === 'a') ks.left = true
      else if (k === 'arrowright' || k === 'd') ks.right = true
      else if (k === 'shift') ks.shift = true
      else if (k === ' ' || k === 'f' || k === 'j') ks.fire = true
      else if (k === 'c') {
        if (!e.repeat) cycleCam()
      } else if (k === 'r') {
        if (!e.repeat) {
          ensureAudio()
          gameRef.current?.restart()
        }
      } else if (k === 'm') {
        if (!e.repeat) toggleMute()
      } else {
        used = false
      }
      if (used) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    const onUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      const ks = keysRef.current
      if (k === 'arrowup' || k === 'w') ks.up = false
      else if (k === 'arrowdown' || k === 's') ks.down = false
      else if (k === 'arrowleft' || k === 'a') ks.left = false
      else if (k === 'arrowright' || k === 'd') ks.right = false
      else if (k === 'shift') ks.shift = false
      else if (k === ' ' || k === 'f' || k === 'j') ks.fire = false
    }
    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    window.addEventListener('blur', clearKeys)
    return () => {
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('blur', clearKeys)
    }
  }, [cycleCam, ensureAudio, toggleMute])

  const updatePointer = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const el = canvasRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1
    const ny = ((e.clientY - r.top) / r.height) * 2 - 1
    pointerRef.current = { x: nx * 1.35, y: -ny * 1.75 }
  }, [])

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    const ae = document.activeElement as HTMLElement | null
    if (ae && ae !== document.body && ae.tagName !== 'CANVAS') ae.blur()
    ensureAudio()
    if (e.button === 2) boostPtrRef.current = true
    else firePtrRef.current = true
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { }
    updatePointer(e)
  }, [ensureAudio, updatePointer])

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    updatePointer(e)
  }, [updatePointer])

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    boostPtrRef.current = false
    firePtrRef.current = false
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { }
  }, [])

  const onPointerLeave = useCallback(() => {
    boostPtrRef.current = false
    firePtrRef.current = false
    pointerRef.current = { x: 0, y: 0 }
  }, [])

  const onContextMenu = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault()
  }, [])

  return (
    <div ref={wrapRef} tabIndex={-1} className="flex-1 flex flex-col overflow-hidden outline-none focus:outline-none" style={{ minHeight: 0 }}>
      <div className="flex items-center justify-between px-3 py-1.5 bg-ide-hover/50 border-b border-ide-border shrink-0 select-none z-10">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button onClick={onBack} className="text-ide-text-muted hover:text-ide-text transition-colors shrink-0" title="Back to menu">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-4 h-4">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
          )}
          <span className="text-xs font-bold text-ide-text-muted tracking-wider truncate">{'✈️'} Skyjet</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={(e) => { e.currentTarget.blur(); cycleCam() }}
            className="px-2 py-0.5 text-[10px] font-semibold bg-ide-hover hover:bg-ide-border text-ide-text-muted hover:text-ide-text rounded transition-colors"
            title="Switch camera (C)"
          >
            {CAM_NAMES[camMode]}
          </button>
          <button
            onClick={(e) => { e.currentTarget.blur(); toggleMute() }}
            className="px-2 py-0.5 text-[10px] bg-ide-hover hover:bg-ide-border text-ide-text-muted hover:text-ide-text rounded transition-colors"
            title="Mute (M)"
          >
            {muted ? '\u{1F507}' : '\u{1F50A}'}
          </button>
        </div>
      </div>

      <div className="relative flex-1 overflow-hidden" style={{ background: 'rgb(var(--ide-bg))', minHeight: 0 }}>
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={onPointerLeave}
          onContextMenu={onContextMenu}
          className="absolute inset-0 w-full h-full block select-none"
          style={{ imageRendering: 'pixelated', touchAction: 'none', cursor: 'crosshair' }}
        />

        <div className="absolute inset-0 pointer-events-none select-none p-2.5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-sm font-bold tabular-nums leading-none text-ide-text" title="Wave"><span className="text-[11px]">{'🌊'}</span> {hud.wave}</div>
              <div className="text-[11px] font-bold tabular-nums leading-none text-ide-danger" title="Enemies left">{'👾'} {hud.enemies}</div>
            </div>
            <div className="text-right space-y-0.5">
              <div className="text-sm font-bold tabular-nums leading-none text-ide-accent" title="Score">{'🏆'} {hud.score}</div>
              <div className="text-[11px] tabular-nums leading-none text-ide-text-muted" title="Kills">{'💥'} {hud.kills}</div>
            </div>
          </div>
          <div className="flex items-end justify-between text-[11px] tabular-nums">
            <div className="space-y-0.5">
              <div title="Speed"><span className="text-[10px]">{'💨'}</span> <span className="text-ide-text">{hud.speed}</span></div>
              <div title="Altitude"><span className="text-[10px]">{'⛰️'}</span> <span className="text-ide-text">{hud.alt}</span></div>
              <div className="tracking-widest leading-none pt-0.5" title="Hull">
                {Array.from({ length: hud.maxHp }).map((_, i) => (
                  <span key={i} className={i < hud.hp ? 'text-ide-danger' : 'text-ide-text-muted/35'}>{i < hud.hp ? '♥' : '♡'}</span>
                ))}
              </div>
            </div>
            <div className="leading-none text-xs tracking-wider" title="Jets left">
              {Array.from({ length: 3 }).map((_, i) => (
                <span key={i} className={i < hud.jets ? 'text-ide-accent' : 'text-ide-text-muted/30'}>{'✈'}</span>
              ))}
            </div>
          </div>
        </div>

        {phase === 'ready' && (
          <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-auto" style={{ backgroundColor: 'rgba(var(--ide-bg), 0.35)' }}>
            <div className="w-full max-w-[250px] rounded-lg border border-ide-border bg-ide-sidebar/95 p-4 text-center space-y-3 shadow-lg">
              <div className="text-sm font-bold tracking-widest text-ide-text">{'✈️'} SKYJET</div>
              <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-left text-[11px] leading-tight w-fit mx-auto">
                <span className="text-ide-text-muted">Move</span><span className="text-ide-text font-mono font-semibold">⬆⬇⬅➡ / WASD</span>
                <span className="text-ide-text-muted">Fire</span><span className="text-ide-text font-mono font-semibold">Left click / Space</span>
                <span className="text-ide-text-muted">Boost</span><span className="text-ide-text font-mono font-semibold">Shift / Right click</span>
                <span className="text-ide-text-muted">Camera</span><span className="text-ide-text font-mono font-semibold">C</span>
                <span className="text-ide-text-muted">Restart</span><span className="text-ide-text font-mono font-semibold">R</span>
              </div>
              <div className="flex items-center justify-center gap-3 text-[11px] leading-none" title="Hull · Jets · Enemies">
                <span className="tracking-widest text-ide-danger">{'♥♥♥'}</span>
                <span className="tracking-wider text-ide-accent">{'✈✈✈'}</span>
                <span className="text-ide-text-muted">{'👾×3'}</span>
              </div>
              {best > 0 && <div className="text-[11px] text-ide-warning">{'⭐'} {best}</div>}
              <button
                onClick={(e) => { e.currentTarget.blur(); startRun() }}
                className="px-5 py-1.5 text-xs font-semibold bg-ide-accent hover:bg-ide-accent-hover text-white rounded-lg transition-colors"
                title="Start Flight"
              >
                Start
              </button>
            </div>
          </div>
        )}

        {phase === 'over' && (
          <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-auto" style={{ backgroundColor: 'rgba(var(--ide-bg), 0.45)' }}>
            <div className="w-full max-w-[230px] rounded-lg border border-ide-border bg-ide-sidebar/95 p-4 text-center space-y-2.5 shadow-lg">
              <div className="text-xl leading-none">{'☠️'}</div>
              <div className="flex items-center justify-center gap-3 text-[11px] font-bold tabular-nums text-ide-text">
                <span title="Score">{'🏆'} {hud.score}</span>
                <span title="Wave">{'🌊'} {hud.wave}</span>
                <span title="Kills">{'💥'} {hud.kills}</span>
              </div>
              <div className="text-[11px] text-ide-warning">{'⭐'} {best}</div>
              <button
                onClick={(e) => { e.currentTarget.blur(); startRun() }}
                className="px-5 py-1.5 text-xs font-semibold bg-ide-accent hover:bg-ide-accent-hover text-white rounded-lg transition-colors"
                title="Fly Again"
              >
                Retry
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
