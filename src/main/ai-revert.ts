import { ipcMain } from 'electron'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { randomUUID } from 'crypto'
import {
  IPC_CHANNELS,
  type AiRevertPayload,
  type AiForkPayload,
  type AiForkTurnPayload,
  type UserTurn,
} from '../shared/types'
import {
  aiSessions,
  attachAiProcess,
  killAiProcess,
  send,
  spawnClaude,
  stopCuForSession,
  startCuForSession,
  stopBmForSession,
  startBmForSession,
  resolveProjectDir,
  getProjectsRoot,
  normalizeCwdToProjectDir,
  parseUserTurns,
  readUserTurnsCached,
  requestRewindFiles,
  wakeDormantSession,
  getAiSessionMeta,
} from './ai'
import { forkPiSession } from './pi/fork'
import { findPiSessionFile } from './pi/history'
import { piSessionMeta, resumePiSessionFrom } from './pi/session'

// ── JSONL truncation ──────────────────────────────────────────────

export async function truncateJsonlAtUserMessage(
  claudeSessionId: string,
  cwd: string,
  lineIdx: number,
  keepTarget: boolean,
  configDir?: string,
  content?: string,
): Promise<{ truncated: string[]; userMessageId?: string } | { error: string; stale?: true }> {
  const projectDir = resolveProjectDir(cwd, configDir)
  if (!projectDir) return { error: 'Project directory not found under ~/.claude/projects/' }

  const jsonlPath = join(projectDir, `${claudeSessionId}.jsonl`)
  let fileContent: string
  try { fileContent = await readFile(jsonlPath, 'utf-8') } catch {
    return { error: `Session file not found: ${jsonlPath}` }
  }

  const lines = fileContent.split('\n').filter(Boolean)
  const turns = parseUserTurns(lines)

  // 回退点只认报文行号：渲染层传来的 lineIdx 必须能在最新解析里命中且 content 一致，
  // 否则说明轮次快照已过期（文件被外部改动/另一个窗口回退过），返回 stale 让渲染层刷新，
  // 绝不按任何下标猜测截断位置。
  const targetTurnIdx = turns.findIndex(t => t.lineIdx === lineIdx)
  if (targetTurnIdx < 0 || (content != null && turns[targetTurnIdx].content !== content)) {
    return { error: `User turn at line ${lineIdx} not found or changed`, stale: true }
  }
  const targetLineIdx = lineIdx
  let userMessageId: string | undefined
  try { userMessageId = JSON.parse(lines[targetLineIdx]).uuid || undefined } catch { /* no uuid on legacy rows */ }

  // keepTarget=false (revert): truncate BEFORE the target (exclude it).
  // keepTarget=true (fork): keep the ENTIRE turn (user message + its assistant reply + result),
  // up to (but not including) the next user message — fork from the meta row points at the
  // turn's user message, so cutting at the user line alone would drop the finished reply.
  let endIdx = targetLineIdx
  if (keepTarget) {
    const nextTurnStart = targetTurnIdx + 1 < turns.length
      ? turns[targetTurnIdx + 1].lineIdx
      : lines.length
    endIdx = nextTurnStart - 1
  }
  // 回退到第一轮：整文件清空，respawn 走全新会话（简历零轮次的 JSONL 易触发
  // CLI "--resume No conversation found" 或与其无关的加载异常）
  const truncated = targetTurnIdx === 0 && !keepTarget
    ? []
    : (keepTarget ? lines.slice(0, endIdx + 1) : lines.slice(0, targetLineIdx))

  // 截断后仅剩 hook/queue 等辅助行（无 user turn）时同样要清空：CLI 会把这种"残档"
  // 当作无可加载会话，静默开新会话并换 session_id（实测 2.1.152），
  // 留下非空残档只会让下一次 revert 指向不存在的文件
  if (!keepTarget && truncated.length > 0 && parseUserTurns(truncated).length === 0) {
    return { truncated: [], userMessageId }
  }

  return { truncated, userMessageId }
}

// ── IPC handlers ──────────────────────────────────────────────────

