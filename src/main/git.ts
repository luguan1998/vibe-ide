import { ipcMain } from 'electron'
import simpleGit, { SimpleGit } from 'simple-git'
import { IPC_CHANNELS, GitStatusResult, GitFileStatus, GitLogEntry, GitBranch, GitSubmodule, CommitOptions, AmendOptions, GitShowResult, GitCommitFile, GitLineLogEntry, GitGraphEntry, GitWorkspaceSummary, GitSummaryFile } from '../shared/types'
import { writeFile, unlink } from 'fs/promises'
import { tmpdir } from 'os'
import path, { isAbsolute, resolve as resolvePath } from 'path'
import { posix } from 'path'
import { getSshRelay } from './remote/ssh'
import { resolveRemoteConnection, isRemotePath } from './remote/roots'
import type { RelayClient } from './remote/relay-client'
import { startWatching, updateSkipPatterns, watchGitMeta, notifyGitMeta, beginGitSelfOp, endGitSelfOp } from './watcher'

let gitInstance: SimpleGit | null = null
let currentWorkspace: string = process.cwd()
// 同路径 setWorkspace 结果缓存：左(GitTab/Dir)右两侧面板各持一个 GitTab，切会话时会对同一路径各调一次
let workspaceInfo: { path: string; gitRoot: string; gitCommonDir: string } | null = null

// 远端仓库：把 simple-git 调用透传到 relay（relay 内嵌 simple-git）
function remoteGit(cwd: string, relay: RelayClient): SimpleGit {
  return new Proxy({} as SimpleGit, {
    get: (_target, prop) => {
      if (typeof prop !== 'string') return undefined
      return (...args: any[]) => relay.request('git.call', { cwd, method: prop, args })
    },
  })
}

// git 默认 core.quotePath=true，中文文件名在 status/diff 等输出里被转成 "AI\346\222\246..." 八进制转义，
// 面板显示异常且路径与真实文件对不上，统一关闭
function newGit(baseDir: string): SimpleGit {
  const connectionId = resolveRemoteConnection(baseDir)
  const relay = connectionId ? getSshRelay(connectionId) : undefined
  if (relay) return remoteGit(baseDir, relay)
  return simpleGit(baseDir, { config: ['core.quotePath=false'] })
}

function getGit(): SimpleGit {
  if (!gitInstance) {
    gitInstance = newGit(currentWorkspace)
  }
  return gitInstance
}

export function getGitWorkspace(): { git: SimpleGit; workspace: string } {
  return { git: getGit(), workspace: currentWorkspace }
}

// 子模块清单只在用户点击标题栏分支名时按需查询，不做预探测与缓存。
// 从子目录执行时 git 返回相对 cwd 的路径(../../mods/sub)，resolvePath 直接归一，无需另找仓库根
async function querySubmodules(repoPath: string): Promise<GitSubmodule[]> {
  try {
    const rawOut = await newGit(repoPath).raw(['--no-optional-locks', 'submodule', 'status'])
    const items: GitSubmodule[] = []
    for (const line of rawOut.split('\n')) {
      if (!line.trim()) continue
      const m = line.match(/^([ +\-U]?)([0-9a-f]{7,40})\s+(.+)$/)
      if (!m) continue
      // 尾部括号是 describe 后缀，形态远比 (heads/x)/(tags/x) 多：(v1.0)、(ann1~1)、
      // (ann1-2-g7a724a2)、(cf93062)。白名单枚举不全，统一剥最后一个括号
      const relPath = m[3].replace(/\s+\([^)]*\)$/, '').trim()
      if (!relPath) continue
      // 未初始化(git clone 默认不递归)保留而不是丢弃，否则整个列表被判空、下拉入口消失
      items.push({
        path: relPath,
        name: relPath.split('/').pop() || relPath,
        absPath: resolvePath(repoPath, relPath).replace(/\\/g, '/'),
        branch: '',
        sha: m[2],
        uninit: m[1] === '-'
      })
    }
    await Promise.all(items.filter(sm => !sm.uninit).map(async (sm) => {
      try {
        // detached 时 branch --show-current 返回空串，UI 回退显示 sha
        sm.branch = (await newGit(sm.absPath).raw(['--no-optional-locks', 'branch', '--show-current'])).trim()
      } catch {}
    }))
    return items
  } catch {
    return []
  }
}

// 行历史：以文件所在目录探测仓库根，再从根目录执行命令 —— renderer 传绝对路径，主进程统一解析。
// 命令必须从根执行：git 会按 cwd 相对根的前缀重写 pathspec/-L 里的路径，从文件目录执行会把根相对路径再叠一次前缀
async function resolveRepoFile(absPath: string): Promise<{ git: SimpleGit; relPath: string }> {
  const probe = newGit(path.dirname(absPath))
  const root = (await probe.raw(['rev-parse', '--show-toplevel'])).trim().replace(/\\/g, '/')
  const norm = absPath.replace(/\\/g, '/')
  if (!root || !norm.toLowerCase().startsWith(root.toLowerCase() + '/')) {
    throw new Error('该文件不在 git 仓库中')
  }
  return { git: newGit(root), relPath: norm.slice(root.length + 1) }
}

