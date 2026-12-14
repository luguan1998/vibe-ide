import { useCallback, useEffect, useState } from 'react'
import { FileCode2, FolderOpen, RefreshCw } from 'lucide-react'
import type { SnippetsLoadResult } from '@shared/types'
import { useI18n } from '../../i18n'

function joinPath(dir: string, name: string): string {
  if (!dir) return name
  const sep = dir.includes('\\') ? '\\' : '/'
  return dir.replace(/[\\/]+$/, '') + sep + name
}

export function AppearanceBotPanel({ onOpenFile }: {
  onOpenFile?: (fullPath: string, lineNumber?: number) => void
}) {
  const { t } = useI18n()
  const [data, setData] = useState<SnippetsLoadResult | null>(null)

  const load = useCallback(() => {
    window.api.snippets.load().then(setData).catch(() => {})
  }, [])

  useEffect(() => {
    load()
    const handler = window.api.snippets.onChanged(load)
    return () => window.api.snippets.removeChangedListener(handler)
  }, [load])

  const toggle = async (name: string, enabled: boolean) => {
    try { setData(await window.api.snippets.toggle(name, enabled)) } catch {}
  }

  const enabledCount = data?.snippets.filter(s => s.enabled).length ?? 0

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="bot-panel-head shrink-0 px-3 py-2 flex items-center gap-2">
        <span className="bot-head-icon">
          <FileCode2 size={13} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-ide-text truncate">{t('CSS Snippets')}</div>
          {data && data.snippets.length > 0 && (
            <div className="text-[10px] text-ide-text-muted/80 tabular-nums">
              {enabledCount} / {data.snippets.length}
            </div>
          )}
        </div>
        <button
          onClick={load}
          title={t('Reload CSS')}
          className="h-6 w-6 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <RefreshCw size={12} />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
        {!data || data.snippets.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 px-4 text-center">
            <span className="bot-panel-empty__emblem">
              <FileCode2 size={20} />
            </span>
            <div className="max-w-[220px] text-[11px] leading-relaxed text-ide-text-muted/70">
              {t('Ask the bot to change the interface. CSS snippets will appear here.')}
            </div>
          </div>
        ) : data.snippets.map(s => (
          <div
            key={s.name}
            className={`group bot-snippet-card${s.enabled ? ' bot-snippet-card--on' : ''}`}
          >
            <span className="bot-snippet-card__icon">
              <FileCode2 size={13} />
            </span>
            <button
              onClick={() => onOpenFile?.(joinPath(data.dir, s.name))}
              className="flex-1 min-w-0 text-left"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="truncate text-[12px] font-medium text-ide-text">{s.name}</span>
              </div>
              {s.desc && <div className="truncate text-[10px] text-ide-text-muted/70">{s.desc}</div>}
            </button>
            <button
              onClick={() => void toggle(s.name, !s.enabled)}
              className={`bot-switch${s.enabled ? ' bot-switch--on' : ''}`}
              title={s.enabled ? t('Disable') : t('Enable')}
            >
              <span className="bot-switch__knob bg-white shadow-sm" />
            </button>
          </div>
        ))}
      </div>
      {data?.dir && (
        <div className="bot-panel-foot shrink-0 px-3 py-2 text-[10px] text-ide-text-muted/55">
          <FolderOpen size={10} className="shrink-0" />
          <span className="truncate font-mono" title={data.dir}>{data.dir}</span>
        </div>
      )}
    </div>
  )
}
