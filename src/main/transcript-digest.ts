import { open, stat } from 'fs/promises'
import { parseUserTurns } from './ai'
import { textFromContent } from './pi/protocol'

export type TranscriptBackend = 'claude' | 'pi'

export interface TranscriptDigest {
  turns: string[]
  lastAssistant: string
}

const TAIL_CHUNK = 64 * 1024
const TAIL_MAX = 2 * 1024 * 1024

function claudeAssistantText(msg: any): string {
  const content = msg?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.filter((p: any) => p?.type === 'text' && typeof p.text === 'string').map((p: any) => p.text).join('\n')
  }
  return ''
}

function extractClaude(lines: string[]): TranscriptDigest {
  const userLines: string[] = []
  let lastAssistant = ''
  for (const line of lines) {
    let msg: any
    try { msg = JSON.parse(line) } catch { continue }
    if (msg.type === 'user' && typeof msg.message?.content === 'string') userLines.push(line)
    else if (msg.type === 'assistant') {
      const text = claudeAssistantText(msg)
      if (text) lastAssistant = text
    }
  }
  const turns = parseUserTurns(userLines).map(t => t.content)
  return { turns, lastAssistant: lastAssistant.slice(0, 4000) }
}

function extractPi(lines: string[]): TranscriptDigest {
  const turns: string[] = []
  let lastAssistant = ''
  for (const line of lines) {
    let rec: any
    try { rec = JSON.parse(line) } catch { continue }
    if (rec?.type !== 'message') continue
    const content = textFromContent(rec.message?.content)
    if (!content.trim()) continue
    if (rec.message?.role === 'user') turns.push(content)
    else if (rec.message?.role === 'assistant') lastAssistant = content
  }
  return { turns, lastAssistant: lastAssistant.slice(0, 4000) }
}

export async function readTranscriptDigest(
  jsonlPath: string,
  backend: TranscriptBackend,
  lastN: number,
  maxBytes = TAIL_MAX,
): Promise<TranscriptDigest | null> {
  const st = await stat(jsonlPath).catch(() => null)
  if (!st) return null
  const fh = await open(jsonlPath, 'r').catch(() => null)
  if (!fh) return null
  try {
    const extract = backend === 'pi' ? extractPi : extractClaude
    let pos = st.size
    let total = 0
    let chunk = TAIL_CHUNK
    const chunks: Buffer[] = []
    let digest: TranscriptDigest = { turns: [], lastAssistant: '' }
    while (pos > 0 && total < maxBytes) {
      const len = Math.min(chunk, pos, maxBytes - total)
      pos -= len
      chunk *= 2
      const buf = Buffer.alloc(len)
      await fh.read(buf, 0, len, pos)
      chunks.unshift(buf)
      total += len
      const lines = Buffer.concat(chunks).toString('utf-8').split('\n')
      if (pos > 0) lines.shift()
      digest = extract(lines)
      if (digest.turns.length >= lastN && digest.lastAssistant) break
    }
    return digest
  } finally {
    await fh.close()
  }
}
