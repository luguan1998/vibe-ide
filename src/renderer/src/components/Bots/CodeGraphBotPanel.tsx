import { useEffect, useMemo } from 'react'
import { AlertTriangle, Workflow } from 'lucide-react'
import type { Bot } from '../../bots/types'
import { getVibegraphArtifact, latestVibegraph } from '../../bots/graphSchema'
import { graphArtifactStore, useSelectedGraphArtifact } from '../../bots/graphArtifactStore'
import { useAiSession } from '../../aiStore'
import { useI18n } from '../../i18n'
import { resolveAbsPath } from '../../utils/filePathUtils'
import { BotGraphView } from './BotGraphView'

export function CodeGraphBotPanel({ bot, fallbackCwd, onOpenFile }: {
  bot: Bot
  fallbackCwd?: string | null
  onOpenFile?: (fullPath: string, lineNumber?: number) => void
}) {
  const { t } = useI18n()
  const state = useAiSession(bot.id)
  const selectedKey = useSelectedGraphArtifact(bot.id)
  const selectedParsed = useMemo(
    () => (selectedKey ? getVibegraphArtifact(state.messages, selectedKey) : null),
    [state.messages, selectedKey],
  )
  const parsed = useMemo(
    () => (selectedParsed?.graph ? selectedParsed : latestVibegraph(state.messages)),
    [selectedParsed, state.messages],
  )
  useEffect(() => {
    if (selectedKey && !selectedParsed?.graph) graphArtifactStore.clear(bot.id)
  }, [selectedKey, selectedParsed, bot.id])
  // graph 节点里的 file 是相对 workspace 的；bot.cwd 为空时退回当前会话 cwd（与 BotChat 同一口径），
  // 否则 resolveAbsPath 原样返回相对路径，Monaco 按进程 cwd 读文件必然失败
  const cwd = bot.cwd || fallbackCwd || undefined

  if (parsed.graph) {
    return (
      <BotGraphView
        graph={parsed.graph}
        onOpenNode={(node) => {
          if (!node.file) return
          onOpenFile?.(resolveAbsPath(node.file, cwd), node.line)
        }}
      />
    )
  }

  if (parsed.error) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
        <div className="bot-permission px-2.5 py-2 flex items-center gap-2">
          <AlertTriangle size={13} className="shrink-0 text-ide-warning" />
          <div className="min-w-0 text-[11px] font-medium text-ide-warning break-words">{parsed.error}</div>
        </div>
        {parsed.raw && (
          <pre className="bot-code-block max-h-56 overflow-auto p-2.5 text-left text-[10px] font-mono whitespace-pre-wrap break-words text-ide-text-muted">
            {parsed.raw}
          </pre>
        )}
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-5 text-center">
      <div className="w-full max-w-[260px] rounded-2xl border border-dashed border-ide-border/65 bg-ide-bg/20 px-4 py-7 flex flex-col items-center gap-3">
        <span className="bot-panel-empty__emblem">
          <Workflow size={20} />
        </span>
        <div className="text-[11px] leading-relaxed text-ide-text-muted/75">
          {t('Ask the bot to draw a call graph. The latest graph will appear here.')}
        </div>
      </div>
    </div>
  )
}
