import { useEffect, useState } from 'react'
import { BookOpen, Clock3, LayoutPanelLeft } from 'lucide-react'
import type { Bot } from '../../bots/types'
import type { SessionTab } from '../../sessionRestore'
import { useSelectedGraphArtifact } from '../../bots/graphArtifactStore'
import { useBotWaits } from '../../botAutomation'
import { useI18n } from '../../i18n'
import { AppearanceBotPanel } from './AppearanceBotPanel'
import { AlchemyBotPanel } from './AlchemyBotPanel'
import { BotAutomationPanel } from './BotAutomationPanel'
import { BrowserPlaybookPanel } from './BrowserPlaybookPanel'
import { CodeGraphBotPanel } from './CodeGraphBotPanel'
import { CustomBotPanel } from './CustomBotPanel'
import { DispatchBotPanel } from './DispatchBotPanel'
import { TrpgBotPanel } from './TrpgBotPanel'

function kindLabel(bot: Bot, t: (k: string) => string): string {
  if (bot.kind === 'dispatch') return t('Board')
  if (bot.kind === 'appearance') return t('Manual')
  if (bot.kind === 'codegraph') return t('Graph')
  if (bot.kind === 'browser') return t('Playbooks')
  if (bot.kind === 'trpg') return t('Table')
  if (bot.kind === 'alchemy') return t('Lab')
  return t('Settings')
}

function defaultTab(bot: Bot): 'automation' | 'panel' {
  return bot.kind === 'browser' || bot.kind === 'trpg' || bot.kind === 'alchemy' ? 'panel' : 'automation'
}

const tabMemory = new Map<string, 'automation' | 'panel'>()

export function BotPanel({ bot, sessions, agentStatus, fallbackCwd, onOpenSession, onOpenFile, onEdit, onRestart }: {
  bot: Bot
  sessions: SessionTab[]
  agentStatus: Record<string, 'running' | 'idle' | 'warn'>
  fallbackCwd?: string | null
  onOpenSession: (sessionId: string) => void
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'auto' | 'edit' | 'diff' | 'text') => void
  onEdit: () => void
  onRestart: () => void
}) {
  const { t } = useI18n()
  const waits = useBotWaits(bot.id)
  const automationCount = (bot.triggers || []).filter(x => x.enabled).length + waits.filter(w => w.enabled).length
  const [tab, setTab] = useState<'automation' | 'panel'>(() => tabMemory.get(bot.id) ?? defaultTab(bot))
  const selectedGraph = useSelectedGraphArtifact(bot.id)
  const selectTab = (next: 'automation' | 'panel') => {
    tabMemory.set(bot.id, next)
    setTab(next)
  }

  useEffect(() => {
    setTab(tabMemory.get(bot.id) ?? defaultTab(bot))
  }, [bot.id])
  useEffect(() => {
    if (selectedGraph) selectTab('panel')
  }, [selectedGraph])

  return (
    <div className="flex flex-col h-full right-panel relative">
      <div className="bot-panel-tabs shrink-0 mx-1 mt-1 mb-1 flex items-center rounded-xl p-1 gap-0.5">
        <button
          onClick={() => selectTab('automation')}
          className={`bot-panel-tab flex-1 flex items-center justify-center gap-1.5 h-7 rounded-lg text-[11px] font-medium ${tab === 'automation' ? 'bot-panel-tab--active text-ide-accent' : 'text-ide-text-muted hover:text-ide-text'}`}
        >
          <Clock3 size={12} />
          {t('Home')}
          {automationCount > 0 && (
            <span className={`min-w-[16px] h-4 px-1 rounded-full text-[10px] leading-4 tabular-nums ${tab === 'automation' ? 'bg-ide-accent/15 text-ide-accent' : 'bg-ide-hover text-ide-text-muted'}`}>
              {automationCount}
            </span>
          )}
        </button>
        <button
          onClick={() => selectTab('panel')}
          className={`bot-panel-tab flex-1 flex items-center justify-center gap-1.5 h-7 rounded-lg text-[11px] font-medium ${tab === 'panel' ? 'bot-panel-tab--active text-ide-accent' : 'text-ide-text-muted hover:text-ide-text'}`}
        >
          {bot.kind === 'browser' ? <BookOpen size={12} /> : <LayoutPanelLeft size={12} />}
          {kindLabel(bot, t)}
        </button>
      </div>

      <div className="bot-panel-card flex-1 min-h-0 mx-1 mb-1.5 bg-ide-sidebar border border-ide-border rounded-xl overflow-hidden flex flex-col right-panel__content">
        {tab === 'automation' ? (
          <BotAutomationPanel bot={bot} sessions={sessions} onOpenFile={onOpenFile} onRestart={onRestart} />
        ) : bot.kind === 'browser' ? (
          <BrowserPlaybookPanel bot={bot} />
        ) : bot.kind === 'dispatch' ? (
          <DispatchBotPanel
            bot={bot}
            sessions={sessions}
            agentStatus={agentStatus}
            onOpenSession={onOpenSession}
          />
        ) : bot.kind === 'appearance' ? (
          <AppearanceBotPanel onOpenFile={onOpenFile} />
        ) : bot.kind === 'codegraph' ? (
          <CodeGraphBotPanel bot={bot} fallbackCwd={fallbackCwd} onOpenFile={onOpenFile} />
        ) : bot.kind === 'trpg' ? (
          <TrpgBotPanel bot={bot} />
        ) : bot.kind === 'alchemy' ? (
          <AlchemyBotPanel bot={bot} agentStatus={agentStatus} onOpenSession={onOpenSession} onOpenFile={onOpenFile} />
        ) : (
          <CustomBotPanel bot={bot} onEdit={onEdit} onRestart={onRestart} />
        )}
      </div>
    </div>
  )
}
