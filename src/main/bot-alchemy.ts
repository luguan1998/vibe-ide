import { BrowserWindow, ipcMain } from 'electron'
import { spawn } from 'child_process'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { IPC_CHANNELS, type AlchemyLab, type AlchemyRound, type AlchemySnapshot } from '../shared/types'
import { botMemoryDir } from './bot-memory'
import { callRenderer } from './bot-control'

const COMMAND_TIMEOUT_MS = 10 * 60_000
const OUTPUT_KEEP = 64 * 1024
const OUTPUT_TAIL = 1200

function alchemyDir(botId: string): string {
  return join(botMemoryDir(botId), 'alchemy')
}

function alchemyTsvPath(botId: string): string {
  return join(alchemyDir(botId), 'results.tsv')
}

function labFile(botId: string): string {
  return join(alchemyDir(botId), 'lab.json')
}

function notifyAlchemyChanged(botId: string): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC_CHANNELS.BOT_ALCHEMY_CHANGED, botId)
  }
}

function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '')
}

async function readLab(botId: string): Promise<AlchemyLab | null> {
  try {
    const raw = JSON.parse(await readFile(labFile(botId), 'utf-8'))
    return raw && typeof raw === 'object' && Array.isArray(raw.rounds) ? raw as AlchemyLab : null
  } catch {
    return null
  }
}

async function writeLab(botId: string, lab: AlchemyLab): Promise<void> {
  await mkdir(alchemyDir(botId), { recursive: true })
  await writeFile(labFile(botId), JSON.stringify(lab, null, 2), 'utf8')
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ').trim()
  const lines = [
    'n\tts\thypothesis\tvalue\tdelta\tverify\tverdict\tfiles\tadditions\tdeletions\tcommit\tdurationMs',
    ...lab.rounds.map(r => [
      r.n, r.ts, clean(r.hypothesis), r.value ?? '', r.delta ?? '',
      r.verifyOk === undefined ? '' : r.verifyOk ? 'ok' : 'fail',
      r.verdict, r.files ?? '', r.additions ?? '', r.deletions ?? '', r.commit ?? '', r.durationMs ?? '',
    ].join('\t')),
  ]
  await writeFile(alchemyTsvPath(botId), lines.join('\n') + '\n', 'utf8')
  notifyAlchemyChanged(botId)
}

interface RunResult { code: number | null; output: string; timedOut: boolean; durationMs: number }

function killTree(pid: number | undefined): void {
  if (!pid) return
  if (process.platform === 'win32') {
    try { spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }) } catch {}
  } else {
    try { process.kill(pid, 'SIGKILL') } catch {}
  }
}

function runShell(command: string, cwd: string, timeoutMs: number): Promise<RunResult> {
  return new Promise(resolve => {
    const started = Date.now()
    let out = ''
    let timedOut = false
    let settled = false
    let timer: NodeJS.Timeout | undefined
    let fallback: NodeJS.Timeout | undefined
    const done = (res: RunResult) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (fallback) clearTimeout(fallback)
      resolve(res)
    }
    const child = spawn(command, { cwd, shell: true, windowsHide: true })
    const append = (chunk: Buffer) => {
      out += chunk.toString('utf-8')
      if (out.length > OUTPUT_KEEP) out = out.slice(-OUTPUT_KEEP)
    }
    timer = setTimeout(() => {
      timedOut = true
      killTree(child.pid)
      fallback = setTimeout(() => done({ code: null, output: out, timedOut: true, durationMs: Date.now() - started }), 5000)
    }, timeoutMs)
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    child.on('error', err => done({ code: null, output: `${out}\n${err.message}`, timedOut, durationMs: Date.now() - started }))
    child.on('close', code => done({ code, output: out, timedOut, durationMs: Date.now() - started }))
  })
}

const GIT_TIMEOUT_MS = 60_000

function runGit(cwd: string, args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise(resolve => {
    let settled = false
    let stdout = ''
    let stderr = ''
    let timer: NodeJS.Timeout | undefined
    const child = spawn('git', args, { cwd, windowsHide: true })
    const done = (res: { code: number | null; stdout: string; stderr: string }) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(res)
    }
    timer = setTimeout(() => {
      killTree(child.pid)
      done({ code: null, stdout, stderr: `${stderr}\ngit ${args[0]} timed out`.trim() })
    }, GIT_TIMEOUT_MS)
    child.stdout?.on('data', (d: Buffer) => { stdout += d.toString('utf-8') })
    child.stderr?.on('data', (d: Buffer) => { stderr += d.toString('utf-8') })
    child.on('error', err => done({ code: null, stdout, stderr: err.message }))
    child.on('close', code => done({ code, stdout: stdout.trim(), stderr: stderr.trim() }))
  })
}

function parseMetric(output: string, regex: string): number | null {
  let m: RegExpExecArray | null
  try {
    m = new RegExp(regex).exec(stripAnsi(output))
  } catch {
    return null
  }
  if (!m) return null
  const n = Number(m[1] ?? m[0])
  return Number.isFinite(n) ? n : null
}

