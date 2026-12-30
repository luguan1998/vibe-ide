import { useEffect, useMemo, useRef, useState, type Ref } from 'react'
import { Check, ChevronDown, FolderOpen, Loader2, RefreshCw } from 'lucide-react'
import type { BotSessionRestoreInfo } from '@shared/types'
import { REFRESH_HINT_CONTEXT_PERCENT, type Bot } from '../../bots/types'
import { botsStore } from '../../botsStore'
import { cwdStore, useRecentDirs } from '../../cwdStore'
import { isLocalAbsPath } from '../../utils/filePathUtils'
import { aiStore, useAiSession } from '../../aiStore'
import { draftStore } from '../../draftStore'
import { useI18n } from '../../i18n'
import { BotAvatar } from '../../bots/BotAvatar'
import { cwdMascotAvatarSpec } from '../../pixelMascots'
import { BOT_KIND_ICONS, BOT_KIND_LABELS } from '../../bots/kindMeta'
import { graphArtifactStore } from '../../bots/graphArtifactStore'
import { requestBrowserPlaybookSummary } from '../../bots/playbookPrompt'
import { FolderIcon } from '../FileIcons'
import AiTab, { type AiTabHandle } from '../AiTab'

function folderName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() || p
}

const DISPATCH_COMMANDS: { label: string; prompt: string }[] = [
  { label: 'Summarize', prompt: 'Summarize progress across all sessions in 3 lines.' },
  { label: 'Who is stuck', prompt: 'Which sessions are stuck or waiting on me? List them with the reason.' },
  { label: 'Close idle', prompt: 'Close sessions that have been idle for a long time; explain each one first.' },
]

