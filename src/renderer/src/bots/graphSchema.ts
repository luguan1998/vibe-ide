import type { AiMessage } from '@shared/types'

export interface VibegraphNode {
  id: string
  label: string
  kind?: string
  file?: string
  line?: number
  group?: string
}

export interface VibegraphEdge {
  from: string
  to: string
  label?: string
}

export interface Vibegraph {
  version: 1
  title?: string
  nodes: VibegraphNode[]
  edges: VibegraphEdge[]
}

export interface VibegraphParse {
  graph?: Vibegraph
  error?: string
  raw?: string
}

const FENCE_RE = /```vibegraph\s*\n?([\s\S]*?)```/gi

export function parseVibegraph(text: string): VibegraphParse {
  if (!text || !text.includes('```vibegraph')) return {}
  let match: RegExpExecArray | null
  let last: string | null = null
  FENCE_RE.lastIndex = 0
  while ((match = FENCE_RE.exec(text))) last = match[1]
  if (last == null) return {}
  const raw = last.trim()
  let data: any
  try {
    data = JSON.parse(raw)
  } catch (e: any) {
    return { error: `Invalid JSON: ${e?.message || e}`, raw }
  }
  if (!data || !Array.isArray(data.nodes)) return { error: 'nodes must be an array', raw }
  if (data.nodes.length === 0 || data.nodes.length > 200) return { error: 'nodes must contain 1-200 items', raw }
  if (data.edges != null && !Array.isArray(data.edges)) return { error: 'edges must be an array', raw }
  if (Array.isArray(data.edges) && data.edges.length > 400) return { error: 'edges must contain at most 400 items', raw }

  const nodes: VibegraphNode[] = []
  const ids = new Set<string>()
  for (const item of data.nodes) {
    if (!item || typeof item.id !== 'string' || typeof item.label !== 'string') {
      return { error: 'each node needs string id and label', raw }
    }
    if (ids.has(item.id)) return { error: `duplicate node id: ${item.id}`, raw }
    ids.add(item.id)
    nodes.push({
      id: item.id,
      label: item.label,
      kind: typeof item.kind === 'string' ? item.kind : undefined,
      file: typeof item.file === 'string' ? item.file : undefined,
      line: Number.isFinite(item.line) ? Number(item.line) : undefined,
      group: typeof item.group === 'string' ? item.group : undefined,
    })
  }

  const edges: VibegraphEdge[] = []
  for (const item of Array.isArray(data.edges) ? data.edges : []) {
    if (!item || typeof item.from !== 'string' || typeof item.to !== 'string') {
      return { error: 'each edge needs string from and to', raw }
    }
    if (!ids.has(item.from) || !ids.has(item.to)) {
      return { error: `edge endpoint missing: ${item.from} -> ${item.to}`, raw }
    }
    edges.push({ from: item.from, to: item.to, label: typeof item.label === 'string' ? item.label : undefined })
  }

  return {
    graph: {
      version: 1,
      title: typeof data.title === 'string' ? data.title : undefined,
      nodes,
      edges,
    },
    raw,
  }
}

export function latestVibegraph(messages: AiMessage[]): VibegraphParse {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.type !== 'assistant' || typeof m.content !== 'string' || !m.content.includes('```vibegraph')) continue
    const parsed = parseVibegraph(m.content)
    if (parsed.graph || parsed.error) return parsed
  }
  return {}
}
