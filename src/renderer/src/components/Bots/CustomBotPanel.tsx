import { Pencil, RefreshCw } from 'lucide-react'
import type { Bot } from '../../bots/types'
import { useAiSession } from '../../aiStore'
import { useI18n } from '../../i18n'

export function CustomBotPanel({ bot, onEdit, onRestart }: {
  bot: Bot
  onEdit: () => void
  onRestart: () => void
}) {
  const { t } = useI18n()
  const state = useAiSession(bot.id)
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="shrink-0 px-3 py-2 border-b border-ide-border flex items-center gap-2">
        <span className="text-xs font-medium text-ide-text">{t('Bot Soul')}</span>
        <div className="flex-1" />
        <button
          onClick={onEdit}
          className="h-6 px-2 rounded flex items-center gap-1 text-[11px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <Pencil size={11} /> {t('Edit')}
        </button>
        <button
          onClick={onRestart}
          className="h-6 px-2 rounded flex items-center gap-1 text-[11px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <RefreshCw size={11} /> {t('New conversation')}
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        <pre className="text-[11px] leading-relaxed whitespace-pre-wrap break-words font-mono text-ide-text-muted bg-ide-bg/50 border border-ide-border/60 rounded-lg p-3">
          {bot.soul || t('No soul configured')}
        </pre>
      </div>
      <div className="shrink-0 px-3 py-2 border-t border-ide-border text-[10px] text-ide-text-muted/60 flex items-center gap-3">
        <span>{t('Messages')}: {state.messages.length}</span>
        <span>{t('Model')}: {state.model || '—'}</span>
        <span>{t('Context')}: {state.contextPercent == null ? '—' : `${Math.round(state.contextPercent)}%`}</span>
      </div>
    </div>
  )
}
