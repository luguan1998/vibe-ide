import { BrowserWindow } from 'electron'
import { randomBytes } from 'crypto'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { IPC_CHANNELS, type BrowserPlaybook, type BrowserPlaybookInput, type BrowserPlaybookParam, type BrowserPlaybookStep } from '../shared/types'
import { botMemoryDir } from './bot-memory'

const INDEX_MAX_CHARS = 6000
const HINT_MAX_PLAYBOOKS = 2
const HINT_MAX_CHARS = 8000

function playbooksFile(botId: string): string {
  return join(botMemoryDir(botId), 'playbooks.json')
}

export async function loadBrowserPlaybooks(botId: string): Promise<BrowserPlaybook[]> {
  try {
    const raw = JSON.parse(await readFile(playbooksFile(botId), 'utf-8'))
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

async function writePlaybooks(botId: string, playbooks: BrowserPlaybook[]): Promise<void> {
  await mkdir(botMemoryDir(botId), { recursive: true })
  await writeFile(playbooksFile(botId), JSON.stringify(playbooks, null, 2), 'utf8')
}

function notifyBrowserPlaybooksChanged(botId: string): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC_CHANNELS.BOT_PLAYBOOKS_CHANGED, botId)
  }
}

function cleanParams(raw: unknown): BrowserPlaybookParam[] {
  if (!Array.isArray(raw)) return []
  const out: BrowserPlaybookParam[] = []
  for (const p of raw) {
    const name = String(p?.name ?? '').trim()
    if (!name) continue
    const description = String(p?.description ?? '').trim()
    const example = String(p?.example ?? '').trim()
    out.push({ name, ...(description ? { description } : {}), ...(example ? { example } : {}) })
  }
  return out
}

function cleanSteps(raw: unknown): BrowserPlaybookStep[] {
  if (!Array.isArray(raw)) return []
  const out: BrowserPlaybookStep[] = []
  for (const s of raw) {
    const action = String(typeof s === 'string' ? s : s?.action ?? '').trim()
    if (!action) continue
    const tool = typeof s === 'string' ? '' : String(s?.tool ?? '').trim()
    out.push({ ...(tool ? { tool } : {}), action })
  }
  return out
}

export async function saveBrowserPlaybook(botId: string, input: BrowserPlaybookInput): Promise<{ entry: BrowserPlaybook; playbooks: BrowserPlaybook[] }> {
  const playbooks = await loadBrowserPlaybooks(botId)
  const name = String(input.name ?? '').trim()
  const site = String(input.site ?? '').trim()
  const params = cleanParams(input.params)
  const steps = cleanSteps(input.steps)
  const notes = String(input.notes ?? '').trim() || undefined
  const summary = String(input.summary ?? '').trim() || undefined
  if (!name || !site || !steps.length) throw new Error('name, site and at least one step are required')
  const now = Date.now()
  const idx = input.id ? playbooks.findIndex(p => p.id === input.id) : -1
  let entry: BrowserPlaybook
  if (idx >= 0) {
    entry = { ...playbooks[idx], name, site, summary, params, steps, notes, updatedAt: now }
    playbooks[idx] = entry
  } else {
    entry = {
      id: `pb-${now.toString(36)}-${randomBytes(3).toString('hex')}`,
      name,
      site,
      ...(summary ? { summary } : {}),
      params,
      steps,
      ...(notes ? { notes } : {}),
      updatedAt: now,
    }
    playbooks.push(entry)
  }
  await writePlaybooks(botId, playbooks)
  notifyBrowserPlaybooksChanged(botId)
  return { entry, playbooks }
}

export async function deleteBrowserPlaybook(botId: string, id: string): Promise<BrowserPlaybook[]> {
  const playbooks = await loadBrowserPlaybooks(botId)
  const next = playbooks.filter(p => p.id !== id)
  if (next.length !== playbooks.length) {
    await writePlaybooks(botId, next)
    notifyBrowserPlaybooksChanged(botId)
  }
  return next
}

function paramSummary(p: BrowserPlaybookParam): string {
  const extras = [p.description, p.example ? `示例: ${p.example}` : ''].filter(Boolean).join('; ')
  return extras ? `${p.name}（${extras}）` : p.name
}

