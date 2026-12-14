import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronLeft, FolderOpen, Loader2 } from 'lucide-react'
import type { Bot } from '../../bots/types'
import { botsStore } from '../../botsStore'
import { cwdStore, useRecentDirs } from '../../cwdStore'
import { isLocalAbsPath } from '../../utils/filePathUtils'
import { aiStore, useAiSession } from '../../aiStore'
import { useI18n } from '../../i18n'
import { BotAvatar } from '../../bots/BotAvatar'
import { FolderIcon } from '../FileIcons'
import AiTab from '../AiTab'

const KIND_LABEL: Record<Bot['kind'], string> = {
  dispatch: 'Dispatcher',
  appearance: 'Appearance',
  codegraph: 'Code Graph',
  browser: 'Browser Control',
  custom: 'Custom',
}

function folderName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() || p
}

const DISPATCH_COMMANDS: { label: string; prompt: string }[] = [
  { label: 'Summarize', prompt: 'Summarize progress across all sessions in 3 lines.' },
  { label: 'Who is stuck', prompt: 'Which sessions are stuck or waiting on me? List them with the reason.' },
  { label: 'Close idle', prompt: 'Close sessions that have been idle for a long time; explain each one first.' },
]

function CwdSelect({ cwd, extra, onPick }: { cwd: string; extra?: string | null; onPick: (dir: string) => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const recentDirs = useRecentDirs().filter(isLocalAbsPath)
  const options = useMemo(() => {
    const list = [cwd, extra, ...recentDirs].filter((d): d is string => !!d && isLocalAbsPath(d))
    return Array.from(new Set(list)).slice(0, 10)
  }, [cwd, extra, recentDirs])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); e.stopPropagation() }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [open])

  const pickFolder = async () => {
    const result = await window.api.workspace.pickDir()
    if (result?.canceled || !result?.path) return
    setOpen(false)
    onPick(result.path)
  }

  return (
    <div ref={ref} className="ai-tab__cwd relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        title={cwd}
        className="ai-tab__cwd-btn flex items-center gap-1 h-6 max-w-full px-1.5 rounded-md text-[11px]
                   text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
      >
        <FolderIcon name={folderName(cwd)} className="w-3.5 h-3.5" />
        <span className="truncate">{folderName(cwd)}</span>
        <ChevronDown size={11} className="shrink-0 opacity-60" />
      </button>
      {open && (
        <div className="ai-tab__cwd-dropdown absolute bottom-full left-0 mb-1 z-30 w-[300px] max-w-[80vw]
                        bg-ide-sidebar border border-ide-border rounded-lg shadow-lg py-0.5 animate-fade-in">
          <div className="px-2.5 py-1 text-[10px] text-ide-text-muted uppercase tracking-wider">{t('Recent Directories')}</div>
          <div className="max-h-[13rem] overflow-y-auto">
            {options.map(dir => {
              const marked = dir === cwd
              return (
                <button
                  key={dir}
                  type="button"
                  title={dir}
                  onClick={() => { setOpen(false); onPick(dir) }}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] transition-colors ${
                    marked ? 'text-ide-accent bg-ide-accent/15' : 'text-ide-text hover:bg-ide-hover'
                  }`}
                >
                  <FolderIcon name={folderName(dir)} className="w-3.5 h-3.5" />
                  <span className="truncate min-w-0">{folderName(dir)}</span>
                  {marked && <Check size={10} className="ml-auto shrink-0" />}
                </button>
              )
            })}
            {options.length === 0 && (
              <div className="px-2.5 py-1.5 text-[11px] text-ide-text-muted">{t('No recent directories')}</div>
            )}
          </div>
          <div className="my-0.5 border-t border-ide-border" />
          <button
            type="button"
            onClick={pickFolder}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-ide-text hover:bg-ide-hover transition-colors"
          >
            <FolderOpen size={11} className="shrink-0" />
            <span>{t('Open Folder')}</span>
          </button>
        </div>
      )}
    </div>
  )
}

export function BotChat({ bot, isActive, preferredCwd, onExit, onOpenFile }: {
  bot: Bot
  isActive: boolean
  preferredCwd?: string | null
  onExit: () => void
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'diff' | 'edit') => void
}) {
  const { t } = useI18n()
  const [cwd, setCwd] = useState(bot.cwd)
  const state = useAiSession(bot.id)

  useEffect(() => {
    if (bot.cwd) { setCwd(bot.cwd); return }
    let cancelled = false
    const fallback = bot.kind === 'codegraph' ? preferredCwd || undefined : undefined
    const resolve = fallback ? Promise.resolve(fallback) : window.api.appHome()
    resolve.then(home => {
      if (cancelled || !home) return
      setCwd(home)
      botsStore.setCwdIfEmpty(bot.id, home)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [bot.id, bot.cwd, bot.kind, preferredCwd])

  const header = useMemo(() => (
    <div className="ai-tab__header flex items-center justify-between px-2 py-1 border-b border-ide-border shrink-0 acrylic-titlebar-clean">
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          onClick={onExit}
          className="w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
          title={t('Back to sessions')}
        >
          <ChevronLeft size={14} />
        </button>
        <span className="w-6 h-6 rounded-md overflow-hidden bg-ide-accent/15 flex items-center justify-center text-sm shrink-0"><BotAvatar avatar={bot.avatar} className="w-6 h-6" emojiClassName="text-sm" /></span>
        <span className="text-xs font-medium text-ide-text truncate">{bot.name}</span>
        <span className="text-[10px] text-ide-text-muted shrink-0">{t(KIND_LABEL[bot.kind])}</span>
      </div>
      <div className="flex items-center gap-1.5 text-[10px] text-ide-text-muted/60">
        {state.busy && <Loader2 size={12} className="animate-spin text-ide-accent" />}
      </div>
    </div>
  ), [bot.avatar, bot.kind, bot.name, onExit, state.busy, t])

  const changeCwd = (dir: string) => {
    const next = dir.trim()
    if (!next || next === cwd) return
    botsStore.update(bot.id, { cwd: next })
    cwdStore.addRecentDir(next)
    setCwd(next)
    window.api.ai.destroy(bot.id)
    aiStore.clearSession(bot.id)
    botsStore.resetConversation(bot.id)
  }

  const quickPrompts = bot.kind === 'dispatch' ? DISPATCH_COMMANDS : undefined

  if (!cwd) {
    return (
      <div className="flex-1 flex items-center justify-center gap-2 text-xs text-ide-text-muted">
        <Loader2 size={14} className="animate-spin" />
        <span>{t('Loading...')}</span>
      </div>
    )
  }

  return (
    <AiTab
      activeSessionId={bot.id}
      workspacePath={cwd}
      isActive={isActive}
      autoApprove
      permissionMode="bypassPermissions"
      onPermissionModeChange={() => {}}
      backend="claude"
      onViewAi={() => {}}
      onRenameSession={() => {}}
      onOpenFile={onOpenFile}
      resumeSessionId={bot.resumeSessionId}
      variant="bot"
      bot={{ id: bot.id, kind: bot.kind, soul: bot.soul }}
      botHeader={header}
      botAvatar={bot.avatar}
      cwdSelector={<CwdSelect cwd={cwd} extra={preferredCwd} onPick={changeCwd} />}
      quickPrompts={quickPrompts}
      brushActive={false}
    />
  )
}
