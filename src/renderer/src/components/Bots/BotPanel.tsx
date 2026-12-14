import { useEffect, useState } from 'react'
import { Clock3, LayoutPanelLeft } from 'lucide-react'
import type { Bot } from '../../bots/types'
import type { SessionTab } from '../../sessionRestore'
import { useBotWaits } from '../../botAutomation'
import { useI18n } from '../../i18n'
import { AppearanceBotPanel } from './AppearanceBotPanel'
import { BotAutomationPanel } from './BotAutomationPanel'
import { CodeGraphBotPanel } from './CodeGraphBotPanel'
import { CustomBotPanel } from './CustomBotPanel'
import { DispatchBotPanel } from './DispatchBotPanel'

function kindLabel(bot: Bot, t: (k: string) => string): string {
  if (bot.kind === 'dispatch') return t('Tasks')
  if (bot.kind === 'appearance') return t('Styles')
  if (bot.kind === 'codegraph') return t('Graph')
  if (bot.kind === 'browser') return t('Browser')
  return t('Settings')
}

export function BotPanel({ bot, sessions, agentStatus, fallbackCwd, onOpenSession, onOpenFile, onEdit, onRestart,
  onOpenDiff, onBotCommand }: {
  bot: Bot
  sessions: SessionTab[]
  agentStatus: Record<string, 'running' | 'idle' | 'warn'>
  fallbackCwd?: string | null
  onOpenSession: (sessionId: string) => void
  onOpenFile?: (fullPath: string, lineNumber?: number) => void
  onEdit: () => void
  onRestart: () => void
  onOpenDiff?: (file: { fullPath: string; relPath: string; gitRoot: string; additions: number; deletions: number }) => void
  onBotCommand?: (text: string) => void
}) {
  const { t } = useI18n()
  const waits = useBotWaits(bot.id)
  const automationCount = (bot.triggers || []).length + waits.length
  const [tab, setTab] = useState<'automation' | 'panel'>('automation')

  useEffect(() => {
    setTab('automation')
  }, [bot.id])

  return (
    <div className="flex flex-col h-full right-panel relative">
      <div className="shrink-0 mx-1 mt-1 mb-1 flex items-center rounded-lg bg-ide-hover p-0.5">
        <button
          onClick={() => setTab('automation')}
          className={`flex-1 flex items-center justify-center gap-1.5 h-7 rounded-md text-[11px] font-medium transition-colors ${tab === 'automation' ? 'bg-ide-sidebar text-ide-accent shadow-sm' : 'text-ide-text-muted hover:text-ide-text'}`}
        >
          <Clock3 size={12} />
          {t('Automation')}
          {automationCount > 0 && (
            <span className={`min-w-[16px] h-4 px-1 rounded-full text-[10px] leading-4 tabular-nums ${tab === 'automation' ? 'bg-ide-accent/15 text-ide-accent' : 'bg-ide-hover text-ide-text-muted'}`}>
              {automationCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab('panel')}
          className={`flex-1 flex items-center justify-center gap-1.5 h-7 rounded-md text-[11px] font-medium transition-colors ${tab === 'panel' ? 'bg-ide-sidebar text-ide-accent shadow-sm' : 'text-ide-text-muted hover:text-ide-text'}`}
        >
          <LayoutPanelLeft size={12} />
          {kindLabel(bot, t)}
        </button>
      </div>

      <div className="flex-1 min-h-0 mx-1 mb-1.5 bg-ide-sidebar border border-ide-border rounded-lg overflow-hidden flex flex-col right-panel__content">
        {tab === 'automation' ? (
          <BotAutomationPanel bot={bot} sessions={sessions} />
        ) : bot.kind === 'dispatch' ? (
          <DispatchBotPanel
            sessions={sessions}
            agentStatus={agentStatus}
            onOpenSession={onOpenSession}
            onOpenDiff={onOpenDiff}
            onBotCommand={onBotCommand}
          />
        ) : bot.kind === 'appearance' ? (
          <AppearanceBotPanel onOpenFile={onOpenFile} />
        ) : bot.kind === 'codegraph' ? (
          <CodeGraphBotPanel bot={bot} fallbackCwd={fallbackCwd} onOpenFile={onOpenFile} />
        ) : (
          <CustomBotPanel bot={bot} onEdit={onEdit} onRestart={onRestart} />
        )}
      </div>
    </div>
  )
}
