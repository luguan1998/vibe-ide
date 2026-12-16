import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown, ChevronRight, Clock3, Loader2, MoreHorizontal,
  Plus, Trash2,
} from 'lucide-react'
import type { AiMessage } from '@shared/types'
import type { Bot } from '../../bots/types'
import { botsStore } from '../../botsStore'
import { useBotWaits } from '../../botAutomation'
import { useAiSession } from '../../aiStore'
import { useI18n } from '../../i18n'
import { ModalOverlay } from '../ModalOverlay'
import { ToolIcon } from '../AiTab/tools'
import { BotAvatar } from '../../bots/BotAvatar'

const COLLAPSE_KEY = 'vibe-ide-bots-collapsed'

function wechatTime(ts: number): string {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  const pad = (n: number) => String(n).padStart(2, '0')
  return sameDay ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`
}

function lastPreview(messages: AiMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if ((m.type === 'user' || m.type === 'assistant') && m.content) {
      const text = m.content.replace(/\s+/g, ' ').trim()
      if (text) return text
    }
  }
  return ''
}

function BotRow({ bot, active, dragging, dropBefore, dragId, onSelect, onNew, onEdit, onDelete, onDragStart, onDragOver, onDragLeave, onDrop, onDragEnd }: {
  bot: Bot
  active: boolean
  dragging: boolean
  dropBefore: boolean | null
  dragId: string | null
  onSelect: () => void
  onNew: () => void
  onEdit: () => void
  onDelete: () => void
  onDragStart: () => void
  onDragOver: (before: boolean) => void
  onDragLeave: () => void
  onDrop: () => void
  onDragEnd: () => void
}) {
  const { t } = useI18n()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuBtnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (menuRef.current?.contains(target) || menuBtnRef.current?.contains(target)) return
      setMenuOpen(false)
    }
    document.addEventListener('click', onDocClick, true)
    return () => document.removeEventListener('click', onDocClick, true)
  }, [menuOpen])

  const state = useAiSession(bot.id)
  const waits = useBotWaits(bot.id)
  const activeTriggers = (bot.triggers || []).filter(x => x.enabled).length + waits.filter(w => w.enabled).length
  const needs = !!state.pendingPermission
  const lastAt = state.messages.length > 0
    ? state.messages[state.messages.length - 1].timestamp || bot.createdAt
    : bot.createdAt
  const preview = lastPreview(state.messages)

  return (
    <div
      draggable
      onClick={onSelect}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', bot.id)
        onDragStart()
      }}
      onDragOver={(e) => {
        if (!dragId || dragId === bot.id) return
        e.preventDefault()
        const rect = e.currentTarget.getBoundingClientRect()
        onDragOver(e.clientY < rect.top + rect.height / 2)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return
        onDragLeave()
      }}
      onDrop={(e) => {
        if (!dragId || dragId === bot.id) return
        e.preventDefault()
        e.stopPropagation()
        onDrop()
      }}
      onDragEnd={onDragEnd}
      className={`group bot-slot flex items-center gap-2.5 px-2 py-2 cursor-grab active:cursor-grabbing select-none${
        active ? ' bot-slot--active' : state.busy ? ' bot-slot--running' : ''
      }${menuOpen ? ' z-50' : ''}${dragging ? ' opacity-40' : ''}${
        dropBefore === null ? '' : dropBefore
          ? ' session-item__drop-marker session-item__drop-marker--before'
          : ' session-item__drop-marker session-item__drop-marker--after'
      }`}
    >
      <span className="relative shrink-0 w-10 h-10">
        <span className={`bot-slot__avatar w-full h-full${state.busy && !active ? ' bot-slot__avatar--running' : ''}`}>
          <BotAvatar avatar={bot.avatar} className="w-full h-full object-cover" emojiClassName="text-2xl" />
        </span>
        {needs && (
          <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-ide-danger ring-2 ring-ide-sidebar" />
        )}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className={`min-w-0 text-sm font-medium truncate ${active ? 'text-ide-accent' : 'text-ide-text'}`}>{bot.name}</span>
          <div className="flex-1" />
          <span className="shrink-0 flex items-center gap-1.5 text-[11px] tabular-nums">
            {state.busy && <Loader2 size={10} className="animate-spin text-ide-accent" />}
            {activeTriggers > 0 && (
              <span className="flex items-center gap-0.5 text-ide-accent/80" title={t('Active automation')}>
                <Clock3 size={9} />
                <span>{activeTriggers}</span>
              </span>
            )}
            <span className={`text-ide-text-muted${menuOpen ? ' hidden' : ' group-hover:hidden'}`}>{wechatTime(lastAt)}</span>
          </span>
          <button
            ref={menuBtnRef}
            onClick={(e) => { e.stopPropagation(); setMenuOpen(v => !v) }}
            className={`shrink-0 w-5 h-5 rounded-md items-center justify-center text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors ${menuOpen ? 'flex' : 'hidden group-hover:flex'}`}
          >
            <MoreHorizontal size={13} />
          </button>
        </div>
        <div className="mt-0.5 text-[11px] text-ide-text-muted/80 truncate">
          {preview || t('No messages yet')}
        </div>
      </div>

      {menuOpen && (
        <div
          ref={menuRef}
          className="absolute right-2 top-full z-50 min-w-[130px] bg-ide-bg border border-ide-border rounded-lg shadow-lg py-1 animate-fade-in"
          onClick={e => e.stopPropagation()}
        >
            <button
              onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onNew() }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-[11px] text-ide-text hover:bg-ide-hover transition-colors"
            >
              <Plus size={12} /> {t('New Bot')}
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onEdit() }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-[11px] text-ide-text hover:bg-ide-hover transition-colors"
            >
              <ToolIcon category="file" className="!w-3 !h-3" /> {t('Edit Bot')}
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onDelete() }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-[11px] text-ide-danger hover:bg-ide-danger/10 transition-colors"
            >
              <Trash2 size={12} /> {t('Delete Bot')}
            </button>
        </div>
      )}
    </div>
  )
}

export function BotsSection({ bots, activeBotId, onSelectBot, onRequestNew, onRequestEdit, onDelete }: {
  bots: Bot[]
  activeBotId: string | null
  onSelectBot: (id: string) => void
  onRequestNew: () => void
  onRequestEdit: (bot: Bot) => void
  onDelete: (bot: Bot) => void
}) {
  const { t } = useI18n()
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1' } catch { return false }
  })
  const [deleteTarget, setDeleteTarget] = useState<Bot | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropId, setDropId] = useState<string | null>(null)
  const [dropBefore, setDropBefore] = useState(false)
  const clearDrag = () => { setDragId(null); setDropId(null); setDropBefore(false) }

  const toggleCollapsed = () => {
    setCollapsed(v => {
      const next = !v
      try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0') } catch {}
      return next
    })
  }

  return (
    <div className="mx-2 mt-1 mb-1">
      <div className="group flex items-center h-7 pl-2 pr-1.5 text-sm font-medium text-ide-text-muted select-none">
        <button onClick={toggleCollapsed} className="flex items-center gap-1.5 hover:text-ide-text transition-colors">
          <span className="shrink-0 w-4 h-4 flex items-center justify-center">
            {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          </span>
          <span>{t('Bots')}</span>
        </button>
        {collapsed && bots.length > 0 && (
          <span className="section-head__count ml-1.5">
            {bots.length}
          </span>
        )}
        <div className="flex-1" />
        <button
          onClick={onRequestNew}
          title={t('New Bot')}
          className="hidden group-hover:flex w-5 h-5 rounded-md items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <Plus size={13} />
        </button>
      </div>

      {!collapsed && (
        bots.length === 0 ? (
          <button
            onClick={onRequestNew}
            className="mt-1 w-full h-9 flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-ide-border text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover hover:border-ide-accent transition-colors"
          >
            <Plus size={13} /> {t('New Bot')}
          </button>
        ) : (
          <div className="mt-1 flex flex-col gap-1">
            {bots.map(bot => (
              <BotRow
                key={bot.id}
                bot={bot}
                active={activeBotId === bot.id}
                dragging={dragId === bot.id}
                dropBefore={dropId === bot.id ? dropBefore : null}
                dragId={dragId}
                onSelect={() => onSelectBot(bot.id)}
                onNew={onRequestNew}
                onEdit={() => onRequestEdit(bot)}
                onDelete={() => setDeleteTarget(bot)}
                onDragStart={() => { setDragId(bot.id); setDropId(null) }}
                onDragOver={(before) => { setDropId(bot.id); setDropBefore(before) }}
                onDragLeave={() => setDropId(prev => (prev === bot.id ? null : prev))}
                onDrop={() => {
                  if (dragId && dragId !== bot.id) botsStore.reorder(dragId, bot.id, dropBefore)
                  clearDrag()
                }}
                onDragEnd={clearDrag}
              />
            ))}
          </div>
        )
      )}

      {deleteTarget && (
        <ModalOverlay onClose={() => setDeleteTarget(null)}>
          <div
            className="bg-ide-sidebar border border-ide-border rounded-xl p-4 w-[380px] mx-4 shadow-2xl space-y-3"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-sm text-ide-text font-medium">{t('Delete Bot')} · {deleteTarget.name}</div>
            <div className="text-xs text-ide-text-muted leading-relaxed">
              {t('The bot conversation is removed from the list. Sessions it created stay open.')}
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 rounded-md text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
              >
                {t('Cancel')}
              </button>
              <button
                onClick={() => { onDelete(deleteTarget); setDeleteTarget(null) }}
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
