import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react'
import { AlertTriangle, Bell, Check, Loader2, XCircle } from 'lucide-react'
import type { PetDispatchEntry, PetDispatchState } from '@shared/types'
import { PlainMarkdown } from '../AiTab/markdownShared'
import { AiAskQuestionCard } from '../AiTab/askQuestionCard'
import { PanelDirIcon } from '../../panelIcons'
import { PixelMascot } from '../PixelMascot'

export function DispatchHud({ dispatch, align, below, open, draft, onDraftChange, onSend, inputRef, onLayoutChange, onFocusChange }: {
  dispatch?: PetDispatchState
  align: 'center' | 'left' | 'right'
  below: boolean
  open: boolean
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  inputRef: RefObject<HTMLTextAreaElement>
  onLayoutChange?: () => void
  onFocusChange?: (disabledCwds: string[]) => void
}) {
  const [focusOpen, setFocusOpen] = useState(false)
  const [optimistic, setOptimistic] = useState<string[]>([])
  const menuRef = useRef<HTMLDivElement>(null)
  const cwdBtnRef = useRef<HTMLButtonElement>(null)
  const chatRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  useEffect(() => {
    if (!open) {
      setFocusOpen(false)
      setOptimistic([])
      stickRef.current = true
    }
  }, [open])
  useEffect(() => {
    if (!focusOpen) return
    const handler = (e: MouseEvent) => {
      const target = e.target as Node
      if (menuRef.current?.contains(target) || cwdBtnRef.current?.contains(target)) return
      setFocusOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [focusOpen])
  useEffect(() => { setOptimistic([]) }, [dispatch?.rounds])
  useEffect(() => {
    const el = chatRef.current
    if (el && stickRef.current) el.scrollTop = el.scrollHeight
  }, [dispatch?.rounds, optimistic.length, dispatch?.agentBusy, open])
  useEffect(() => { onLayoutChange?.() })

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    const text = draft.trim()
    if (text) setOptimistic(prev => [...prev, text])
    onSend()
  }

  if (!open) return null

  const d = dispatch
  const rounds = d?.rounds || []
  const lastRound = rounds[rounds.length - 1]
  const thinking = !!d?.agentBusy && !d.agentPending && !lastRound?.reply
  const hasBody = (d?.needs || []).length > 0 || (d?.running || []).length > 0
  const agentName = d?.agentName || '协调者'
  const allNeeds = d?.needs || []
  const allRunning = d?.running || []
  const cwds = d?.cwds || []
  const disabled = new Set(d?.disabledCwds || [])
  const matchFocus = (e: PetDispatchEntry) => !e.cwdKey || !disabled.has(e.cwdKey)
  const needs = allNeeds.filter(matchFocus)
  const running = allRunning.filter(matchFocus)
  const countOf = (key: string, list: PetDispatchEntry[]) => list.filter(e => e.cwdKey === key).length
  const enabledCwds = cwds.filter(c => !disabled.has(c.key))
  const allEnabled = cwds.every(c => !disabled.has(c.key))
  const focusLabel = allEnabled
    ? '全部项目'
    : enabledCwds.length === 1
      ? enabledCwds[0].name
      : enabledCwds.length > 1
        ? `${enabledCwds[0].name} 等 ${enabledCwds.length} 个`
        : '未选择项目'
  const focusCwd = !allEnabled ? enabledCwds[0] ?? null : null
  const saveFocus = (next: string[]) => onFocusChange?.(next)
  const selectFocus = (key: string) => {
    if (!disabled.has(key) && enabledCwds.length === 1) return
    saveFocus(cwds.filter(c => c.key !== key).map(c => c.key))
  }

  return (
    <div className={`desktop-pet__hud desktop-pet__hud--align-${align}${below ? ' desktop-pet__hud--below' : ''}`}>
      {hasBody && !focusOpen && (
      <div className="desktop-pet__hud-body">
        {needs.length > 0 && (
          <div className="desktop-pet__hud-section">
            {needs.map(e => {
              if (e.status === 'waiting' && e.tool === 'AskUserQuestion' && e.requestId && e.toolInput) {
                return (
                  <div key={`${e.kind}:${e.id}`} className="desktop-pet__hud-ask desktop-pet__hud-surface">
                    <AiAskQuestionCard
                      bare
                      perm={{ sessionId: e.id, requestId: e.requestId, tool: e.tool, description: e.detail || '', toolInput: e.toolInput }}
                      sessionId={e.id}
                      onRespond={(sid, rid, approved, tool, toolInput) =>
                        window.api.petWin.sendIntent({ id: Date.now(), type: 'dispatchRespond', sessionId: sid, requestId: rid, approved, tool, toolInput })}
                    />
                  </div>
                )
              }
              return (
              <div key={`${e.kind}:${e.id}`} className="desktop-pet__hud-card desktop-pet__hud-surface">
                <div className="desktop-pet__hud-card-head">
                  <AlertTriangle size={13} className="desktop-pet__hud-card-ico" />
                  <div className="desktop-pet__hud-card-main">
                    <div className="desktop-pet__hud-card-name">
                      <span className="desktop-pet__hud-ellipsis">{e.name}</span>
                      {e.cwd && <span className="desktop-pet__hud-cwd">{e.cwd}</span>}
                      {e.tool && <span className="desktop-pet__hud-tool">{e.tool}</span>}
                    </div>
                    {e.detail && <div className="desktop-pet__hud-card-detail">{e.detail}</div>}
                  </div>
                </div>
                <div className="desktop-pet__hud-actions">
                  {e.status === 'waiting' && e.requestId && e.canRespond && (
                    <>
                      <button
                        className="desktop-pet__hud-btn desktop-pet__hud-btn--primary"
                        onClick={() => window.api.petWin.sendIntent({ id: Date.now(), type: 'dispatchRespond', sessionId: e.id, requestId: e.requestId!, approved: true })}
                      >
                        <Check size={12} />允许
                      </button>
                      <button
                        className="desktop-pet__hud-btn desktop-pet__hud-btn--danger"
                        onClick={() => window.api.petWin.sendIntent({ id: Date.now(), type: 'dispatchRespond', sessionId: e.id, requestId: e.requestId!, approved: false })}
                      >
                        <XCircle size={12} />拒绝
                      </button>
                    </>
                  )}
                  <button
                    className="desktop-pet__hud-btn"
                    onClick={() => window.api.petWin.sendIntent({ id: Date.now(), type: 'dispatchOpen', sessionId: e.id })}
                  >
                    查看
                  </button>
                </div>
              </div>
              )
            })}
          </div>
        )}

        {running.length > 0 && (
          <div className="desktop-pet__hud-section">
            <div className="desktop-pet__hud-list">
              {running.map(e => (
                <button
                  key={`${e.kind}:${e.id}`}
                  className="desktop-pet__hud-row desktop-pet__hud-surface"
                  onClick={() => window.api.petWin.sendIntent({ id: Date.now(), type: 'dispatchOpen', sessionId: e.id })}
                >
                  <Loader2 size={12} className="desktop-pet__hud-spin" />
                  <span className="desktop-pet__hud-row-name">{e.name}</span>
                  <span className="desktop-pet__hud-row-meta">{e.tool || e.cwd || ''}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      )}

      {!hasBody && !focusOpen && (rounds.length > 0 || optimistic.length > 0) && (
        <div
          ref={chatRef}
          className="desktop-pet__hud-chat"
          onScroll={e => {
            const el = e.currentTarget
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
          }}
        >
          {rounds.map((r, i) => (
            <div key={i} className="desktop-pet__hud-turn">
              {r.event && (
                <div className="desktop-pet__hud-event desktop-pet__hud-surface" title={r.event.detail}>
                  <Bell size={12} className="desktop-pet__hud-event-ico" />
                  <span className="desktop-pet__hud-event-label">{r.event.label}</span>
                  {r.event.detail && <span className="desktop-pet__hud-event-detail">· {r.event.detail}</span>}
                </div>
              )}
              {r.input && (
                <div
                  className={`desktop-pet__hud-input-bubble desktop-pet__hud-surface${thinking && i === rounds.length - 1 ? ' desktop-pet__hud-input-bubble--pending' : ''}`}
                  title={r.input}
                >
                  {r.input}
                </div>
              )}
              {r.reply && <div className="desktop-pet__hud-reply desktop-pet__hud-surface"><PlainMarkdown text={r.reply} /></div>}
            </div>
          ))}
          {optimistic.map((t, i) => (
            <div key={`opt-${i}`} className="desktop-pet__hud-turn">
              <div
                className={`desktop-pet__hud-input-bubble desktop-pet__hud-surface${thinking && i === optimistic.length - 1 ? ' desktop-pet__hud-input-bubble--pending' : ''}`}
                title={t}
              >
                {t}
              </div>
            </div>
          ))}
        </div>
      )}

      {cwds.length > 0 && focusOpen && (
        <div ref={menuRef} className="desktop-pet__hud-menu desktop-pet__hud-menu--composer">
          {cwds.map(c => {
            const active = !disabled.has(c.key)
            const wait = countOf(c.key, allNeeds)
            const run = countOf(c.key, allRunning)
            return (
              <button
                key={c.key}
                className={`desktop-pet__hud-nav desktop-pet__hud-surface${active ? ' desktop-pet__hud-nav--on' : ''}`}
                style={active && c.color ? ({ '--nav-ring': c.color } as CSSProperties) : undefined}
                title={c.key}
                onClick={() => {
                  selectFocus(c.key)
                  setFocusOpen(false)
                  inputRef.current?.focus({ preventScroll: true })
                }}
              >
                <span className="desktop-pet__hud-nav-avatar">
                  <PixelMascot seed={c.key} name={c.mascot} color={c.color} className="desktop-pet__hud-nav-ico" />
                  {wait > 0 && <span className="desktop-pet__hud-nav-badge desktop-pet__hud-nav-badge--warn">{wait}</span>}
                  {run > 0 && <span className="desktop-pet__hud-nav-badge desktop-pet__hud-nav-badge--run">{run}</span>}
                </span>
                <span className="desktop-pet__hud-nav-name">{c.name}</span>
              </button>
            )
          })}
        </div>
      )}

      {hasBody && !focusOpen && (() => {
        const echo = optimistic[optimistic.length - 1] ?? lastRound?.input
        return echo ? <div className="desktop-pet__hud-echo desktop-pet__hud-surface" title={echo}>› {echo}</div> : null
      })()}

      <div className="desktop-pet__hud-composer desktop-pet__hud-surface">
        {cwds.length > 0 && (
          <button
            ref={cwdBtnRef}
            className={`desktop-pet__hud-cwd-btn${focusOpen ? ' desktop-pet__hud-cwd-btn--open' : ''}${allEnabled ? '' : ' desktop-pet__hud-cwd-btn--active'}`}
            title={focusLabel}
            onClick={() => setFocusOpen(v => !v)}
          >
            {focusCwd ? (
              <PixelMascot seed={focusCwd.key} name={focusCwd.mascot} color={focusCwd.color} className="desktop-pet__hud-cwd-btn-ico" />
            ) : (
              <PanelDirIcon className="desktop-pet__hud-cwd-btn-ico" />
            )}
          </button>
        )}
        <textarea
          ref={inputRef}
          className="desktop-pet__hud-input"
          rows={1}
          value={draft}
          onChange={e => onDraftChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={`吩咐 ${enabledCwds.length === 1 ? enabledCwds[0].name : agentName}…`}
        />
      </div>
    </div>
  )
}
