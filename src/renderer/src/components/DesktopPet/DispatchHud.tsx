import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { AlertTriangle, Bell, Check, Loader2, XCircle } from 'lucide-react'
import type { PetDispatchEntry, PetDispatchState } from '@shared/types'
import { PlainMarkdown } from '../AiTab/markdownShared'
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
  const menuRef = useRef<HTMLDivElement>(null)
  const cwdBtnRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) setFocusOpen(false)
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
  useEffect(() => { onLayoutChange?.() })

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    onSend()
  }

  if (!open) return null

  const d = dispatch
  const agentName = d?.agentName || '宠物'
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
  const hasBody = needs.length > 0 || running.length > 0 || !!d?.lastReply || !!d?.lastInput || !!d?.lastEvent
  const focusCwd = !allEnabled ? enabledCwds[0] ?? null : null
  const saveFocus = (next: string[]) => onFocusChange?.(next)
  const toggleFocus = (key: string) => {
    const next = new Set(disabled)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    if (cwds.length > 0 && cwds.every(c => next.has(c.key))) next.clear()
    saveFocus(Array.from(next))
  }

  return (
    <div className={`desktop-pet__hud desktop-pet__hud--align-${align}${below ? ' desktop-pet__hud--below' : ''}`}>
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

      {cwds.length > 0 && focusOpen && (
        <div ref={menuRef} className="desktop-pet__hud-menu desktop-pet__hud-menu--composer">
          <button className="desktop-pet__hud-option" onClick={() => saveFocus([])}>
            <span className={`desktop-pet__hud-check${allEnabled ? ' desktop-pet__hud-check--on' : ''}`}>
              {allEnabled && <Check size={11} />}
            </span>
            <span className="desktop-pet__hud-option-name">全部项目</span>
          </button>
          <div className="desktop-pet__hud-menu-sep" />
          {cwds.map(c => {
            const active = !disabled.has(c.key)
            const wait = countOf(c.key, allNeeds)
            const run = countOf(c.key, allRunning)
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
              </div>
            )
          })}
        </div>
      )}

      <div className="desktop-pet__hud-composer">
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
          placeholder={`吩咐 ${agentName}…`}
        />
      </div>
    </div>
  )
}
