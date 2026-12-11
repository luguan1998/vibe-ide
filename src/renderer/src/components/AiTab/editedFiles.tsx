import { useEffect, useState } from 'react'
import type { AiToolUse } from '@shared/types'
import { ChevronDown, Undo2 } from 'lucide-react'
import { FileIcon } from '../FileIcons'
import { ModalOverlay } from '../ModalOverlay'
import { ToolIcon } from './tools'
import { useOpenPath } from './useOpenPath'
import { useI18n } from '../../i18n'
import { CONTENT_MAX_W } from './layout'
import { resolveAbsPath } from '../../utils/filePathUtils'
import { GIT_REFRESH_EVENT } from '../vibeEvents'

const EDIT_TOOLS = new Set([
  'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'str_replace_editor',
  'write', 'edit', 'write_file', 'edit_file', 'file_write', 'file_edit',
  'create_file', 'replace', 'insert',
])

const COLLAPSED_ROWS = 4

export interface EditedFileStat {
  added: number
  deleted: number
  untracked: boolean
}

export function editedFilePath(tool: AiToolUse): string | null {
  if (!EDIT_TOOLS.has(tool.name)) return null
  const input = tool.input || {}
  const path = input.file_path || input.notebook_path || input.path || input.filePath
  return typeof path === 'string' && path.trim() ? path : null
}

