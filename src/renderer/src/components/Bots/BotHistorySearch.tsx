import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import type { BotHistoryEntry, BotHistoryHit } from '@shared/types'
import { useI18n } from '../../i18n'

function localDayKey(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function dayFoldLabel(dayKey: string, t: (k: string) => string, lang: string): string {
  const [y, m, d] = dayKey.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const diff = Math.round((today - date.getTime()) / 86400000)
  const dateText = date.toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-US', {
    ...(y !== now.getFullYear() ? { year: 'numeric' as const } : {}),
    month: 'short',
    day: 'numeric',
  })
  if (diff === 1) return `${t('Yesterday')} · ${dateText}`
  if (diff === 2) return `${t('Day before yesterday')} · ${dateText}`
  if (diff > 2 && diff < 7) return `${t('{n} days ago').replace('{n}', String(diff))} · ${dateText}`
  return dateText
}

const roleCls = (role: string) => (role === 'user' ? 'text-ide-accent' : 'text-ide-text-muted/60')

function timeText(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function HistoryRow({ role, text, time, title }: { role: string; text: string; time?: string; title?: string }) {
  const { t } = useI18n()
  return (
    <div className="flex items-start gap-1.5 text-[11px] leading-snug" title={title}>
      <span className={`shrink-0 w-4 text-center select-none ${roleCls(role)}`}>
        {role === 'user' ? t('User') : t('Assistant')}
      </span>
      <span className={`min-w-0 flex-1 break-words whitespace-pre-wrap line-clamp-3 ${roleCls(role)}`}>{text}</span>
      {time && <span className="shrink-0 text-[10px] text-ide-text-muted/50 tabular-nums">{time}</span>}
    </div>
  )
}

export function BotHistorySearch({ botId }: { botId: string }) {
  const { t, lang } = useI18n()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState<string[]>([])
  const [daysLoading, setDaysLoading] = useState(false)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [entries, setEntries] = useState<BotHistoryEntry[]>([])
  const [entriesLoading, setEntriesLoading] = useState(false)
  const [hits, setHits] = useState<BotHistoryHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  useEffect(() => {
    if (!open) return
    let alive = true
    setDaysLoading(true)
    window.api.bot.historyDays(botId)
      .then(list => {
        if (!alive) return
        const next = list || []
        setDays(next)
        setSelectedDay(prev => (prev && next.includes(prev) ? prev : (next[0] ?? null)))
      })
      .catch(() => { if (alive) setDays([]) })
      .finally(() => { if (alive) setDaysLoading(false) })
    return () => { alive = false }
  }, [open, botId])

  useEffect(() => {
    if (!open || debounced || !selectedDay) {
      if (!selectedDay) setEntries([])
      return
    }
    let alive = true
    setEntriesLoading(true)
    window.api.bot.historyDay(botId, selectedDay)
      .then(list => { if (alive) setEntries(list || []) })
      .catch(() => { if (alive) setEntries([]) })
      .finally(() => { if (alive) setEntriesLoading(false) })
    return () => { alive = false }
  }, [open, debounced, selectedDay, botId])

  useEffect(() => {
    if (!open || !debounced) {
      setHits(null)
      setSearching(false)
      return
    }
    let alive = true
    setSearching(true)
    window.api.bot.historySearch(botId, debounced)
      .then(list => { if (alive) setHits(list || []) })
      .catch(() => { if (alive) setHits([]) })
      .finally(() => { if (alive) setSearching(false) })
    return () => { alive = false }
  }, [open, debounced, botId])

  const todayKey = localDayKey(Date.now())
  const trimmed = query.trim()
  const showSearch = !!trimmed
  const searchPending = showSearch && (debounced !== trimmed || searching)

  const loadingRow = (
    <div className="flex items-center justify-center gap-1.5 py-4 text-[11px] text-ide-text-muted">
      <Loader2 size={12} className="animate-spin" /><span>{t('Loading...')}</span>
    </div>
  )

  let panelBody: ReactNode
  if (showSearch) {
    if (searchPending) panelBody = loadingRow
    else if (!hits || hits.length === 0) panelBody = <div className="py-4 text-center text-[11px] text-ide-text-muted">{t('No matching history')}</div>
    else {
      panelBody = (
        <div className="max-h-[26vh] overflow-y-auto px-2 py-1.5 space-y-1.5">
          {hits.map((h, i) => (
            <HistoryRow
              key={`${h.date}-${h.ts}-${i}`}
              role={h.role}
              text={h.snippet}
              time={`${dayFoldLabel(h.date, t, lang).split(' · ')[0]} ${timeText(Date.parse(h.ts) || 0)}`}
              title={h.snippet}
            />
          ))}
        </div>
      )
    }
  } else {
    const dayLabel = (date: string) => (date === todayKey ? t('Today') : dayFoldLabel(date, t, lang).split(' · ')[0])
    panelBody = (
      <>
        {days.length > 0 && (
          <div className="flex items-center gap-1 px-2 py-1.5 border-b border-ide-border/50 overflow-x-auto">
            {days.map(d => (
              <button
                key={d}
                type="button"
                onClick={() => setSelectedDay(d)}
                className={`shrink-0 h-5 px-2 rounded-full text-[10px] transition-colors ${
                  selectedDay === d ? 'bg-ide-accent/15 text-ide-accent' : 'text-ide-text-muted hover:bg-ide-hover hover:text-ide-text'
                }`}
              >
                {dayLabel(d)}
              </button>
            ))}
          </div>
        )}
        {daysLoading || entriesLoading ? loadingRow : days.length === 0 ? (
          <div className="py-4 text-center text-[11px] text-ide-text-muted">{t('No history yet')}</div>
        ) : entries.length === 0 ? (
          <div className="py-4 text-center text-[11px] text-ide-text-muted">{t('No history yet')}</div>
        ) : (
          <div className="max-h-[26vh] overflow-y-auto px-2 py-1.5 space-y-1.5">
            {entries.map((e, i) => (
              <HistoryRow key={`${e.ts}-${e.role}-${i}`} role={e.role} text={e.text} time={timeText(e.ts)} title={e.text} />
            ))}
          </div>
        )}
      </>
    )
  }

  return (
    <div ref={rootRef} className="space-y-1.5">
      {open && (
        <div className="rounded-lg border border-ide-border bg-ide-bg/50 overflow-hidden">
          {panelBody}
        </div>
      )}
      <div className={`flex items-center gap-2 h-7 px-2 rounded-lg border bg-ide-bg/40 transition-colors ${open ? 'border-ide-accent/40' : 'border-ide-border'}`}>
        <Search size={12} className="shrink-0 text-ide-text-muted/70" />
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              setOpen(false)
              e.currentTarget.blur()
              e.stopPropagation()
            }
          }}
          placeholder={t('Search history...')}
          className="flex-1 min-w-0 h-full bg-transparent text-[11px] text-ide-text placeholder:text-ide-text-muted/60 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="shrink-0 w-5 h-5 rounded text-ide-text-muted hover:text-ide-text hover:bg-ide-hover flex items-center justify-center transition-colors"
          >
            <X size={11} />
          </button>
        )}
      </div>
    </div>
  )
}
