import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlertTriangle, ChevronDown, ChevronRight, FileText, Loader2, Plug, Plus, RefreshCw, Settings, SlidersHorizontal, X,
} from 'lucide-react'
import type { Bot } from '../../bots/types'
import type { SessionTab } from '../../sessionRestore'
import { useAiSession } from '../../aiStore'
import { botsStore, normalizeCwdKey } from '../../botsStore'
import { useI18n } from '../../i18n'
import { BotTodoSection } from './BotTodoSection'
import {
  useBotAutomation, BotAutomationHeader, BotAutomationBody, BotAutomationFooter, BotTriggerEditorModal,
} from './BotAutomationPanel'

interface ProjectConfig {
  claudeMd: { path: string; name: string; lines: number } | null
  settingsPath: string | null
  settingsSummary: string
  mcpPath: string | null
  mcpSummary: string
}

function relativeToCwd(cwd: string, fullPath: string): string {
  const base = cwd.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const normalized = fullPath.replace(/\\/g, '/')
  return normalized.toLowerCase().startsWith(`${base}/`) ? normalized.slice(base.length + 1) : normalized
}

function contextTone(value: number | null): string {
  if (value === null) return ''
  if (value >= 85) return 'text-ide-danger'
  if (value >= 65) return 'text-ide-warning'
  return ''
}

async function loadProjectConfig(cwd: string, t: (key: string) => string): Promise<ProjectConfig> {
  const base = cwd.replace(/[\\/]+$/, '')
  const sep = base.includes('\\') ? '\\' : '/'
  const pathOf = (rel: string) => `${base}${sep}${rel.replace(/\//g, sep)}`
  const targets = {
    rootClaude: pathOf('CLAUDE.md'),
    dotClaudeMd: pathOf('.claude/CLAUDE.md'),
    claudeLocal: pathOf('CLAUDE.local.md'),
    agentsMd: pathOf('AGENTS.md'),
    settings: pathOf('.claude/settings.json'),
    settingsLocal: pathOf('.claude/settings.local.json'),
    mcp: pathOf('.mcp.json'),
  }
  const exists = await window.api.file.exists(Object.values(targets)).catch(() => ({} as Record<string, boolean>))

  const readText = async (path: string): Promise<string | null> => {
    try {
      const res = await window.api.file.read(path)
      return typeof res?.content === 'string' ? res.content : null
    } catch {
      return null
    }
  }
  const readJson = async (path: string): Promise<any> => {
    if (!exists[path]) return null
    const text = await readText(path)
    if (!text) return null
    try {
      const value = JSON.parse(text)
      return value && typeof value === 'object' ? value : null
    } catch {
      return null
    }
  }
  const claudeCandidates: [string, string][] = [
    [targets.rootClaude, 'CLAUDE.md'],
    [targets.dotClaudeMd, '.claude/CLAUDE.md'],
    [targets.agentsMd, 'AGENTS.md'],
    [targets.claudeLocal, 'CLAUDE.local.md'],
  ]
  let claudeMd: ProjectConfig['claudeMd'] = null
  for (const [path, name] of claudeCandidates) {
    if (!exists[path]) continue
    const text = await readText(path)
    if (text === null) continue
    claudeMd = { path, name, lines: text.length === 0 ? 0 : text.split(/\r?\n/).length }
    break
  }

  const settingsJsons = await Promise.all([readJson(targets.settings), readJson(targets.settingsLocal)])
  const existingSettings = [targets.settingsLocal, targets.settings].find(p => exists[p]) || null
  const model = settingsJsons[1]?.model ?? settingsJsons[0]?.model
  const denyCount = new Set(
    settingsJsons.flatMap(j => Array.isArray(j?.permissions?.deny) ? j.permissions.deny : []).filter((v: any) => typeof v === 'string')
  ).size
  let hooks = 0
  for (const j of settingsJsons) {
    if (!j?.hooks || typeof j.hooks !== 'object') continue
    for (const entries of Object.values(j.hooks)) {
      if (Array.isArray(entries)) hooks += entries.length
    }
  }
  const settingsParts: string[] = []
  if (typeof model === 'string' && model.trim()) settingsParts.push(model.trim())
  if (denyCount > 0) settingsParts.push(`deny ${denyCount}`)
  if (hooks > 0) settingsParts.push(`hooks ${hooks}`)
  const settingsSummary = settingsParts.length > 0
    ? settingsParts.join(' · ')
    : (existingSettings ? existingSettings.split(/[\\/]/).pop() || existingSettings : t('Not configured'))

  const mcpJson = await readJson(targets.mcp)
  const mcpServers = mcpJson?.mcpServers && typeof mcpJson.mcpServers === 'object' ? Object.keys(mcpJson.mcpServers) : []
  const mcpPath = exists[targets.mcp] ? targets.mcp : null
  const mcpSummary = mcpServers.length > 0
    ? mcpServers.join(', ')
    : (mcpPath ? '.mcp.json' : t('Not configured'))

  return {
    claudeMd,
    settingsPath: existingSettings,
    settingsSummary,
    mcpPath,
    mcpSummary,
  }
}

