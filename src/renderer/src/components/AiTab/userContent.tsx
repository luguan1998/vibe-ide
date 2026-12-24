import { useMemo, useState } from 'react'
import { ChevronDown, ClipboardList } from 'lucide-react'
import { useI18n } from '../../i18n'
import { toFileUrl } from '../../utils/filePathUtils'
import { countLines, isLongText, parseImageTokens, pastedTextTitle, stripImageTokens } from './longText'

function LongTextBlock({ text, expanded, onToggle }: { text: string; expanded: boolean; onToggle: () => void }) {
  const { t } = useI18n()
  const title = pastedTextTitle(text) || t('Pasted text')
  return (
    <div className="ai-tab__user-doc min-w-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        title={expanded ? t('Collapse') : t('Expand')}
        className="ai-tab__user-doc-header -mx-2 -my-0.5 flex w-[calc(100%+1rem)] items-center gap-2 rounded-xl px-2 py-1 text-left transition-colors hover:bg-ide-hover/60"
      >
        <ClipboardList size={15} strokeWidth={2} className="ai-tab__user-doc-icon shrink-0 text-ide-accent" />
        <span className="ai-tab__user-doc-title min-w-0 flex-1 truncate text-[13px] leading-none text-ide-text">{title}</span>
        <span className="ai-tab__user-doc-meta shrink-0 text-[11px] leading-none text-ide-text-muted tabular-nums">
          {t('{n} lines').replace('{n}', String(countLines(text)))}
        </span>
        <ChevronDown size={14} className={`ai-tab__user-doc-chevron shrink-0 text-ide-text-muted transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>
      {expanded && (
        <div className="ai-tab__user-doc-body mt-2 border-t border-ide-border/40 pt-2 text-[13px] leading-relaxed text-ide-text whitespace-pre-wrap break-words">
          {text}
        </div>
      )}
    </div>
  )
}

export function UserMessageContent({ content, workspacePath, collapseLong = true }: {
  content: string
  workspacePath: string | null
  collapseLong?: boolean
}) {
  const tokens = useMemo(() => parseImageTokens(content, workspacePath), [content, workspacePath])
  const [failed, setFailed] = useState<Record<string, boolean>>({})
  const [expanded, setExpanded] = useState(false)
  const activeTokens = useMemo(() => tokens.filter(tok => !failed[tok.key]), [tokens, failed])
  const text = useMemo(() => stripImageTokens(content, activeTokens), [content, activeTokens])
  const long = collapseLong && isLongText(text)
  if (activeTokens.length === 0 && !long) return <>{content}</>
  return (
    <div className="ai-tab__user-content flex min-w-0 flex-col gap-2">
      {activeTokens.length > 0 && (
        <div className="ai-tab__user-images flex max-w-full flex-wrap gap-1.5">
          {activeTokens.map(tok => (
            <img
              key={`${tok.start}-${tok.raw}`}
              src={toFileUrl(tok.absPath)}
              alt={tok.absPath.split(/[\\/]/).pop() || ''}
              onError={() => setFailed(prev => (prev[tok.key] ? prev : { ...prev, [tok.key]: true }))}
              className="ai-tab__user-image block max-h-[240px] max-w-full rounded-lg border border-ide-border/50 object-contain"
            />
          ))}
        </div>
      )}
      {text && (long
        ? <LongTextBlock text={text} expanded={expanded} onToggle={() => setExpanded(v => !v)} />
        : <div className="ai-tab__user-text whitespace-pre-wrap break-words">{text}</div>
      )}
    </div>
  )
}
