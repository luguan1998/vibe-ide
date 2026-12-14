// Kind → theme CSS variable mapping (values are "R G B" triplets via var(--ide-xxx))
const KIND_VARS: Record<string, string> = {
  function: 'var(--ide-accent)', method: 'var(--ide-accent)',
  class: 'var(--ide-accent)', interface: 'var(--ide-success)',
  variable: 'var(--ide-warning)', constant: 'var(--ide-warning)',
  type_alias: 'var(--ide-success)', component: 'var(--ide-accent)',
  enum: 'var(--ide-text-muted)', module: 'var(--ide-text-muted)',
  property: 'var(--ide-text-muted)',
  // vibegraph（Bot 调用图）里的自由 kind：按语义归到主题色，避免全部退成灰色
  store: 'var(--ide-warning)', ipc: 'var(--ide-success)', renderer: 'var(--ide-accent)',
  engine: 'var(--ide-warning)', automation: 'var(--ide-success)', hook: 'var(--ide-warning)',
  file: 'var(--ide-text-muted)', tool: 'var(--ide-text-muted)',
}
const FALLBACK_VAR = 'var(--ide-text-muted)'

function getKindVar(kind: string): string { return KIND_VARS[kind] || FALLBACK_VAR }

// For inline styles: color = rgb(var) text, backgroundColor = rgb(var / 0.12) bg
export function getKindStyle(kind: string): { color: string; backgroundColor: string } {
  const v = getKindVar(kind)
  return {
    color: `rgb(${v})`,
    backgroundColor: `rgb(${v} / 0.12)`,
  }
}

// Legacy hex fallback for SVG/Canvas (CallGraphOverlay uses this)
const KIND_COLORS_HEX: Record<string, string> = {
  function: '#facc15', method: '#facc15',
  class: '#60a5fa', interface: '#4ade80',
  variable: '#c084fc', constant: '#fb923c',
  type: '#2dd4bf', component: '#f472b6',
  // 引用兜底出来的「使用处」节点（不是符号，只是一个位置）
  ref: '#94a3b8',
}
export function getKindColorHex(kind: string): string { return KIND_COLORS_HEX[kind] || '#888' }