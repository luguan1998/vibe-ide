import { useCallback, useEffect, useState } from 'react'
import { FileCode2, RefreshCw } from 'lucide-react'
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

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="shrink-0 px-3 py-2 border-b border-ide-border flex items-center gap-2">
        <span className="text-xs font-medium text-ide-text">{t('CSS Snippets')}</span>
        {data && data.snippets.length > 0 && (
          <span className="shrink-0 text-[10px] px-1.5 py-px rounded-full bg-ide-hover text-ide-text-muted tabular-nums">{data.snippets.length}</span>
        )}
        <div className="flex-1" />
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
          <div className="h-full flex flex-col items-center justify-center gap-2 px-4 text-center">
            <span className="w-12 h-12 rounded-2xl bg-ide-accent/10 text-ide-accent flex items-center justify-center ring-1 ring-inset ring-ide-accent/20">
              <FileCode2 size={18} />
            </span>
            <div className="max-w-[220px] text-[11px] leading-relaxed text-ide-text-muted/70">
              {t('Ask the bot to change the interface. CSS snippets will appear here.')}
            </div>
          </div>
        ) : data.snippets.map(s => (
          <div
            key={s.name}
            className={`group relative flex items-center gap-2 pl-3 pr-2 py-2 rounded-xl border transition-colors overflow-hidden ${
              s.enabled ? 'border-ide-border/60 bg-ide-bg/30 hover:border-ide-border hover:bg-ide-hover/40' : 'border-ide-border/40 opacity-70 hover:opacity-90 hover:bg-ide-hover/30'
            }`}
          >
            {s.enabled && <span className="absolute left-0 top-0 bottom-0 w-0.5 bg-ide-accent/80" />}
            <span className={`shrink-0 w-6 h-6 rounded-lg flex items-center justify-center ${s.enabled ? 'bg-ide-accent/10 text-ide-accent' : 'bg-ide-hover text-ide-text-muted/70'}`}>
              <FileCode2 size={12} />
            </span>
            <button
              onClick={() => onOpenFile?.(joinPath(data.dir, s.name))}
              className="flex-1 min-w-0 text-left"
            >
              <div className="truncate text-[12px] text-ide-text">{s.name}</div>
              {s.desc && <div className="truncate text-[10px] text-ide-text-muted/60">{s.desc}</div>}
            </button>
            <button
              onClick={() => void toggle(s.name, !s.enabled)}
              className={`shrink-0 w-7 h-4 rounded-full border transition-colors relative ${s.enabled ? 'bg-ide-accent border-ide-accent' : 'bg-ide-hover border-ide-border'}`}
              title={s.enabled ? t('Disable') : t('Enable')}
            >
              <span className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white transition-transform ${s.enabled ? 'translate-x-3' : ''}`} />
            </button>
          </div>
        ))}
      </div>
      {data?.dir && (
        <div className="shrink-0 px-3 py-2 border-t border-ide-border text-[10px] text-ide-text-muted/50 truncate" title={data.dir}>
          {data.dir}
        </div>
      )}
    </div>
  )
}
