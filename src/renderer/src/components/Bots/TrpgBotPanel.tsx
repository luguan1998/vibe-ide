import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Dices, Heart, MapPin, RefreshCw, ScrollText, Swords, Users } from 'lucide-react'
import type { TrpgNpc, TrpgQuest, TrpgSnapshot } from '@shared/types'
import type { Bot } from '../../bots/types'
import { useI18n } from '../../i18n'

const COLLAPSE_KEY = 'vibe-ide-trpg-collapsed'

function loadCollapsed(): Record<string, boolean> {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch {
    return {}
  }
}

function Section({ id, icon, title, extra, children }: {
  id: string
  icon: ReactNode
  title: string
  extra?: ReactNode
  children: ReactNode
}) {
  const [collapsed, setCollapsed] = useState(() => !!loadCollapsed()[id])
  const toggle = () => {
    setCollapsed(prev => {
      const next = !prev
      const map = loadCollapsed()
      if (next) map[id] = true
      else delete map[id]
      try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify(map)) } catch {}
      return next
    })
  }
  return (
    <div className="bot-soul-card">
      <button
        type="button"
        onClick={toggle}
        className="w-full flex items-center gap-1.5 px-3 py-2 border-b border-ide-border/50 text-left"
      >
        {collapsed
          ? <ChevronRight size={11} className="shrink-0 text-ide-text-muted" />
          : <ChevronDown size={11} className="shrink-0 text-ide-text-muted" />}
        <span className="shrink-0 text-ide-accent">{icon}</span>
        <span className="text-[12px] font-medium text-ide-text flex-1 truncate">{title}</span>
        {extra}
      </button>
      {!collapsed && <div className="px-3 py-2.5 space-y-2">{children}</div>}
    </div>
  )
}

function attitudeColor(n: number): string {
  if (n > 0) return 'text-ide-success'
  if (n < 0) return 'text-ide-danger'
  return 'text-ide-text-muted'
}

function NpcCard({ npc }: { npc: TrpgNpc }) {
  const { t } = useI18n()
  const sign = npc.attitude > 0 ? '+' : ''
  return (
    <div className="rounded-lg bg-ide-bg/40 border border-ide-border/50 px-2.5 py-2 space-y-1.5">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="shrink-0 max-w-[60%] text-[12.5px] font-medium text-ide-text truncate">{npc.name}</span>
        {npc.role && <span className="min-w-0 text-[11px] text-ide-text-muted/70 truncate">{npc.role}</span>}
        <div className="flex-1" />
        <span className={`shrink-0 text-[11px] tabular-nums font-medium ${attitudeColor(npc.attitude)}`} title={t('Attitude')}>
          {sign}{npc.attitude}
        </span>
      </div>
      {npc.desc && <div className="text-[11.5px] leading-relaxed text-ide-text-muted/85">{npc.desc}</div>}
      {npc.goals.length > 0 && (
        <div className="space-y-1">
          {npc.goals.map((g, i) => (
            <div key={i} className="flex items-center gap-1.5 text-[11.5px]">
              <span className={`min-w-0 flex-1 truncate ${g.done ? 'text-ide-text-muted/55 line-through' : 'text-ide-text-muted'}`}>{g.text}</span>
              <span className="flex items-center gap-0.5 shrink-0">
                {[0, 1, 2].map(n => (
                  <span
                    key={n}
                    className={`w-1.5 h-1.5 rounded-full ${g.done || n < g.progress ? 'bg-ide-accent' : 'bg-ide-hover'}`}
                  />
                ))}
              </span>
            </div>
          ))}
        </div>
      )}
      {npc.knows.length > 0 && (
        <div className="text-[11px] leading-relaxed text-ide-text-muted/60 break-words">
          {npc.knows.join(' · ')}
        </div>
      )}
    </div>
  )
}

