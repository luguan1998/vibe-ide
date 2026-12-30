import type { KeyboardEvent, RefObject } from 'react'
import { Edit, MessageSquareQuote, Plug, Send, X } from 'lucide-react'
import type { KeypadItem } from '../keypadItems'
import type { InterjectRecord } from './interjectHistory'

export function QuickPanel({ items, activeKind, records, btwDraft, onBtwDraftChange, onSendBtw, btwInputRef, interjectDraft, onInterjectDraftChange, onSendInterject, interjectInputRef, interjectRefs, onRemoveRef, onKeyItem, onPreviewReply, onRemoveRecord, onOpenConfig, above, align }: {
  items: KeypadItem[]
  activeKind?: string
  records: InterjectRecord[]
  btwDraft: string
  onBtwDraftChange: (value: string) => void
  onSendBtw: () => void
  btwInputRef: RefObject<HTMLTextAreaElement>
  interjectDraft: string
  onInterjectDraftChange: (value: string) => void
  onSendInterject: () => void
  interjectInputRef: RefObject<HTMLTextAreaElement>
  interjectRefs: string[]
  onRemoveRef: (ref: string) => void
  onKeyItem: (item: KeypadItem) => void
  onPreviewReply: (record: InterjectRecord) => void
  onRemoveRecord: (id: string) => void
  onOpenConfig: () => void
  above: boolean
  align: 'default' | 'left' | 'right'
}) {
  const btwItems = items.filter(k => k.mode === 'btw')
  const interjectItems = items.filter(k => k.mode === 'interject')

  const onEnter = (send: () => void) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    send()
  }

  return (
    <div className={`desktop-pet__quick${above ? ' desktop-pet__quick--above' : ' desktop-pet__quick--below'}${align !== 'default' ? ` desktop-pet__quick--align-${align}` : ''}`}>
      <div className="desktop-pet__quick-bar">
        <span className="desktop-pet__quick-title">速发键</span>
        <button className="desktop-pet__quick-gear" onClick={onOpenConfig} title="配置速发键">
          <Edit size={14} />
        </button>
      </div>

      <div className="desktop-pet__quick-row">
        <div className="desktop-pet__quick-label">
          <MessageSquareQuote size={13} />
          <span>旁路</span>
        </div>
        <div className="desktop-pet__quick-mid">
          <div className="desktop-pet__quick-chips">
            {btwItems.map(k => (
              <button key={k.code} className="desktop-pet__quick-chip" title={k.text} onClick={() => onKeyItem(k)}>
                {k.text}
              </button>
            ))}
            {activeKind === 'gui' && (
              <div className="desktop-pet__quick-inputcell">
                <textarea
                  ref={btwInputRef}
                  className="desktop-pet__quick-input"
                  rows={1}
                  value={btwDraft}
                  onChange={e => onBtwDraftChange(e.target.value)}
                  onKeyDown={onEnter(onSendBtw)}
                  placeholder="旁路提问，Enter 发送"
                />
              </div>
            )}
          </div>
          {records.length > 0 && (
            <div className="desktop-pet__quick-extras">
              {records.map(r => (
                <div key={r.id} className="desktop-pet__quick-record">
                  <button
                    className={`desktop-pet__quick-record-text${r.reply ? ' desktop-pet__quick-record-text--reply' : ''}`}
                    title={r.reply ? '点击查看回复' : r.text}
                    disabled={!r.reply}
                    onClick={() => { if (r.reply) onPreviewReply(r) }}
                  >
                    {r.text}
                  </button>
                  <button className="desktop-pet__quick-record-remove" title="删除记录" onClick={() => onRemoveRecord(r.id)}>
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="desktop-pet__quick-row">
        <div className="desktop-pet__quick-label">
          <Send size={13} className="-scale-x-100" />
          <span>插话</span>
        </div>
        <div className="desktop-pet__quick-mid">
          <div className="desktop-pet__quick-chips">
            {interjectItems.map(k => (
              <button key={k.code} className="desktop-pet__quick-chip" title={k.text} onClick={() => onKeyItem(k)}>
                {k.text}
              </button>
            ))}
            <div className="desktop-pet__quick-inputcell">
              <textarea
                ref={interjectInputRef}
                className="desktop-pet__quick-input"
                rows={1}
                value={interjectDraft}
                onChange={e => onInterjectDraftChange(e.target.value)}
                onKeyDown={onEnter(onSendInterject)}
                placeholder="插话，Enter 发送"
              />
            </div>
          </div>
          {interjectRefs.length > 0 && (
            <div className="desktop-pet__quick-refs">
              {interjectRefs.map(ref => (
                <span key={ref} title={ref} className="desktop-pet__quick-ref">
                  <Plug size={11} />
                  <span className="desktop-pet__quick-ref-text">{ref.replace(/^@/, '')}</span>
                  <button onClick={() => onRemoveRef(ref)} title="移除"><X size={10} /></button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