export function renderBrowserPlaybook(pb: BrowserPlaybook): string {
  const lines = [`### ${pb.name} [${pb.id}]`, `站点: ${pb.site}`]
  if (pb.summary) lines.push(`适用: ${pb.summary}`)
  if (pb.params.length) lines.push(`参数: ${pb.params.map(paramSummary).join('；')}`)
  lines.push('步骤:')
  pb.steps.forEach((s, i) => lines.push(`${i + 1}. ${s.tool ? `[${s.tool}] ` : ''}${s.action}`))
  if (pb.notes) lines.push(`注意事项: ${pb.notes.replace(/\n/g, '\n  ')}`)
  return lines.join('\n')
}

export function renderBrowserPlaybookIndex(playbooks: BrowserPlaybook[]): string {
  if (!playbooks.length) return ''
  const sorted = [...playbooks].sort((a, b) => b.updatedAt - a.updatedAt)
  const lines: string[] = []
  let used = 0
  let omitted = 0
  for (const pb of sorted) {
    const params = pb.params.length ? ` | 参数: ${pb.params.map(p => p.name).join(', ')}` : ''
    const summary = pb.summary ? ` | ${pb.summary}` : ''
    const line = `- ${pb.name} [${pb.id}] | 站点: ${pb.site}${params}${summary}`
    if (lines.length && used + line.length > INDEX_MAX_CHARS) {
      omitted++
      continue
    }
    lines.push(line)
    used += line.length + 1
  }
  return [
    '## 浏览器自动化记忆（Playbooks）',
    '索引（完整流程用 browser_playbook_get 按 id 或站点读取）：',
    ...lines,
    ...(omitted ? [`…另有 ${omitted} 条未列出，可用 browser_playbook_get 按站点查询`] : []),
  ].join('\n')
}

function globMatch(pattern: string, text: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  try {
    return new RegExp(`^${escaped}$`, 'i').test(text)
  } catch {
    return false
  }
}

function playbookMatchesUrl(site: string, url: string): boolean {
  const pattern = site.trim().toLowerCase().replace(/\\/g, '/')
  const rawUrl = url.trim()
  if (!pattern || !rawUrl) return false
  const lowerUrl = rawUrl.toLowerCase()
  if (lowerUrl.startsWith('file:')) {
    let filePath = lowerUrl
    try {
      filePath = decodeURIComponent(new URL(rawUrl).pathname).toLowerCase()
    } catch {}
    if (pattern.startsWith('file:')) return globMatch(pattern, lowerUrl)
    const targets = [filePath, filePath.replace(/^\//, ''), lowerUrl]
    if (pattern.includes('*')) return targets.some(t => globMatch(pattern, t))
    return targets.some(t => t.includes(pattern))
  }
  let host = ''
  let hostPort = ''
  let pathPart = ''
  try {
    const parsed = new URL(rawUrl)
    host = parsed.hostname.toLowerCase()
    hostPort = parsed.host.toLowerCase()
    pathPart = `${parsed.pathname}${parsed.search}`.toLowerCase()
  } catch {}
  if (pattern.includes('://')) return globMatch(pattern, lowerUrl)
  if (pattern.includes('/')) return globMatch(pattern, `${hostPort}${pathPart}`) || globMatch(pattern, `${host}${pathPart}`)
  if (pattern.includes('*')) return globMatch(pattern, host) || globMatch(pattern, hostPort)
  return host === pattern || host.endsWith(`.${pattern}`)
}

export async function browserPlaybookHint(sessionId: string, url: string): Promise<string> {
  if (!sessionId || !url || url === 'about:blank') return ''
  const playbooks = await loadBrowserPlaybooks(sessionId)
  if (!playbooks.length) return ''
  const matches = playbooks
    .filter(p => playbookMatchesUrl(p.site, url))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, HINT_MAX_PLAYBOOKS)
  if (!matches.length) return ''
  let out = `[自动化记忆] 当前页面命中 ${matches.length} 条已保存的 playbook，可直接参考执行（步骤中的 {参数} 需替换为实际值；若步骤与当前页面不符，以页面实际为准）：\n\n${matches.map(renderBrowserPlaybook).join('\n\n')}`
  if (out.length > HINT_MAX_CHARS) out = `${out.slice(0, HINT_MAX_CHARS)}\n…(truncated)`
  return out
}
