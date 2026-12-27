import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, Dot, FlaskConical, RefreshCw, X } from 'lucide-react'
import type { AlchemyLab, AlchemyRound, AlchemySnapshot } from '@shared/types'
import type { Bot } from '../../bots/types'
import { useI18n } from '../../i18n'

function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}

function withUnit(n: number | undefined, unit?: string): string {
  if (n === undefined) return '—'
  return `${fmtNum(n)}${unit || ''}`
}

function fmtDelta(d: number, unit?: string): string {
  if (d === 0) return `0${unit || ''}`
  return `${d > 0 ? '+' : ''}${fmtNum(d)}${unit || ''}`
}

function progressPct(lab: AlchemyLab): number | null {
  if (lab.target === undefined || lab.baseline === undefined || lab.best === undefined) return null
  const total = lab.baseline - lab.target
  if (total === 0) return lab.best === lab.target ? 100 : 0
  return Math.max(0, Math.min(100, Math.round(((lab.baseline - lab.best) / total) * 100)))
}

function inFilter(r: AlchemyRound, filter: 'all' | 'keep' | 'discard'): boolean {
  if (filter === 'all') return true
  if (filter === 'keep') return r.verdict === 'keep'
  return r.verdict === 'discard' || r.verdict === 'error'
}

function SparkChart({ lab, onSelect }: { lab: AlchemyLab; onSelect: (n: number) => void }) {
  const rounds = lab.rounds.filter((r): r is AlchemyRound & { value: number } => typeof r.value === 'number')
  if (!rounds.length) return null
  const W = 320
  const H = 128
  const PT = 10
  const PB = 8
  const PX = 6
  const refs = [lab.baseline, lab.best, lab.target].filter((v): v is number => typeof v === 'number')
  const vals = rounds.map(r => r.value)
  let lo = Math.min(...vals, ...refs)
  let hi = Math.max(...vals, ...refs)
  if (lo === hi) {
    lo -= 1
    hi += 1
  }
  const pad = (hi - lo) * 0.08
  lo -= pad
  hi += pad
  const maxN = Math.max(1, ...rounds.map(r => r.n))
  const x = (n: number) => PX + (n / maxN) * (W - PX * 2)
  const y = (v: number) => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB)
  const keeps: { n: number; value: number }[] = []
  if (lab.baseline !== undefined) keeps.push({ n: 0, value: lab.baseline })
  for (const r of rounds) if (r.verdict === 'keep') keeps.push({ n: r.n, value: r.value })
  let stepPath = ''
  if (keeps.length) {
    stepPath = `M ${x(keeps[0].n)} ${y(keeps[0].value)}`
    for (let i = 1; i < keeps.length; i++) {
      stepPath += ` H ${x(keeps[i].n)} V ${y(keeps[i].value)}`
    }
    stepPath += ` H ${x(maxN)}`
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" role="img">
      {lab.baseline !== undefined && (
        <line
          x1={PX} x2={W - PX} y1={y(lab.baseline)} y2={y(lab.baseline)}
          stroke="currentColor" strokeWidth={1} strokeDasharray="2 3" className="text-ide-text-muted/35"
        />
      )}
      {lab.target !== undefined && (
        <line
          x1={PX} x2={W - PX} y1={y(lab.target)} y2={y(lab.target)}
          stroke="currentColor" strokeWidth={1} strokeDasharray="4 3" className="text-ide-success/60"
        />
      )}
      {stepPath && <path d={stepPath} fill="none" stroke="currentColor" strokeWidth={1.5} className="text-ide-accent/80" />}
      {rounds.map(r => {
        const tone = r.verdict === 'keep' ? 'text-ide-accent' : r.verdict === 'error' ? 'text-ide-warning' : 'text-ide-text-muted/70'
        const delta = r.delta !== undefined ? ` (${fmtDelta(r.delta, lab.metric.unit)})` : ''
        return (
          <g key={r.n} className={`${tone} cursor-pointer`} onClick={() => onSelect(r.n)}>
            <title>{`#${r.n} ${withUnit(r.value, lab.metric.unit)}${delta} · ${r.hypothesis}`}</title>
            <circle cx={x(r.n)} cy={y(r.value)} r={7} fill="transparent" />
            {r.verdict === 'keep'
              ? <circle cx={x(r.n)} cy={y(r.value)} r={3} fill="currentColor" />
              : <circle cx={x(r.n)} cy={y(r.value)} r={2.4} fill="none" stroke="currentColor" strokeWidth={1.3} />}
          </g>
        )
      })}
    </svg>
  )
}

