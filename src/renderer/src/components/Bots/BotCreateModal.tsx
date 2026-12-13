import { useEffect, useState } from 'react'
import { FolderOpen, X } from 'lucide-react'
import type { Bot, BotKind } from '../../bots/types'
import { defaultAvatar, defaultSoul } from '../../bots/defaults'
import { ModalOverlay } from '../ModalOverlay'
import { useI18n } from '../../i18n'

export interface BotDraft {
  name: string
  kind: BotKind
  avatar: string
  soul: string
  cwd: string
}

const KINDS: { value: BotKind; label: string }[] = [
  { value: 'dispatch', label: 'Dispatcher' },
  { value: 'appearance', label: 'Appearance' },
  { value: 'codegraph', label: 'Code Graph' },
  { value: 'browser', label: 'Browser Control' },
  { value: 'custom', label: 'Custom' },
]

export function BotCreateModal({ bot, onClose, onSubmit }: {
  bot?: Bot | null
  onClose: () => void
  onSubmit: (draft: BotDraft) => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState(bot?.name ?? '')
  const [kind, setKind] = useState<BotKind>(bot?.kind ?? 'custom')
  const [avatar, setAvatar] = useState(bot?.avatar || defaultAvatar(bot?.kind ?? 'custom'))
  const [soul, setSoul] = useState(bot?.soul ?? defaultSoul('custom'))
  const [cwd, setCwd] = useState(bot?.cwd ?? '')

  useEffect(() => {
    setName(bot?.name ?? '')
    setKind(bot?.kind ?? 'custom')
    setAvatar(bot?.avatar || defaultAvatar(bot?.kind ?? 'custom'))
    setSoul(bot?.soul ?? defaultSoul('custom'))
    setCwd(bot?.cwd ?? '')
  }, [bot?.id])

  const submit = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    onSubmit({ name: trimmed, kind, avatar: avatar.trim() || defaultAvatar(kind), soul, cwd: cwd.trim() })
  }

  const pickCwd = async () => {
    const result = await window.api.workspace.pickDir()
    if (!result?.canceled && result?.path) setCwd(result.path)
  }

  return (
    <ModalOverlay onClose={onClose}>
      <div
        className="bg-ide-sidebar border border-ide-border rounded-xl w-[520px] max-w-[92vw] max-h-[86vh] flex flex-col shadow-2xl"
        onClick={e => e.stopPropagation()}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); onClose() }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() }
        }}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-ide-border shrink-0">
          <span className="text-sm font-medium text-ide-text">{bot ? t('Edit Bot') : t('New Bot')}</span>
          <div className="flex-1" />
          <button
            onClick={onClose}
            className="w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
          <div className="flex gap-3">
            <label className="w-16 shrink-0 pt-1.5 text-xs text-ide-text-muted">{t('Avatar')}</label>
            <input
              value={avatar}
              onChange={e => setAvatar(e.target.value)}
              maxLength={4}
              className="w-16 h-8 px-2 rounded-md bg-ide-bg border border-ide-border text-center text-base text-ide-text outline-none focus:border-ide-accent"
            />
          </div>
          <div className="flex gap-3">
            <label className="w-16 shrink-0 pt-1.5 text-xs text-ide-text-muted">{t('Name')}</label>
            <input
              autoFocus
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={t('Bot name')}
              className="flex-1 h-8 px-2.5 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
            />
          </div>
          <div className="flex gap-3">
            <label className="w-16 shrink-0 pt-1.5 text-xs text-ide-text-muted">{t('Type')}</label>
            <select
              value={kind}
              onChange={e => {
                const next = e.target.value as BotKind
                setKind(next)
                setSoul(prev => (prev.trim() === defaultSoul(kind).trim() || !prev.trim() ? defaultSoul(next) : prev))
                setAvatar(prev => (prev === defaultAvatar(kind) ? defaultAvatar(next) : prev))
              }}
              className="flex-1 h-8 px-2 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
            >
              {KINDS.map(k => <option key={k.value} value={k.value}>{t(k.label)}</option>)}
            </select>
          </div>
          <div className="flex gap-3">
            <label className="w-16 shrink-0 pt-1.5 text-xs text-ide-text-muted">{t('Working Directory')}</label>
            <div className="flex-1 min-w-0 flex items-center gap-2">
              <input
                value={cwd}
                onChange={e => setCwd(e.target.value)}
                placeholder={t('Defaults to home directory')}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent font-mono"
              />
              <button
                onClick={pickCwd}
                title={t('Open Folder')}
                className="shrink-0 w-8 h-8 rounded-md bg-ide-bg border border-ide-border text-ide-text-muted hover:text-ide-text hover:bg-ide-hover flex items-center justify-center transition-colors"
              >
                <FolderOpen size={14} />
              </button>
            </div>
          </div>
          <div className="flex gap-3">
            <label className="w-16 shrink-0 pt-1.5 text-xs text-ide-text-muted">{t('Soul')}</label>
            <textarea
              value={soul}
              onChange={e => setSoul(e.target.value)}
              rows={11}
              className="flex-1 px-2.5 py-2 rounded-md bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent font-mono leading-relaxed resize-y"
            />
          </div>
          <div className="pl-[76px] text-[11px] text-ide-text-muted/70">
            {t('Soul is appended to the bot system prompt. Changes apply to the next new conversation.')}
          </div>
        </div>

        <div className="flex justify-end gap-2 px-4 py-3 border-t border-ide-border shrink-0">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
          >
            {t('Cancel')}
          </button>
          <button
            onClick={submit}
            disabled={!name.trim()}
            className="px-3 py-1.5 rounded-md text-xs bg-ide-accent text-white hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {bot ? t('Save') : t('Create')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}