function displayPath(path: string, workspacePath: string | null): string {
  if (!workspacePath) return path
  const cwd = workspacePath.replace(/\\/g, '/').replace(/\/+$/, '')
  const normalized = path.replace(/\\/g, '/')
  if (!normalized.toLowerCase().startsWith(cwd.toLowerCase() + '/')) return path
  return normalized.slice(cwd.length + 1)
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

function matchesGitPath(absPath: string, relPath: string): boolean {
  const abs = absPath.replace(/\\/g, '/').toLowerCase()
  const rel = relPath.replace(/\\/g, '/').toLowerCase()
  return abs === rel || abs.endsWith('/' + rel)
}

const STATUS_CHUNK = 100

type ScopedStatusFile = { path: string; status: string; staged?: boolean; additions?: number; deletions?: number }

async function loadScopedStatus(absPaths: string[]): Promise<{ files: ScopedStatusFile[] } | { error: string }> {
  const unique = [...new Set(absPaths)]
  const chunks: string[][] = []
  for (let i = 0; i < unique.length; i += STATUS_CHUNK) chunks.push(unique.slice(i, i + STATUS_CHUNK))
  const results = await Promise.all(chunks.map(chunk => window.api.git.status(chunk)))
  const failed = results.find(result => result?.error)
  if (failed) return { error: failed.error }
  return { files: results.flatMap(result => Array.isArray(result?.files) ? result.files : []) }
}

export function useGitFileStats(paths: string[], workspacePath: string | null, active: boolean) {
  const [stats, setStats] = useState<Record<string, EditedFileStat>>({})
  const pathsKey = paths.join('\u0000')
  useEffect(() => {
    if (!active || !workspacePath || !pathsKey) return
    let cancelled = false
    void (async () => {
      await window.api.git.setWorkspace(workspacePath)
      const status = await loadScopedStatus(paths.map(path => resolveAbsPath(path, workspacePath)))
      if (cancelled) return
      if ('error' in status) {
        setStats({})
        return
      }
      const statusFiles = status.files
      const next: Record<string, EditedFileStat> = {}
      for (const path of paths) {
        const absPath = resolveAbsPath(path, workspacePath)
        const matched = statusFiles.filter(f => matchesGitPath(absPath, f.path))
        if (matched.length === 0) continue
        next[path] = {
          added: matched.reduce((n, f) => n + (f.additions || 0), 0),
          deleted: matched.reduce((n, f) => n + (f.deletions || 0), 0),
          untracked: matched.some(f => f.status === 'untracked'),
        }
      }
      setStats(next)
    })()
    return () => { cancelled = true }
  }, [active, workspacePath, pathsKey])
  return stats
}

export function useExistingFiles(paths: string[], workspacePath: string | null, active: boolean) {
  const [existing, setExisting] = useState<Record<string, boolean>>({})
  const pathsKey = paths.join('\u0000')
  useEffect(() => {
    if (!active || !workspacePath || !pathsKey) return
    let cancelled = false
    void (async () => {
      const absPaths = [...new Set(paths.map(path => resolveAbsPath(path, workspacePath)))]
      const result = await window.api.file.exists(absPaths)
      if (!cancelled && result) setExisting(prev => ({ ...prev, ...result }))
    })()
    return () => { cancelled = true }
  }, [active, workspacePath, pathsKey])
  return existing
}

type ConfirmAction = { paths: string[] }

export function AiEditedFilesCard({ files, workspacePath, stats, onOpenFile }: {
  files: string[]
  workspacePath: string | null
  stats?: Record<string, EditedFileStat>
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'diff' | 'edit') => void
}) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const [reverted, setReverted] = useState<Set<string>>(() => new Set())
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)
  const [reverting, setReverting] = useState(false)
  const [revertError, setRevertError] = useState<string | null>(null)
  const { openPath, pickerNode } = useOpenPath(workspacePath, onOpenFile)

  const revertPaths = async (paths: string[]) => {
    setReverting(true)
    setRevertError(null)
    try {
      const absByPath = new Map(paths.map(path => [path, resolveAbsPath(path, workspacePath ?? undefined)]))
      const status = await loadScopedStatus([...absByPath.values()])
      if ('error' in status) {
        setRevertError(status.error)
        return
      }
      const statusFiles = status.files
      for (const path of paths) {
        const absPath = absByPath.get(path)!
        const matched = statusFiles.filter(f => matchesGitPath(absPath, f.path))
        const untracked = matched.some(f => f.status === 'untracked')
        const staged = matched.some(f => f.staged)
        const result = untracked
          ? await window.api.file.delete(absPath)
          : await window.api.git.discard(absPath, staged)
        if (result?.error) {
          setRevertError(result.error)
          return
        }
      }
      setReverted(prev => {
        const next = new Set(prev)
        for (const path of paths) next.add(path)
        return next
      })
      window.dispatchEvent(new Event(GIT_REFRESH_EVENT))
      setConfirmAction(null)
    } finally {
      setReverting(false)
    }
  }

  if (files.length === 0) return null
  const foldable = files.length > COLLAPSED_ROWS
  const rows = foldable && !expanded ? files.slice(0, COLLAPSED_ROWS) : files
  const confirmPaths = confirmAction?.paths ?? []
  const confirmSingle = confirmPaths.length === 1

  return (
    <div className={`ai-tab__edited-files w-full ${CONTENT_MAX_W} mx-auto animate-fade-in`}>
      <div className="ai-tab__edited-files-card flex flex-col overflow-hidden rounded-lg border border-ide-border/50 bg-ide-sidebar/40">
        {files.length === 1 ? (
          <FileRow path={files[0]} workspacePath={workspacePath} stat={stats?.[files[0]]}
            reverted={reverted.has(files[0])} openPath={openPath}
            onRevert={() => setConfirmAction({ paths: [files[0]] })} />
        ) : (
          <>
            <div className="ai-tab__edited-files-header group/header flex items-center gap-1.5 py-1 pl-2.5 text-[12px] leading-none text-ide-text-muted">
              <ToolIcon category="file" />
              <span className="shrink-0">{t('Edited files')}</span>
              <span className="shrink-0 opacity-60">({files.length})</span>
              <span className="ml-auto flex w-[4.5rem] shrink-0 items-center justify-end pr-1.5">
                <button
                  type="button"
                  title={t('Discard All')}
                  onClick={() => setConfirmAction({ paths: files })}
                  className="ai-tab__edited-files-revert hidden h-3.5 w-3.5 items-center justify-center rounded text-ide-text-muted/60 hover:text-ide-danger group-hover/header:flex transition-colors"
                >
                  <Undo2 size={11} />
                </button>
              </span>
            </div>
            <div className="ai-tab__edited-files-list border-t border-ide-border/30 max-h-48 overflow-y-auto">
              {rows.map(path => (
                <FileRow key={path} path={path} workspacePath={workspacePath} stat={stats?.[path]}
                  reverted={reverted.has(path)} openPath={openPath}
                  onRevert={() => setConfirmAction({ paths: [path] })} />
              ))}
            </div>
          </>
        )}
        {foldable && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(v => !v)}
            className="ai-tab__edited-files-toggle flex items-center gap-1 px-2.5 py-1 text-left text-[12px] leading-none text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors"
          >
            <span>{expanded ? t('Collapse') : t('Show remaining files ({count})').replace('{count}', String(files.length - COLLAPSED_ROWS))}</span>
            <ChevronDown size={10} className={`shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>
      {pickerNode}
      {confirmAction && (
        <ModalOverlay onClose={() => { if (!reverting) { setConfirmAction(null); setRevertError(null) } }}>
          <div className="bg-ide-bg border border-ide-border rounded shadow-lg p-4 max-w-sm mx-4" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm text-ide-text mb-2">
              {confirmSingle
                ? t('Discard changes to {fileName}? This cannot be undone.').replace('{fileName}', baseName(confirmPaths[0]))
                : t('Discard all {count} changes? This cannot be undone.').replace('{count}', String(confirmPaths.length))}
            </p>
            <p className="text-xs text-ide-text-muted mb-4 leading-relaxed">
              {t('Reverts the working tree to HEAD; staged changes are kept and unstaged changes are lost. Untracked files are deleted from disk and cannot be restored by git.')}
            </p>
            {revertError && (
              <p className="text-xs text-ide-danger mb-3 whitespace-pre-wrap break-words">{revertError}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                className="px-3 py-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded disabled:opacity-40"
                disabled={reverting}
                onClick={() => { setConfirmAction(null); setRevertError(null) }}
              >
                {t('Cancel')}
              </button>
              <button
                className="px-3 py-1.5 text-xs bg-ide-danger hover:bg-red-600 text-white rounded disabled:opacity-40"
                disabled={reverting}
                onClick={() => { void revertPaths(confirmAction.paths) }}
              >
                {t('Confirm')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  )
}

function FileRow({ path, workspacePath, stat, reverted, openPath, onRevert }: {
  path: string
  workspacePath: string | null
  stat?: EditedFileStat
  reverted: boolean
  openPath: (rawText: string, mode?: 'diff' | 'edit') => void
  onRevert: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="ai-tab__edited-file-row group/row relative flex items-center hover:bg-ide-hover">
      <button
        type="button"
        title={path}
        onClick={() => openPath(path, 'diff')}
        className="flex min-w-0 flex-1 items-center gap-1.5 px-2.5 py-1 text-left text-[12px] leading-none text-ide-text-muted hover:text-ide-text transition-colors"
      >
        <FileIcon name={path} className="w-3.5 h-3.5" />
        <span className="truncate font-mono">{displayPath(path, workspacePath)}</span>
      </button>
      <span className="flex w-[4.5rem] shrink-0 items-center justify-end pr-1.5 text-[11px] leading-none font-mono group-hover/row:hidden">
        {stat && !stat.untracked && !reverted && (
          <>
            <span className="mr-1.5 text-ide-success">+{stat.added}</span>
            <span className="text-ide-danger">-{stat.deleted}</span>
          </>
        )}
      </span>
      <button
        type="button"
        title={t('Discard')}
        onClick={onRevert}
        className="ai-tab__edited-file-revert absolute right-1.5 top-1/2 hidden h-3.5 w-3.5 -translate-y-1/2 items-center justify-center rounded text-ide-text-muted/60 hover:text-ide-danger group-hover/row:flex transition-colors"
      >
        <Undo2 size={11} />
      </button>
    </div>
  )
}