function CwdSelect({ cwd, extra, onPick, locked }: { cwd: string; extra?: string | null; onPick: (dir: string) => void; locked?: boolean }) {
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

  if (locked) {
    return (
      <div className="ai-tab__cwd relative min-w-0">
        <div
          title={cwd}
          className="ai-tab__cwd-btn flex items-center gap-1 h-6 max-w-full px-2 rounded-full text-[11px]
                     text-ide-text-muted border border-ide-border/50 bg-ide-bg/40"
        >
          <FolderIcon name={folderName(cwd)} className="w-3.5 h-3.5" />
          <span className="truncate">{folderName(cwd)}</span>
        </div>
      </div>
    )
  }

  return (
    <div ref={ref} className="ai-tab__cwd relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        title={cwd}
        className="ai-tab__cwd-btn flex items-center gap-1 h-6 max-w-full px-2 rounded-full text-[11px]
                   text-ide-text-muted border border-ide-border/50 bg-ide-bg/40 hover:text-ide-text hover:bg-ide-hover hover:border-ide-border transition-colors"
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

export function BotChat({ bot, isActive, preferredCwd, onOpenFile, onRestoreSession, aiTabRef, onAgentStatusChange, onRestart }: {
  bot: Bot
  isActive: boolean
  preferredCwd?: string | null
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'diff' | 'edit') => void
  onRestoreSession?: (info: BotSessionRestoreInfo) => void | Promise<void>
  aiTabRef?: Ref<AiTabHandle>
  onAgentStatusChange?: (sessionId: string, status: 'running' | 'idle') => void
  onRestart?: () => void
}) {
  const { t } = useI18n()
  const [cwd, setCwd] = useState(bot.kind === 'codegraph' ? '' : bot.cwd)
  const [resolving, setResolving] = useState(bot.kind === 'codegraph' ? !!bot.cwd : !bot.cwd)
  const [, setMascotTick] = useState(0)
  useEffect(() => {
    const handler = () => setMascotTick(v => v + 1)
    window.addEventListener('vibe-cwd-mascot-changed', handler)
    return () => window.removeEventListener('vibe-cwd-mascot-changed', handler)
  }, [])
  const avatar = bot.projectCwd ? cwdMascotAvatarSpec(bot.projectCwd) : bot.avatar
  const [summarized, setSummarized] = useState(false)
  const state = useAiSession(bot.id)
  const recentDirs = useRecentDirs().filter(isLocalAbsPath)

  useEffect(() => () => graphArtifactStore.clear(bot.id), [bot.id])
  useEffect(() => {
    let cancelled = false
    const resolve = async () => {
      if (bot.kind === 'codegraph') {
        const candidate = bot.cwd
        if (candidate && isLocalAbsPath(candidate)) {
          const exists = await window.api.file.exists([candidate]).catch(() => ({} as Record<string, boolean>))
          if (cancelled) return
          if (exists?.[candidate]) { setCwd(candidate); setResolving(false); return }
        }
        setCwd('')
        setResolving(false)
        return
      }
      if (bot.cwd) { setCwd(bot.cwd); setResolving(false); return }
      try {
        const home = await window.api.appHome()
        if (cancelled || !home) return
        setCwd(home)
        botsStore.setCwdIfEmpty(bot.id, home)
      } catch {}
      if (!cancelled) setResolving(false)
    }
    resolve()
    return () => { cancelled = true }
  }, [bot.id, bot.cwd, bot.kind])

  const KindIcon = BOT_KIND_ICONS[bot.kind]
  const contextPercent = state.contextPercent != null ? Math.round(state.contextPercent) : null
  const recommendRefresh = contextPercent != null && contextPercent >= REFRESH_HINT_CONTEXT_PERCENT

  const header = useMemo(() => (
    <div className="ai-tab__header bot-chat__header flex items-center justify-between pl-4 pr-3 py-1.5 border-b border-ide-border shrink-0 acrylic-titlebar-clean">
      <div className="flex items-center gap-2 min-w-0">
        <span className={`shrink-0 w-8 h-8 flex items-center justify-center${bot.projectCwd ? '' : ' bot-slot__avatar'}`}>
          <BotAvatar avatar={avatar} className={bot.projectCwd ? 'w-7 h-7' : 'w-full h-full object-cover'} emojiClassName="text-lg" />
        </span>
        <span className="text-[13px] font-semibold text-ide-text truncate" title={bot.projectCwd ? cwd : undefined}>{bot.name}</span>
        {!bot.projectCwd && (
          <span className="bot-kind-chip">
            <KindIcon size={10} />
            {t(BOT_KIND_LABELS[bot.kind])}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {recommendRefresh && (
          <button
            type="button"
            onClick={() => onRestart?.()}
            title={t('Context {n}% used · History is archived · Start a fresh conversation').replace('{n}', String(contextPercent))}
            className="bot-btn-accent flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-medium"
          >
            <RefreshCw size={12} className="shrink-0" />
            <span className="truncate">{t('Refresh now')}</span>
            <span className="shrink-0 tabular-nums opacity-70">{contextPercent}%</span>
          </button>
        )}
        {state.busy && <span className="bot-status-dot" title={t('Working')} />}
      </div>
    </div>
  ), [KindIcon, avatar, bot.kind, bot.name, bot.projectCwd, recommendRefresh, contextPercent, onRestart, state.busy, t])

  const changeCwd = (dir: string) => {
    const next = dir.trim()
    if (!next || next === cwd) return
    botsStore.update(bot.id, { cwd: next })
    cwdStore.addRecentDir(next)
    setCwd(next)
    window.api.ai.destroy(bot.id)
    aiStore.clearSession(bot.id)
    draftStore.clear(bot.id)
    graphArtifactStore.clear(bot.id)
    botsStore.resetConversation(bot.id)
  }

  const chooseRepo = async (dir?: string) => {
    let target = dir
    if (!target) {
      const picked = await window.api.workspace.pickDir().catch(() => null)
      if (!picked || picked.canceled || !picked.path) return
      target = picked.path
    }
    const exists = await window.api.file.exists([target]).catch(() => ({} as Record<string, boolean>))
    if (!exists?.[target]) {
      cwdStore.removeRecentDir(target)
      return
    }
    changeCwd(target)
  }

  const quickPrompts = bot.kind === 'dispatch' ? DISPATCH_COMMANDS : undefined

  const summarizePlaybook = () => {
    requestBrowserPlaybookSummary(bot.id)
    setSummarized(true)
    setTimeout(() => setSummarized(false), 1600)
  }

  const botPromptActions = bot.kind === 'browser'
    ? [{ label: summarized ? 'Sent to bot' : 'Summarize this session', onClick: summarizePlaybook }]
    : undefined

  if (!cwd) {
    if (bot.kind === 'codegraph' && !resolving) {
      return (
        <div className="flex-1 flex flex-col min-h-0">
          {header}
          <div className="flex-1 flex flex-col items-center justify-center gap-2.5 px-4 text-center bot-empty-fade">
            <div className="bot-empty__avatar">
              <BotAvatar avatar={avatar} className="w-full h-full object-cover" emojiClassName="text-lg" />
            </div>
            <div className="bot-empty__name">{bot.name}</div>
            <div className="bot-empty__tagline">{t('Select a repository to start')}</div>
            <button
              type="button"
              onClick={() => { void chooseRepo() }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border rounded-full transition-colors
                         border-ide-accent/40 bg-ide-accent/10 text-ide-accent hover:bg-ide-accent/20"
            >
              <FolderOpen size={13} />
              <span>{t('Select Repository')}</span>
            </button>
            {recentDirs.length > 0 && (
              <div className="mt-1 flex flex-wrap justify-center gap-1.5 max-w-[420px]">
                {recentDirs.slice(0, 6).map(dir => (
                  <button
                    key={dir}
                    type="button"
                    title={dir}
                    onClick={() => { void chooseRepo(dir) }}
                    className="inline-flex items-center gap-1 max-w-[180px] h-6 px-2 rounded-full text-[11px] text-ide-text-muted
                               border border-ide-border/50 bg-ide-bg/40 hover:text-ide-text hover:bg-ide-hover hover:border-ide-border transition-colors"
                  >
                    <FolderIcon name={folderName(dir)} className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{folderName(dir)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )
    }
    return (
      <div className="flex-1 flex items-center justify-center gap-2 text-xs text-ide-text-muted">
        <Loader2 size={14} className="animate-spin" />
        <span>{t('Loading...')}</span>
      </div>
    )
  }

  return (
    <AiTab
      ref={aiTabRef}
      activeSessionId={bot.id}
      workspacePath={cwd}
      isActive={isActive}
      autoApprove
      permissionMode="bypassPermissions"
      onPermissionModeChange={() => {}}
      backend="claude"
      onAgentStatusChange={onAgentStatusChange}
      onViewAi={() => {}}
      onRenameSession={() => {}}
      onOpenFile={onOpenFile}
      onRestoreSession={onRestoreSession}
      resumeSessionId={bot.resumeSessionId}
      variant="bot"
      bot={{ id: bot.id, kind: bot.kind, soul: bot.soul, name: bot.name, tagline: bot.projectCwd ? t('Delegates and tracks work in this project') : undefined, guidanceFiles: bot.guidanceFiles }}
      botHeader={header}
      botAvatar={avatar}
      cwdSelector={<CwdSelect cwd={bot.projectCwd || cwd} extra={preferredCwd} onPick={changeCwd} locked={!!bot.projectCwd} />}
      quickPrompts={quickPrompts}
      botPromptActions={botPromptActions}
      brushActive={false}
    />
  )
}
