import { useEffect, useState, type KeyboardEvent, type RefObject } from 'react'
import { AlertTriangle, Bell, Check, ChevronDown, ChevronUp, Loader2, XCircle } from 'lucide-react'
import type { PetDispatchEntry, PetDispatchState } from '@shared/types'
import { PlainMarkdown } from '../AiTab/markdownShared'
import { PanelDirIcon } from '../../panelIcons'

const FOCUS_KEY = 'vibe-ide-pet-dispatch-focus'

function loadFocus(): string[] {
  try {
    const raw = localStorage.getItem(FOCUS_KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function DispatchHud({ dispatch, align, below, open, draft, onDraftChange, onSend, inputRef, onLayoutChange }: {
  dispatch?: PetDispatchState
  align: 'center' | 'left' | 'right'
  below: boolean
  open: boolean
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  inputRef: RefObject<HTMLTextAreaElement>
  onLayoutChange?: () => void
}) {
  const [focus, setFocus] = useState<string[]>(loadFocus)
  const [focusOpen, setFocusOpen] = useState(false)
  useEffect(() => {
    if (!open) setFocusOpen(false)
  }, [open])
  useEffect(() => {
    const handler = (e: StorageEvent) => {
      if (e.key === FOCUS_KEY) setFocus(loadFocus())
    }
    window.addEventListener('storage', handler)
    return () => window.removeEventListener('storage', handler)
  }, [])
  useEffect(() => { onLayoutChange?.() })

  const saveFocus = (next: string[]) => {
    setFocus(next)
    try {
      if (next.length) localStorage.setItem(FOCUS_KEY, JSON.stringify(next))
      else localStorage.removeItem(FOCUS_KEY)
    } catch {}
  }
  const toggleFocus = (key: string) => saveFocus(focus.includes(key) ? focus.filter(k => k !== key) : [...focus, key])

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    onSend()
  }

  if (!open) return null

  const d = dispatch
  const agentName = d?.agentName || 'Personal Agent'
  const allNeeds = d?.needs || []
  const allRunning = d?.running || []
  const cwds = d?.cwds || []
  const matchFocus = (e: PetDispatchEntry) => focus.length === 0 || !e.cwdKey || focus.includes(e.cwdKey)
  const needs = allNeeds.filter(matchFocus)
  const running = allRunning.filter(matchFocus)
  const countOf = (key: string, list: PetDispatchEntry[]) => list.filter(e => e.cwdKey === key).length
  const selectedNames = cwds.filter(c => focus.includes(c.key)).map(c => c.name)
  const focusLabel = focus.length === 0
    ? '全部项目'
    : selectedNames.length === 1
      ? selectedNames[0]
      : selectedNames.length > 1
        ? `${selectedNames[0]} 等 ${selectedNames.length} 个`
        : `已专注 ${focus.length} 个`
  const hasBody = needs.length > 0 || running.length > 0 || !!d?.lastReply || !!d?.lastInput || !!d?.lastEvent
  const composerTarget = selectedNames.length === 1 ? selectedNames[0] : agentName

  return (
    <div className={`desktop-pet__hud desktop-pet__hud--align-${align}${below ? ' desktop-pet__hud--below' : ''}`}>
      {cwds.length > 0 && (
        <div className="desktop-pet__hud-filter">
          <button
            className="desktop-pet__hud-select"
            onClick={() => setFocusOpen(v => !v)}
          >
            <PanelDirIcon className="desktop-pet__hud-select-ico" />
            <span className="desktop-pet__hud-select-label">{focusLabel}</span>
            <ChevronDown size={14} className={`desktop-pet__hud-select-arrow${focusOpen ? ' desktop-pet__hud-select-arrow--open' : ''}`} />
          </button>
          {focusOpen && (
            <div className="desktop-pet__hud-menu">
              <button className="desktop-pet__hud-option" onClick={() => saveFocus([])}>
                <span className={`desktop-pet__hud-check${focus.length === 0 ? ' desktop-pet__hud-check--on' : ''}`}>
                  {focus.length === 0 && <Check size={11} />}
                </span>
                <span className="desktop-pet__hud-option-name">全部项目</span>
              </button>
              <div className="desktop-pet__hud-menu-sep" />
              {cwds.map((c, idx) => {
                const active = focus.includes(c.key)
                const wait = countOf(c.key, allNeeds)
                const run = countOf(c.key, allRunning)
                const isLast = idx === cwds.length - 1
                return (
                  <div key={c.key} className="desktop-pet__hud-option-row">
                    <button
                      className="desktop-pet__hud-option"
                      title={c.key}
                      onClick={() => toggleFocus(c.key)}
                    >
                      <span className={`desktop-pet__hud-check${active ? ' desktop-pet__hud-check--on' : ''}`}>
                        {active && <Check size={11} />}
                      </span>
                      <span className="desktop-pet__hud-option-name">{c.name}</span>
                      {wait > 0 && <span className="desktop-pet__hud-option-count desktop-pet__hud-option-count--warn">{wait}</span>}
                      {run > 0 && <span className="desktop-pet__hud-option-count">{run}</span>}
                    </button>
                    {isLast && (
                      <button
                        className="desktop-pet__hud-collapse"
                        title="收起"
                        onClick={() => setFocusOpen(false)}
                      >
                        <ChevronUp size={14} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {hasBody && (
      <div className="desktop-pet__hud-body">
        {needs.length > 0 && (
          <div className="desktop-pet__hud-section">
            <div className="desktop-pet__hud-section-title desktop-pet__hud-section-title--warn">
              待你处理 <span>{needs.length}</span>
            </div>
            {needs.map(e => (
              <div key={`${e.kind}:${e.id}`} className="desktop-pet__hud-card">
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
            ))}
          </div>
        )}

        {running.length > 0 && (
          <div className="desktop-pet__hud-section">
            <div className="desktop-pet__hud-section-title">进行中 <span>{running.length}</span></div>
            <div className="desktop-pet__hud-list">
              {running.map(e => (
                <button
                  key={`${e.kind}:${e.id}`}
                  className="desktop-pet__hud-row"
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

        {(d?.lastInput || d?.lastEvent || d?.lastReply) && (
          <div className="desktop-pet__hud-section">
            {d?.lastEvent && (
              <div className="desktop-pet__hud-event" title={d.lastEvent.detail}>
                <Bell size={12} className="desktop-pet__hud-event-ico" />
                <span className="desktop-pet__hud-event-label">{d.lastEvent.label}</span>
                {d.lastEvent.detail && <span className="desktop-pet__hud-event-detail">· {d.lastEvent.detail}</span>}
              </div>
            )}
            {d?.lastInput && <div className="desktop-pet__hud-input-bubble" title={d.lastInput}>{d.lastInput}</div>}
            {d?.lastReply && <div className="desktop-pet__hud-reply"><PlainMarkdown text={d.lastReply} /></div>}
          </div>
        )}
      </div>
      )}

      <div className="desktop-pet__hud-composer">
        <textarea
          ref={inputRef}
          className="desktop-pet__hud-input"
          rows={1}
          value={draft}
          onChange={e => onDraftChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={`吩咐 ${composerTarget}…`}
        />
      </div>
    </div>
  )
}
