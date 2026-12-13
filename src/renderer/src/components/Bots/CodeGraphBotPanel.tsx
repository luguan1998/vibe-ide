import { useMemo } from 'react'
import { AlertTriangle } from 'lucide-react'
import type { Bot } from '../../bots/types'
import { latestVibegraph } from '../../bots/graphSchema'
import { useAiSession } from '../../aiStore'
import { useI18n } from '../../i18n'
import { resolveAbsPath } from '../../utils/filePathUtils'
import { BotGraphView } from './BotGraphView'

export function CodeGraphBotPanel({ bot, onOpenFile }: {
  bot: Bot
  onOpenFile?: (fullPath: string, lineNumber?: number) => void
}) {
  const { t } = useI18n()
  const state = useAiSession(bot.id)
  const parsed = useMemo(() => latestVibegraph(state.messages), [state.messages])

  if (parsed.graph) {
    return (
      <BotGraphView
        graph={parsed.graph}
        onOpenNode={(node) => {
          if (!node.file) return
          onOpenFile?.(resolveAbsPath(node.file, bot.cwd || undefined), node.line)
        }}
      />
    )
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-5 text-center gap-2">
      {parsed.error ? (
        <>
          <AlertTriangle size={18} className="text-ide-warning" />
          <div className="text-xs text-ide-warning">{parsed.error}</div>
          {parsed.raw && (
            <pre className="w-full max-h-56 overflow-auto text-left text-[10px] font-mono whitespace-pre-wrap break-words bg-ide-bg/60 border border-ide-border rounded-lg p-2 text-ide-text-muted">
              {parsed.raw}
            </pre>
          )}
        </>
      ) : (
        <div className="text-xs text-ide-text-muted/70">
          {t('Ask the bot to draw a call graph. The latest graph will appear here.')}
        </div>
      )}
    </div>
  )
}
