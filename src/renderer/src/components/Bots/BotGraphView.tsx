import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import dagre from 'dagre'
import {
  ArrowDownUp, ArrowLeftRight, Box, Braces, Circle, CircleDot, Component,
  Database, Diamond, FileCode2, Folder, List, Lock, Maximize2, Minus, Plus,
  Share2, Variable, Workflow,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Vibegraph, VibegraphNode } from '../../bots/graphSchema'
import { getKindStyle } from '../../utils/kindColors'
import { useI18n } from '../../i18n'

const MAX_NODE_W = 260
const MIN_NODE_W = 84
const NODE_H = 32
const ICON_BOX = 20
const LABEL_SIZE = 11
const EDGE_FONT = 10
/** 边标签胶囊最大宽度，超出二分截断加省略号；完整文本仍可从 vibegraph JSON 看 */
const EDGE_LABEL_MAX = 128
const EDGE_PILL_H = 14
const PAD_L = 5
const PAD_R = 10
const ICON_GAP = 6
const MONO_FONT = "'Consolas', 'Cascadia Code', 'Fira Code', 'Courier New', monospace"
/** 首屏自适应不低于这个比例：11px 标签 × 0.9 ≈ 10px，仍可读；宁可横向滚动也不缩成糊字 */
const READABLE_SCALE = 0.9

const KIND_ICONS: Record<string, LucideIcon> = {
  function: Share2, method: Share2,
  class: Box, interface: CircleDot,
  type: Diamond, type_alias: Diamond,
  enum: List, module: Folder,
  component: Component, store: Database,
  ipc: ArrowLeftRight,
  variable: Variable, constant: Lock,
  file: FileCode2, hook: Braces,
}
const kindIcon = (kind?: string): LucideIcon => (kind && KIND_ICONS[kind]) || Circle

let measureCtx: CanvasRenderingContext2D | null = null
let measureFont = ''
function measureWith(text: string, size: number, mono = false): number {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
  if (!measureCtx) return text.length * size * 0.62
  if (!measureFont) measureFont = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif'
  measureCtx.font = `${size}px ${mono ? MONO_FONT : measureFont}`
  return measureCtx.measureText(text).width
}
// 边标签可能很长（如 "calls → user"），胶囊最多 EDGE_LABEL_MAX，二分截断保住两端可读
const fitEdgeLabel = (label: string) => {
  if (measureWith(label, EDGE_FONT, true) <= EDGE_LABEL_MAX) return label
  let lo = 0
  let hi = label.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (measureWith(label.slice(0, mid) + '…', EDGE_FONT, true) <= EDGE_LABEL_MAX) lo = mid
    else hi = mid - 1
  }
  return label.slice(0, lo) + '…'
}
// 节点只显示 label；file/line 收进 hover 浮签与点击跳转，卡片保持一行、同高。
// 可打开的节点不再预留右侧箭头位：hover 浮签已暗示位置，多留一段空白只会压缩标题
const nodeWidthFor = (n: VibegraphNode) =>
  Math.max(MIN_NODE_W, Math.min(MAX_NODE_W, Math.ceil(measureWith(n.label, LABEL_SIZE)) + PAD_L + ICON_BOX + ICON_GAP + PAD_R))

type Point = { x: number; y: number }

