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

// 只有结束围栏锚行首：节点 label 里常出现 "```vibegraph" 字样（如 latestVibegraph(messages) 解析 ```vibegraph），
// 不锚定结束围栏时第一段匹配会停在内嵌反引号处，JSON 被拦腰截断 → Unterminated string。
const FENCE_RE = /```vibegraph[^\n]*\n([\s\S]*?)^[ \t]*```[ \t]*$/gim

export function parseVibegraph(text: string): VibegraphParse {
  if (!text || !text.includes('```vibegraph')) return {}
  const matches = Array.from(text.matchAll(FENCE_RE), m => m[1].trim())
  if (matches.length === 0) return {}
  // 从后往前取第一个能解析的块；全都非法则用最后一块报错（展示的是最新那张图）
  let data: any
  let raw = matches[matches.length - 1]
  let parseError: string | undefined
  for (let i = matches.length - 1; i >= 0; i--) {
    try {
      data = JSON.parse(matches[i])
      raw = matches[i]
      break
    } catch (e: any) {
      if (!parseError) parseError = `Invalid JSON: ${e?.message || e}`
    }
  }
  if (data === undefined) return { error: parseError, raw }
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

export function vibegraphArtifactKey(message: AiMessage, index: number): string {
  return message.messageId || `${message.timestamp ?? 0}:${index}`
}

export function getVibegraphArtifact(messages: AiMessage[], key: string): VibegraphParse | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m.type !== 'assistant' || typeof m.content !== 'string' || !m.content.includes('```vibegraph')) continue
    if (vibegraphArtifactKey(m, i) !== key) continue
    const parsed = parseVibegraph(m.content)
    return parsed.graph ? parsed : null
  }
  return null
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
