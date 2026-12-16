import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, MoreHorizontal, Play, Plus, RefreshCw, Search, Sparkles, Trash2, X } from 'lucide-react'
import type { BrowserPlaybook, BrowserPlaybookInput } from '@shared/types'
import type { Bot } from '../../bots/types'
import { BotAvatar } from '../../bots/BotAvatar'
import { BOT_KIND_ICONS, BOT_KIND_LABELS } from '../../bots/kindMeta'
import { sendBotPlaybookPrompt } from '../../botAutomation'
import { requestBrowserPlaybookSummary } from '../../bots/playbookPrompt'
import { useI18n } from '../../i18n'
import { ModalOverlay } from '../ModalOverlay'
import { ToolIcon } from '../AiTab/tools'

const BROWSER_TOOL_HINTS = [
  'browser_navigate', 'browser_snapshot', 'browser_find', 'browser_click', 'browser_fill',
  'browser_fill_form', 'browser_press', 'browser_wait_for', 'browser_extract', 'browser_scroll',
  'browser_screenshot', 'browser_click_xy', 'browser_type', 'browser_dialog', 'browser_eval',
]

function buildRunPrompt(pb: BrowserPlaybook, values: Record<string, string>): string {
  const lines = [
    `请按自动化记忆执行任务「${pb.name}」（playbook id: ${pb.id}）。`,
    '先用 browser_playbook_get 读取这条记忆的完整步骤，再按步骤操作。',
  ]
  if (pb.params.length) {
    lines.push('参数：')
    for (const p of pb.params) {
      const v = (values[p.name] || '').trim()
      lines.push(`- ${p.name}${v ? `: ${v}` : `（未填写${p.example ? `，示例: ${p.example}` : ''}）`}`)
    }
  }
  lines.push('完成后汇报结果。')
  return lines.join('\n')
}