// dagre 给的是折线点。用「内点当控制点、停在相邻中点」的二次曲线把折线磨圆，避免直角接头
function smoothPath(pts: Point[]): string {
  if (pts.length < 2) return ''
  let d = `M${pts[0].x},${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]
    const n = pts[i + 1]
    d += ` Q${p.x},${p.y} ${(p.x + n.x) / 2},${(p.y + n.y) / 2}`
  }
  const last = pts[pts.length - 1]
  return `${d} L${last.x},${last.y}`
}

function polylineMid(pts: Point[]): Point {
  let total = 0
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    if (acc + seg >= total / 2 && seg > 0) {
      const r = (total / 2 - acc) / seg
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * r, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * r }
    }
    acc += seg
  }
  return pts[pts.length - 1]
}

interface LaidNode {
  node: VibegraphNode
  x: number
  y: number
  w: number
  h: number
}
interface LaidEdge {
  from: string
  to: string
  label?: string
  d: string
  mid: Point
}

function layoutGraph(graph: Vibegraph, vertical: boolean) {
  const g = new dagre.graphlib.Graph()
  g.setGraph({
    rankdir: vertical ? 'TB' : 'LR',
    nodesep: vertical ? 14 : 18,
    ranksep: vertical ? 38 : 60,
    marginx: 12,
    marginy: 12,
  })
  g.setDefaultEdgeLabel(() => ({}))
  const sizes = new Map<string, { w: number; h: number }>()
  for (const n of graph.nodes) {
    const size = { w: nodeWidthFor(n), h: NODE_H }
    sizes.set(n.id, size)
    // dagre 只认 width/height 字段；传 w/h 会被当成 0 尺寸，同层节点全叠在一起
    g.setNode(n.id, { width: size.w, height: size.h })
  }
  const seen = new Set<string>()
  const edges: { from: string; to: string; label?: string }[] = []
  for (const e of graph.edges) {
    if (!sizes.has(e.from) || !sizes.has(e.to) || e.from === e.to) continue
    const key = `${e.from}->${e.to}`
    if (seen.has(key)) continue
    seen.add(key)
    edges.push({ from: e.from, to: e.to, label: e.label })
    g.setEdge(e.from, e.to)
  }
  dagre.layout(g)

  const items: LaidNode[] = []
  // dagre 坐标带 margin 偏移，且不保证从 0 起 → 归一化到左上角，避免负坐标被 transform 裁掉
  let minX = Infinity
  let minY = Infinity
  for (const n of graph.nodes) {
    const pos = g.node(n.id) as { x: number; y: number } | undefined
    const size = sizes.get(n.id)!
    if (!pos) continue
    minX = Math.min(minX, pos.x - size.w / 2)
    minY = Math.min(minY, pos.y - size.h / 2)
  }
  if (!Number.isFinite(minX)) { minX = 0; minY = 0 }
  for (const n of graph.nodes) {
    const pos = g.node(n.id) as { x: number; y: number } | undefined
    const size = sizes.get(n.id)!
    if (!pos) continue
    items.push({ node: n, x: pos.x - size.w / 2 - minX + 12, y: pos.y - size.h / 2 - minY + 12, w: size.w, h: size.h })
  }

  const laidEdges: LaidEdge[] = []
  for (const e of edges) {
    const de = g.edge(e.from, e.to) as { points?: Point[] } | undefined
    let pts = de?.points ?? []
    if (pts.length < 2) {
      const sp = g.node(e.from) as { x: number; y: number }
      const tp = g.node(e.to) as { x: number; y: number }
      const ss = sizes.get(e.from)!
      const ts = sizes.get(e.to)!
      pts = vertical
        ? [{ x: sp.x, y: sp.y + ss.h / 2 }, { x: tp.x, y: tp.y - ts.h / 2 }]
        : [{ x: sp.x + ss.w / 2, y: sp.y }, { x: tp.x - ts.w / 2, y: tp.y }]
    }
    laidEdges.push({
      ...e,
      d: smoothPath(pts.map(p => ({ x: p.x - minX + 12, y: p.y - minY + 12 }))),
      mid: (() => { const m = polylineMid(pts); return { x: m.x - minX + 12, y: m.y - minY + 12 } })(),
    })
  }

  const meta = g.graph() as { width?: number; height?: number }
  // 内容包围盒优先于 dagre 的 meta 尺寸（归一化后节点可能贴边），两者取大
  let contentW = 0
  let contentH = 0
  for (const it of items) {
    contentW = Math.max(contentW, it.x + it.w)
    contentH = Math.max(contentH, it.y + it.h)
  }
  return {
    items,
    edges: laidEdges,
    width: Math.max(280, Math.ceil(contentW + 12), (meta.width || 0) + 16),
    height: Math.max(180, Math.ceil(contentH + 12), (meta.height || 0) + 16),
  }
}

// 图的结构签名：流式输出时消息 content 每个 token 都变，latestVibegraph 会重新 parse 出新对象，
// 但结构未变。按签名缓存布局，避免每个 token 都跑一遍 dagre、也避免 hover 被无谓清掉
function graphSignature(graph: Vibegraph): string {
  const nodes = graph.nodes.map(n => `${n.id}\u0001${n.label}\u0001${n.kind ?? ''}\u0001${n.file ?? ''}\u0001${n.line ?? ''}\u0001${n.group ?? ''}`).join('\u0002')
  const edges = graph.edges.map(e => `${e.from}>${e.to}>${e.label ?? ''}`).join('\u0002')
  return `${graph.title ?? ''}\u0003${nodes}\u0003${edges}`
}

export function BotGraphView({ graph, onOpenNode }: {
  graph: Vibegraph
  onOpenNode: (node: VibegraphNode) => void
}) {
  const { t } = useI18n()
  const wrapRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  // 右栏默认窄栏（~308px），自上而下比左右横排更贴合；宽栏时用户可手动切换
  const [vertical, setVertical] = useState(true)
  const [hovered, setHovered] = useState<string | null>(null)
  const sig = useMemo(() => graphSignature(graph), [graph])

  const layoutCacheRef = useRef<{ sig: string; vertical: boolean; value: ReturnType<typeof layoutGraph> } | null>(null)
  const layout = useMemo(() => {
    const cached = layoutCacheRef.current
    if (cached && cached.sig === sig && cached.vertical === vertical) return cached.value
    const value = layoutGraph(graph, vertical)
    layoutCacheRef.current = { sig, vertical, value }
    return value
  }, [graph, sig, vertical])
  const { width, height } = layout

  const hoveredNode = hovered ? layout.items.find(it => it.node.id === hovered) ?? null : null

  useEffect(() => { setHovered(null) }, [sig])

  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const e of graph.edges) {
      if (!m.has(e.from)) m.set(e.from, new Set())
      if (!m.has(e.to)) m.set(e.to, new Set())
      m.get(e.from)!.add(e.to)
      m.get(e.to)!.add(e.from)
    }
    return m
  }, [graph])

  const scaleRef = useRef(scale)
  scaleRef.current = scale
  const draggedRef = useRef(false)
  /** 用户自己缩放过/拖过视角后就不再自动适配，免得流式更新把视角拽回去 */
  const userScaledRef = useRef(false)
  /** 缩放落进 DOM 后要做的滚动修正：锚在指针处 / 适配后回到左上角 */
  const scrollFixRef = useRef<{ wx: number; wy: number; px: number; py: number } | { reset: true } | null>(null)

  // 缩放锚在画布上的 (px,py) 视口点：先把该点的内容坐标记下来，等 scale 落进 DOM 后
  // 再按新比例反算 scrollLeft/Top，指针下的内容就不会跑
  const applyZoom = (next: number, px: number, py: number) => {
    const el = wrapRef.current
    const prev = scaleRef.current
    if (!el || next === prev) return
    userScaledRef.current = true
    // 同一帧里的连续滚轮事件共享第一次的锚点：此时 DOM 还是旧 scale，scrollLeft 只有第一次是对的
    const pending = scrollFixRef.current
    if (!pending || 'reset' in pending) {
      scrollFixRef.current = { wx: (el.scrollLeft + px) / prev, wy: (el.scrollTop + py) / prev, px, py }
    }
    // 连续滚轮事件可能落在同一帧里，scaleRef 必须立即前移，下一次才算得对
    scaleRef.current = next
    setScale(next)
  }
  useLayoutEffect(() => {
    const fix = scrollFixRef.current
    if (!fix) return
    scrollFixRef.current = null
    const el = wrapRef.current
    if (!el) return
    if ('reset' in fix) {
      el.scrollLeft = 0
      el.scrollTop = 0
    } else {
      el.scrollLeft = fix.wx * scale - fix.px
      el.scrollTop = fix.wy * scale - fix.py
    }
  }, [scale])

  const fit = (mode: 'all' | 'width' = 'all') => {
    const el = wrapRef.current
    if (!el) return
    const byW = (el.clientWidth - 8) / width
    const byH = (el.clientHeight - 8) / height
    // 竖向树通常比窄栏宽：首屏宁可横向出滚动条，也不把 11px 标签缩到看不清。
    // 1.0 是上限（不放大），READABLE_SCALE 是下限（0.9 × 11px ≈ 10px）
    const next = mode === 'width'
      ? Math.max(READABLE_SCALE, Math.min(1, byW))
      : Math.max(0.35, Math.min(1, byW, byH))
    // 适配后视角要回左上角：scale 变了就等 effect 一起做，免得先按旧 scale 滚、再被布局纠正
    if (next === scaleRef.current) {
      el.scrollLeft = 0
      el.scrollTop = 0
      return
    }
    scrollFixRef.current = { reset: true }
    scaleRef.current = next
    setScale(next)
  }

  // 首屏自动适配一次（竖向默认在窄栏里会超出宽度）。用 rAF 等布局落定，
  // 不挂 ResizeObserver —— 缩放会改变滚动条有无、再触发适配，容易来回抖。
  const fitRef = useRef(fit)
  fitRef.current = fit
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (!userScaledRef.current && el.clientWidth > 0 && el.clientHeight > 0) fitRef.current('width')
      })
    })
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2) }
  }, [sig, vertical])

  const applyZoomRef = useRef(applyZoom)
  applyZoomRef.current = applyZoom

  // 滚轮缩放：锚在光标处；必须 passive:false，否则浏览器会先把页面/容器滚掉
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      // deltaMode: 0=像素 1=行 2=页；滚轮一格在行模式下只有 3 左右，必须归一化，否则几乎缩不动
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1
      const next = Math.max(0.35, Math.min(2.5, scaleRef.current * Math.exp(-e.deltaY * unit * 0.0012)))
      applyZoomRef.current(next, e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // 空白/节点上按住拖动 = 平移画布（超 3px 才算拖动，避免吞掉点击打开文件）
  const [panning, setPanning] = useState(false)
  const startPan = (e: ReactMouseEvent) => {
    if (e.button !== 0) return
    const el = wrapRef.current
    if (!el) return
    // 滚动条区域不接管：clientWidth/Height 不含滚动条，命中之外就是原生拖条
    const rect = el.getBoundingClientRect()
    if (e.clientX - rect.left >= el.clientWidth || e.clientY - rect.top >= el.clientHeight) return
    // 不 preventDefault 的话拖动会顺带选中节点文字
    e.preventDefault()
    draggedRef.current = false
    const sx = e.clientX
    const sy = e.clientY
    const sl = el.scrollLeft
    const st = el.scrollTop
    let moved = false
    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - sx
      const dy = ev.clientY - sy
      if (!moved && Math.abs(dx) + Math.abs(dy) <= 3) return
      if (!moved) setPanning(true)
      moved = true
      draggedRef.current = true
      userScaledRef.current = true
      el.scrollLeft = sl - dx
      el.scrollTop = st - dy
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onUp)
      setPanning(false)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onUp)
  }

  const zoom = (next: (s: number) => number) => {
    const el = wrapRef.current
    if (!el) return
    applyZoom(next(scaleRef.current), el.clientWidth / 2, el.clientHeight / 2)
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-bot-graph="1">
      <div className="shrink-0 h-8 px-2 flex items-center gap-1 border-b border-ide-border">
        <Workflow size={13} className="shrink-0 text-ide-accent" />
        <span className="text-[11px] text-ide-text truncate flex-1 min-w-0">{graph.title || t('Call Graph')}</span>
        <span className="shrink-0 text-[10px] text-ide-text-muted/50 tabular-nums">{graph.nodes.length} {t('nodes')} · {graph.edges.length} {t('edges')}</span>
        <div className="shrink-0 w-px h-3 bg-ide-border/70 mx-0.5" />
        <button
          onClick={() => { userScaledRef.current = false; setVertical(v => !v) }}
          className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text"
          title={vertical ? t('Switch to horizontal layout') : t('Switch to vertical layout')}
        >
          {vertical ? <ArrowDownUp size={11} /> : <ArrowLeftRight size={11} />}
        </button>
        <button onClick={() => zoom(s => Math.max(0.35, s - 0.1))} className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text" title={t('Zoom Out')}><Minus size={11} /></button>
        <button onClick={() => zoom(s => Math.min(2.5, s + 0.1))} className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text" title={t('Zoom In')}><Plus size={11} /></button>
        <button onClick={() => { userScaledRef.current = false; fit('all') }} className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text" title={t('Fit')}><Maximize2 size={11} /></button>
      </div>

      <div
        ref={wrapRef}
        className="flex-1 min-h-0 overflow-auto bg-ide-bg/30"
        style={{
          // 点阵底纹给画布一点纵深；颜色取主题边框色，避免硬编码
          backgroundImage: 'radial-gradient(rgb(var(--ide-border) / 0.6) 1px, transparent 1px)',
          backgroundSize: '14px 14px',
          cursor: panning ? 'grabbing' : 'grab',
        }}
        onMouseDown={startPan}
        onMouseLeave={() => setHovered(null)}
        onDragStart={(e) => e.preventDefault()}
      >
        <div style={{ width: width * scale, height: height * scale, position: 'relative' }}>
          <div style={{ position: 'absolute', left: 0, top: 0, width, height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
            <svg width={width} height={height} className="absolute left-0 top-0" style={{ pointerEvents: 'none' }}>
              <defs>
                <marker id="bot-graph-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                  <path d="M0.5 0.8 L6 3.5 L0.5 6.2" fill="none" stroke="rgb(var(--ide-text-muted))" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" opacity="0.8" />
                </marker>
                <marker id="bot-graph-arrow-active" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                  <path d="M0.5 0.8 L6 3.5 L0.5 6.2" fill="none" stroke="rgb(var(--ide-accent))" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                </marker>
              </defs>
              {layout.edges.map((e, i) => {
                const active = !!hovered && (hovered === e.from || hovered === e.to)
                const text = e.label ? fitEdgeLabel(e.label) : ''
                const labelW = text ? measureWith(text, EDGE_FONT, true) + 10 : 0
                // 胶囊压在边中点上（不是悬在上方），文字用 middle 基线在 SVG 里真居中
                const pillY = e.mid.y - EDGE_PILL_H / 2
                return (
                  <g key={`e-${i}`} opacity={hovered ? (active ? 1 : 0.18) : 0.9}>
                    <path
                      d={e.d}
                      fill="none"
                      stroke={active ? 'rgb(var(--ide-accent))' : 'rgb(var(--ide-border))'}
                      strokeWidth={active ? 1.6 : 1.2}
                      markerEnd={active ? 'url(#bot-graph-arrow-active)' : 'url(#bot-graph-arrow)'}
                    />
                    {text && (
                      <g>
                        <rect
                          x={e.mid.x - labelW / 2}
                          y={pillY}
                          width={labelW}
                          height={EDGE_PILL_H}
                          rx={4}
                          fill="rgb(var(--ide-bg))"
                          stroke={active ? 'rgb(var(--ide-accent) / 0.5)' : 'rgb(var(--ide-border) / 0.7)'}
                          strokeWidth={0.75}
                        />
                        <text
                          x={e.mid.x}
                          y={e.mid.y}
                          dominantBaseline="middle"
                          fontSize={EDGE_FONT}
                          textAnchor="middle"
                          fill={active ? 'rgb(var(--ide-accent))' : 'rgb(var(--ide-text-muted))'}
                          style={{ fontFamily: MONO_FONT }}
                        >{text}</text>
                      </g>
                    )}
                  </g>
                )
              })}
            </svg>

            {layout.items.map(({ node: n, x, y, w, h }) => {
              const Icon = kindIcon(n.kind)
              const adj = !!hovered && (neighbors.get(hovered)?.has(n.id) ?? false)
              const dim = !!hovered && hovered !== n.id && !adj
              const active = hovered === n.id
              const kindStyle = getKindStyle(n.kind || '')
              return (
                <div
                  key={n.id}
                  className={`absolute flex items-center rounded-lg border bg-ide-panel transition-colors ${
                    n.file ? 'cursor-pointer' : 'cursor-default'
                  } ${active ? 'border-ide-accent bg-ide-hover shadow-sm' : adj ? 'border-ide-accent/45' : 'border-ide-border'} ${
                    dim ? 'opacity-40' : ''
                  }`}
                  style={{ left: x, top: y, width: w, height: h, paddingLeft: PAD_L, paddingRight: PAD_R, gap: ICON_GAP }}
                  onMouseEnter={() => setHovered(n.id)}
                  onMouseLeave={() => setHovered(prev => (prev === n.id ? null : prev))}
                  onClick={() => { if (n.file && !draggedRef.current) onOpenNode(n) }}
                >
                  <span
                    className="shrink-0 flex items-center justify-center rounded"
                    style={{ width: ICON_BOX, height: ICON_BOX, ...kindStyle }}
                  >
                    <Icon size={11} />
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate text-[11px] leading-none ${n.file ? 'text-ide-text font-medium' : 'text-ide-text-muted'}`}
                  >{n.label}</span>
                </div>
              )
            })}

            {/* hover 才出的文件位置浮签：节点本身不再常驻显示 file:line。
                浮签贴容器底边时上翻，避免被 overflow 裁掉 */}
            {(() => {
              const it = hoveredNode
              if (!it?.node.file) return null
              const label = `${it.node.file}${it.node.line ? `:${it.node.line}` : ''}`
              const tw = Math.min(measureWith(label, 9, true) + 14, 420)
              const below = it.y + it.h + 4 + 18 <= height
              return (
                <div
                  className="absolute pointer-events-none rounded border border-ide-border bg-ide-bg/95 px-1.5 py-0.5 text-[9px] leading-none text-ide-text-muted shadow-md"
                  style={{
                    left: Math.max(2, Math.min(it.x + it.w / 2 - tw / 2, width - tw - 2)),
                    top: below ? it.y + it.h + 4 : it.y - 22,
                    maxWidth: tw,
                    fontFamily: MONO_FONT,
                  }}
                >
                  <span className="block truncate">{label}</span>
                </div>
              )
            })()}
          </div>
        </div>
      </div>
    </div>
  )
}