function verdictIcon(verdict: AlchemyRound['verdict']) {
  if (verdict === 'keep') return <Check size={12} className="shrink-0 text-ide-success" />
  if (verdict === 'discard') return <X size={12} className="shrink-0 text-ide-text-muted" />
  if (verdict === 'error') return <AlertTriangle size={12} className="shrink-0 text-ide-warning" />
  return <Dot size={12} className="shrink-0 text-ide-text-muted" />
}

export function AlchemyBotPanel({ bot, agentStatus, onOpenSession, onOpenFile }: {
  bot: Bot
  agentStatus: Record<string, 'running' | 'idle' | 'warn'>
  onOpenSession: (sessionId: string) => void
  onOpenFile?: (fullPath: string, lineNumber?: number, mode?: 'auto' | 'edit' | 'diff' | 'text') => void
}) {
  const { t } = useI18n()
  const [snap, setSnap] = useState<AlchemySnapshot | null>(null)
  const [filter, setFilter] = useState<'all' | 'keep' | 'discard'>('all')
  const [expanded, setExpanded] = useState<number | null>(null)

  const load = useCallback(() => {
    window.api.bot.alchemyState(bot.id).then(setSnap).catch(() => {})
  }, [bot.id])

  useEffect(() => {
    setSnap(null)
    setFilter('all')
    setExpanded(null)
    load()
    const handler = window.api.bot.onAlchemyChanged((botId: string) => { if (botId === bot.id) load() })
    return () => window.api.bot.removeAlchemyChangedListener(handler)
  }, [bot.id, load])

  const lab = snap?.lab ?? null
  const unit = lab?.metric.unit
  const workerBusy = !!(lab?.sessionId && agentStatus[lab.sessionId] === 'running')
  const rounds = useMemo(() => (lab ? [...lab.rounds].reverse() : []), [lab])
  const filtered = useMemo(() => rounds.filter(r => inFilter(r, filter)), [rounds, filter])

  const changeFilter = (next: 'all' | 'keep' | 'discard') => {
    setFilter(next)
    setExpanded(prev => {
      if (prev === null) return prev
      const round = lab?.rounds.find(r => r.n === prev)
      return round && inFilter(round, next) ? prev : null
    })
  }

  const revealRound = (n: number) => {
    setFilter('all')
    setExpanded(n)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document.getElementById(`alchemy-round-${n}`)?.scrollIntoView({ block: 'nearest' })
      })
    })
  }

  const statusText = lab ? (lab.status === 'running' ? t('Running') : lab.status === 'done' ? t('Done') : t('Stopped')) : ''
  const statusCls = lab?.status === 'running'
    ? 'text-ide-accent bg-ide-accent/10'
    : lab?.status === 'done'
      ? 'text-ide-success bg-ide-success/10'
      : 'text-ide-text-muted bg-ide-hover'
  const pct = lab ? progressPct(lab) : null

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="bot-panel-head shrink-0 px-3 py-2 flex items-center gap-2">
        <span className="bot-head-icon">
          <FlaskConical size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-ide-text truncate">{lab ? lab.title : t('Lab')}</div>
          {lab && (
            <div className="text-[11px] text-ide-text-muted/80 truncate tabular-nums">
              {statusText}
              {lab.baseline !== undefined ? ` · ${t('Baseline')} ${withUnit(lab.baseline, unit)}` : ''}
              {lab.best !== undefined ? ` → ${t('Best')} ${withUnit(lab.best, unit)}` : ''}
            </div>
          )}
        </div>
        <button
          onClick={load}
          title={t('Refresh')}
          className="h-6 w-6 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      {!lab ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-5 text-center">
          <div className="w-full max-w-[260px] rounded-2xl border border-dashed border-ide-border/65 bg-ide-bg/20 px-4 py-7 flex flex-col items-center gap-3">
            <span className="bot-panel-empty__emblem">
              <FlaskConical size={20} />
            </span>
            <div className="text-[12px] leading-relaxed text-ide-text-muted/75">
              {t('Ask the bot to set a measurable goal: a metric command, direction and target. The lab ledger will appear here.')}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
          <div className="bot-soul-card px-3 py-2.5 space-y-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] leading-none ${statusCls}`}>{statusText}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-ide-text-muted/80" title={lab.cwd}>{lab.cwd}</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              <div className="rounded-md bg-ide-bg/40 border border-ide-border/40 px-2 py-1 min-w-0">
                <div className="text-[10px] text-ide-text-muted/70">{t('Baseline')}</div>
                <div className="text-[12.5px] font-medium text-ide-text-muted tabular-nums truncate">{withUnit(lab.baseline, unit)}</div>
              </div>
              <div className="rounded-md bg-ide-bg/40 border border-ide-border/40 px-2 py-1 min-w-0">
                <div className="text-[10px] text-ide-text-muted/70">{t('Best')}</div>
                <div className="text-[12.5px] font-medium text-ide-accent tabular-nums truncate">{withUnit(lab.best, unit)}</div>
              </div>
              <div className="rounded-md bg-ide-bg/40 border border-ide-border/40 px-2 py-1 min-w-0">
                <div className="text-[10px] text-ide-text-muted/70">{t('Target')}</div>
                <div className="text-[12.5px] font-medium text-ide-success tabular-nums truncate">{lab.target !== undefined ? withUnit(lab.target, unit) : '—'}</div>
              </div>
            </div>
            {pct !== null && (
              <div className="h-1.5 rounded-full bg-ide-hover overflow-hidden">
                <div className="h-full rounded-full bg-ide-accent transition-all" style={{ width: `${pct}%` }} />
              </div>
            )}
            <div className="flex items-center gap-2 text-[11px] text-ide-text-muted">
              <span className="min-w-0 flex-1 truncate font-mono" title={lab.metric.command}>{lab.metric.command}</span>
              <span className="shrink-0 tabular-nums">{t('Rounds')} {Math.max(0, lab.rounds.length - 1)}/{lab.maxRounds}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {lab.sessionId && (
                <button
                  onClick={() => onOpenSession(lab.sessionId!)}
                  className="h-6 px-2 rounded-md text-[11px] border border-ide-border/60 bg-ide-bg/40 text-ide-text hover:border-ide-accent/50 hover:text-ide-accent transition-colors inline-flex items-center gap-1.5"
                >
                  {workerBusy && <span className="w-1.5 h-1.5 rounded-full bg-ide-accent animate-pulse" />}
                  <span>{t('Open worker')}</span>
                </button>
              )}
              {onOpenFile && snap?.tsvPath && (
                <button
                  onClick={() => onOpenFile(snap.tsvPath)}
                  className="h-6 px-2 rounded-md text-[11px] border border-ide-border/60 bg-ide-bg/40 text-ide-text hover:border-ide-accent/50 hover:text-ide-accent transition-colors"
                >
                  {t('Open results.tsv')}
                </button>
              )}
            </div>
          </div>

          {lab.rounds.some(r => typeof r.value === 'number') && (
            <div className="bot-soul-card px-3 py-2.5 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="bot-section-head__title">{t('Trend')}</span>
              </div>
              <SparkChart lab={lab} onSelect={revealRound} />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-ide-text-muted">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-ide-accent" />{t('Kept')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full border border-ide-text-muted/70" />{t('Discarded')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-3 border-t border-dashed border-ide-text-muted/50" />{t('Baseline')}
                </span>
                {lab.target !== undefined && (
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 border-t border-dashed border-ide-success/70" />{t('Target')}
                  </span>
                )}
              </div>
            </div>
          )}

          <div>
            <div className="bot-section-head">
              <span className="bot-section-head__title">{t('Ledger')}</span>
              <span className="text-[11px] text-ide-text-muted tabular-nums">{lab.rounds.length}</span>
              <div className="flex-1" />
              <div className="flex items-center gap-0.5">
                {(['all', 'keep', 'discard'] as const).map(key => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => changeFilter(key)}
                    className={`h-5 px-1.5 rounded text-[10.5px] transition-colors ${filter === key ? 'bg-ide-accent/15 text-ide-accent' : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'}`}
                  >
                    {key === 'all' ? t('All') : key === 'keep' ? t('Kept') : t('Discarded')}
                  </button>
                ))}
              </div>
            </div>
            {filtered.length === 0 ? (
              <div className="px-1 py-2 text-[11.5px] text-ide-text-muted/60">{t('No rounds yet')}</div>
            ) : (
              <div className="space-y-1.5">
                {filtered.map(r => {
                  const open = expanded === r.n
                  const valueTone = r.verdict === 'keep' ? 'text-ide-success' : r.verdict === 'baseline' ? 'text-ide-text-muted' : 'text-ide-text'
                  return (
                    <div key={r.n} id={`alchemy-round-${r.n}`} className="rounded-lg bg-ide-bg/40 border border-ide-border/50 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setExpanded(prev => (prev === r.n ? null : r.n))}
                        className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-left"
                      >
                        {verdictIcon(r.verdict)}
                        <span className="shrink-0 text-[11px] tabular-nums text-ide-text-muted/70">#{r.n}</span>
                        <span className={`shrink-0 text-[12px] font-medium tabular-nums ${valueTone}`}>{withUnit(r.value, unit)}</span>
                        {r.delta !== undefined && (
                          <span className={`shrink-0 text-[11px] tabular-nums ${r.verdict === 'keep' ? 'text-ide-success' : 'text-ide-text-muted/70'}`}>{fmtDelta(r.delta, unit)}</span>
                        )}
                        <span className="min-w-0 flex-1 truncate text-[11.5px] text-ide-text-muted">{r.hypothesis}</span>
                      </button>
                      {open && (
                        <div className="px-2.5 pb-2.5 pt-2 space-y-1.5 border-t border-ide-border/40">
                          <div className="text-[11.5px] leading-relaxed text-ide-text break-words">{r.hypothesis}</div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ide-text-muted tabular-nums">
                            {r.verifyOk !== undefined && (
                              <span className={r.verifyOk ? 'text-ide-success' : 'text-ide-danger'}>
                                {r.verifyOk ? t('Verify ok') : t('Verify failed')}
                              </span>
                            )}
                            {r.files !== undefined && r.files > 0 && (
                              <span>
                                {r.files} {t('files')}
                                <span className="ml-1 text-ide-success">+{r.additions ?? 0}</span>
                                <span className="ml-1 text-ide-danger">-{r.deletions ?? 0}</span>
                              </span>
                            )}
                            {r.commit && <span className="font-mono">{r.commit}</span>}
                            {r.durationMs !== undefined && <span>{(r.durationMs / 1000).toFixed(1)}s</span>}
                            <span>{new Date(r.ts).toLocaleTimeString()}</span>
                          </div>
                          {r.error && <div className="text-[11px] text-ide-warning break-words">{r.error}</div>}
                          {r.outputTail && (
                            <pre className="max-h-36 overflow-auto rounded-md bg-ide-bg/60 border border-ide-border/40 p-2 text-[10.5px] leading-relaxed text-ide-text-muted whitespace-pre-wrap break-words font-mono">
                              {r.outputTail}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
