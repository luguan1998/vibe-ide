import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import type { BotHistoryEntry, BotHistoryHit } from '@shared/types'
import { useI18n } from '../../i18n'
import { ModalOverlay } from '../ModalOverlay'

const PRUNE_TIERS = [7, 30, 90]

function pruneCutoff(days: number): string {
  return localDayKey(Date.now() - days * 86400000)
}

function BroomIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M19.5 3.5 11.5 11.5" />
      <path d="M9 10l5 5" />
      <path d="M7.6 11.4l5 5-3.2 4.4a1.5 1.5 0 0 1-2.1.3l-4-3.1a1.5 1.5 0 0 1-.3-2.1z" />
    </svg>
  )
}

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

export function BotHistorySearch({ botId, onOpenHistory }: { botId: string; onOpenHistory?: (day?: string | null) => void }) {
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
  const [daysVersion, setDaysVersion] = useState(0)
  const [pruneDays, setPruneDays] = useState<number | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 300)
    return () => clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (!open || pruneDays != null) return
    const handler = (e: MouseEvent) => {
      const target = e.target as Node
      if (rootRef.current && !rootRef.current.contains(target)) {
        setOpen(false)
        setMenuOpen(false)
      } else if (menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open, pruneDays])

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
  }, [open, botId, daysVersion])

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
  }, [open, debounced, botId, daysVersion])

  const confirmPrune = async () => {
    const days = pruneDays
    if (days == null) return
    setPruneDays(null)
    await window.api.bot.historyPrune(botId, days).catch(() => 0)
    setDaysVersion(v => v + 1)
  }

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
        <div className="max-h-[50vh] overflow-y-auto px-2 py-1.5 space-y-1.5">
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
          <div className="flex items-center gap-1 px-2 py-1.5 border-b border-ide-border/50">
            <div className="flex items-center gap-1 flex-1 min-w-0 overflow-x-auto">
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
            <div ref={menuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMenuOpen(v => !v)}
                title={t('Prune old history')}
                className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${menuOpen ? 'text-ide-text bg-ide-hover' : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'}`}
              >
                <BroomIcon className="w-3.5 h-3.5" />
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-full mt-1 z-30 w-[132px] bg-ide-sidebar border border-ide-border rounded-lg shadow-lg py-1 animate-fade-in">
                  <button
                    type="button"
                    onClick={() => { setMenuOpen(false); onOpenHistory?.(selectedDay) }}
                    className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] text-left text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors"
                  >
                    {t('Open chat history')}
                  </button>
                  <div className="my-1 border-t border-ide-border/60" />
                  {PRUNE_TIERS.map(n => {
                    const cutoff = pruneCutoff(n)
                    const hasOld = days.some(d => d <= cutoff)
                    return (
                      <button
                        key={n}
                        type="button"
                        disabled={!hasOld}
                        onClick={() => { setMenuOpen(false); setPruneDays(n) }}
                        title={t('Delete archived history older than {n} days').replace('{n}', String(n))}
                        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] text-left text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors disabled:opacity-35 disabled:pointer-events-none"
                      >
                        {t('Prune older than {n}d').replace('{n}', String(n))}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}
        {daysLoading || entriesLoading ? loadingRow : days.length === 0 ? (
          <div className="py-4 text-center text-[11px] text-ide-text-muted">{t('No history yet')}</div>
        ) : entries.length === 0 ? (
          <div className="py-4 text-center text-[11px] text-ide-text-muted">{t('No history yet')}</div>
        ) : (
          <div className="max-h-[50vh] overflow-y-auto px-2 py-1.5 space-y-1.5">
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
        <div className="rounded-lg border border-ide-border bg-ide-bg/50 relative">
          {panelBody}
        </div>
      )}
      <div className={`flex items-center gap-2 h-7 px-2 rounded-lg border bg-ide-bg/40 transition-colors ${open ? 'border-ide-accent/40' : 'border-ide-border'}`}>
        <Search size={12} className="shrink-0 text-ide-text-muted/70" />
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          onFocus={() => { setOpen(true); setMenuOpen(false) }}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              setOpen(false)
              setMenuOpen(false)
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
      {pruneDays != null && (
        <ModalOverlay onClose={() => setPruneDays(null)}>
          <div
            className="bg-ide-sidebar border border-ide-border rounded-xl p-4 w-[380px] mx-4 shadow-2xl space-y-3"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-sm text-ide-text font-medium">{t('Prune old history')}</div>
            <div className="text-xs text-ide-text-muted leading-relaxed">
              {t('Delete archived history older than {n} days? MEMORY.md and newer records are kept.').replace('{n}', String(pruneDays))}
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button
                onClick={() => setPruneDays(null)}
                className="px-3 py-1.5 rounded-md text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
              >
                {t('Cancel')}
              </button>
              <button
                onClick={() => { void confirmPrune() }}
                className="px-3 py-1.5 rounded-md text-xs text-ide-danger bg-ide-danger/15 border border-ide-danger/40 hover:bg-ide-danger/25 transition-colors"
              >
                {t('Delete')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  )
}
