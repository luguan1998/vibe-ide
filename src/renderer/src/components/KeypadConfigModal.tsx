import { useEffect, useRef, useState } from 'react'
import { X, Send, MessageSquareQuote, RotateCcw } from 'lucide-react'
import { loadKeypadItems, saveKeypadItems, getDefaultKeypadItems, type KeypadItem } from './keypadItems'
import { ModalOverlay } from './ModalOverlay'

const COLUMNS = [
  { mode: 'btw' as const, label: '旁路', icon: <MessageSquareQuote size={14} />, other: '移到插话', moveIcon: <Send size={14} className="-scale-x-100" /> },
  { mode: 'interject' as const, label: '插话', icon: <Send size={14} className="-scale-x-100" />, other: '移到旁路', moveIcon: <MessageSquareQuote size={14} /> },
]

export function KeypadConfigModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [draft, setDraft] = useState<KeypadItem[]>(() => loadKeypadItems())
  const listRef = useRef<HTMLDivElement>(null)
  const MAX_TEXT_H = 120
  const autoGrow = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto'
    const h = el.scrollHeight
    el.style.height = Math.min(h, MAX_TEXT_H) + 'px'
    el.style.overflowY = h > MAX_TEXT_H ? 'auto' : 'hidden'
  }
  useEffect(() => { if (open) setDraft(loadKeypadItems()) }, [open])
  useEffect(() => {
    if (!open) return
    requestAnimationFrame(() => {
      listRef.current?.querySelectorAll('textarea').forEach(el => autoGrow(el as HTMLTextAreaElement))
    })
  }, [open, draft])
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [open, onClose])
  if (!open) return null
  const change = (code: string, text: string) => setDraft(prev => prev.map(k => k.code === code ? { ...k, text } : k))
  const toggleMode = (code: string) => setDraft(prev => prev.map(k => k.code === code ? { ...k, mode: k.mode === 'btw' ? 'interject' : 'btw' } : k))
  return (
    <ModalOverlay onClose={onClose}>
      <div
        className="bg-ide-sidebar border border-ide-border rounded-xl shadow-2xl w-[min(640px,92vw)] max-h-[82vh] flex flex-col overflow-hidden animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-3.5 border-b border-ide-border/60 shrink-0">
          <span className="text-sm font-semibold text-ide-text">配置速发键</span>
          <div className="flex-1" />
          <button
            onClick={() => setDraft(getDefaultKeypadItems())}
            title="恢复默认提示词"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
          >
            <RotateCcw size={13} />
            <span>恢复默认</span>
          </button>
          <button
            onClick={onClose}
            title="关闭"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5" ref={listRef}>
          <div className="grid grid-cols-2 gap-5">
            {COLUMNS.map(col => {
              const colItems = draft.filter(k => k.mode === col.mode)
              return (
                <div key={col.mode} className="flex flex-col gap-2.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ide-text-muted">
                    {col.icon}
                    <span>{col.label}</span>
                    <span className="ml-0.5 text-[11px] font-normal text-ide-text-muted/60">{colItems.length}</span>
                  </div>
                  {colItems.map(k => (
                    <div key={k.code} className="flex items-start gap-2">
                      <textarea
                        value={k.text}
                        onChange={(e) => { change(k.code, e.target.value); autoGrow(e.currentTarget) }}
                        rows={1}
                        className="flex-1 min-w-0 resize-none bg-ide-bg border border-ide-border rounded-lg px-3 py-2 text-[13px] leading-5 text-ide-text placeholder:text-ide-text-muted/50 focus:outline-none focus:border-ide-accent transition-colors overflow-hidden"
                      />
                      <button
                        onClick={() => toggleMode(k.code)}
                        className="shrink-0 w-8 h-8 mt-0.5 rounded-lg flex items-center justify-center text-ide-text-muted bg-ide-bg border border-ide-border hover:text-ide-accent hover:border-ide-accent/50 hover:bg-ide-accent/10 transition-colors"
                        title={col.other}
                      >
                        {col.moveIcon}
                      </button>
                    </div>
                  ))}
                  {colItems.length === 0 && (
                    <div className="rounded-lg border border-dashed border-ide-border/70 py-6 text-center text-xs text-ide-text-muted/60">
                      暂无速发键
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-ide-border/60 shrink-0">
          <button
            onClick={onClose}
            className="h-8 px-4 rounded-lg text-[13px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
          >
            取消
          </button>
          <button
            onClick={() => { saveKeypadItems(draft); onClose() }}
            className="h-8 px-4 rounded-lg text-[13px] font-medium bg-ide-accent text-white hover:bg-ide-accent-hover transition-colors"
          >
            保存
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}