// porcelain 解析：分支名 → 检出它的 linked worktree 路径。此前四个 handler 内联同一段循环、
// 且用 includes(branch) 子串匹配（vibe/ab 会误配 vibe/abc 的树）。worktree 身份只看 git 记录，不看分支名前缀。
// 主工作树（porcelain 固定列首）不算：它自己的当前分支不该拿到「合并/删除工作树」入口。
async function listWorktreeBranches(git: SimpleGit): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  try {
    const out = await git.raw(['worktree', 'list', '--porcelain'])
    let wtPath = ''
    let first = true
    for (const line of out.split('\n')) {
      if (line.startsWith('worktree ')) {
        wtPath = first ? '' : line.slice('worktree '.length).trim()
        first = false
      } else if (line.startsWith('branch refs/heads/') && wtPath) {
        map.set(line.slice('branch refs/heads/'.length).trim(), wtPath)
      }
    }
  } catch { /* 非 git 仓库 / 无 worktree 记录 */ }
  return map
}

interface DiffHunk {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
}

function parseUnifiedHunks(patch: string): DiffHunk[] {
  const hunks: DiffHunk[] = []
  for (const line of patch.split('\n')) {
    const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)
    if (!m) continue
    hunks.push({
      oldStart: parseInt(m[1], 10),
      oldCount: m[2] === undefined ? 1 : parseInt(m[2], 10),
      newStart: parseInt(m[3], 10),
      newCount: m[4] === undefined ? 1 : parseInt(m[4], 10)
    })
  }
  return hunks
}

// GUI 自操 mutation 命令统一包一层：写 .git 期间 + 结束后宽限内抑制监听回声(见 watcher.ts)
async function gitOp<T>(fn: () => Promise<T>): Promise<T> {
  beginGitSelfOp()
  try {
    return await fn()
  } finally {
    endGitSelfOp()
  }
}

