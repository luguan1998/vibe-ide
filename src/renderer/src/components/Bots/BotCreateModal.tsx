import { useEffect, useState } from 'react'
import { Check, FolderOpen, X } from 'lucide-react'
import type { Bot, BotKind } from '../../bots/types'
import { defaultAvatar, defaultSoul } from '../../bots/defaults'
import { isImageAvatar, loadBotAvatars, useBotAvatars } from '../../bots/avatarStore'
import { BotAvatar } from '../../bots/BotAvatar'
import { BOT_KIND_ICONS, BOT_KIND_LABELS } from '../../bots/kindMeta'
import { ModalOverlay } from '../ModalOverlay'
import { useI18n } from '../../i18n'

export interface BotDraft {
  name: string
  kind: BotKind
  avatar: string
  soul: string
  cwd: string
}

const KINDS: BotKind[] = ['dispatch', 'appearance', 'codegraph', 'browser', 'custom']

const KIND_HINTS: Record<BotKind, string> = {
  dispatch: 'Coordinates your sessions',
  appearance: 'Tweaks the UI with CSS snippets',
  codegraph: 'Draws call graphs of code',
  browser: 'Drives the built-in browser',
  custom: 'Follows your own soul and rules',
}

export function BotCreateModal({ bot, onClose, onSubmit }: {
  bot?: Bot | null
  onClose: () => void
  onSubmit: (draft: BotDraft) => void
}) {
  const { t } = useI18n()
  const avatarImages = useBotAvatars()
  const initialAvatar = (b: Bot | null | undefined) => {
    const v = b?.avatar
    return v && isImageAvatar(v) ? v : defaultAvatar(b?.kind ?? 'custom')
  }
  const [name, setName] = useState(bot?.name ?? '')
  const [kind, setKind] = useState<BotKind>(bot?.kind ?? 'custom')
  const [avatar, setAvatar] = useState(initialAvatar(bot))
  const [soul, setSoul] = useState(bot?.soul ?? defaultSoul('custom'))
  const [cwd, setCwd] = useState(bot?.cwd ?? '')

  useEffect(() => { loadBotAvatars() }, [])

  useEffect(() => {
    setName(bot?.name ?? '')
    setKind(bot?.kind ?? 'custom')
    setAvatar(initialAvatar(bot))
    setSoul(bot?.soul ?? defaultSoul('custom'))
    setCwd(bot?.cwd ?? '')
  }, [bot?.id])

  const selectKind = (next: BotKind) => {
    setKind(next)
    setSoul(prev => (prev.trim() === defaultSoul(kind).trim() || !prev.trim() ? defaultSoul(next) : prev))
    setAvatar(prev => (prev === defaultAvatar(kind) ? defaultAvatar(next) : prev))
  }

  const submit = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    onSubmit({ name: trimmed, kind, avatar: avatar || defaultAvatar(kind), soul, cwd: cwd.trim() })
  }

  const pickCwd = async () => {
    const result = await window.api.workspace.pickDir()
    if (!result?.canceled && result?.path) setCwd(result.path)
  }

  const KindIcon = BOT_KIND_ICONS[kind]

  return (
    <ModalOverlay onClose={onClose}>
      <div
        className="bg-ide-sidebar border border-ide-border rounded-xl w-[560px] max-w-[92vw] max-h-[86vh] flex flex-col shadow-2xl"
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
            className="w-6 h-6 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3.5">
          <div className="flex items-start gap-4">
            <div className="shrink-0 w-[96px] flex flex-col items-center gap-2">
              <div className="bot-create__preview">
                <BotAvatar avatar={avatar} className="w-full h-full rounded-[14px] object-cover" emojiClassName="text-5xl select-none" />
              </div>
              <div className="w-full text-center text-[11px] text-ide-text truncate">{name.trim() || t('Bot name')}</div>
              <span className="bot-kind-chip">
                <KindIcon size={10} />
                {t(BOT_KIND_LABELS[kind])}
              </span>
            </div>
            <div className="flex-1 min-w-0 space-y-3">
              <div>
                <div className="mb-1 text-[11px] font-medium text-ide-text-muted">{t('Name')}</div>
                <input
                  autoFocus
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder={t('Bot name')}
                  className="w-full h-8 px-2.5 rounded-lg bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
                />
              </div>
              <div>
                <div className="mb-1 text-[11px] font-medium text-ide-text-muted">{t('Type')}</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {KINDS.map(k => {
                    const Icon = BOT_KIND_ICONS[k]
                    const selected = kind === k
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => selectKind(k)}
                        className={`flex items-start gap-2 px-2 py-1.5 rounded-lg border text-left transition-colors ${
                          selected
                            ? 'border-ide-accent/50 bg-ide-accent/10'
                            : 'border-ide-border bg-ide-bg/40 hover:border-ide-accent/30 hover:bg-ide-hover/50'
                        }`}
                      >
                        <span className={`mt-0.5 shrink-0 w-5 h-5 rounded-md flex items-center justify-center ${selected ? 'bg-ide-accent/20 text-ide-accent' : 'bg-ide-hover text-ide-text-muted'}`}>
                          <Icon size={11} />
                        </span>
                        <span className="min-w-0">
                          <span className={`block text-[11px] font-medium truncate ${selected ? 'text-ide-accent' : 'text-ide-text'}`}>
                            {t(BOT_KIND_LABELS[k])}
                          </span>
                          <span className="block text-[10px] text-ide-text-muted truncate">{t(KIND_HINTS[k])}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1 text-[11px] font-medium text-ide-text-muted">{t('Avatar')}</div>
            <div className="flex flex-wrap gap-1.5">
              {avatarImages.map(img => (
                <button
                  key={img.name}
                  type="button"
                  title={img.name}
                  onClick={() => setAvatar(img.name)}
                  className={`relative w-11 h-11 rounded-xl overflow-hidden border transition-all ${
                    avatar === img.name
                      ? 'border-ide-accent ring-1 ring-ide-accent shadow-sm'
                      : 'border-ide-border hover:border-ide-accent/60 hover:-translate-y-0.5'
                  }`}
                >
                  <BotAvatar avatar={img.name} className="w-full h-full object-cover" />
                  {avatar === img.name && (
                    <span className="absolute right-0.5 bottom-0.5 w-4 h-4 rounded-full bg-ide-accent text-white flex items-center justify-center shadow">
                      <Check size={10} strokeWidth={3} />
                    </span>
                  )}
                </button>
              ))}
              {avatarImages.length === 0 && (
                <span className="text-[11px] text-ide-text-muted/70 leading-8">{t('No avatars')}</span>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1 text-[11px] font-medium text-ide-text-muted">{t('Working Directory')}</div>
            <div className="flex items-center gap-2">
              <input
                value={cwd}
                onChange={e => setCwd(e.target.value)}
                placeholder={t('Defaults to home directory')}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent font-mono"
              />
              <button
                onClick={pickCwd}
                title={t('Open Folder')}
                className="shrink-0 w-8 h-8 rounded-lg bg-ide-bg border border-ide-border text-ide-text-muted hover:text-ide-text hover:bg-ide-hover flex items-center justify-center transition-colors"
              >
                <FolderOpen size={14} />
              </button>
            </div>
          </div>

          <div>
            <div className="mb-1 text-[11px] font-medium text-ide-text-muted">{t('Soul')}</div>
            <textarea
              value={soul}
              onChange={e => setSoul(e.target.value)}
              rows={9}
              className="w-full px-2.5 py-2 rounded-lg bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent font-mono leading-relaxed resize-y"
            />
            <div className="mt-1 text-[10px] text-ide-text-muted/70 leading-relaxed">
              {t('Soul is appended to the bot system prompt. Changes apply to the next new conversation.')}
            </div>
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