async function worktreeStats(cwd: string): Promise<{ files: number; additions: number; deletions: number }> {
  await runGit(cwd, ['add', '-A'])
  const res = await runGit(cwd, ['diff', '--cached', '--numstat', 'HEAD'])
  let files = 0
  let additions = 0
  let deletions = 0
  for (const line of res.stdout.split(/\r?\n/)) {
    const m = /^(\d+|-)\t(\d+|-)\t/.exec(line)
    if (!m) continue
    files++
    if (m[1] !== '-') additions += Number(m[1])
    if (m[2] !== '-') deletions += Number(m[2])
  }
  return { files, additions, deletions }
}

async function keepWorktree(cwd: string, message: string): Promise<string | undefined> {
  if ((await runGit(cwd, ['commit', '--no-verify', '-m', message])).code !== 0) return undefined
  const hash = await runGit(cwd, ['rev-parse', '--short', 'HEAD'])
  return hash.code === 0 ? hash.stdout : undefined
}

async function revertWorktree(cwd: string): Promise<void> {
  await runGit(cwd, ['reset', '--hard', 'HEAD'])
  await runGit(cwd, ['clean', '-fd'])
}

async function resolveWorktree(sessionId: string): Promise<{ worktreePath: string; busy: boolean } | null> {
  const snapshot = await callRenderer('snapshot')
  const session = Array.isArray(snapshot?.sessions) ? snapshot.sessions.find((s: any) => s?.id === sessionId) : null
  const worktreePath = typeof session?.worktreePath === 'string' ? session.worktreePath : ''
  return worktreePath ? { worktreePath, busy: !!session.busy } : null
}

export async function initAlchemyLab(botId: string, raw: any): Promise<AlchemyLab> {
  if (!raw || typeof raw !== 'object') throw new Error('lab spec must be an object')
  const title = String(raw.title ?? '').trim().slice(0, 120)
  if (!title) throw new Error('title is required')
  const cwd = String(raw.cwd ?? '').trim()
  if (!cwd) throw new Error('cwd is required')
  const metricRaw = raw.metric
  if (!metricRaw || typeof metricRaw !== 'object') throw new Error('metric is required')
  const command = String(metricRaw.command ?? '').trim()
  const regex = String(metricRaw.regex ?? '').trim()
  if (!command) throw new Error('metric.command is required')
  if (!regex) throw new Error('metric.regex is required')
  try { new RegExp(regex) } catch { throw new Error('metric.regex is not a valid regular expression') }
  const direction = metricRaw.direction === 'max' ? 'max' : 'min'
  const unit = String(metricRaw.unit ?? '').trim().slice(0, 20) || undefined
  const verifyCommand = String(raw.verifyCommand ?? '').trim() || undefined
  const target = raw.target === undefined || raw.target === null || raw.target === '' ? undefined : Number(raw.target)
  if (target !== undefined && !Number.isFinite(target)) throw new Error('target must be a number')
  const maxRounds = raw.maxRounds === undefined ? 20 : Number(raw.maxRounds)
  if (!Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 200) throw new Error('maxRounds must be an integer from 1 to 200')
  const now = Date.now()
  const lab: AlchemyLab = {
    title,
    cwd,
    metric: { command, regex, direction, ...(unit ? { unit } : {}) },
    ...(verifyCommand ? { verifyCommand } : {}),
    ...(target !== undefined ? { target } : {}),
    maxRounds,
    status: 'running',
    createdAt: now,
    updatedAt: now,
    rounds: [],
  }
  await writeLab(botId, lab)
  return lab
}

