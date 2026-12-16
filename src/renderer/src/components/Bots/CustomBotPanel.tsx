import { RefreshCw, ScrollText } from 'lucide-react'
import { ToolIcon } from '../AiTab/tools'
import type { Bot } from '../../bots/types'
import { useAiSession } from '../../aiStore'
import { BotAvatar } from '../../bots/BotAvatar'
import { BOT_KIND_ICONS, BOT_KIND_LABELS } from '../../bots/kindMeta'
import { useI18n } from '../../i18n'

export function CustomBotPanel({ bot, onEdit, onRestart }: {
  bot: Bot
  onEdit: () => void
  onRestart: () => void
}) {
  const { t } = useI18n()
  const state = useAiSession(bot.id)
  const KindIcon = BOT_KIND_ICONS[bot.kind]
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="bot-panel-head shrink-0 px-3 py-2 flex items-center gap-2">
        <span className="shrink-0 w-7 h-7 bot-slot__avatar">
          <BotAvatar avatar={bot.avatar} className="w-full h-full object-cover" emojiClassName="text-sm" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-ide-text truncate">{bot.name}</div>
          <div className="flex items-center gap-1 text-[10px] text-ide-text-muted">
            <KindIcon size={9} className="shrink-0" />
            <span className="truncate">{t(BOT_KIND_LABELS[bot.kind])}</span>
          </div>
        </div>
        <button
          onClick={onEdit}
          title={t('Edit')}
          className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <ToolIcon category="file" className="!w-3.5 !h-3.5" />
        </button>
        <button
          onClick={onRestart}
          title={t('New conversation')}
          className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <RefreshCw size={14} />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        <div className="bot-soul-card">
          <div className="flex items-center gap-1.5 px-3 py-2 border-b border-ide-border/50">
            <ScrollText size={11} className="shrink-0 text-ide-accent" />
            <span className="text-[11px] font-medium text-ide-text">{t('Bot Soul')}</span>
          </div>
          <pre className="px-3 py-2.5 text-[11px] leading-relaxed whitespace-pre-wrap break-words font-mono text-ide-text-muted">
            {bot.soul || t('No soul configured')}
          </pre>
        </div>
      </div>
      <div className="shrink-0 px-3 py-2 border-t border-ide-border flex items-center gap-1.5 flex-wrap">
        <span className="bot-stat-pill">
          <span>{t('Messages')}</span>
          <span className="text-ide-text tabular-nums">{state.messages.length}</span>
        </span>
        <span className="bot-stat-pill">
          <span>{t('Model')}</span>
          <span className="text-ide-text truncate max-w-[110px]">{state.model || '—'}</span>
        </span>
        <span className="bot-stat-pill">
          <span>{t('Context')}</span>
          <span className="text-ide-text tabular-nums">{state.contextPercent == null ? '—' : `${Math.round(state.contextPercent)}%`}</span>
        </span>
      </div>
    </div>
  )
}