function NpcTabs({ npcs }: { npcs: TrpgNpc[] }) {
  const { t } = useI18n()
  const [activeName, setActiveName] = useState(npcs[0]?.name ?? '')
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  const updateArrows = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    setCanLeft(el.scrollLeft > 0)
    setCanRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 1)
  }, [])

  useEffect(() => {
    if (!npcs.some(n => n.name === activeName)) setActiveName(npcs[0]?.name ?? '')
  }, [npcs, activeName])

  useEffect(() => {
    const id = setTimeout(updateArrows, 0)
    return () => clearTimeout(id)
  }, [npcs, updateArrows])

  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => updateArrows())
    ro.observe(el)
    return () => ro.disconnect()
  }, [updateArrows])

  useEffect(() => {
    const el = scrollRef.current
    const btn = tabRefs.current[activeName]
    if (!el || !btn) return
    const a = btn.getBoundingClientRect()
    const s = el.getBoundingClientRect()
    if (a.left < s.left) el.scrollLeft += a.left - s.left
    else if (a.right > s.right) el.scrollLeft += a.right - s.right
  }, [activeName])

  const activeNpc = npcs.find(n => n.name === activeName) ?? npcs[0]

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 min-w-0">
        {canLeft && (
          <button
            onClick={() => scrollRef.current?.scrollBy({ left: -120, behavior: 'smooth' })}
            className="shrink-0 w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
            title={t('Scroll Left')}
          >
            <ChevronLeft size={13} />
          </button>
        )}
        <div ref={scrollRef} onScroll={updateArrows} className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto aux-tab__scroll border-b border-ide-border/50">
          {npcs.map(npc => {
            const active = npc.name === activeName
            return (
              <button
                key={npc.name}
                ref={el => { tabRefs.current[npc.name] = el }}
                onClick={() => setActiveName(npc.name)}
                className={`shrink-0 flex items-center max-w-[140px] px-2 py-1 -mb-px border-b-2 text-[11.5px] font-medium transition-colors ${
                  active
                    ? 'border-b-ide-accent text-ide-text'
                    : 'border-b-transparent text-ide-text-muted hover:text-ide-text'
                }`}
              >
                <span className="truncate">{npc.name}</span>
              </button>
            )
          })}
        </div>
        {canRight && (
          <button
            onClick={() => scrollRef.current?.scrollBy({ left: 120, behavior: 'smooth' })}
            className="shrink-0 w-5 h-5 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
            title={t('Scroll Right')}
          >
            <ChevronRight size={13} />
          </button>
        )}
      </div>
      {activeNpc && <NpcCard npc={activeNpc} />}
    </div>
  )
}

function questLabel(q: TrpgQuest, t: (k: string) => string): { text: string; cls: string } {
  if (q.status === 'done') return { text: t('Done'), cls: 'text-ide-success bg-ide-success/10' }
  if (q.status === 'failed') return { text: t('Failed'), cls: 'text-ide-danger bg-ide-danger/10' }
  return { text: t('In progress'), cls: 'text-ide-accent bg-ide-accent/10' }
}