function ConfigRow({ icon, label, value, muted, title, onClick, action }: {
  icon: ReactNode
  label: string
  value: string
  muted?: boolean
  title?: string | null
  onClick?: () => void
  action?: ReactNode
}) {
  const body = (
    <>
      <span className="shrink-0 w-4 h-4 flex items-center justify-center text-ide-text-muted">{icon}</span>
      <span className="shrink-0 text-ide-text">{label}</span>
      <span className={`flex-1 min-w-0 truncate text-right tabular-nums ${muted ? 'text-ide-text-muted/45' : 'text-ide-text-muted'}`}>{value}</span>
    </>
  )
  return (
    <div className={`w-full flex items-center gap-2 h-8 pl-1.5 pr-2 rounded-lg text-[13px] ${onClick ? 'hover:bg-ide-hover/50 transition-colors' : ''}`}>
      {onClick ? (
        <button type="button" onClick={onClick} title={title || value} className="flex-1 min-w-0 flex items-center gap-2 h-full text-left">
          {body}
        </button>
      ) : (
        <div className="flex-1 min-w-0 flex items-center gap-2 h-full" title={title || value}>{body}</div>
      )}
      {action}
    </div>
  )
}

export function CoordinatorPanel({ bot, sessions, onOpenFile, onRestart }: {
  bot: Bot
  sessions: SessionTab[]
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'auto' | 'edit' | 'diff' | 'text') => void
  onRestart?: () => void
}) {
  const { t } = useI18n()
  const cwd = bot.projectCwd || bot.cwd
  const todoKey = `vibe-ide-coordinator-todos-${normalizeCwdKey(cwd)}`
  const instructionFiles = useMemo(() => bot.guidanceFiles || [], [bot.guidanceFiles])
  const [configOpen, setConfigOpen] = useState(true)
  const [configTick, setConfigTick] = useState(0)
  const [config, setConfig] = useState<ProjectConfig | null>(null)
  const state = useAiSession(bot.id)
  const auto = useBotAutomation(bot)

  useEffect(() => {
    if (!cwd) { setConfig(null); return }
    let cancelled = false
    loadProjectConfig(cwd, t)
      .then(next => { if (!cancelled) setConfig(next) })
      .catch(() => { if (!cancelled) setConfig(null) })
    return () => { cancelled = true }
  }, [cwd, t, configTick])

  const saveInstructionFiles = (next: string[]) => {
    botsStore.update(bot.id, { guidanceFiles: next.length > 0 ? next : undefined })
  }

  const addInstructionFiles = async () => {
    const res = await window.api.file.pickFiles(cwd).catch(() => null)
    const picked = res?.paths || []
    if (picked.length === 0) return
    const seen = new Set(instructionFiles.map(p => p.toLowerCase()))
    const next = [...instructionFiles]
    for (const p of picked) {
      if (seen.has(p.toLowerCase())) continue
      seen.add(p.toLowerCase())
      next.push(p)
    }
    saveInstructionFiles(next)
  }

  const removeInstructionFile = (path: string) => {
    saveInstructionFiles(instructionFiles.filter(p => p !== path))
  }

  const pending = state.pendingPermission
  const busy = state.busy
  const runningTool = Object.values(state.runningTools || {})[0]
  const contextPercent = state.contextPercent != null ? Math.round(state.contextPercent) : null
  const tone = contextTone(contextPercent)

  return (
    <div className="flex flex-col h-full right-panel relative">
      <div className="bot-panel-card flex-1 min-h-0 mx-1 mt-1 mb-1.5 bg-ide-sidebar border border-ide-border rounded-xl overflow-hidden flex flex-col right-panel__content">
        <div className="shrink-0 flex items-center gap-2 h-8 px-3 border-b border-ide-border/50 text-xs">
          <span className="shrink-0 w-4 h-4 flex items-center justify-center">
            {pending ? (
              <AlertTriangle size={13} className="text-ide-warning" />
            ) : busy ? (
              runningTool ? <Loader2 size={13} className="animate-spin text-ide-accent" /> : <span className="bot-status-dot" />
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-ide-text-muted/40" />
            )}
          </span>
          <span className={`truncate flex-1 min-w-0 ${pending ? 'text-ide-warning' : busy ? 'text-ide-accent' : 'text-ide-text-muted'}`}>
            {pending
              ? `${t('Waiting for permission')} · ${pending.tool}`
              : busy
                ? runningTool
                  ? `${runningTool.tool} · ${Math.max(1, Math.round(runningTool.elapsed))}s`
                  : t('Working')
                : t('Idle')}
          </span>
          {contextPercent !== null && (
            <span className={`shrink-0 tabular-nums text-ide-text-muted ${tone}`}>
              {t('Context')} {contextPercent}%
            </span>
          )}
        </div>

        <div className="shrink-0 border-b border-ide-border/50">
          <div className="flex items-center h-9 px-3 pr-1.5 gap-2 text-sm text-ide-text-muted">
            <button
              type="button"
              onClick={() => setConfigOpen(v => !v)}
              className="flex-1 min-w-0 flex items-center gap-2 text-left hover:text-ide-text transition-colors"
            >
              <span className="shrink-0 w-4 h-4 flex items-center justify-center"><SlidersHorizontal size={14} /></span>
              <span className="flex-1 text-left">{t('Project config')}</span>
              {configOpen ? <ChevronDown size={14} className="shrink-0" /> : <ChevronRight size={14} className="shrink-0" />}
            </button>
            <button
              type="button"
              onClick={() => setConfigTick(v => v + 1)}
              title={t('Refresh')}
              className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
            >
              <RefreshCw size={13} />
            </button>
          </div>
          {configOpen && config && (
            <div className="px-1 pb-2 space-y-0.5">
              {(() => {
                const openDefault = config.claudeMd && onOpenFile ? () => onOpenFile(config.claudeMd!.path, undefined, 'edit') : undefined
                const value = config.claudeMd
                  ? `${config.claudeMd.name} · ${config.claudeMd.lines} ${t('lines')}`
                  : instructionFiles.length > 0 ? t('Configured') : t('Not configured')
                const valueCls = `truncate text-right tabular-nums ${!config.claudeMd && instructionFiles.length === 0 ? 'text-ide-text-muted/45' : 'text-ide-text-muted'}`
                return (
                  <div className="w-full flex items-center gap-2 h-8 pl-1.5 pr-2 rounded-lg text-[13px]">
                    {openDefault ? (
                      <button type="button" onClick={openDefault} title={config.claudeMd!.path} className="shrink-0 flex items-center gap-2 text-left">
                        <span className="shrink-0 w-4 h-4 flex items-center justify-center text-ide-text-muted"><FileText size={13} /></span>
                        <span className="shrink-0 text-ide-text">{t('Instructions')}</span>
                      </button>
                    ) : (
                      <span className="shrink-0 flex items-center gap-2">
                        <span className="shrink-0 w-4 h-4 flex items-center justify-center text-ide-text-muted"><FileText size={13} /></span>
                        <span className="shrink-0 text-ide-text">{t('Instructions')}</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => { void addInstructionFiles() }}
                      title={t('Add instruction file')}
                      className="shrink-0 w-5 h-5 rounded-md flex items-center justify-center text-ide-text-muted/70 hover:text-ide-text hover:bg-ide-hover transition-colors"
                    >
                      <Plus size={13} />
                    </button>
                    {openDefault ? (
                      <button type="button" onClick={openDefault} title={config.claudeMd!.path} className={`flex-1 min-w-0 text-right ${valueCls}`}>{value}</button>
                    ) : (
                      <span className={`flex-1 min-w-0 ${valueCls}`}>{value}</span>
                    )}
                  </div>
                )
              })()}
              {instructionFiles.map(path => (
                <div key={path} className="group flex items-center gap-2 h-8 pl-1.5 pr-1 rounded-lg text-[13px] hover:bg-ide-hover/50 transition-colors">
                  <button
                    type="button"
                    onClick={() => onOpenFile?.(path, undefined, 'edit')}
                    title={path}
                    className="flex-1 min-w-0 flex items-center gap-2 h-full text-left"
                  >
                    <span className="shrink-0 w-4 h-4 flex items-center justify-center text-ide-text-muted/70"><FileText size={12} /></span>
                    <span className="truncate text-ide-text-muted">{relativeToCwd(cwd, path)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeInstructionFile(path)}
                    title={t('Remove')}
                    className="hidden group-hover:flex shrink-0 w-6 h-6 rounded items-center justify-center text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
              <ConfigRow
                icon={<Settings size={13} />}
                label={t('Settings')}
                value={config.settingsSummary}
                muted={!config.settingsPath}
                title={config.settingsPath}
                onClick={config.settingsPath && onOpenFile ? () => onOpenFile(config.settingsPath!, undefined, 'edit') : undefined}
              />
              <ConfigRow
                icon={<Plug size={13} />}
                label="MCP"
                value={config.mcpSummary}
                muted={!config.mcpPath}
                title={config.mcpPath}
                onClick={config.mcpPath && onOpenFile ? () => onOpenFile(config.mcpPath!, undefined, 'edit') : undefined}
              />
            </div>
          )}
        </div>

        <div className="shrink-0 border-b border-ide-border/50">
          <BotAutomationHeader bot={bot} auto={auto} embedded />
          <BotAutomationBody bot={bot} auto={auto} embedded />
        </div>

        <BotTodoSection storageKey={todoKey} variant="fill" />

        <BotAutomationFooter
          bot={bot}
          auto={auto}
          onOpenFile={onOpenFile}
          onRestart={onRestart}
          embedded
        />
        <BotTriggerEditorModal bot={bot} sessions={sessions} auto={auto} />
      </div>
    </div>
  )
}