function PlaybookCard({ pb, executing, values, onChangeValue, onStartExecute, onCancelExecute, onSendExecute, onEdit, onDelete }: {
  pb: BrowserPlaybook
  executing: boolean
  values: Record<string, string>
  onChangeValue: (name: string, value: string) => void
  onStartExecute: () => void
  onCancelExecute: () => void
  onSendExecute: (values: Record<string, string>) => void
  onEdit: () => void
  onDelete: () => void
}) {
  const { t } = useI18n()
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null)
  const menuBtnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (menuRef.current?.contains(target) || menuBtnRef.current?.contains(target)) return
      setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    const close = () => setMenuOpen(false)
    document.addEventListener('click', onDocClick, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('click', onDocClick, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [menuOpen])

  const toggleMenu = () => {
    if (!menuOpen && menuBtnRef.current) {
      const rect = menuBtnRef.current.getBoundingClientRect()
      setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right })
    }
    setMenuOpen(v => !v)
  }

  const run = () => {
    if (pb.params.length) onStartExecute()
    else onSendExecute({})
  }

  return (
    <div className="bot-quest-card group px-2.5 py-2 cursor-pointer" onClick={onEdit}>
      <span className="bot-quest-card__bar" style={{ background: 'rgb(var(--ide-accent) / 0.85)' }} />
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 w-6 h-6 bot-quest-card__icon bot-quest-card__icon--accent">
          <BookOpen size={12} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs font-medium text-ide-text truncate">{pb.name}</span>
          </div>
          {(pb.summary || pb.steps[0]?.action) && (
            <div className="mt-0.5 text-[11px] text-ide-text-muted line-clamp-2">{pb.summary || pb.steps[0]?.action}</div>
          )}
          <div className="mt-1 flex items-center gap-1.5 min-w-0 text-[10px] text-ide-text-muted/70">
            <span className="shrink-0 whitespace-nowrap">{t('{n} steps').replace('{n}', String(pb.steps.length))}</span>
            {pb.params.length > 0 && (
              <span className="truncate">· {t('{n} params').replace('{n}', String(pb.params.length))}</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={e => {
              e.stopPropagation()
              run()
            }}
            title={t('Execute')}
            className="w-5 h-5 rounded hidden group-hover:flex items-center justify-center text-ide-text-muted hover:text-ide-accent hover:bg-ide-accent/10 transition-colors"
          >
            <Play size={12} />
          </button>
          <button
            ref={menuBtnRef}
            onClick={e => { e.stopPropagation(); toggleMenu() }}
            title={t('More')}
            className={`w-5 h-5 rounded items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors ${menuOpen ? 'flex' : 'hidden group-hover:flex'}`}
          >
            <MoreHorizontal size={14} />
          </button>
        </div>
      </div>

      {executing && (
        <div className="mt-2 pl-8 space-y-1.5" onClick={e => e.stopPropagation()}>
          {pb.params.map((p, i) => (
            <div key={`${p.name}-${i}`} className="flex items-center gap-1.5">
              <span className="w-16 shrink-0 truncate text-[11px] text-ide-text-muted" title={[p.name, p.description].filter(Boolean).join(' · ')}>
                {p.name}
              </span>
              <input
                autoFocus={i === 0}
                value={values[p.name] ?? ''}
                onChange={e => onChangeValue(p.name, e.target.value)}
                placeholder={p.example || p.description || ''}
                title={p.description || undefined}
                className="flex-1 min-w-0 h-7 px-2 rounded-md bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent placeholder:text-ide-text-muted/50"
              />
            </div>
          ))}
          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            <button
              onClick={onCancelExecute}
              className="h-7 px-2 rounded-md text-[11px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
            >
              {t('Cancel')}
            </button>
            <button
              onClick={() => onSendExecute(values)}
              className="bot-btn-accent h-7 px-2.5 rounded-lg text-[11px] font-medium flex items-center gap-1"
            >
              <Play size={11} />{t('Execute')}
            </button>
          </div>
        </div>
      )}

      {menuOpen && menuPos && createPortal(
        <div
          ref={menuRef}
          style={{ position: 'fixed', top: menuPos.top, right: menuPos.right }}
          className="z-[1000] min-w-[140px] bg-ide-bg border border-ide-border rounded-lg shadow-lg py-1 animate-fade-in"
          onClick={e => e.stopPropagation()}
        >
          <button
            onClick={() => {
              setMenuOpen(false)
              run()
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-ide-text hover:bg-ide-hover transition-colors"
          >
            <Play size={13} /> {t('Execute')}
          </button>
          <button
            onClick={() => { setMenuOpen(false); onEdit() }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-ide-text hover:bg-ide-hover transition-colors"
          >
            <ToolIcon category="file" /> {t('Edit')}
          </button>
          <button
            onClick={() => { setMenuOpen(false); onDelete() }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-ide-danger hover:bg-ide-danger/10 transition-colors"
          >
            <Trash2 size={13} /> {t('Delete')}
          </button>
        </div>,
        document.body,
      )}
    </div>
  )
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <div className="mb-1 text-xs font-medium text-ide-text-muted">{children}</div>
}

interface ParamDraft {
  name: string
  description: string
  example: string
}

interface StepDraft {
  tool: string
  action: string
}

function initialParams(pb?: BrowserPlaybook): ParamDraft[] {
  return (pb?.params || []).map(p => ({ name: p.name, description: p.description || '', example: p.example || '' }))
}

function initialSteps(pb?: BrowserPlaybook): StepDraft[] {
  if (pb?.steps?.length) return pb.steps.map(s => ({ tool: s.tool || '', action: s.action }))
  return [{ tool: '', action: '' }]
}

function PlaybookEditor({ botId, playbook, onSaved, onClose, onExecute }: {
  botId: string
  playbook?: BrowserPlaybook
  onSaved: (list: BrowserPlaybook[]) => void
  onClose: () => void
  onExecute: (pb: BrowserPlaybook) => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState(playbook?.name || '')
  const [site, setSite] = useState(playbook?.site || '')
  const [summary, setSummary] = useState(playbook?.summary || '')
  const [params, setParams] = useState<ParamDraft[]>(() => initialParams(playbook))
  const [steps, setSteps] = useState<StepDraft[]>(() => initialSteps(playbook))
  const [notes, setNotes] = useState(playbook?.notes || '')
  const [saving, setSaving] = useState(false)

  const updateParam = (i: number, patch: Partial<ParamDraft>) => {
    setParams(prev => prev.map((p, idx) => idx === i ? { ...p, ...patch } : p))
  }
  const removeParam = (i: number) => setParams(prev => prev.filter((_, idx) => idx !== i))
  const addParam = () => setParams(prev => [...prev, { name: '', description: '', example: '' }])

  const updateStep = (i: number, patch: Partial<StepDraft>) => {
    setSteps(prev => prev.map((s, idx) => idx === i ? { ...s, ...patch } : s))
  }
  const removeStep = (i: number) => setSteps(prev => prev.filter((_, idx) => idx !== i))
  const addStep = () => setSteps(prev => [...prev, { tool: '', action: '' }])

  const saveDisabled = !name.trim() || !site.trim() || !steps.some(s => s.action.trim()) || saving

  const save = async () => {
    if (saveDisabled) return
    const input: BrowserPlaybookInput = {
      ...(playbook ? { id: playbook.id } : {}),
      name: name.trim(),
      site: site.trim(),
      summary: summary.trim(),
      params: params.filter(p => p.name.trim()).map(p => ({
        name: p.name.trim(),
        ...(p.description.trim() ? { description: p.description.trim() } : {}),
        ...(p.example.trim() ? { example: p.example.trim() } : {}),
      })),
      steps: steps.filter(s => s.action.trim()).map(s => ({
        ...(s.tool.trim() ? { tool: s.tool.trim() } : {}),
        action: s.action.trim(),
      })),
      notes: notes.trim(),
    }
    setSaving(true)
    try {
      const list = await window.api.bot.savePlaybook(botId, input)
      onSaved(list)
      onClose()
    } catch {
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!playbook) return
    try {
      const list = await window.api.bot.deletePlaybook(botId, playbook.id)
      onSaved(list)
      onClose()
    } catch {}
  }

  return (
    <ModalOverlay onClose={onClose}>
      <div
        className="bg-ide-sidebar border border-ide-border rounded-xl w-[560px] max-w-[94vw] max-h-[88vh] flex flex-col shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-ide-border shrink-0">
          <span className="w-7 h-7 rounded-lg bg-ide-accent/10 text-ide-accent flex items-center justify-center">
            <BookOpen size={14} />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-medium text-ide-text">
              {playbook ? t('Edit playbook') : t('New playbook')}
            </div>
            <div className="text-xs text-ide-text-muted truncate">
              {playbook ? playbook.site : t('Reusable browser automation memory')}
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4">
          <div>
            <FieldLabel>{t('Task name')}</FieldLabel>
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={t('e.g. Submit an expense report')}
              className="w-full h-9 px-2.5 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent"
            />
          </div>

          <div>
            <FieldLabel>{t('Site or URL pattern')}</FieldLabel>
            <input
              value={site}
              onChange={e => setSite(e.target.value)}
              placeholder="example.com"
              className="w-full h-9 px-2.5 rounded-md bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent font-mono"
            />
            <div className="mt-1 text-[11px] leading-relaxed text-ide-text-muted/70">
              {t('Domain (example.com), subdomain wildcard (*.example.com), URL prefix/glob (https://example.com/orders/*) or local path fragment')}
            </div>
          </div>

          <div>
            <FieldLabel>{t('When to use')}</FieldLabel>
            <textarea
              value={summary}
              onChange={e => setSummary(e.target.value)}
              rows={2}
              placeholder={t('What task this playbook covers')}
              className="w-full px-2.5 py-2 rounded-lg bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent leading-relaxed resize-y"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <FieldLabel>{t('Parameters')}</FieldLabel>
              <button
                type="button"
                onClick={addParam}
                className="flex items-center gap-1 h-6 px-2 rounded-md text-[11px] text-ide-accent hover:bg-ide-accent/10 transition-colors"
              >
                <Plus size={11} />{t('Add parameter')}
              </button>
            </div>
            <div className="space-y-1.5">
              {params.map((p, i) => (
                <div key={i} className="rounded-lg border border-ide-border bg-ide-bg/40 p-2 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <input
                      value={p.name}
                      onChange={e => updateParam(i, { name: e.target.value })}
                      placeholder={t('Parameter name')}
                      className="flex-1 min-w-0 h-8 px-2 rounded-md bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => removeParam(i)}
                      title={t('Remove')}
                      className="shrink-0 w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors"
                    >
                      <X size={11} />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      value={p.description}
                      onChange={e => updateParam(i, { description: e.target.value })}
                      placeholder={t('Description (optional)')}
                      className="flex-1 min-w-0 h-8 px-2 rounded-md bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent"
                    />
                    <input
                      value={p.example}
                      onChange={e => updateParam(i, { example: e.target.value })}
                      placeholder={t('Example (optional)')}
                      className="flex-1 min-w-0 h-8 px-2 rounded-md bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <FieldLabel>{t('Steps')}</FieldLabel>
              <button
                type="button"
                onClick={addStep}
                className="flex items-center gap-1 h-6 px-2 rounded-md text-[11px] text-ide-accent hover:bg-ide-accent/10 transition-colors"
              >
                <Plus size={11} />{t('Add step')}
              </button>
            </div>
            <datalist id="browser-playbook-tool-hints">
              {BROWSER_TOOL_HINTS.map(tool => <option key={tool} value={tool} />)}
            </datalist>
            <div className="space-y-1.5">
              {steps.map((s, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <span className="shrink-0 w-4 text-right text-[11px] text-ide-text-muted tabular-nums">{i + 1}</span>
                  <input
                    value={s.tool}
                    onChange={e => updateStep(i, { tool: e.target.value })}
                    placeholder={t('Tool (optional)')}
                    list="browser-playbook-tool-hints"
                    className="shrink-0 w-[116px] h-8 px-2 rounded-md bg-ide-bg border border-ide-border text-[11px] text-ide-text outline-none focus:border-ide-accent font-mono placeholder:text-ide-text-muted/50"
                  />
                  <input
                    value={s.action}
                    onChange={e => updateStep(i, { action: e.target.value })}
                    placeholder={t('Step description, e.g. click "Submit" or fill {orderNo}')}
                    className="flex-1 min-w-0 h-8 px-2 rounded-md bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent placeholder:text-ide-text-muted/50"
                  />
                  <button
                    type="button"
                    onClick={() => removeStep(i)}
                    title={t('Remove')}
                    className="shrink-0 w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors"
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <FieldLabel>{t('Notes')}</FieldLabel>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={3}
              placeholder={t('Pitfalls, preconditions and how to verify success')}
              className="w-full px-2.5 py-2 rounded-lg bg-ide-bg border border-ide-border text-sm text-ide-text outline-none focus:border-ide-accent leading-relaxed resize-y"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 px-4 py-3 border-t border-ide-border shrink-0">
          {playbook && (
            <>
              <button
                onClick={() => { void remove() }}
                title={t('Delete')}
                className="h-8 px-2 rounded-md text-xs text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 flex items-center gap-1 transition-colors"
              >
                <Trash2 size={12} />{t('Delete')}
              </button>
              <button
                onClick={() => onExecute(playbook)}
                className="h-8 px-2.5 rounded-md border border-ide-accent/30 bg-ide-accent/5 text-xs text-ide-accent hover:bg-ide-accent/10 flex items-center gap-1 transition-colors"
              >
                <Play size={12} />{t('Execute')}
              </button>
            </>
          )}
          <div className="flex-1" />
          <button onClick={onClose} className="px-3 py-2 rounded-md text-sm text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors">
            {t('Cancel')}
          </button>
          <button
            onClick={() => { void save() }}
            disabled={saveDisabled}
            className="px-3 py-2 rounded-md text-sm bg-ide-accent text-white hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
          >
            {t('Save')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}

export function BrowserPlaybookPanel({ bot, onEdit, onRestart }: {
  bot: Bot
  onEdit: () => void
  onRestart: () => void
}) {
  const { t } = useI18n()
  const [playbooks, setPlaybooks] = useState<BrowserPlaybook[]>([])
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<{ playbook?: BrowserPlaybook } | null>(null)
  const [executingId, setExecutingId] = useState<string | null>(null)
  const [execValues, setExecValues] = useState<Record<string, string>>({})
  const [summarized, setSummarized] = useState(false)
  const KindIcon = BOT_KIND_ICONS[bot.kind]

  useEffect(() => {
    let alive = true
    setPlaybooks([])
    setQuery('')
    setEditing(null)
    setExecutingId(null)
    setExecValues({})
    setSummarized(false)
    const load = () => {
      window.api.bot.playbooks(bot.id)
        .then(list => { if (alive) setPlaybooks(list) })
        .catch(() => {})
    }
    load()
    const handler = window.api.bot.onPlaybooksChanged((botId: string) => { if (botId === bot.id) load() })
    return () => {
      alive = false
      window.api.bot.removePlaybooksChangedListener(handler)
    }
  }, [bot.id])

  const sendRun = (pb: BrowserPlaybook, values: Record<string, string>) => {
    sendBotPlaybookPrompt(bot.id, buildRunPrompt(pb, values), pb.name)
    setExecutingId(null)
    setExecValues({})
  }

  const executePlaybook = (pb: BrowserPlaybook) => {
    if (!pb.params.length) {
      sendRun(pb, {})
      return
    }
    setExecutingId(pb.id)
    setExecValues({})
  }

  const executeFromEditor = (pb: BrowserPlaybook) => {
    setEditing(null)
    setQuery('')
    executePlaybook(pb)
  }

  const summarize = () => {
    requestBrowserPlaybookSummary(bot.id)
    setSummarized(true)
    setTimeout(() => setSummarized(false), 1600)
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return playbooks
    return playbooks.filter(p => [
      p.name, p.site, p.summary || '', p.notes || '',
      ...p.params.map(x => `${x.name} ${x.description || ''} ${x.example || ''}`),
      ...p.steps.map(x => `${x.tool || ''} ${x.action}`),
    ].some(s => s.toLowerCase().includes(q)))
  }, [playbooks, query])

  const groups = useMemo(() => {
    const map = new Map<string, BrowserPlaybook[]>()
    for (const pb of [...filtered].sort((a, b) => b.updatedAt - a.updatedAt)) {
      const key = pb.site || '—'
      const list = map.get(key) || []
      list.push(pb)
      map.set(key, list)
    }
    return [...map.entries()].sort((a, b) => (b[1][0]?.updatedAt || 0) - (a[1][0]?.updatedAt || 0))
  }, [filtered])

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="bot-panel-head shrink-0 px-3 py-2 flex items-center gap-2">
        <span className="shrink-0 w-7 h-7 bot-slot__avatar">
          <BotAvatar avatar={bot.avatar} className="w-full h-full object-cover" emojiClassName="text-sm" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-ide-text truncate">{bot.name}</div>
          <div className="flex items-center gap-1 text-[10px] text-ide-text-muted">
            <KindIcon size={9} className="shrink-0" />
            <span className="truncate">{t(BOT_KIND_LABELS[bot.kind])}</span>
          </div>
        </div>
        <button
          onClick={onEdit}
          title={t('Edit')}
          className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <ToolIcon category="file" className="!w-3.5 !h-3.5" />
        </button>
        <button
          onClick={onRestart}
          title={t('New conversation')}
          className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <RefreshCw size={14} />
        </button>
      </div>

      <div className="shrink-0 px-2 pb-2 flex items-center gap-1.5">
        <button
          onClick={summarize}
          className="bot-btn-accent flex-1 h-7 px-2.5 rounded-lg flex items-center justify-center gap-1.5 text-[11px] font-medium"
        >
          <Sparkles size={12} />{summarized ? t('Sent to bot') : t('Summarize this session')}
        </button>
        <button
          onClick={() => setEditing({})}
          title={t('New playbook')}
          className="shrink-0 h-7 px-2.5 rounded-lg border border-ide-border bg-ide-bg/40 flex items-center gap-1 text-[11px] text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
        >
          <Plus size={12} />{t('New')}
        </button>
      </div>

      {playbooks.length > 0 && (
        <div className="shrink-0 px-2 pb-2">
          <div className="relative">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-ide-text-muted/60 pointer-events-none" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t('Search playbooks')}
              className="w-full h-7 pl-7 pr-2 rounded-lg bg-ide-bg border border-ide-border text-xs text-ide-text outline-none focus:border-ide-accent placeholder:text-ide-text-muted/50"
            />
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto p-2 pt-0 space-y-3">
        {playbooks.length === 0 && (
          <div className="mx-1 mt-2 rounded-2xl border border-dashed border-ide-border/70 bg-ide-bg/20 px-4 py-9 flex flex-col items-center text-center gap-2.5">
            <span className="bot-panel-empty__emblem">
              <BookOpen size={20} />
            </span>
            <div className="text-sm text-ide-text">{t('No playbooks yet')}</div>
            <div className="max-w-[260px] text-[11px] leading-relaxed text-ide-text-muted">
              {t('Summarize a finished browser task into a reusable playbook; next time the same site is opened the bot starts instantly.')}
            </div>
          </div>
        )}

        {playbooks.length > 0 && filtered.length === 0 && (
          <div className="mx-1 mt-2 py-6 text-center text-[11px] text-ide-text-muted/80">{t('No matching playbooks')}</div>
        )}

        {groups.map(([site, items]) => (
          <div key={site}>
            <div className="bot-section-head">
              <span className="bot-section-head__title">{site}</span>
              <span className="section-head__count">{items.length}</span>
            </div>
            <div className="space-y-1.5">
              {items.map(pb => (
                <PlaybookCard
                  key={pb.id}
                  pb={pb}
                  executing={executingId === pb.id}
                  values={execValues}
                  onChangeValue={(name, value) => setExecValues(prev => ({ ...prev, [name]: value }))}
                  onStartExecute={() => executePlaybook(pb)}
                  onCancelExecute={() => { setExecutingId(null); setExecValues({}) }}
                  onSendExecute={values => sendRun(pb, values)}
                  onEdit={() => setEditing({ playbook: pb })}
                  onDelete={() => { void window.api.bot.deletePlaybook(bot.id, pb.id).then(setPlaybooks) }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <PlaybookEditor
          key={editing.playbook?.id || 'new'}
          botId={bot.id}
          playbook={editing.playbook}
          onSaved={setPlaybooks}
          onClose={() => setEditing(null)}
          onExecute={executeFromEditor}
        />
      )}
    </div>
  )
}