export async function measureAlchemy(botId: string, raw: any): Promise<any> {
  const lab = await readLab(botId)
  if (!lab) throw new Error('no lab yet; call lab_init first')
  if (lab.status !== 'running') throw new Error(`lab is ${lab.status}; call lab_init to start a new lab`)
  const sessionId = String(raw?.sessionId ?? lab.sessionId ?? '').trim()
  if (!sessionId) throw new Error('sessionId is required (the worker session created with worktree: true)')
  const resolved = await resolveWorktree(sessionId)
  if (!resolved) throw new Error(`worker session ${sessionId} has no worktree yet; create it with create_session({ worktree: true, ... }) and wait until it has started`)
  if (resolved.busy) throw new Error(`worker session ${sessionId} is still running; wait for its turn_end event, then call lab_measure`)
  const worktreePath = resolved.worktreePath
  const hypothesis = String(raw?.hypothesis ?? '').trim().slice(0, 300)
  const isBaseline = lab.baseline === undefined
  if (!isBaseline && !hypothesis) throw new Error('hypothesis is required for a candidate round')
  lab.sessionId = sessionId
  lab.worktreePath = worktreePath

  let verifyOk = true
  if (lab.verifyCommand) {
    const vr = await runShell(lab.verifyCommand, worktreePath, COMMAND_TIMEOUT_MS)
    verifyOk = vr.code === 0 && !vr.timedOut
  }
  const mr = await runShell(lab.metric.command, worktreePath, COMMAND_TIMEOUT_MS)
  const output = stripAnsi(mr.output).trim()
  const outputTail = output.length > OUTPUT_TAIL ? output.slice(-OUTPUT_TAIL) : output
  const value = parseMetric(mr.output, lab.metric.regex)
  const stats = await worktreeStats(worktreePath)
  const ts = Date.now()
  const failure = mr.timedOut
    ? 'metric command timed out'
    : mr.code !== 0
      ? `metric command exited with code ${mr.code}`
      : value === null
        ? 'metric regex did not match the output'
        : ''

  if (isBaseline) {
    if (failure) throw new Error(`baseline measurement failed: ${failure}\n${outputTail.slice(-400)}`)
    lab.baseline = value!
    lab.best = value!
    lab.rounds.push({
      n: 0, ts, hypothesis: hypothesis || 'baseline', value: value!, verifyOk, verdict: 'baseline',
      ...stats, durationMs: mr.durationMs, outputTail,
    })
    lab.updatedAt = ts
    await writeLab(botId, lab)
    return {
      verdict: 'baseline', n: 0, value, baseline: value, best: value, unit: lab.metric.unit,
      verifyOk, outputTail,
      next: 'Baseline recorded. Send the first hypothesis to the worker with send_to_session, then call lab_measure again when its turn ends.',
    }
  }

  const n = lab.rounds.length
  const prevBest = lab.best as number
  const round: AlchemyRound = {
    n, ts, hypothesis, verifyOk, verdict: 'error', ...stats, durationMs: mr.durationMs, outputTail,
  }
  if (failure) {
    round.error = failure
    await revertWorktree(worktreePath)
  } else {
    round.value = value!
    round.delta = value! - prevBest
    const improved = lab.metric.direction === 'min' ? value! < prevBest : value! > prevBest
    if (!verifyOk) {
      round.verdict = 'discard'
      round.error = 'verify command failed'
      await revertWorktree(worktreePath)
    } else if (stats.files === 0) {
      round.verdict = 'discard'
      round.error = 'no file changes in the worktree'
    } else if (!improved) {
      round.verdict = 'discard'
      await revertWorktree(worktreePath)
    } else {
      const commit = await keepWorktree(worktreePath, `alch r${n}: ${hypothesis}`)
      if (!commit) {
        round.verdict = 'error'
        round.error = 'git commit failed'
        await revertWorktree(worktreePath)
      } else {
        round.verdict = 'keep'
        round.commit = commit
        lab.best = value!
      }
    }
  }
  lab.rounds.push(round)
  lab.updatedAt = ts
  let stopReason = ''
  if (round.verdict === 'keep' && lab.target !== undefined && lab.best !== undefined) {
    const reached = lab.metric.direction === 'min' ? lab.best <= lab.target : lab.best >= lab.target
    if (reached) {
      lab.status = 'done'
      stopReason = 'target reached'
    }
  }
  if (!stopReason && n >= lab.maxRounds) {
    lab.status = 'done'
    stopReason = 'maxRounds reached'
  }
  await writeLab(botId, lab)
  return {
    n,
    verdict: round.verdict,
    hypothesis,
    value: round.value,
    delta: round.delta,
    previousBest: prevBest,
    best: lab.best,
    unit: lab.metric.unit,
    improved: round.verdict === 'keep',
    verifyOk,
    files: stats.files,
    additions: stats.additions,
    deletions: stats.deletions,
    ...(round.commit ? { commit: round.commit } : {}),
    ...(round.error ? { error: round.error } : {}),
    durationMs: mr.durationMs,
    outputTail: round.outputTail,
    status: lab.status,
    ...(stopReason ? { stopReason } : {}),
    next: stopReason
      ? 'Lab finished. Summarize results honestly for the user and explain how to review or merge the worktree branch.'
      : round.verdict === 'keep'
        ? 'Kept. Propose the next hypothesis and send it to the worker with send_to_session.'
        : 'Discarded and the worktree is back to the best state. Tell the worker the previous hypothesis failed, then propose the next one and avoid the dead ends.',
  }
}

export async function stopAlchemyLab(botId: string, reason?: string): Promise<any> {
  const lab = await readLab(botId)
  if (!lab) throw new Error('no lab yet')
  lab.status = 'stopped'
  lab.updatedAt = Date.now()
  await writeLab(botId, lab)
  return {
    stopped: true,
    ...(reason ? { reason: String(reason).slice(0, 300) } : {}),
    baseline: lab.baseline,
    best: lab.best,
    kept: lab.rounds.filter(r => r.verdict === 'keep').length,
    rounds: lab.rounds.length,
  }
}

export async function getAlchemySnapshot(botId: string): Promise<AlchemySnapshot> {
  return { lab: await readLab(botId), tsvPath: alchemyTsvPath(botId) }
}

export function registerAlchemyHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.BOT_ALCHEMY_STATE, (_event, botId: string) => getAlchemySnapshot(String(botId || '')))
}