export function TrpgBotPanel({ bot }: { bot: Bot }) {
  const { t } = useI18n()
  const [snap, setSnap] = useState<TrpgSnapshot | null>(null)

  const load = useCallback(() => {
    window.api.bot.trpgState(bot.id).then(setSnap).catch(() => {})
  }, [bot.id])

  useEffect(() => {
    load()
    const handler = window.api.bot.onTrpgChanged((botId: string) => { if (botId === bot.id) load() })
    return () => window.api.bot.removeTrpgChangedListener(handler)
  }, [bot.id, load])

  const world = snap?.world ?? null
  const rolls = snap?.rolls ?? []
  const chronicle = snap?.chronicle ?? []

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="bot-panel-head shrink-0 px-3 py-2 flex items-center gap-2">
        <span className="bot-head-icon">
          <Dices size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-ide-text truncate">{world ? world.title : t('Table')}</div>
          {world && (
            <div className="text-[11px] text-ide-text-muted/80 flex items-center gap-1 truncate">
              <span className="tabular-nums shrink-0">{t('Day {n}').replace('{n}', String(world.day))} · {world.time}</span>
              {world.location && (
                <>
                  <MapPin size={10} className="shrink-0" />
                  <span className="truncate">{world.location}</span>
                </>
              )}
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

      {!world ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-5 text-center">
          <div className="w-full max-w-[260px] rounded-2xl border border-dashed border-ide-border/65 bg-ide-bg/20 px-4 py-7 flex flex-col items-center gap-3">
            <span className="bot-panel-empty__emblem">
              <Dices size={20} />
            </span>
            <div className="text-[12px] leading-relaxed text-ide-text-muted/75">
              {t('Ask the bot to start a campaign. The world state will appear here.')}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
          {(world.premise || world.locations.length > 0) && (
            <Section id="world" icon={<ScrollText size={12} />} title={t('World')}>
              {world.premise && <div className="text-[12px] leading-relaxed text-ide-text">{world.premise}</div>}
              {world.locations.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {world.locations.map(loc => (
                    <span key={loc} className={`bot-stat-pill bot-stat-pill--sm ${loc === world.location ? 'text-ide-accent' : ''}`}>
                      {loc}
                    </span>
                  ))}
                </div>
              )}
            </Section>
          )}

          <Section
            id="player"
            icon={<Heart size={12} />}
            title={t('Player')}
            extra={(
              <span className="shrink-0 flex items-center gap-1 text-[11px] tabular-nums text-ide-text-muted">
                <span>{t('HP')}</span>
                <span className={`font-medium ${world.player.hp <= world.player.maxHp * 0.3 ? 'text-ide-danger' : 'text-ide-success'}`}>
                  {world.player.hp}/{world.player.maxHp}
                </span>
              </span>
            )}
          >
            <div className="flex items-baseline gap-1.5 min-w-0">
              <span className="shrink-0 max-w-[55%] text-[13px] font-medium text-ide-text truncate">{world.player.name}</span>
              {world.player.concept && <span className="min-w-0 truncate text-[11px] text-ide-text-muted/70">{world.player.concept}</span>}
            </div>
            <div className="h-1.5 rounded-full bg-ide-hover overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${world.player.hp <= world.player.maxHp * 0.3 ? 'bg-ide-danger' : 'bg-ide-success'}`}
                style={{ width: `${Math.max(0, Math.min(100, (world.player.hp / world.player.maxHp) * 100))}%` }}
              />
            </div>
            {Object.keys(world.player.stats).length > 0 && (
              <div>
                <div className="mb-1 text-[11px] text-ide-text-muted/70">{t('Stats')}</div>
                <div className="grid grid-cols-3 gap-1">
                  {Object.entries(world.player.stats).map(([name, value]) => (
                    <div key={name} className="rounded-md bg-ide-bg/40 border border-ide-border/40 px-2 py-1 flex items-center justify-between gap-1 min-w-0">
                      <span className="text-[11px] text-ide-text-muted truncate">{name}</span>
                      <span className="text-[12px] font-medium text-ide-text tabular-nums">{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {world.player.inventory.length > 0 && (
              <div>
                <div className="mb-1 text-[11px] text-ide-text-muted/70">{t('Inventory')}</div>
                <div className="flex flex-wrap gap-1">
                  {world.player.inventory.map((item, i) => (
                    <span key={`${item}-${i}`} className="bot-stat-pill bot-stat-pill--sm">{item}</span>
                  ))}
                </div>
              </div>
            )}
            {world.player.status.length > 0 && (
              <div>
                <div className="mb-1 text-[11px] text-ide-text-muted/70">{t('Status')}</div>
                <div className="flex flex-wrap gap-1">
                  {world.player.status.map((s, i) => (
                    <span key={`${s}-${i}`} className="bot-stat-pill bot-stat-pill--sm text-ide-warning">{s}</span>
                  ))}
                </div>
              </div>
            )}
            {world.player.notes && (
              <div className="text-[11.5px] leading-relaxed text-ide-text-muted/85">{world.player.notes}</div>
            )}
          </Section>

          {world.npcs.length > 0 && (
            <Section id="npcs" icon={<Users size={12} />} title={t('NPCs')} extra={<span className="text-[11px] text-ide-text-muted tabular-nums">{world.npcs.length}</span>}>
              <NpcTabs npcs={world.npcs} />
            </Section>
          )}

          {world.quests.length > 0 && (
            <Section id="quests" icon={<Swords size={12} />} title={t('Quests')}>
              {world.quests.map((q, i) => {
                const badge = questLabel(q, t)
                return (
                  <div key={`${q.title}-${i}`} className="flex items-start gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] text-ide-text leading-snug">{q.title}</div>
                      {q.desc && <div className="text-[11px] text-ide-text-muted/70 leading-relaxed">{q.desc}</div>}
                    </div>
                    <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] leading-none ${badge.cls}`}>{badge.text}</span>
                  </div>
                )
              })}
            </Section>
          )}

          <Section id="dice" icon={<Dices size={12} />} title={t('Dice')}>
            {rolls.length === 0 ? (
              <div className="text-[11.5px] text-ide-text-muted/60">{t('No rolls yet')}</div>
            ) : (
              <div className="space-y-1">
                {[...rolls].reverse().slice(0, 8).map(r => {
                  const ok = r.success === undefined ? null : r.success
                  return (
                    <div key={r.id} className="flex items-center gap-2 min-w-0 text-[11.5px]">
                      <span className="min-w-0 flex-1 truncate text-ide-text-muted">
                        {r.label || r.expr}
                        {r.label && <span className="ml-1 text-ide-text-muted/50">{r.expr}</span>}
                      </span>
                      <span className="shrink-0 text-ide-text-muted/60 tabular-nums">
                        {r.mode === 'advantage' ? '▲ ' : r.mode === 'disadvantage' ? '▼ ' : ''}
                        [{r.dice.join(',')}]{r.modifier ? `${r.modifier > 0 ? '+' : ''}${r.modifier}` : ''}
                      </span>
                      <span className={`shrink-0 font-medium tabular-nums ${ok === null ? 'text-ide-text' : ok ? 'text-ide-success' : 'text-ide-danger'}`}>
                        {r.total}{r.dc !== undefined ? ` / ${r.dc}` : ''}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </Section>

          {world.rumors.length > 0 && (
            <Section id="rumors" icon={<ScrollText size={12} />} title={t('Rumors')}>
              <div className="space-y-1">
                {[...world.rumors].reverse().slice(0, 6).map((rumor, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-ide-text-muted">
                    <span className="mt-1.5 shrink-0 w-1 h-1 rounded-full bg-ide-accent/70" />
                    <span className="min-w-0 break-words">{rumor}</span>
                  </div>
                ))}
              </div>
            </Section>
          )}

          <Section id="chronicle" icon={<ScrollText size={12} />} title={t('Chronicle')}>
            {chronicle.length === 0 ? (
              <div className="text-[11.5px] text-ide-text-muted/60">{t('No chronicle yet')}</div>
            ) : (
              <div className="space-y-1.5">
                {[...chronicle].reverse().slice(0, 8).map(entry => (
                  <div key={entry.id} className="min-w-0">
                    <div className="text-[10.5px] text-ide-text-muted/55 tabular-nums truncate">
                      {t('Day {n}').replace('{n}', String(entry.day))}{entry.time ? ` · ${entry.time}` : ''}{entry.location ? ` · ${entry.location}` : ''}
                    </div>
                    <div className="text-[11.5px] leading-relaxed text-ide-text-muted break-words">{entry.text}</div>
                  </div>
                ))}
              </div>
            )}
          </Section>
        </div>
      )}
    </div>
  )
}
