import { useMemo, useRef, useState } from 'react'
import dagre from 'dagre'
import { Maximize2, Minus, Plus } from 'lucide-react'
import type { Vibegraph, VibegraphNode } from '../../bots/graphSchema'
import { useI18n } from '../../i18n'

const NODE_H = 34
const FONT = 12

function nodeWidth(label: string): number {
  return Math.max(110, Math.min(260, label.length * 7.2 + 28))
}

export function BotGraphView({ graph, onOpenNode }: {
  graph: Vibegraph
  onOpenNode: (node: VibegraphNode) => void
}) {
  const { t } = useI18n()
  const wrapRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  const layout = useMemo(() => {
    const g = new dagre.graphlib.Graph()
    g.setGraph({ rankdir: 'LR', nodesep: 22, ranksep: 64, marginx: 24, marginy: 24 })
    g.setDefaultEdgeLabel(() => ({}))
    for (const n of graph.nodes) g.setNode(n.id, { width: nodeWidth(n.label), height: NODE_H })
    for (const e of graph.edges) g.setEdge(e.from, e.to)
    dagre.layout(g)
    return g
  }, [graph])

  const meta = layout.graph()
  const width = Math.max(320, (meta.width || 0) + 16)
  const height = Math.max(200, (meta.height || 0) + 16)
  const byId = new Map(graph.nodes.map(n => [n.id, n]))

  const fit = () => {
    const el = wrapRef.current
    if (!el) return
    setScale(Math.max(0.35, Math.min(1, (el.clientWidth - 8) / width, (el.clientHeight - 8) / height)))
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="shrink-0 h-8 px-2 flex items-center gap-1 border-b border-ide-border">
        <span className="text-[11px] text-ide-text truncate flex-1 min-w-0">{graph.title || t('Call Graph')}</span>
        <span className="shrink-0 text-[10px] text-ide-text-muted/50">{graph.nodes.length} {t('nodes')} · {graph.edges.length} {t('edges')}</span>
        <button onClick={() => setScale(s => Math.max(0.35, s - 0.1))} className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text"><Minus size={11} /></button>
        <button onClick={() => setScale(s => Math.min(2.5, s + 0.1))} className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text"><Plus size={11} /></button>
        <button onClick={fit} className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text" title={t('Fit')}><Maximize2 size={11} /></button>
      </div>
      <div ref={wrapRef} className="flex-1 min-h-0 overflow-auto bg-ide-bg/30">
        <svg data-bot-graph="1" width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`} className="block">
          <defs>
            <marker id="bot-graph-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
              <path d="M0,0 L8,4 L0,8 Z" fill="rgb(var(--ide-text-muted) / 0.6)" />
            </marker>
          </defs>
          {graph.edges.map((e, i) => {
            const edge = layout.edge(e.from, e.to) as any
            const pts: Array<{ x: number; y: number }> = edge?.points || []
            if (pts.length < 2) return null
            const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ')
            const mid = pts[Math.floor(pts.length / 2)]
            return (
              <g key={`e-${i}`}>
                <path d={d} fill="none" stroke="rgb(var(--ide-text-muted) / 0.5)" strokeWidth={1.2} markerEnd="url(#bot-graph-arrow)" />
                {e.label && (
                  <text x={mid.x} y={mid.y - 4} fontSize={9} textAnchor="middle" fill="rgb(var(--ide-text-muted) / 0.7)">{e.label}</text>
                )}
              </g>
            )
          })}
          {graph.nodes.map(n => {
            const pos = layout.node(n.id) as any
            if (!pos) return null
            const w = nodeWidth(n.label)
            const x = pos.x - w / 2
            const y = pos.y - NODE_H / 2
            return (
              <g
                key={n.id}
                transform={`translate(${x},${y})`}
                className={n.file ? 'cursor-pointer' : 'cursor-default'}
                onClick={() => { if (n.file) onOpenNode(n) }}
              >
                <rect
                  width={w}
                  height={NODE_H}
                  rx={7}
                  fill="rgb(var(--ide-sidebar))"
                  stroke={n.file ? 'rgb(var(--ide-accent) / 0.55)' : 'rgb(var(--ide-border))'}
                  strokeWidth={1}
                />
                <text x={10} y={NODE_H / 2 + 4} fontSize={FONT} fill="rgb(var(--ide-text))">{clip(n.label, w - 20)}</text>
                {n.kind && <circle cx={w - 8} cy={NODE_H / 2} r={2.2} fill="rgb(var(--ide-accent) / 0.7)" />}
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

function clip(text: string, maxPx: number): string {
  const maxChars = Math.max(6, Math.floor(maxPx / 7.2))
  return text.length > maxChars ? text.slice(0, maxChars - 1) + '…' : text
}