export function registerRevertHandlers(): void {

  // ── REVERT ──────────────────────────────────────────────────────
  ipcMain.handle(IPC_CHANNELS.AI_REVERT, async (_event, payload: AiRevertPayload) => {
    const { sessionId, cwd } = payload

    // pi：没有截断 RPC，改从目标轮之前分叉出会话再原地重建（旧内容留作另一分支，不丢）
    const piMeta = piSessionMeta(sessionId)
    if (piMeta) {
      const forked = await forkPiSession({
        sourceSessionId: piMeta.piSessionId,
        cwd: piMeta.cwd,
        userTurnIndex: payload.userMessageIndex ?? -1,
        mode: 'before',
        content: payload.content,
        occurrence: payload.occurrence,
      })
      if (!forked.success) return { success: false, error: forked.error }
      const restarted = await resumePiSessionFrom(sessionId, forked.empty ? null : forked.sessionId)
      return restarted.success
        ? { success: true }
        : { success: false, error: restarted.error || 'Failed to restart pi session' }
    }

    if (!aiSessions.has(sessionId)) {
      const woken = wakeDormantSession(sessionId)
      if (woken && !woken.ok) return { success: false, error: woken.error }
    }
    const prev = aiSessions.get(sessionId)
    const claudeSessionId = prev?.claudeSessionId
    if (!claudeSessionId) {
      console.error(`[ai:${sessionId}] revert blocked: claudeSessionId empty, prev=${JSON.stringify(prev ? { ready: prev.ready, pid: prev.process.pid } : null)}`)
      return { success: false, error: 'No active Claude session' }
    }

    const effectiveCwd = prev?.cwd || cwd
    if (payload.lineIdx == null) return { success: false, error: 'Missing target line' }

    // 1. Truncate JSONL
    const result = await truncateJsonlAtUserMessage(claudeSessionId, effectiveCwd, payload.lineIdx, false, prev?.configDir, payload.content)
    if ('error' in result) {
      console.error(`[ai:${sessionId}] revert failed: ${result.error} (lineIdx=${payload.lineIdx}, content=${JSON.stringify(payload.content)})`)
      return { success: false, error: result.error, stale: result.stale }
    }

    if (payload.scope === 'both') {
      if (!prev || !result.userMessageId) return { success: false, error: 'Missing file checkpoint target' }
      const rewind = await requestRewindFiles(prev, result.userMessageId)
      if (!rewind.success) {
        console.error(`[ai:${sessionId}] file rewind failed: ${rewind.error}`)
        return { success: false, error: rewind.error || 'File rewind failed' }
      }
    }

    // 2. Write truncated JSONL back
    const projectDir = resolveProjectDir(effectiveCwd, prev?.configDir)!
    const jsonlPath = join(projectDir, `${claudeSessionId}.jsonl`)
    try {
      await writeFile(jsonlPath, result.truncated.join('\n') + '\n', 'utf-8')
    } catch (err) {
      console.error(`[ai:${sessionId}] revert write failed: ${(err as Error).message} (jsonlPath=${jsonlPath})`)
      return { success: false, error: `Failed to write truncated session: ${(err as Error).message}` }
    }

    // 3. Kill old subprocess
    if (prev) {
      killAiProcess(prev.process)
      stopCuForSession(sessionId, prev.computerUse)
      stopBmForSession(sessionId, prev.browserUse)
      aiSessions.delete(sessionId)
    }

    // 4. Spawn new subprocess
    const hasHistory = result.truncated.length > 0
    // 已进入 worktree 的会话直接 resume 进 worktree cwd,不能再传 --worktree
    // (CLI 会在 worktree 内再嵌套新建一个);从未进入的才让 CLI 重建
    const needsFreshWorktree = !!(prev?.enableWorktree && !prev?.worktreePath)
    const mcpConfigPath = startCuForSession(sessionId, prev?.computerUse)
    const browserMcpConfigPath = startBmForSession(sessionId, prev?.browserUse)
    const spawnResult = spawnClaude({
      cwd: effectiveCwd,
      permissionMode: prev?.permissionMode || 'bypassPermissions',
      model: prev?.model,
      cliCommand: prev?.cliCommand,
      configDir: prev?.configDir,
      computerUse: prev?.computerUse,
      browserUse: prev?.browserUse,
      mcpConfigPath,
      browserMcpConfigPath,
      bot: prev?.bot,
      ...(needsFreshWorktree ? { enableWorktree: true } : {}),
      ...(hasHistory ? { resumeSessionId: claudeSessionId } : {}),
    })
    if ('error' in spawnResult) {
      stopCuForSession(sessionId, prev?.computerUse)
      stopBmForSession(sessionId, prev?.browserUse)
      send(IPC_CHANNELS.AI_ERROR, {
        sessionId,
        error: spawnResult.error,
        installCmd: spawnResult.installCmd,
      })
      return { success: false, error: spawnResult.error, installCmd: spawnResult.installCmd }
    }

    attachAiProcess(sessionId, spawnResult, effectiveCwd, prev?.model, prev?.configDir, prev?.cliCommand, prev?.computerUse, prev?.browserUse, hasHistory ? claudeSessionId : undefined, prev?.bot)

    if (prev) {
      const s = aiSessions.get(sessionId)
      if (s) {
        if (prev.contextWindow) s.contextWindow = prev.contextWindow
        if (prev.model) s.model = prev.model
        // worktree 跟踪状态随会话保留:destroy 清理与后续 resume/forceStop 需要它
        s.enableWorktree = prev.enableWorktree
        s.worktreePath = prev.worktreePath
        s.preWorktreeSnapshot = prev.preWorktreeSnapshot
      }
    }

    const model = prev?.model || ''
    if (hasHistory) {
      const s = aiSessions.get(sessionId)
      if (s) s.revertAwaitingReady = true
      setTimeout(() => {
        const cur = aiSessions.get(sessionId)
        if (cur?.revertAwaitingReady) {
          cur.revertAwaitingReady = false
          send(IPC_CHANNELS.AI_READY, { sessionId, tools: [], model, slashCommands: [] })
        }
      }, 3000)
    } else {
      send(IPC_CHANNELS.AI_READY, { sessionId, tools: [], model, slashCommands: [] })
    }

    return { success: true }
  })

  // ── FORK ────────────────────────────────────────────────────────
  ipcMain.handle(IPC_CHANNELS.AI_FORK, async (_event, payload: AiForkPayload) => {
    const { sessionId, cwd } = payload

    // pi：协议原生 fork，源会话由临时进程分叉，源进程/文件不受影响
    const piMeta = piSessionMeta(sessionId)
    if (piMeta) {
      const forked = await forkPiSession({
        sourceSessionId: piMeta.piSessionId,
        cwd: piMeta.cwd,
        userTurnIndex: payload.userMessageIndex ?? -1,
        mode: 'through',
        content: payload.content,
        occurrence: payload.occurrence,
      })
      if (!forked.success) return { success: false, error: forked.error }
      if (forked.empty) return { success: false, error: 'Fork target has no messages' }
      return { success: true, newClaudeSessionId: forked.sessionId }
    }

    if (!aiSessions.has(sessionId)) {
      const woken = wakeDormantSession(sessionId)
      if (woken && !woken.ok) return { success: false, error: woken.error }
    }
    const prev = aiSessions.get(sessionId)
    const claudeSessionId = prev?.claudeSessionId
    if (!claudeSessionId) {
      return { success: false, error: 'No active Claude session' }
    }

    const effectiveCwd = prev?.cwd || cwd
    if (payload.lineIdx == null) return { success: false, error: 'Missing target line' }

    // 1. Truncate JSONL (keep target message for fork)
    const result = await truncateJsonlAtUserMessage(claudeSessionId, effectiveCwd, payload.lineIdx, true, prev?.configDir, payload.content)
    if ('error' in result) {
      return { success: false, error: result.error, stale: result.stale }
    }

    // 2. Generate new session ID and write to new JSONL
    const newClaudeSessionId = randomUUID()
    const projectDir = resolveProjectDir(effectiveCwd, prev?.configDir)!
    const newJsonlPath = join(projectDir, `${newClaudeSessionId}.jsonl`)
    try {
      await writeFile(newJsonlPath, result.truncated.join('\n') + '\n', 'utf-8')
    } catch (err) {
      return { success: false, error: `Failed to write forked session: ${(err as Error).message}` }
    }

    return { success: true, newClaudeSessionId }
  })

  // ── FORK AT TURN (网状视图：从任意一轮分叉)────────────────────────
  // 与 AI_FORK 的差别：源文件不必有活跃 GUI 会话（分支文件常常是"已归档"的），
  // 目标轮由 content + occurrence 定位，避免跨文件轮次索引漂移。
  ipcMain.handle(IPC_CHANNELS.AI_FORK_TURN, async (_event, payload: AiForkTurnPayload) => {
    const { sessionId, sourceClaudeSessionId, cwd, content, occurrence } = payload

    // pi：网图上的分叉。源文件可能是任意一条分支（未必是当前会话），按 content+occurrence 定位
    // （这里的 sourceClaudeSessionId 装的是 pi 的 sessionId）。worktree 目标 pi 不支持，忽略。
    const piMeta = piSessionMeta(sessionId)
    if (piMeta && sourceClaudeSessionId) {
      const forked = await forkPiSession({
        sourceSessionId: sourceClaudeSessionId,
        cwd: payload.sourceCwd || piMeta.cwd,
        userTurnIndex: -1,
        mode: 'through',
        content,
        occurrence,
      })
      if (!forked.success) return { success: false, error: forked.error }
      if (forked.empty) return { success: false, error: 'Fork target has no messages' }
      return { success: true, newClaudeSessionId: forked.sessionId }
    }

    const live = getAiSessionMeta(sessionId)
    const effectiveCwd = live?.cwd || cwd
    const configDir = live?.configDir
    if (!effectiveCwd) return { success: false, error: 'No workspace path' }

    // CLI 的 --resume 按「进程 cwd 推出的项目目录」找会话，所以分叉出来的文件必须落在
    // 它将要运行的那个 cwd 的项目目录里（worktree 分支与主树是两个目录）
    const sourceCwd = payload.sourceCwd || effectiveCwd
    const targetCwd = payload.targetCwd || sourceCwd
    const sourceDir = resolveProjectDir(sourceCwd, configDir)
    if (!sourceDir) return { success: false, error: 'Project directory not found under ~/.claude/projects/' }

    let lines: string[]
    try {
      lines = (await readFile(join(sourceDir, `${sourceClaudeSessionId}.jsonl`), 'utf-8')).split('\n').filter(Boolean)
    } catch {
      return { success: false, error: `Session file not found: ${sourceClaudeSessionId}` }
    }

    const turns = parseUserTurns(lines)
    const occ = occurrence ?? 0
    let targetTurnIdx = -1
    let seen = 0
    for (let i = 0; i < turns.length; i++) {
      if (turns[i].content === content) {
        if (seen === occ) { targetTurnIdx = i; break }
        seen++
      }
    }
    if (targetTurnIdx < 0) {
      return { success: false, error: `Turn not found in forked source (occurrence ${occ})` }
    }

    const result = await truncateJsonlAtUserMessage(sourceClaudeSessionId, sourceCwd, turns[targetTurnIdx].lineIdx, true, configDir, turns[targetTurnIdx].content)
    if ('error' in result) return { success: false, error: result.error, stale: result.stale }

    let targetDir: string
    if (targetCwd === sourceCwd) {
      targetDir = sourceDir
    } else {
      targetDir = join(getProjectsRoot(configDir), normalizeCwdToProjectDir(targetCwd))
      try { await mkdir(targetDir, { recursive: true }) } catch (err) {
        return { success: false, error: `Failed to create project directory: ${(err as Error).message}` }
      }
    }

    // 复制来的行里 cwd 还是源目录。渲染层 resume 会优先信 JSONL 首行的 cwd（actualCwd）
    // 去 spawn CLI，不改就会被拉回源目录 → 那里没有这个文件 → "No conversation found" → 空白会话
    const body = targetCwd === sourceCwd
      ? result.truncated
      : result.truncated.map((line) => {
          try {
            const o = JSON.parse(line)
            if (typeof o?.cwd !== 'string') return line
            return JSON.stringify({ ...o, cwd: targetCwd })
          } catch { return line }
        })

    const newClaudeSessionId = randomUUID()
    try {
      await writeFile(join(targetDir, `${newClaudeSessionId}.jsonl`), body.join('\n') + '\n', 'utf-8')
    } catch (err) {
      return { success: false, error: `Failed to write forked session: ${(err as Error).message}` }
    }
    return { success: true, newClaudeSessionId }
  })

  ipcMain.handle(IPC_CHANNELS.AI_SESSION_FILE_PATH, async (_event, sessionId: string) => {
    const piMeta = piSessionMeta(sessionId)
    if (piMeta) return await findPiSessionFile(piMeta.piSessionId)
    const prev = getAiSessionMeta(sessionId)
    if (!prev?.claudeSessionId) return null
    const projectDir = resolveProjectDir(prev.cwd, prev.configDir)
    return projectDir ? join(projectDir, `${prev.claudeSessionId}.jsonl`) : null
  })

  // ── LIST USER TURNS ─────────────────────────────────────────────
  // Single source of truth for the renderer's revert-node list: read the JSONL and run
  // parseUserTurns. The renderer calls this on ready / after each result / after revert /
  // after resume to align its revert indices with the real JSONL turns.
  ipcMain.handle(IPC_CHANNELS.AI_LIST_USER_TURNS, async (_event, payload: { sessionId: string; cwd: string }) => {
    const { sessionId, cwd } = payload
    const prev = getAiSessionMeta(sessionId)
    const claudeSessionId = prev?.claudeSessionId
    if (!claudeSessionId) return [] as UserTurn[]
    const effectiveCwd = prev?.cwd || cwd
    const projectDir = resolveProjectDir(effectiveCwd, prev?.configDir)
    if (!projectDir) return [] as UserTurn[]
    const jsonlPath = join(projectDir, `${claudeSessionId}.jsonl`)
    return readUserTurnsCached(jsonlPath)
  })
}
