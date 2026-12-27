export const LONG_TEXT_MIN_CHARS = 600
export const LONG_TEXT_MIN_LINES = 12

export function normalizeNewlines(text: string): string {
  return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text
}

export function countLines(text: string): number {
  const t = normalizeNewlines(text).trim()
  if (!t) return 0
  let lines = 1
  for (let i = 0; i < t.length; i++) {
    if (t.charCodeAt(i) === 10) lines++
  }
  return lines
}

export function isLongText(text: string): boolean {
  const t = normalizeNewlines(text).trim()
  if (!t) return false
  if (t.length >= LONG_TEXT_MIN_CHARS) return true
  let lines = 1
  for (let i = 0; i < t.length; i++) {
    if (t.charCodeAt(i) === 10 && ++lines >= LONG_TEXT_MIN_LINES) return true
  }
  return false
}

export function pastedTextTitle(text: string): string {
  const line = normalizeNewlines(text).split('\n').map(l => l.trim()).find(Boolean) || ''
  return line.length > 120 ? line.slice(0, 120) + '…' : line
}

export interface ImageToken {
  key: string
  raw: string
  start: number
  end: number
  absPath: string
}

const IMAGE_EXT_PATTERN = 'png|jpe?g|gif|webp|bmp|svg|avif|ico'
const IMAGE_TOKEN_RE = new RegExp(
  `(^|[\\s;；,，:：(（])@(((?:[A-Za-z]:[\\\\/]|[\\\\/])[^\\n@]+?|[^\\s@]+?)\\.(?:${IMAGE_EXT_PATTERN}))(?=$|[\\s,;，。.!?！？:：)\\]】"'\\x60])`,
  'gim',
)

export function resolveImageTokenPath(rawPath: string, workspacePath: string | null): string | null {
  const p = rawPath.trim()
  if (!p) return null
  if (/^[A-Za-z]:[\\/]/.test(p)) return p.replace(/\//g, '\\')
  if (/^[\\/]/.test(p)) return p
  if (!workspacePath) return null
  const sep = workspacePath.includes('\\') ? '\\' : '/'
  return workspacePath.replace(/[\\/]+$/, '') + sep + p.replace(/[\\/]/g, sep)
}

export function parseImageTokens(content: string, workspacePath: string | null): ImageToken[] {
  const tokens: ImageToken[] = []
  IMAGE_TOKEN_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = IMAGE_TOKEN_RE.exec(content)) !== null) {
    const prefix = m[1] || ''
    const rawPath = m[2]
    const absPath = resolveImageTokenPath(rawPath, workspacePath)
    if (!absPath) continue
    const start = m.index + prefix.length
    const end = m.index + m[0].length
    const raw = content.slice(start, end)
    tokens.push({ key: raw, raw, start, end, absPath })
  }
  return tokens
}

export function stripImageTokens(content: string, tokens: ImageToken[]): string {
  if (tokens.length === 0) return content
  const lines = content.split('\n')
  const out: string[] = []
  let lineStart = 0
  for (const line of lines) {
    const lineEnd = lineStart + line.length
    const inLine = tokens.filter(tok => tok.start >= lineStart && tok.end <= lineEnd)
    if (inLine.length === 0) {
      out.push(line)
      lineStart = lineEnd + 1
      continue
    }
    let next = line
    for (const tok of [...inLine].sort((a, b) => b.start - a.start)) {
      next = next.slice(0, tok.start - lineStart) + next.slice(tok.end - lineStart)
    }
    if (!/^[\s;；,，]*$/.test(next)) out.push(next)
    lineStart = lineEnd + 1
  }
  return out.join('\n').trim()
}