export function registerGitHandlers(): void {
  // Set git workspace path — switches git instance to a new directory
  ipcMain.handle(IPC_CHANNELS.GIT_SET_WORKSPACE, async (_event, path: string) => {
    if (typeof path !== 'string' || !path) return { error: 'Invalid workspace path' }
    const remote = isRemotePath(path)
    try {
      if (workspaceInfo && workspaceInfo.path === path) {
        // 幂等回放：不重跑 rev-parse，只确保 watcher 就位(同路径自身也是 no-op)
        if (!remote) {
          startWatching(path)
          watchGitMeta(workspaceInfo.gitCommonDir)
        }
        return { success: true, path, gitRoot: workspaceInfo.gitRoot, gitCommonDir: workspaceInfo.gitCommonDir }
      }
      const probe = newGit(path)
      let gitRoot = path
      try {
        const root = (await probe.raw(['rev-parse', '--show-toplevel'])).trim()
        if (root) gitRoot = root.replace(/\\/g, '/')
      } catch {}
      // 子目录会话也必须在仓库根执行：git 在子目录里只统计该子目录、输出路径相对子目录，
      // 与 GitTab 的 gitRoot + path 拼接不一致（diff 会读错文件）
      currentWorkspace = gitRoot
      gitInstance = gitRoot === path ? probe : newGit(gitRoot)
      let gitCommonDir = ''
      try {
        let cd = (await gitInstance.raw(['rev-parse', '--git-common-dir'])).trim()
        if (cd) {
          if (remote) {
            if (!cd.startsWith('/')) cd = posix.resolve(currentWorkspace, cd)
          } else if (!isAbsolute(cd)) {
            cd = resolvePath(currentWorkspace, cd)
          }
          gitCommonDir = cd.replace(/\\/g, '/')
        }
      } catch {}
      if (!remote) {
        startWatching(path)
        watchGitMeta(gitCommonDir)
      }
      workspaceInfo = { path, gitRoot, gitCommonDir }
      return { success: true, path: currentWorkspace, gitRoot, gitCommonDir }
    } catch (err: any) {
      return { error: err.message || 'Failed to set workspace' }
    }
  })

  // Get git status
  ipcMain.handle(IPC_CHANNELS.GIT_STATUS, async (_event, paths?: string[]) => {
    try {
      const git = getGit()
      const pathArgs = Array.isArray(paths) && paths.length > 0 ? ['--', ...paths] : []

      // porcelain v2: 一次拿全 分支/upstream/ahead-behind/条目/冲突；--no-optional-locks 必须在子命令前(全局选项)，且防刷新自写 index 触发 meta 回环
      const rawStatus = await git.raw(['--no-optional-locks', 'status', '--porcelain=v2', '--branch', ...pathArgs])
      const statusShort = parsePorcelainV2(rawStatus)

      // 检查是否有非 untracked 的变更，无则跳过两次 diff --numstat
      const hasTrackedChanges = statusShort.files.some(
        f => f.index !== '?' || f.working_dir !== '?'
      )

      const diffStat: Record<string, { additions: number; deletions: number }> = {}
      const stagedDiffStat: Record<string, { additions: number; deletions: number }> = {}

      if (hasTrackedChanges) {
        const parseNumstat = (out: string, target: Record<string, { additions: number; deletions: number }>) => {
          for (const line of out.split('\n')) {
            if (!line.includes('\t')) continue
            const [addPart, delPart, filePath] = line.split('\t').map(s => s.trim())
            if (filePath) {
              target[filePath] = {
                additions: addPart === '-' ? 0 : parseInt(addPart) || 0,
                deletions: delPart === '-' ? 0 : parseInt(delPart) || 0
              }
            }
          }
        }
        const [diffNumstat, stagedNumstat] = await Promise.all([
          git.raw(['--no-optional-locks', 'diff', '--numstat', ...pathArgs]).catch(() => ''),
          git.raw(['--no-optional-locks', 'diff', '--cached', '--numstat', ...pathArgs]).catch(() => '')
        ])
        parseNumstat(diffNumstat, diffStat)
        parseNumstat(stagedNumstat, stagedDiffStat)
      }

      const stagedFiles: GitFileStatus[] = []
      const unstagedFiles: GitFileStatus[] = []
      const untrackedFiles: GitFileStatus[] = []

      for (const f of statusShort.files) {
        const indexStatus = f.index
        const workdirStatus = f.working_dir
        const filePath = f.path

        if (indexStatus === '?' && workdirStatus === '?') {
          untrackedFiles.push({
            path: filePath,
            status: 'untracked',
            staged: false,
            additions: 0,
            deletions: 0
          })
          continue
        }

        if (indexStatus !== '?' && indexStatus !== ' ') {
          stagedFiles.push({
            path: filePath,
            status: f.conflicted ? 'conflicted' : mapShortStatus(indexStatus, f.from),
            staged: true,
            oldPath: getOldPath(f, indexStatus),
            additions: stagedDiffStat[filePath]?.additions || 0,
            deletions: stagedDiffStat[filePath]?.deletions || 0
          })
        }

        if (workdirStatus !== ' ' && workdirStatus !== '?') {
          unstagedFiles.push({
            path: filePath,
            status: f.conflicted ? 'conflicted' : mapShortStatus(workdirStatus, f.from),
            staged: false,
            oldPath: getOldPath(f, workdirStatus),
            additions: diffStat[filePath]?.additions || 0,
            deletions: diffStat[filePath]?.deletions || 0
          })
        }
      }

      // 冲突标记走 git 自检(--check)：只回错误行，不再把全量补丁搬过 IPC + 主进程逐行正则
      // (大暂存区下同步阻塞主进程会卡住全部终端输出)。关掉全部空白规则后输出只剩冲突标记，
      // 不匹配消息文案，因此不受 git locale 影响；--no-ext-diff 防 diff.external 输出污染
      if (stagedFiles.length > 0) {
        try {
          const checkOutput = await git.raw([
            '--no-optional-locks',
            '-c', 'core.whitespace=-trailing-space,-space-before-tab,-blank-at-eol,-blank-at-eof,-indent-with-non-tab,-tab-in-indent',
            'diff', '--cached', '--check', '--no-ext-diff', ...pathArgs
          ])
          const conflictPaths = parseConflictPathsFromCheck(checkOutput)
          for (const f of stagedFiles) {
            if (conflictPaths.has(f.path)) {
              f.status = 'conflicted'
            }
          }
        } catch {}
      }

      const MAX_STATUS_FILES = 5000
      const allFiles = [...stagedFiles, ...unstagedFiles, ...untrackedFiles]
      const totalFiles = allFiles.length
      const truncated = totalFiles > MAX_STATUS_FILES

      const result: GitStatusResult = {
        files: truncated ? allFiles.slice(0, MAX_STATUS_FILES) : allFiles,
        branch: statusShort.current || '',
        ahead: statusShort.ahead,
        behind: statusShort.behind,
        staged: stagedFiles.length,
        unstaged: unstagedFiles.length,
        untracked: untrackedFiles.length,
        clean: stagedFiles.length === 0 && unstagedFiles.length === 0 && untrackedFiles.length === 0,
        truncated,
        totalFiles
      }
      return result
    } catch (err: any) {
      return { error: err.message, files: [], branch: '', clean: false }
    }
  })

  // Get git log — opts.skip 跳过已加载的新提交，支持懒加载"加载更多"
  ipcMain.handle(IPC_CHANNELS.GIT_LOG, async (_event, opts?: { count?: number; skip?: number }) => {
    try {
      const git = getGit()
      const count = opts?.count ?? 50
      const skip = opts?.skip ?? 0
      // %B=完整消息(含换行) %H=hash %aN=作者(应用 mailmap) %aI=ISO日期 %D=refs
      // %x00 字段分隔 %x1e 记录分隔，--pretty=format: 不自动补换行，靠 %x1e 切分
      const output = await git.raw(['log', `--skip=${skip}`, `--max-count=${count}`, '--pretty=format:%H%x00%B%x00%aN%x00%aI%x00%D%x1e'])
      const entries: GitLogEntry[] = []
      for (const rec of output.split('\x1e')) {
        if (!rec.trim()) continue
        const [hash, body, author, date, refs] = rec.split('\x00')
        // format: 在记录间补 \n，会落到下条 %H 前，trim 各字段去除
        entries.push({
          hash: (hash || '').trim(),
          message: (body || '').trim(),
          author: (author || '').trim(),
          date: (date || '').trim(),
          refs: refs || ''
        })
      }
      return entries
    } catch (err: any) {
      return { error: err.message }
    }
  })

  ipcMain.handle(IPC_CHANNELS.GIT_GRAPH, async (_event, opts?: { count?: number; skip?: number; prune?: boolean }) => {
    try {
      const git = getGit()
      const count = opts?.count ?? 50
      const skip = opts?.skip ?? 0
      const output = await git.raw([
        'log', opts?.prune ? 'HEAD' : '--all', '--topo-order', '--date-order',
        `--skip=${skip}`, `--max-count=${count}`,
        '--pretty=format:%H%x00%P%x00%D%x00%s%x00%aN%x00%aI%x1e'
      ])
      const entries: GitGraphEntry[] = []
      for (const rec of output.split('\x1e')) {
        if (!rec.trim()) continue
        const [hash, parents, refs, message, author, date] = rec.split('\x00')
        const parentList = (parents || '').trim()
        entries.push({
          hash: (hash || '').trim(),
          parents: parentList ? parentList.split(/\s+/) : [],
          refs: (refs || '').trim(),
          message: (message || '').trim(),
          author: (author || '').trim(),
          date: (date || '').trim()
        })
      }
      return entries
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git line log - 追踪「当前所见版本」的某一行在历史中的演化
  // rev 有值 = 在看某 commit 的版本（行号以该 commit 为基准）；否则看的是工作区/暂存区版本，
  // 行号需先按 git diff HEAD 的 hunk 映射回 HEAD（命中改动 hunk 则该行是未提交改动，置顶一条）
  ipcMain.handle(IPC_CHANNELS.GIT_LINE_LOG, async (_event, absPath: string, lineNumber: number, opts?: { rev?: string; staged?: boolean }) => {
    try {
      if (!absPath || !lineNumber || lineNumber < 1) return { error: 'Invalid arguments' }
      const { git, relPath } = await resolveRepoFile(absPath)
      const entries: GitLineLogEntry[] = []
      let rev = opts?.rev
      let startLine = lineNumber

      if (!rev) {
        let inHead = true
        try {
          await git.raw(['cat-file', '-e', `HEAD:${relPath}`])
        } catch {
          inHead = false
        }
        if (!inHead) {
          // 未跟踪/新文件：整行都还没提交过
          return [{ hash: '', message: '', author: '', date: '', uncommitted: true }]
        }

        let patch = ''
        try {
          patch = await git.raw(['diff', '--no-color', '--unified=0', opts?.staged ? '--cached' : 'HEAD', '--', relPath])
        } catch {}
        const hunks = parseUnifiedHunks(patch)
        const hit = hunks.find(h => lineNumber >= h.newStart && lineNumber < h.newStart + h.newCount)
        if (hit) {
          entries.push({ hash: '', message: '', author: '', date: '', uncommitted: true })
          if (!hit.oldCount) return entries // 纯新增行，没有更早的历史
          startLine = hit.oldStart + Math.min(lineNumber - hit.newStart, hit.oldCount - 1)
        } else {
          let offset = 0
          for (const h of hunks) {
            if (h.newStart + h.newCount <= lineNumber) offset += h.oldCount - h.newCount
          }
          startLine = lineNumber + offset
        }
        rev = 'HEAD'
      }

      const output = await git.raw(['log', `-L${startLine},${startLine}:${relPath}`, rev, '--no-color', '--format=%H%x00%an%x00%ad%x00%s%x00', '--date=iso'])
      for (const line of output.split('\n')) {
        const parts = line.split('\0')
        if (parts.length >= 4 && /^[0-9a-f]{40}$/.test(parts[0])) {
          entries.push({
            hash: parts[0],
            author: parts[1],
            date: parts[2],
            message: parts[3]
          })
        }
      }
      return entries
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git add
  ipcMain.handle(IPC_CHANNELS.GIT_ADD, async (_event, files: string | string[]) => {
    try {
      const git = getGit()
      if (files === '.') {
        await gitOp(() => git.raw(['add', '.']))
      } else if (files === '-u') {
        await gitOp(() => git.raw(['add', '-u']))
      } else if (Array.isArray(files) && files.length > 0) {
        await gitOp(() => git.raw(['add', '--', ...files]))
      } else if (typeof files === 'string') {
        await gitOp(() => git.raw(['add', '--', files]))
      }
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git show file (get file content at a ref)
  ipcMain.handle(IPC_CHANNELS.GIT_SHOW_FILE, async (_event, ref: string, filePath: string, gitRoot?: string) => {
    try {
      const git = typeof gitRoot === 'string' && gitRoot ? newGit(gitRoot) : getGit()
      const result = await git.show([`${ref}:${filePath}`])
      return { content: result }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git discard (checkout file to discard changes)
  ipcMain.handle(IPC_CHANNELS.GIT_DISCARD, async (_event, filePath: string, fromHead = false) => {
    try {
      const git = getGit()
      if (fromHead) await gitOp(() => git.raw(['restore', '--worktree', '--source=HEAD', '--', filePath]))
      else await gitOp(() => git.checkout(['--', filePath]))
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git reset (unstage)
  ipcMain.handle(IPC_CHANNELS.GIT_RESET, async (_event, files: string | string[]) => {
    try {
      const git = getGit()
      const fileList = Array.isArray(files) ? files : [files]
      await gitOp(() => git.reset(['HEAD', '--', ...fileList]))
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git commit
  ipcMain.handle(IPC_CHANNELS.GIT_COMMIT, async (_event, options: CommitOptions) => {
    try {
      const git = getGit()
      if (options.files) {
        await gitOp(() => git.add(options.files!))
      }
      await gitOp(() => git.commit(options.message))
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git amend — 有 message 用 -m 改写信息，无 message 用 --no-edit 保留原信息
  ipcMain.handle(IPC_CHANNELS.GIT_AMEND, async (_event, options: AmendOptions) => {
    try {
      const git = getGit()
      const msg = options?.message?.trim()
      if (msg) {
        await gitOp(() => git.raw(['commit', '--amend', '-m', msg]))
      } else {
        await gitOp(() => git.raw(['commit', '--amend', '--no-edit']))
      }
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git branches
  ipcMain.handle(IPC_CHANNELS.GIT_BRANCHES, async () => {
    try {
      const git = getGit()
      const branches = await git.branch(['-a'])
      const worktrees = await listWorktreeBranches(git)
      return branches.all
        .filter(name => !name.includes('HEAD'))
        .map(name => ({
          name,
          current: name === branches.current,
          remote: name.startsWith('remotes/'),
          worktreePath: worktrees.get(name)
        })) as GitBranch[]
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git checkout
  ipcMain.handle(IPC_CHANNELS.GIT_CHECKOUT, async (_event, branch: string) => {
    try {
      const git = getGit()
      await gitOp(() => git.checkout(branch))
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git apply branch changes as file modifications (no commits)
  ipcMain.handle(IPC_CHANNELS.GIT_APPLY_BRANCH, async (_event, branch: string) => {
    if (isRemotePath(currentWorkspace)) return { error: 'Remote workspace does not support applying branch changes yet' }
    const git = getGit()
    try {
      let mergeBase = ''
      try {
        mergeBase = (await git.raw(['merge-base', 'HEAD', branch])).trim()
      } catch {
        mergeBase = ''
      }
      const base = mergeBase || 'HEAD'
      const committedDiff = await git.raw(['diff', '--full-index', base, branch])

      const worktreePath = (await listWorktreeBranches(git)).get(branch) || ''

      let uncommittedDiff = ''
      let stagedDiff = ''
      if (worktreePath) {
        const wtGit = newGit(worktreePath)
        uncommittedDiff = await wtGit.raw(['diff', '--full-index', 'HEAD'])
        stagedDiff = await wtGit.raw(['diff', '--cached', '--full-index'])
      }

      const fullPatch = [committedDiff, uncommittedDiff, stagedDiff]
        .filter(s => s.trim())
        .join('\n')
      if (!fullPatch.trim()) {
        return { success: true, message: '该分支没有新的修改需要合并' }
      }

      const patchFile = path.join(tmpdir(), `vibe-apply-${Date.now()}.patch`)
      await writeFile(patchFile, fullPatch, 'utf-8')

      try {
        await gitOp(() => git.raw(['apply', '--3way', patchFile]))
        await unlink(patchFile).catch(() => {})
        await gitOp(() => git.raw(['reset', 'HEAD'])).catch(() => {})
      } catch (applyErr: any) {
        await unlink(patchFile).catch(() => {})
        return { conflict: true, message: applyErr.message }
      }

      notifyGitMeta()
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Retry apply after syncing index — called from "保留冲突" dialog button
  ipcMain.handle(IPC_CHANNELS.GIT_APPLY_BRANCH_RETRY, async (_event, branch: string) => {
    if (isRemotePath(currentWorkspace)) return { error: 'Remote workspace does not support applying branch changes yet' }
    const git = getGit()
    try {
      // 同步 index 与 worktree，消除 "does not match index" 错误
      await gitOp(() => git.raw(['add', '-A']))

      let mergeBase = ''
      try {
        mergeBase = (await git.raw(['merge-base', 'HEAD', branch])).trim()
      } catch {
        mergeBase = ''
      }
      const base = mergeBase || 'HEAD'
      const committedDiff = await git.raw(['diff', '--full-index', base, branch])

      const worktreePath = (await listWorktreeBranches(git)).get(branch) || ''

      let uncommittedDiff = ''
      let stagedDiff = ''
      if (worktreePath) {
        const wtGit = newGit(worktreePath)
        uncommittedDiff = await wtGit.raw(['diff', '--full-index', 'HEAD'])
        stagedDiff = await wtGit.raw(['diff', '--cached', '--full-index'])
      }

      const fullPatch = [committedDiff, uncommittedDiff, stagedDiff]
        .filter(s => s.trim())
        .join('\n')
      if (!fullPatch.trim()) {
        return { success: true, message: '该分支没有新的修改需要合并' }
      }

      const patchFile = path.join(tmpdir(), `vibe-apply-${Date.now()}.patch`)
      await writeFile(patchFile, fullPatch, 'utf-8')

      try {
        await gitOp(() => git.raw(['apply', '--3way', patchFile]))
        await unlink(patchFile).catch(() => {})
        await gitOp(() => git.raw(['reset', 'HEAD'])).catch(() => {})
      } catch (applyErr: any) {
        await unlink(patchFile).catch(() => {})
        return { conflict: true, message: applyErr.message }
      }

      notifyGitMeta()
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git stash list
  ipcMain.handle(IPC_CHANNELS.GIT_STASH_LIST, async () => {
    try {
      const git = getGit()
      const stashList = await git.stashList()
      return stashList.all
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git push
  ipcMain.handle(IPC_CHANNELS.GIT_PUSH, async (_event, remote?: string, branch?: string, force?: boolean) => {
    try {
      const git = getGit()
      const opts = force ? ['--force'] : []
      if (remote && branch) {
        await gitOp(() => git.push(remote, branch, opts))
      } else {
        await gitOp(() => git.push(opts))
      }
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git remote branches
  ipcMain.handle(IPC_CHANNELS.GIT_REMOTE_BRANCHES, async () => {
    try {
      const git = getGit()
      const result = await git.branch(['-r'])
      return result.all
        .filter((name: string) => !name.includes('HEAD'))
        .map((name: string) => {
          const parts = name.split('/')
          const remote = parts[0]
          const branch = parts.slice(1).join('/')
          return { name: name.trim(), remote, branch }
        })
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git worktree path — get filesystem path for a worktree branch
  ipcMain.handle(IPC_CHANNELS.GIT_WORKTREE_PATH, async (_event, branch: string) => {
    if (isRemotePath(currentWorkspace)) return { error: 'Remote workspace does not support worktrees yet' }
    try {
      const git = getGit()
      const worktreePath = (await listWorktreeBranches(git)).get(branch)
      if (!worktreePath) {
        return { error: `找不到分支 ${branch} 对应的 worktree 路径` }
      }
      return { path: worktreePath }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // cwd 是否落在某棵 linked worktree 里（图「打开分支」/ 手工开在树里的会话补身份用）
  ipcMain.handle(IPC_CHANNELS.GIT_WORKTREE_INFO, async (_event, cwd: string) => {
    if (typeof cwd !== 'string' || !cwd) return null
    if (isRemotePath(cwd)) return null
    try {
      const g = newGit(cwd)
      const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
      const target = norm(cwd)
      let wtPath = ''
      let branch = ''
      let first = true
      for (const line of (await g.raw(['worktree', 'list', '--porcelain'])).split('\n')) {
        if (line.startsWith('worktree ')) {
          const p = line.slice('worktree '.length).trim()
          wtPath = first ? '' : p
          first = false
        } else if (line.startsWith('branch refs/heads/') && wtPath && norm(wtPath) === target) {
          branch = line.slice('branch refs/heads/'.length).trim()
          break
        }
      }
      if (!branch) return null
      const commonDir = await g.raw(['rev-parse', '--git-common-dir'])
      const repoRoot = path.dirname(path.resolve(cwd, commonDir))
      let originalBranch = ''
      try { originalBranch = (await newGit(repoRoot).raw(['rev-parse', '--abbrev-ref', 'HEAD'])).trim() } catch { /* 空仓库 */ }
      return { worktreePath: wtPath, branch, repoRoot, originalBranch }
    } catch {
      return null
    }
  })

  // Git submodules — 仅在用户点击标题栏分支名时调用；querySubmodules 内部已兜错
  ipcMain.handle(IPC_CHANNELS.GIT_SUBMODULES, async (_event, repoPath: string) => {
    if (typeof repoPath !== 'string' || !repoPath) return []
    if (isRemotePath(repoPath)) return []
    return querySubmodules(repoPath)
  })

  ipcMain.handle(IPC_CHANNELS.GIT_SUMMARY_BATCH, async (_event, paths: string[]) => {
    const unique = Array.from(new Set(
      (Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === 'string' && !!p)
    ))
    return Promise.all(unique.map(async (cwd): Promise<GitWorkspaceSummary> => {
      try {
        const probe = newGit(cwd)
        let repoRoot = cwd
        try {
          const root = (await probe.raw(['rev-parse', '--show-toplevel'])).trim()
          if (root) repoRoot = root.replace(/\\/g, '/')
        } catch {}
        const git = repoRoot === cwd ? probe : newGit(repoRoot)
        const [rawStatus, diffNumstat, stagedNumstat] = await Promise.all([
          git.raw(['--no-optional-locks', 'status', '--porcelain=v2', '--branch']),
          git.raw(['--no-optional-locks', 'diff', '--numstat']).catch(() => ''),
          git.raw(['--no-optional-locks', 'diff', '--cached', '--numstat']).catch(() => '')
        ])
        const parsed = parsePorcelainV2(rawStatus)
        const stats = new Map<string, { additions: number; deletions: number }>()
        const addStats = (out: string) => {
          for (const line of out.split('\n')) {
            const parts = line.split('\t')
            if (parts.length < 3) continue
            const filePath = parts.slice(2).join('\t').trim()
            if (!filePath) continue
            const cur = stats.get(filePath) || { additions: 0, deletions: 0 }
            cur.additions += parts[0] === '-' ? 0 : parseInt(parts[0], 10) || 0
            cur.deletions += parts[1] === '-' ? 0 : parseInt(parts[1], 10) || 0
            stats.set(filePath, cur)
          }
        }
        addStats(diffNumstat)
        addStats(stagedNumstat)
        const allFiles: GitSummaryFile[] = parsed.files.map(f => {
          const stat = stats.get(f.path)
          return {
            path: f.path,
            additions: stat?.additions || 0,
            deletions: stat?.deletions || 0,
            status: f.conflicted
              ? 'conflicted'
              : (f.index === '?' && f.working_dir === '?')
                ? 'untracked'
                : f.index !== ' ' ? 'staged' : 'modified'
          }
        })
        return {
          cwd,
          repoRoot,
          branch: parsed.current || '',
          files: allFiles.slice(0, 500),
          additions: allFiles.reduce((n, f) => n + f.additions, 0),
          deletions: allFiles.reduce((n, f) => n + f.deletions, 0),
          filesCount: allFiles.length,
          untrackedCount: allFiles.filter(f => f.status === 'untracked').length
        }
      } catch (err: any) {
        return {
          cwd, repoRoot: cwd, branch: '', files: [],
          additions: 0, deletions: 0, filesCount: 0, untrackedCount: 0,
          error: err?.message || 'git summary failed'
        }
      }
    }))
  })

  // Git stash push
  ipcMain.handle(IPC_CHANNELS.GIT_STASH_PUSH, async (_event, message?: string, filePath?: string) => {
    try {
      const git = getGit()
      const args = message ? ['-m', message] : []
      if (filePath) {
        await git.stash(['push', ...args, '-u', '--', filePath])
      } else {
        await git.stash(['push', ...args])
      }
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git stash pop
  ipcMain.handle(IPC_CHANNELS.GIT_STASH_POP, async () => {
    try {
      const git = getGit()
      await git.stash(['pop'])
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git stash drop
  ipcMain.handle(IPC_CHANNELS.GIT_STASH_DROP, async () => {
    try {
      const git = getGit()
      await git.stash(['drop'])
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git init
  ipcMain.handle(IPC_CHANNELS.GIT_INIT, async () => {
    try {
      const git = getGit()
      await gitOp(() => git.init())
      workspaceInfo = null
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git show - get commit details with files and diff
  ipcMain.handle(IPC_CHANNELS.GIT_SHOW, async (_event, hash: string) => {
    try {
      const git = getGit()

      // 获取 show 格式的消息头，%P 父 hash 为空即 root commit，无额外 IPC
      const showOutput = await git.show([hash, '--format=%H%n%P%n%s%n%an%n%ad%n', '--date=iso', '--no-patch'])
      const lines = showOutput.trimEnd().split('\n')
      const isRoot = lines[1] === ''

      // 用 --name-status 获取可靠的文件状态 (A/D/M/R)
      const nameStatusOutput = isRoot
        ? await git.raw(['diff-tree', '--root', '--name-status', hash])
        : await git.diff([`${hash}^`, hash, '--name-status'])
      const statusMap = new Map<string, GitCommitFile['status']>()
      const statusLines = nameStatusOutput ? nameStatusOutput.split('\n').filter(Boolean) : []
      for (const line of statusLines) {
        const tab = line.indexOf('\t')
        if (tab < 0) continue
        const rawStatus = line.slice(0, tab).trim()
        const filePath = line.slice(tab + 1).trim()
        let status: GitCommitFile['status'] = 'modified'
        if (rawStatus.startsWith('A')) status = 'added'
        else if (rawStatus.startsWith('D')) status = 'deleted'
        else if (rawStatus.startsWith('R')) status = 'renamed'
        else if (rawStatus.startsWith('M')) status = 'modified'
        statusMap.set(filePath, status)
      }

      // 用 --numstat 获取每文件增删行数（不依赖于 --stat 解析）
      const numstatOutput = isRoot
        ? await git.raw(['diff-tree', '--root', '--numstat', hash])
        : await git.diff([`${hash}^`, hash, '--numstat'])
      const statMap = new Map<string, { additions: number; deletions: number }>()
      const numstatLines = numstatOutput ? numstatOutput.split('\n').filter(Boolean) : []
      for (const line of numstatLines) {
        const parts = line.split('\t')
        if (parts.length < 3) continue
        const adds = parts[0] === '-' ? 0 : parseInt(parts[0], 10) || 0
        const dels = parts[1] === '-' ? 0 : parseInt(parts[1], 10) || 0
        const filePath = parts[2].trim()
        statMap.set(filePath, { additions: adds, deletions: dels })
      }

      const result: GitShowResult = {
        hash: '',
        message: '',
        author: '',
        date: '',
        files: [],
        diff: ''
      }

      if (lines[0]) result.hash = lines[0]
      if (lines[2]) result.message = lines[2]
      if (lines[3]) result.author = lines[3]
      if (lines[4]) result.date = lines[4]
      result.isRoot = isRoot

      // 合并 status 和 stat 信息构建文件列表（diff 在点击文件时按需加载）
      const allPaths = [...new Set([...statusMap.keys(), ...statMap.keys()])]
      const MAX_COMMIT_FILES = 500
      const truncated = allPaths.length > MAX_COMMIT_FILES
      const displayPaths = truncated ? allPaths.slice(0, MAX_COMMIT_FILES) : allPaths
      const files: GitCommitFile[] = []
      for (const filePath of displayPaths) {
        const status = statusMap.get(filePath) || 'modified'
        const stat = statMap.get(filePath) || { additions: 0, deletions: 0 }
        files.push({ path: filePath, status, additions: stat.additions, deletions: stat.deletions })
      }

      result.files = files
      result.fileCount = allPaths.length
      result.truncated = truncated

      return result
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Git delete worktree + branch
  ipcMain.handle(IPC_CHANNELS.GIT_DELETE_WORKTREE, async (_event, branch: string, force?: boolean) => {
    if (isRemotePath(currentWorkspace)) return { error: 'Remote workspace does not support worktrees yet' }
    const git = getGit()
    try {
      // 1. Find worktree path
      const worktreePath = (await listWorktreeBranches(git)).get(branch) || ''

      if (!worktreePath) {
        // worktree 目录已被删除（手动删除 / 崩溃清理），git 仍留有引用
        // prune 清除 stale 引用，然后直接删分支
        await gitOp(() => git.raw(['worktree', 'prune']))
        await gitOp(() => git.raw(['branch', '-D', branch]))
        notifyGitMeta()
        return { success: true }
      }

      // 2. Remove worktree — locked（如 claude session 持锁）需 -f -f，否则只跳过未提交检查
      try {
        const removeArgs = force
          ? ['worktree', 'remove', worktreePath, '--force', '--force']
          : ['worktree', 'remove', worktreePath, '--force']
        await gitOp(() => git.raw(removeArgs))
      } catch (removeErr: any) {
        const msg = removeErr.message || ''
        if (!force && /locked working tree/i.test(msg)) {
          const reasonMatch = msg.match(/lock reason:\s*(.+?)\s*use 'remove/i)
          return { locked: true, lockReason: reasonMatch ? reasonMatch[1] : msg }
        }
        throw removeErr
      }

      // 3. Delete the branch
      await gitOp(() => git.raw(['branch', '-D', branch]))

      notifyGitMeta()
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Delete a local branch
  ipcMain.handle(IPC_CHANNELS.GIT_DELETE_BRANCH, async (_event, branch: string) => {
    const git = getGit()
    try {
      await gitOp(() => git.raw(['branch', '-D', branch]))
      return { success: true }
    } catch (err: any) {
      return { error: err.message }
    }
  })

  // Sync file filter rules from renderer — delegates to watcher module
  ipcMain.handle(IPC_CHANNELS.GIT_SET_FILTER_RULES, (_event, rules: string[]) => {
    updateSkipPatterns(rules || [])
  })

  // Workspace open - changes the git working directory
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_OPEN, async (event) => {
    const { dialog, BrowserWindow } = require('electron')
    const parentWin = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const opts = { properties: ['openDirectory'] }
    const result = parentWin
      ? await dialog.showOpenDialog(parentWin, opts)
      : await dialog.showOpenDialog(opts)
    if (!result.canceled && result.filePaths.length > 0) {
      currentWorkspace = result.filePaths[0]
      gitInstance = newGit(currentWorkspace)
      return { path: currentWorkspace }
    }
    return { canceled: true }
  })

  // Get current workspace
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_CURRENT, () => {
    return { path: currentWorkspace }
  })

  // Pick directory - just shows dialog, does NOT change global workspace
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_PICK_DIR, async (event) => {
    const { dialog, BrowserWindow } = require('electron')
    const parentWin = BrowserWindow.fromWebContents(event.sender) ?? undefined
    const opts = { properties: ['openDirectory'], title: 'Select Directory for Terminal' }
    const result = parentWin
      ? await dialog.showOpenDialog(parentWin, opts)
      : await dialog.showOpenDialog(opts)
    if (!result.canceled && result.filePaths.length > 0) {
      return { path: result.filePaths[0] }
    }
    return { canceled: true }
  })
}


function mapShortStatus(code: string, from?: string): GitFileStatus['status'] {
  switch (code) {
    case 'A': return 'added'
    case 'M': return 'modified'
    case 'D': return 'deleted'
    case 'R': return 'renamed'
    case 'C': return 'copied'
    case 'U': return 'conflicted'
    case ' ':
    case '?':
    default: return 'unstaged'
  }
}

interface V2FileEntry {
  index: string
  working_dir: string
  path: string
  from?: string
  conflicted?: boolean
}

// porcelain v2 条目行字段数经实测：1=8 后为 path，2=9 后为 path<TAB>origPath，u=10 后为 path
function parsePorcelainV2(output: string): { files: V2FileEntry[]; current: string; ahead: number; behind: number } {
  const files: V2FileEntry[] = []
  let current = ''
  let ahead = 0
  let behind = 0
  for (const line of output.split('\n')) {
    if (!line) continue
    const type = line[0]
    if (type === '#') {
      if (line.startsWith('# branch.head ')) {
        current = line.slice(14)
      } else if (line.startsWith('# branch.ab ')) {
        const m = line.match(/\+(\d+) -(\d+)/)
        if (m) {
          ahead = parseInt(m[1], 10)
          behind = parseInt(m[2], 10)
        }
      }
      continue
    }
    if (type === '?') {
      files.push({ index: '?', working_dir: '?', path: line.slice(2) })
      continue
    }
    if (type === '!') continue
    const tokens = line.split(' ')
    const xy = tokens[1] || '..'
    const index = xy[0] === '.' ? ' ' : xy[0]
    const workdir = xy[1] === '.' ? ' ' : xy[1]
    if (type === '1' && tokens.length >= 9) {
      files.push({ index, working_dir: workdir, path: tokens.slice(8).join(' ') })
    } else if (type === '2' && tokens.length >= 10) {
      const tail = tokens.slice(9).join(' ')
      const tab = tail.indexOf('\t')
      if (tab >= 0) files.push({ index, working_dir: workdir, path: tail.slice(0, tab), from: tail.slice(tab + 1) })
      else files.push({ index, working_dir: workdir, path: tail })
    } else if (type === 'u' && tokens.length >= 11) {
      files.push({ index, working_dir: workdir, path: tokens.slice(10).join(' '), conflicted: true })
    }
  }
  return { files, current, ahead, behind }
}

function getOldPath(f: { from?: string }, status: string): string | undefined {
  if (status === 'R' || status === 'C') {
    return f.from
  }
  return undefined
}

// git diff --cached --check 输出 "<路径>:<行号>: <消息>"，一行一个冲突标记
// 路径含冒号时贪婪匹配取最后一个 ":数字: " 分隔，避免把路径里的冒号当行号分隔符
function parseConflictPathsFromCheck(output: string): Set<string> {
  const conflictPaths = new Set<string>()
  for (const line of output.split('\n')) {
    const m = /^(.*):\d+: /.exec(line)
    if (m) conflictPaths.add(m[1])
  }
  return conflictPaths
}