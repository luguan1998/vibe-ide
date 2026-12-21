import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import { SnippetInfo, SnippetsLoadResult, PetManifest, PetListResult, LSP_SERVERS, type LspStatus, type VoiceInfo, type VoiceRootResult } from '@shared/types'
import { useTheme } from '../themes'
import { useI18n } from '../i18n'
import { FolderOpen, RefreshCw, RotateCcw, Palette, PanelLeft, Code, PanelRightClose, SlidersHorizontal, SwatchBook, HelpCircle, PawPrint, Trash2, Mic } from 'lucide-react'
import { getShortcuts, displayLabel } from '../shortcuts'
import { syncTitleBarOverlay } from '../utils/titlebarSync'
import { ModalOverlay } from './ModalOverlay'
import { DEFAULT_SESSION_EMOJIS, type DefaultSessionIcon } from '../sessionRestore'
import { getPetScale, setPetScale, getPetVisible, setPetVisible, onPetPrefsChanged, setPetLogicalState, setPetLogicalFrames, getPetFrameRate, setPetFrameRate, getPetLogicalFramesOverride, getPetLogicalStateOverride, getPetListenAi, setPetListenAi, PET_SCALE_MIN, PET_SCALE_MAX, PET_FRAME_RATE_MIN, PET_FRAME_RATE_MAX } from './DesktopPet/petSettings'
import { resolveStateName, PET_LOGICAL_STATES, PET_LOGICAL_LABEL, DEFAULT_PET_LOGICAL_STATE } from './DesktopPet/stateMap'

const BUNDLED_MD_FONT = 'LXGW WenKai GB'
const FALLBACK_FONTS = [
  'Consolas', 'Cascadia Code', 'JetBrains Mono', 'Fira Code',
  'Source Code Pro', 'IBM Plex Mono', 'Monaco', 'Courier New', 'monospace',
]
const MONO_KW = ['mono', 'code', 'consol', 'courier', 'fira', 'hack', 'source code',
  'jetbrains', 'droid sans mono', 'dejavu sans mono', 'ubuntu mono', 'noto sans mono',
  'inconsolata', 'anonymous pro', '等宽', 'monospace']

const DEFAULT_ICON_OPTIONS: { value: DefaultSessionIcon; labelKey: string }[] = [
  { value: 'random', labelKey: 'Random' },
  { value: 'type', labelKey: 'Type Icon' },
  { value: 'blank', labelKey: 'Blank' },
]

type CategoryId = 'theme' | 'session' | 'middle' | 'panel' | 'pet' | 'voice' | 'advanced'

const NAV_ITEMS: { id: CategoryId; label: string; zones: { session: boolean; editor: boolean; panel: boolean }; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'theme', label: 'Theme', zones: { session: true, editor: true, panel: true }, icon: SwatchBook },
  { id: 'session', label: 'Sidebar', zones: { session: true, editor: false, panel: false }, icon: PanelLeft },
  { id: 'middle', label: 'Middle', zones: { session: false, editor: true, panel: false }, icon: Code },
  { id: 'panel', label: 'Right Panel', zones: { session: false, editor: false, panel: true }, icon: PanelRightClose },
  { id: 'pet', label: 'Pet', zones: { session: true, editor: true, panel: true }, icon: PawPrint },
  { id: 'voice', label: 'Voice Input', zones: { session: false, editor: false, panel: false }, icon: Mic },
  { id: 'advanced', label: 'Advanced', zones: { session: false, editor: false, panel: false }, icon: SlidersHorizontal },
]

type Zone = 'global' | 'session' | 'editor' | 'panel' | 'terminal'
const ZONE_PILL: Record<Zone, { key: string; cls: string }> = {
  global: { key: 'Global', cls: 'bg-ide-accent/15 text-ide-accent' },
  session: { key: 'Sessions', cls: 'bg-ide-warning/15 text-ide-warning' },
  editor: { key: 'Editor', cls: 'bg-ide-success/15 text-ide-success' },
  panel: { key: 'Panel', cls: 'bg-ide-danger/15 text-ide-danger' },
  terminal: { key: 'Terminal', cls: 'bg-ide-success/15 text-ide-success' },
}

function Pill({ zone }: { zone: Zone }) {
  const { t } = useI18n()
  const p = ZONE_PILL[zone]
  return <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${p.cls}`}>{t(p.key)}</span>
}

function ToggleRow({ labelKey, descKey, checked, onChange, zone, compact }: {
  labelKey: string; descKey?: string; checked: boolean; onChange: (v: boolean) => void; zone: Zone; compact?: boolean
}) {
  const { t } = useI18n()
  return (
    <div className={`flex items-start justify-between gap-3 ${compact ? 'py-1' : 'py-2'}`}>
      <div className="flex flex-col gap-0.5 flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm text-ide-text">{t(labelKey)}</span>
          <Pill zone={zone} />
        </div>
        {descKey && <p className="text-[12px] text-ide-text-muted">{t(descKey)}</p>}
      </div>
      <label className="shrink-0 cursor-pointer relative inline-flex items-center">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-ide-accent sr-only peer" />
        <span className="w-7 h-4 rounded-full bg-ide-hover border border-ide-border peer-checked:bg-ide-accent peer-checked:border-ide-accent transition-colors" />
        <span className="absolute left-0.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white transition-transform peer-checked:translate-x-3" />
      </label>
    </div>
  )
}

function StepperRow({ labelKey, descKey, value, display, onDelta, min, max, zone, compact }: {
  labelKey: string; descKey?: string; value: number; display: string; onDelta: (d: number) => void; min: number; max: number; zone: Zone; compact?: boolean
}) {
  const { t } = useI18n()
  return (
    <div className={`flex items-start justify-between gap-3 ${compact ? 'py-1' : 'py-2'}`}>
      <div className="flex flex-col gap-0.5 flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm text-ide-text">{t(labelKey)}</span>
          <Pill zone={zone} />
        </div>
        {descKey && <p className="text-[12px] text-ide-text-muted">{t(descKey)}</p>}
      </div>
      <div className="shrink-0 flex items-center gap-px">
        <button
          className="w-4 h-4 rounded bg-ide-hover text-ide-text-muted hover:bg-ide-accent hover:text-white transition-colors flex items-center justify-center text-[10px] leading-none select-none disabled:opacity-30 disabled:cursor-not-allowed"
          disabled={value <= min}
          onClick={(e) => { e.stopPropagation(); onDelta(-1) }}
        >{'<'}</button>
        <span className="text-center font-mono text-ide-accent font-bold text-sm leading-none w-7">{display}</span>
        <button
          className="w-4 h-4 rounded bg-ide-hover text-ide-text-muted hover:bg-ide-accent hover:text-white transition-colors flex items-center justify-center text-[10px] leading-none select-none disabled:opacity-30 disabled:cursor-not-allowed"
          disabled={value >= max}
          onClick={(e) => { e.stopPropagation(); onDelta(1) }}
        >{'>'}</button>
      </div>
    </div>
  )
}

function SelectRow({ labelKey, value, options, onChange, maxFrames, frames, onFramesChange }: {
  labelKey: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; maxFrames?: number; frames?: number; onFramesChange?: (n: number) => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex items-center gap-1 py-0.5 px-1 rounded hover:bg-ide-hover transition-colors min-w-0">
      <span className="text-sm text-ide-text truncate shrink-0">{t(labelKey)}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 px-1 py-0.5 text-xs text-ide-text bg-ide-hover border border-ide-border rounded focus:outline-none focus:border-ide-accent"
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {onFramesChange && maxFrames !== undefined && (
        <input
          type="number"
          min={1}
          max={maxFrames}
          value={frames}
          onChange={(e) => onFramesChange(Math.max(1, Math.min(maxFrames, Math.floor(Number(e.target.value)) || 1)))}
          title={t('Pet Frames')}
          className="w-10 shrink-0 px-1 py-0.5 text-xs text-ide-text bg-ide-hover border border-ide-border rounded focus:outline-none focus:border-ide-accent"
        />
      )}
    </div>
  )
}

function FontRow({ labelKey, value, recommended, monoOnly, onChange, zone, loadFonts, renderOptions }: {
  labelKey: string; value: string; recommended?: string; monoOnly?: boolean; onChange: (f: string) => void; zone: Zone
  loadFonts: () => void; renderOptions: (currentValue: string, recommended?: string, monoOnly?: boolean) => React.ReactNode
}) {
  const { t } = useI18n()
  return (
    <div className="flex items-start justify-between gap-3 py-2">
      <div className="flex flex-col gap-0.5 flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm text-ide-text">{t(labelKey)}</span>
          <Pill zone={zone} />
        </div>
      </div>
      <select
        className="shrink-0 bg-ide-hover border border-ide-border rounded text-sm text-ide-text px-1.5 py-0.5 outline-none focus:border-ide-accent"
        value={value}
        onChange={(e) => { if (e.target.value) onChange(e.target.value) }}
        onClick={(e) => e.stopPropagation()}
        onFocus={loadFonts}
      >
        {renderOptions(value, recommended, monoOnly)}
      </select>
    </div>
  )
}

interface AppearancePanelProps {
  open: boolean
  onClose: () => void
  capsuleTabs?: boolean
  onToggleCapsuleTabs?: (v: boolean) => void
  showAppInfo?: boolean
  onToggleShowAppInfo?: (v: boolean) => void
  inlineDiff?: boolean
  onToggleInlineDiff?: (v: boolean) => void
  wordWrap?: boolean
  onToggleWordWrap?: (v: boolean) => void
  diffSplitRatio?: number
  onSetDiffSplitRatio?: (v: number) => void
  editorFontSize?: number
  onAdjustEditorFontSize?: (delta: number) => void
  fontFamily?: string
  onSetFontFamily?: (f: string) => void
  uiFontFamily?: string
  onSetUiFontFamily?: (f: string) => void
  termFontFamily?: string
  onSetTermFontFamily?: (f: string) => void
  terminalFontSize?: number
  onAdjustTerminalFontSize?: (delta: number) => void
  cgEnabled?: boolean
  onToggleCgEnabled?: (v: boolean) => void
  idleSound?: boolean
  onToggleIdleSound?: (v: boolean) => void
  lspLangs?: string[]
  onToggleLspLang?: (serverId: string, v: boolean) => void
  lspMultiDef?: string
  onSetLspMultiDef?: (v: string) => void
  lspIdleKill?: boolean
  onToggleLspIdleKill?: (v: boolean) => void
  sessionEmojis: string[]
  onSetSessionEmojis: (arr: string[]) => void
  defaultSessionIcon?: DefaultSessionIcon
  onSetDefaultSessionIcon?: (v: DefaultSessionIcon) => void
  onResetUiStyle?: () => void
  onCreateSessionAt?: (cwd: string, shell?: string) => void
}

const AppearancePanel = function AppearancePanel({
  open, onClose,
  capsuleTabs = true, onToggleCapsuleTabs,
  showAppInfo = true, onToggleShowAppInfo,
  inlineDiff = false, onToggleInlineDiff,
  wordWrap = false, onToggleWordWrap,
  diffSplitRatio = 0.3, onSetDiffSplitRatio,
  editorFontSize = 14, onAdjustEditorFontSize,
  fontFamily = 'Consolas', onSetFontFamily,
  uiFontFamily = 'Consolas', onSetUiFontFamily,
  termFontFamily = 'Cascadia Code', onSetTermFontFamily,
  terminalFontSize = 14, onAdjustTerminalFontSize,
  cgEnabled = true, onToggleCgEnabled,
  idleSound = false, onToggleIdleSound,
  lspLangs = [], onToggleLspLang,
  lspMultiDef = 'peek', onSetLspMultiDef,
  lspIdleKill = true, onToggleLspIdleKill,
  sessionEmojis, onSetSessionEmojis,
  defaultSessionIcon = 'blank', onSetDefaultSessionIcon,
  onResetUiStyle, onCreateSessionAt,
}: AppearancePanelProps) {
  const { themes, currentThemeId, setTheme } = useTheme()
  const { t } = useI18n()
  const [terminalFontWeight, setTerminalFontWeight] = useState<string | null>(() => {
    try { return localStorage.getItem('vibe-ide-terminal-font-weight') } catch { return null }
  })
  const effectiveTermWeight = terminalFontWeight || '400'
  const changeTermWeight = (weight: string) => {
    setTerminalFontWeight(weight)
    try { localStorage.setItem('vibe-ide-terminal-font-weight', weight) } catch {}
  }
  const [mdFontFamily, setMdFontFamily] = useState(() => {
    try { return localStorage.getItem('vibe-ide-md-font') || BUNDLED_MD_FONT } catch { return BUNDLED_MD_FONT }
  })
  const [mdFontSize, setMdFontSize] = useState(() => {
    try { return parseInt(localStorage.getItem('vibe-ide-md-font-size') || '15', 10) } catch { return 15 }
  })
  useEffect(() => {
    document.documentElement.style.setProperty('--md-font-family', mdFontFamily)
    try { localStorage.setItem('vibe-ide-md-font', mdFontFamily) } catch {}
  }, [mdFontFamily])
  useEffect(() => {
    document.documentElement.style.setProperty('--md-font-size', mdFontSize + 'px')
    try { localStorage.setItem('vibe-ide-md-font-size', String(mdFontSize)) } catch {}
  }, [mdFontSize])
  const [activeCategory, setActiveCategory] = useState<CategoryId>('theme')
  const [lspStatus, setLspStatus] = useState<LspStatus | null>(null)
  const [voiceInfo, setVoiceInfo] = useState<VoiceInfo | null>(null)
  const loadVoiceInfo = useCallback((refresh?: boolean) => {
    window.api.voice.info(refresh).then(setVoiceInfo).catch(() => {})
  }, [])
  const selectVoiceModel = useCallback((name: string) => {
    window.api.voice.setModel(name).then(setVoiceInfo).catch(() => {})
  }, [])
  const [voiceRootDraft, setVoiceRootDraft] = useState('')
  const [voiceRootError, setVoiceRootError] = useState<string | null>(null)
  useEffect(() => {
    if (voiceInfo?.modelRoot) setVoiceRootDraft(voiceInfo.modelRoot)
  }, [voiceInfo?.modelRoot])
  const applyVoiceRootResult = useCallback((res: VoiceRootResult) => {
    if (res.canceled) return
    setVoiceInfo(res.info)
    setVoiceRootError(res.ok ? null : (res.error ?? null))
    if (res.ok) setVoiceRootDraft(res.info.modelRoot)
  }, [])
  const saveVoiceRoot = useCallback(() => {
    window.api.voice.setModelRoot(voiceRootDraft).then(applyVoiceRootResult).catch(() => {})
  }, [voiceRootDraft, applyVoiceRootResult])
  const chooseVoiceRoot = useCallback(() => {
    window.api.voice.chooseModelRoot().then(applyVoiceRootResult).catch(() => {})
  }, [applyVoiceRootResult])
  const [voiceBusy, setVoiceBusy] = useState(false)
  const toggleVoiceServer = useCallback(() => {
    if (voiceBusy) return
    setVoiceBusy(true)
    window.api.voice.toggleServer()
      .then(setVoiceInfo)
      .catch(() => loadVoiceInfo(true))
      .finally(() => setVoiceBusy(false))
  }, [voiceBusy, loadVoiceInfo])
  useEffect(() => {
    const handler = () => setActiveCategory('voice')
    window.addEventListener('vibe-open-voice-settings', handler)
    return () => window.removeEventListener('vibe-open-voice-settings', handler)
  }, [])
  useEffect(() => {
    if (!open || activeCategory !== 'advanced') return
    let alive = true
    window.api.lsp.status().then(s => { if (alive) setLspStatus(s) }).catch(() => {})
    return () => { alive = false }
  }, [open, activeCategory, lspLangs])
  useEffect(() => {
    if (open && activeCategory === 'voice') loadVoiceInfo()
  }, [open, activeCategory, loadVoiceInfo])
  const [dragOffset, setDragOffset] = useState({ x: 24, y: -24 })

  const dragRef = useRef<{ startX: number; startY: number; offX: number; offY: number } | null>(null)

  const onHeaderMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return
    dragRef.current = { startX: e.clientX, startY: e.clientY, offX: dragOffset.x, offY: dragOffset.y }
    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return
      setDragOffset({
        x: dragRef.current.offX + (ev.clientX - dragRef.current.startX),
        y: dragRef.current.offY + (ev.clientY - dragRef.current.startY),
      })
    }
    const onUp = () => {
      dragRef.current = null
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const [snippetsList, setSnippetsList] = useState<SnippetInfo[]>([])
  const [snippetsDir, setSnippetsDir] = useState('')
  const [petsList, setPetsList] = useState<PetManifest[]>([])
  const [activePetId, setActivePetId] = useState<string | null>(null)
  const [petsDir, setPetsDir] = useState('')
  const [petVisible, setPetVisibleState] = useState(getPetVisible())
  const [petScale, setPetScaleState] = useState(getPetScale())
  const [petFrameRate, setPetFrameRateState] = useState(getPetFrameRate())
  const [petListenAi, setPetListenAiState] = useState(getPetListenAi)
  const [, setPetConfigTick] = useState(0)
  const [systemFonts, setSystemFonts] = useState<string[]>([])
  const fontsLoadedRef = useRef(false)
  const fontsLoadingRef = useRef(false)
  const pendingFontsRef = useRef(0)
  const [sessionEmojiDraft, setSessionEmojiDraft] = useState('')

  const contentRef = useRef<HTMLDivElement>(null)
  const [contentMinH, setContentMinH] = useState(0)
  const contentCapRef = useRef(0)
  useLayoutEffect(() => {
    const measure = () => {
      const el = contentRef.current?.firstElementChild as HTMLElement | null
      const box = contentRef.current
      if (!el || !box) return
      // 面板 max-h-80vh：content 区最高 = 80vh - 顶部固定部分(offsetTop)，超出则走内部滚动
      const cap = Math.round(window.innerHeight * 0.8) - box.offsetTop
      const h = Math.min(el.scrollHeight, cap)
      // 窗口变小后旧高度会撑破面板，cap 缩小时不能沿用更大的历史值
      const shrunk = cap < contentCapRef.current
      contentCapRef.current = cap
      setContentMinH(prev => (shrunk ? h : Math.max(prev, h)))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [open, activeCategory, snippetsList, sessionEmojiDraft, systemFonts])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.stopImmediatePropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onClose])

  useEffect(() => {
    if (open) {
      setDragOffset({ x: 24, y: -24 })
      window.api.snippets.load().then(r => { setSnippetsList(r.snippets); setSnippetsDir(r.dir) }).catch(() => {})
      window.api.pet.list().then((r: PetListResult) => { setPetsList(r.pets); setActivePetId(r.activeId); setPetsDir(r.dir) }).catch(() => {})
      setSessionEmojiDraft(sessionEmojis.join('\n'))
    }
  }, [open])

  // 宠物列表热更新（设置里切换/删除、外部扔文件后刷新）+ 本地偏好（缩放/可见性）
  useEffect(() => {
    if (!open) return
    const reload = () => window.api.pet.list().then((r: PetListResult) => { setPetsList(r.pets); setActivePetId(r.activeId); setPetsDir(r.dir) }).catch(() => {})
    const h = () => reload()
    window.api.pet.onChanged(h)
    const offPrefs = onPetPrefsChanged(() => { setPetVisibleState(getPetVisible()); setPetScaleState(getPetScale()); setPetFrameRateState(getPetFrameRate()); setPetListenAiState(getPetListenAi()); setPetConfigTick(v => v + 1) })
    return () => { window.api.pet.removeChangedListener(h); offPrefs() }
  }, [open])

  const applyPetList = (r: PetListResult) => {
    setPetsList(r.pets); setActivePetId(r.activeId); setPetsDir(r.dir)
  }
  const handlePetSelect = async (id: string) => { try { applyPetList(await window.api.pet.setActive(id)) } catch {} }
  const handlePetDelete = async (id: string) => {
    if (petsList.length <= 1) return
    try { applyPetList(await window.api.pet.delete(id)) } catch {}
  }
  const handlePetReload = async () => { try { applyPetList(await window.api.pet.list()) } catch {} }
  const handlePetVisibleToggle = (v: boolean) => setPetVisible(v)
  const handlePetScaleDelta = (d: number) => setPetScale(Math.min(PET_SCALE_MAX, Math.max(PET_SCALE_MIN, petScale + d * 0.1)))
  const handlePetFrameRateDelta = (d: number) => setPetFrameRate(Math.min(PET_FRAME_RATE_MAX, Math.max(PET_FRAME_RATE_MIN, petFrameRate + d * 0.1)))
  const handlePetListenAiToggle = (v: boolean) => setPetListenAi(v)

  const activePetManifest = petsList.find(p => p.id === activePetId) ?? null
  const petStateOptions = activePetManifest ? Object.keys(activePetManifest.states).map(n => ({ value: n, label: `${n} (row ${activePetManifest.states[n].row})` })) : []

  const applySnippetsResult = (result: SnippetsLoadResult) => {
    setSnippetsList(result.snippets)
    if (result.dir) setSnippetsDir(result.dir)
    const style = document.getElementById('custom-css')
    if (style) { style.textContent = result.css }
    else if (result.css) {
      const s = document.createElement('style')
      s.id = 'custom-css'
      s.textContent = result.css
      document.head.appendChild(s)
    }
    syncTitleBarOverlay()
    window.api.petWin.pushEvent({ type: 'refreshCss' })
  }

  const handleSnippetToggle = async (filename: string, enabled: boolean) => {
    const result = await window.api.snippets.toggle(filename, enabled)
    applySnippetsResult(result)
  }

  const handleSnippetReload = async () => {
    try {
      const result = await window.api.snippets.load()
      applySnippetsResult(result)
    } catch {}
  }

  const loadSystemFonts = useCallback(() => {
    if (fontsLoadedRef.current || fontsLoadingRef.current) return
    fontsLoadingRef.current = true
    const target = ++pendingFontsRef.current
    window.api.system.listFonts()
      .then((fonts) => {
        if (pendingFontsRef.current !== target) return
        if (fonts.length > 0) { setSystemFonts(fonts); fontsLoadedRef.current = true }
      })
      .catch(() => {})
      .finally(() => {
        if (pendingFontsRef.current !== target) return
        fontsLoadingRef.current = false
      })
  }, [])

  const renderFontOptions = (currentValue: string, recommended?: string, monoOnly?: boolean) => {
    const raw = systemFonts.length > 0 ? systemFonts : FALLBACK_FONTS
    const list = monoOnly ? raw.filter(f => MONO_KW.some(kw => f.toLowerCase().includes(kw))) : raw
    const prepend = !!currentValue && !list.includes(currentValue)
    const mark = (f: string) => f === recommended ? ` (${t('Recommended')})` : ''
    return (<>
      {prepend && <option key={`__cur__${currentValue}`} value={currentValue}>{currentValue}{mark(currentValue)}</option>}
      {list.map((f) => <option key={f} value={f}>{f}{mark(f)}</option>)}
    </>)
  }

  const renderMdFontOptions = (currentValue: string) => {
    const raw = systemFonts.length > 0 ? systemFonts : FALLBACK_FONTS
    const list = raw.filter(f => f !== BUNDLED_MD_FONT)
    const prepend = !!currentValue && currentValue !== BUNDLED_MD_FONT && !list.includes(currentValue)
    return (<>
      <option value={BUNDLED_MD_FONT}>{BUNDLED_MD_FONT}</option>
      {prepend && <option key={`__cur__${currentValue}`} value={currentValue}>{currentValue}</option>}
      {list.map((f) => <option key={f} value={f}>{f}</option>)}
    </>)
  }

  if (!open) return null

  const zones = NAV_ITEMS.find(n => n.id === activeCategory)!.zones

  return (
    <ModalOverlay onClose={onClose} className="fixed inset-0 z-50 flex items-start justify-start pt-24 pl-12">
      <div className="bg-ide-bg/50 backdrop-blur-xl border border-ide-border/80 rounded-2xl shadow-2xl w-[760px] max-h-[80vh] flex flex-col" style={{ transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-ide-border shrink-0 cursor-move" onMouseDown={onHeaderMouseDown}>
          <span className="text-base font-semibold text-ide-text flex items-center gap-1.5"><Palette className="size-4" />{t('Appearance')}</span>
          <div className="flex items-center gap-1.5">
            {onResetUiStyle && (
              <button
                className="px-2.5 py-1 text-xs text-ide-text-muted hover:text-ide-danger hover:bg-ide-hover rounded transition-colors flex items-center gap-1"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => {
                  onResetUiStyle?.()
                  setMdFontFamily(BUNDLED_MD_FONT); setMdFontSize(15)
                  setTerminalFontWeight(null)
                  try { localStorage.removeItem('vibe-ide-terminal-font-weight') } catch {}
                }}
              ><RotateCcw className="size-3" />{t('Reset Defaults')}</button>
            )}
            <button
              className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors text-sm leading-none"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={onClose}
            >×</button>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-center gap-0 px-4 py-2 border-b border-ide-border bg-ide-sidebar/50">
          <button
            onClick={() => setActiveCategory('session')}
            className={`w-28 shrink-0 h-7 rounded-l border text-xs flex items-center justify-center transition-all ${
              zones.session ? 'border-ide-accent bg-ide-accent/15 text-ide-accent font-medium'
                             : 'border-ide-border bg-ide-hover/30 text-ide-text-muted hover:bg-ide-hover hover:text-ide-text'
            }`}>{t('Sessions')}</button>
          <button
            onClick={() => setActiveCategory('middle')}
            className={`w-40 shrink-0 h-7 border-t border-b text-xs flex items-center justify-center transition-all ${
              zones.editor ? 'border-ide-accent bg-ide-accent/15 text-ide-accent font-medium'
                           : 'border-ide-border bg-ide-hover/30 text-ide-text-muted hover:bg-ide-hover hover:text-ide-text'
            }`}>{t('Editor')} · {t('Terminal')}</button>
          <button
            onClick={() => setActiveCategory('panel')}
            className={`w-32 shrink-0 h-7 rounded-r border text-xs flex items-center justify-center transition-all ${
              zones.panel ? 'border-ide-accent bg-ide-accent/15 text-ide-accent font-medium'
                          : 'border-ide-border bg-ide-hover/30 text-ide-text-muted hover:bg-ide-hover hover:text-ide-text'
            }`}>{t('Panel')} · MD</button>
        </div>

        <div className="flex flex-1 min-h-0">
          <div className="w-32 shrink-0 flex flex-col border-r border-ide-border bg-ide-sidebar/30">
            {NAV_ITEMS.map(item => (
              <button
                key={item.id}
                onClick={() => setActiveCategory(item.id)}
                className={`w-full px-3 py-2 text-sm text-left transition-colors border-l-2 flex items-center gap-2 ${
                  activeCategory === item.id
                    ? 'text-ide-accent border-ide-accent font-medium bg-ide-accent/10'
                    : 'text-ide-text-muted border-transparent hover:text-ide-text hover:bg-ide-hover'
                }`}
              >
                <item.icon className="size-4 shrink-0" />
                {t(item.label)}
              </button>
            ))}
          </div>

          <div ref={contentRef} className="flex-1 min-h-0 overflow-y-auto" style={{ minHeight: contentMinH }}>
            {activeCategory === 'theme' && (
              <div className="p-4 flex gap-3 items-start">
                <div className="w-56 shrink-0 flex flex-col gap-1 pr-3 border-r border-ide-border">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { if (snippetsDir && onCreateSessionAt) { onCreateSessionAt(snippetsDir); onClose() } }}
                      className="flex-1 px-3 py-1.5 text-sm flex items-center gap-2 text-ide-text hover:bg-ide-hover rounded transition-colors"
                    >
                      <FolderOpen className="size-3.5" />
                      <span>{t('Open CSS Config')}</span>
                    </button>
                    <span className="flex items-center">
                      <button
                        title={t('Higher-numbered snippets override lower-numbered ones.') + '\n' + t('Some terminal-related appearance effects require a new terminal session to take effect.')}
                        className="shrink-0 pl-1.5 pr-0.5 py-1.5 text-ide-text-muted hover:text-ide-text rounded transition-colors"
                      >
                        <HelpCircle className="size-3.5" />
                      </button>
                      <button
                        onClick={() => handleSnippetReload()}
                        title={t('Reload CSS')}
                        className="shrink-0 px-2 py-1.5 text-ide-text-muted hover:bg-ide-hover hover:text-ide-text rounded transition-colors"
                      >
                        <RefreshCw className="size-3.5" />
                      </button>
                    </span>
                  </div>
                  <div className="border-t border-ide-border my-1" />
                  <div className="overflow-y-auto max-h-[50vh] -mr-1 pr-1">
                    {snippetsList.length === 0 ? (
                      <div className="px-3 py-2 text-[12px] text-ide-text-muted">
                        {t('No snippets found.\nPlace .css files in the snippets/ folder.')}
                      </div>
                    ) : (
                      snippetsList.map(s => (
                        <div key={s.name} title={s.desc} className="flex items-center gap-2 py-1.5 px-1 rounded cursor-pointer hover:bg-ide-hover transition-colors" onClick={() => handleSnippetToggle(s.name, !s.enabled)}>
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              s.enabled ? 'bg-ide-accent border-ide-accent text-white' : 'border-ide-border'
                            }`}
                          >
                            {s.order > 0 && <span className="text-[10px] font-bold leading-none">{s.order}</span>}
                          </span>
                          <span className={`text-sm truncate ${s.enabled ? 'text-ide-text' : 'text-ide-text-muted/60'}`}>{s.name}</span>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="border-t border-ide-border" />
                </div>
                <div className="flex-1 grid grid-cols-3 gap-2">
                  {themes.map(theme => (
                    <button
                      key={theme.id}
                      onClick={() => setTheme(theme.id)}
                      className={`relative rounded-lg border-2 overflow-hidden aspect-[4/3] transition-all ${
                        currentThemeId === theme.id
                          ? 'border-ide-accent ring-1 ring-ide-accent'
                          : 'border-ide-border hover:border-ide-accent/40'
                      }`}
                    >
                      <div className="absolute inset-0 flex flex-col" style={{ background: `rgb(${theme.css['ide-bg']})` }}>
                        <div className="h-2 flex" style={{ background: `rgb(${theme.css['ide-sidebar']})` }} />
                        <div className="flex-1 flex">
                          <div className="w-3" style={{ background: `rgb(${theme.css['ide-sidebar']})` }} />
                          <div className="flex-1 p-0.5 flex flex-col gap-0.5">
                            <div className="h-1 rounded" style={{ background: `rgb(${theme.css['ide-hover']})` }} />
                            <div className="h-1 w-2/3 rounded" style={{ background: `rgb(${theme.css['ide-hover']})` }} />
                          </div>
                          <div className="w-3" style={{ background: `rgb(${theme.css['ide-panel']})` }} />
                        </div>
                      </div>
                      <div className="absolute bottom-0 inset-x-0 px-1.5 py-1 bg-gradient-to-t from-black/50 to-transparent flex items-center gap-1">
                        <span className="w-2.5 h-2.5 rounded-full border border-white/20 shrink-0" style={{ backgroundColor: `rgb(${theme.css['ide-accent']})` }} />
                        <span className="text-[10px] text-white truncate">{theme.label}</span>
                      </div>
                      {currentThemeId === theme.id && (
                        <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-ide-accent flex items-center justify-center">
                          <svg className="w-2 h-2 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeCategory === 'session' && (
              <div className="p-4 flex flex-col">
                {onToggleShowAppInfo && (
                  <ToggleRow labelKey="Show App Info Row" descKey="Show the Clown Code row at the top of the sidebar (app icon, name, and the version / language menu)."
                    checked={showAppInfo} onChange={onToggleShowAppInfo} zone="session" />
                )}
                {onSetFontFamily && (
                  <FontRow labelKey="Session Font" value={fontFamily} recommended="Consolas" onChange={onSetFontFamily} zone="session" loadFonts={loadSystemFonts} renderOptions={renderFontOptions} />
                )}
                <div className="border-t border-ide-border mt-2 pt-2 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-ide-text">{t('Emoji Text')}</span>
                      <Pill zone="session" />
                    </div>
                    <button
                      className="px-3 py-1.5 text-sm text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded transition-colors flex items-center gap-1"
                      onClick={() => {
                        setSessionEmojiDraft(DEFAULT_SESSION_EMOJIS.join('\n'))
                        onSetSessionEmojis([...DEFAULT_SESSION_EMOJIS])
                      }}
                    ><RotateCcw className="size-3" />{t('Reset Defaults')}</button>
                  </div>
                  <p className="text-[12px] text-ide-text-muted">{t('Click any emoji in the sidebar to cycle.')}</p>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-ide-text-muted whitespace-nowrap">{t('Session Icons')}</span>
                    <input
                      className="flex-1 bg-ide-bg border border-ide-border rounded px-2 py-1 text-sm text-ide-text font-mono focus:border-ide-accent focus:outline-none"
                      value={sessionEmojiDraft.split('\n').join(' ')}
                      onChange={(e) => {
                        const v = e.target.value
                        setSessionEmojiDraft(v)
                        const arr = v.split(/\s+/).filter(Boolean)
                        onSetSessionEmojis(arr)
                      }}
                      placeholder={'🔥 💀 🗿'}
                    />
                  </div>
                </div>
                {onSetDefaultSessionIcon && (
                  <div className="border-t border-ide-border mt-2 pt-2 flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-ide-text">{t('Default Session Icon')}</span>
                      <Pill zone="session" />
                    </div>
                    <p className="text-[12px] text-ide-text-muted">{t('Icon for new sessions. Switching also resets all open sessions.')}</p>
                    <div className="grid grid-cols-3 gap-1">
                      {DEFAULT_ICON_OPTIONS.map(o => (
                        <button
                          key={o.value}
                          onClick={() => onSetDefaultSessionIcon(o.value)}
                          className={`h-7 rounded text-xs transition-colors${defaultSessionIcon === o.value ? ' bg-ide-accent/20 ring-1 ring-ide-accent text-ide-text' : ' bg-ide-hover text-ide-text-muted hover:text-ide-text'}`}
                        >{t(o.labelKey)}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeCategory === 'middle' && (
              <div className="p-4 flex flex-col">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xs font-semibold text-ide-text-muted uppercase tracking-wide">{t('Editor')}</span>
                  <div className="flex-1 border-t border-ide-border/60" />
                </div>
                {onToggleInlineDiff && (
                  <ToggleRow labelKey="Force Inline Diff" descKey="Force inline diff mode (revert button uses circular icon)"
                    checked={inlineDiff} onChange={onToggleInlineDiff} zone="editor" />
                )}
                {onToggleWordWrap && (
                  <ToggleRow labelKey="Word Wrap" descKey="Auto-wrap long lines in diff/editor"
                    checked={wordWrap} onChange={onToggleWordWrap} zone="editor" />
                )}
                {onSetDiffSplitRatio && (
                  <StepperRow labelKey="Diff Split Ratio" descKey="Left/right ratio of the diff editor. Smaller = narrower left (original). Side-by-side only."
                    value={diffSplitRatio} display={diffSplitRatio!.toFixed(1)} onDelta={(d) => onSetDiffSplitRatio(Math.round((diffSplitRatio! + d * 0.1) * 10) / 10)}
                    min={0.1} max={0.9} zone="editor" />
                )}
                {onAdjustEditorFontSize && (
                  <StepperRow labelKey="Editor Font Size"
                    value={editorFontSize} display={String(editorFontSize)} onDelta={(d) => onAdjustEditorFontSize(d)}
                    min={8} max={30} zone="editor" />
                )}
                <div className="flex items-center gap-2 mt-3 mb-1">
                  <span className="text-xs font-semibold text-ide-text-muted uppercase tracking-wide">{t('Terminal')}</span>
                  <div className="flex-1 border-t border-ide-border/60" />
                </div>
                {onAdjustTerminalFontSize && (
                  <StepperRow labelKey="Terminal Font Size"
                    value={terminalFontSize} display={String(terminalFontSize)} onDelta={(d) => onAdjustTerminalFontSize(d)}
                    min={8} max={30} zone="terminal" />
                )}
                <StepperRow labelKey="Terminal Font Weight" descKey="Requires a new terminal session to take effect."
                  value={Number(effectiveTermWeight)} display={effectiveTermWeight}
                  onDelta={(d) => changeTermWeight(String(Math.max(300, Math.min(700, Number(effectiveTermWeight) + d * 100))))}
                  min={300} max={700} zone="terminal" />
                {onSetTermFontFamily && (
                  <FontRow labelKey="Terminal Font" value={termFontFamily} recommended="Cascadia Code" monoOnly onChange={onSetTermFontFamily} zone="terminal" loadFonts={loadSystemFonts} renderOptions={renderFontOptions} />
                )}
              </div>
            )}

            {activeCategory === 'panel' && (
              <div className="p-4 flex flex-col">
                <div className="text-[12px] text-ide-text-muted bg-ide-hover/50 rounded px-2 py-1.5 mb-2">{t('Try right-clicking a tab to hide/show tabs; drag to reorder.')}</div>
                {onToggleCapsuleTabs && (
                  <ToggleRow labelKey="Capsule Tabs" descKey="Use capsule-style tab bar instead of icon buttons."
                    checked={capsuleTabs} onChange={onToggleCapsuleTabs} zone="panel" />
                )}
                {onSetUiFontFamily && (
                  <FontRow labelKey="UI Font" value={uiFontFamily} recommended="Consolas" onChange={onSetUiFontFamily} zone="global" loadFonts={loadSystemFonts} renderOptions={renderFontOptions} />
                )}
                <div className="flex items-center gap-2 mt-3 mb-1">
                  <span className="text-xs font-semibold text-ide-text-muted uppercase tracking-wide">{t('MD Preview')}</span>
                  <div className="flex-1 border-t border-ide-border/60" />
                </div>
                <FontRow labelKey="MD Font" value={mdFontFamily} onChange={setMdFontFamily} zone="editor" loadFonts={loadSystemFonts} renderOptions={renderMdFontOptions} />
                <StepperRow labelKey="MD Font Size"
                  value={mdFontSize} display={String(mdFontSize)} onDelta={(d) => setMdFontSize(mdFontSize + d)}
                  min={8} max={30} zone="editor" />
              </div>
            )}

            {activeCategory === 'voice' && (
              <div className="p-4 flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2 px-1">
                    <span className="text-sm text-ide-text shrink-0">{t('Model')}</span>
                    <select
                      value={voiceInfo?.selectedModel ?? ''}
                      onChange={(e) => selectVoiceModel(e.target.value)}
                      disabled={!voiceInfo?.models.length}
                      className="min-w-0 flex-1 px-1 py-0.5 text-xs text-ide-text bg-ide-hover border border-ide-border rounded focus:outline-none focus:border-ide-accent disabled:opacity-50"
                    >
                      {!voiceInfo?.models.length && <option value="">{t('No models found')}</option>}
                      {voiceInfo?.models.map(m => <option key={m.name} value={m.name}>{m.name} · {m.kind}</option>)}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { void window.api.voice.openModelDir().then(() => loadVoiceInfo(true)) }}
                      className="flex-1 px-3 py-1.5 text-sm flex items-center gap-2 text-ide-text hover:bg-ide-hover rounded transition-colors"
                    >
                      <FolderOpen className="size-3.5" />
                      <span>{t('Open Model Folder')}</span>
                    </button>
                    <button
                      onClick={() => loadVoiceInfo(true)}
                      title={t('Refresh')}
                      className="shrink-0 px-2 py-1.5 text-ide-text-muted hover:bg-ide-hover hover:text-ide-text rounded transition-colors"
                    >
                      <RefreshCw className="size-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-col gap-1.5 px-1">
                    <p className="text-[12px] text-ide-text-muted">{t('Each model goes in its own subfolder directly under the model root (the path below):')}</p>
                    <pre className="px-2 py-1.5 rounded bg-ide-hover text-[11px] leading-[1.55] font-mono text-ide-text-muted overflow-x-auto select-text">{`models/                ${t('model root (the path below)')}
├─ x-asr-zh-en/        ${t('one folder per model')}
│  ├─ tokens.txt
│  ├─ encoder-*.onnx
│  ├─ decoder-*.onnx
│  └─ joiner-*.onnx
└─ sense-voice/        ${t('folder or model name must contain "sense"')}
   ├─ tokens.txt
   └─ model*.onnx`}</pre>
                    <p className="text-[11px] text-ide-warning">{t('Do not pick the model folder itself as the root, do not scatter files in the root, and move files up if extracting created an extra nested folder.')}</p>
                  </div>
                  <div className="flex items-center gap-1.5 px-1">
                    <input
                      value={voiceRootDraft}
                      onChange={(e) => { setVoiceRootDraft(e.target.value); setVoiceRootError(null) }}
                      onKeyDown={(e) => { if (e.key === 'Enter') saveVoiceRoot() }}
                      placeholder={t('Model folder path')}
                      spellCheck={false}
                      className="min-w-0 flex-1 px-2 py-1 text-[11px] font-mono text-ide-text bg-ide-hover border border-ide-border rounded focus:outline-none focus:border-ide-accent"
                    />
                    <button
                      onClick={chooseVoiceRoot}
                      title={t('Choose Folder')}
                      className="shrink-0 px-2 py-1 text-ide-text-muted hover:bg-ide-hover hover:text-ide-text rounded transition-colors"
                    >
                      <FolderOpen className="size-3.5" />
                    </button>
                    <button
                      onClick={saveVoiceRoot}
                      className="shrink-0 px-2.5 py-1 text-[11px] bg-ide-accent hover:bg-ide-accent-hover text-white rounded transition-colors"
                    >
                      {t('Save')}
                    </button>
                  </div>
                  {voiceRootError && <p className="text-[11px] text-ide-danger px-1">{t(voiceRootError)}</p>}
                </div>
                <div className="border-t border-ide-border" />
                <div className="flex flex-col gap-1.5 px-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className={`w-1.5 h-1.5 rounded-full ${voiceInfo?.modelFound && voiceInfo?.binaryFound ? 'bg-ide-success' : 'bg-ide-warning'}`} />
                    <span className="text-ide-text">{voiceInfo?.modelFound && voiceInfo?.binaryFound ? t('Ready') : t('Setup required')}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ide-text-muted">{t('Model')}</span>
                    <span className={voiceInfo?.modelFound ? 'text-ide-success' : 'text-ide-warning'}>{voiceInfo?.modelFound ? t('Found') : t('Missing')}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ide-text-muted">{t('Engine binary')}</span>
                    <span className={voiceInfo?.binaryFound ? 'text-ide-success' : 'text-ide-warning'}>{voiceInfo?.binaryFound ? t('Found') : t('Missing')}</span>
                  </div>
                  {voiceInfo?.running && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ide-text-muted">{t('Sidecar')}</span>
                      <span className="text-ide-success">{t('Running')}</span>
                    </div>
                  )}
                  <button
                    onClick={toggleVoiceServer}
                    disabled={!voiceInfo?.modelFound || voiceBusy}
                    className={`mt-1 self-start px-3 py-1 rounded text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${voiceInfo?.running ? 'bg-ide-hover text-ide-text hover:bg-ide-border' : 'bg-ide-accent hover:bg-ide-accent-hover text-white'}`}
                  >
                    {voiceBusy ? t('Starting...') : voiceInfo?.running ? t('Unload Engine') : t('Load Engine')}
                  </button>
                  <p className="text-[11px] text-ide-text-muted">{t('Loading the engine only preloads the model for faster voice input; hold the shortcut to start recording.')}</p>
                  {voiceInfo?.error && <p className="text-[11px] text-ide-danger font-mono break-all select-text">{voiceInfo.error}</p>}
                </div>
                <div className="border-t border-ide-border" />
                <p className="text-[12px] text-ide-text-muted px-1">
                  {t('Hold {key} anywhere to talk; release to finish, text is inserted at the cursor.').replace('{key}', displayLabel(getShortcuts()['voice.input'] ?? 'Ctrl+Space'))}
                </p>
                <div className="flex flex-wrap gap-1.5 px-1 text-[11px] text-ide-text-muted">
                  <span className="px-1.5 py-0.5 rounded bg-ide-hover">{t('AI input')}</span>
                  <span className="px-1.5 py-0.5 rounded bg-ide-hover">{t('Terminal')}</span>
                  <span className="px-1.5 py-0.5 rounded bg-ide-hover">{t('Editor')}</span>
                  <span className="px-1.5 py-0.5 rounded bg-ide-hover">{t('Any text field')}</span>
                </div>
              </div>
            )}

            {activeCategory === 'advanced' && (
              <div className="p-4 flex flex-col">
                {onToggleIdleSound && (
                  <ToggleRow labelKey="Idle Sound" descKey='Play a short "hey" when any session finishes and goes idle. Off by default.'
                    checked={idleSound} onChange={onToggleIdleSound} zone="global" />
                )}
                {onToggleCgEnabled && (
                  <ToggleRow labelKey="CodeGraph" descKey="Code symbol indexing for smart search. Disable to stop the background indexer and file watcher."
                    checked={cgEnabled} onChange={onToggleCgEnabled} zone="global" />
                )}
                {onToggleLspLang && (
                  <>
                    <div className="flex items-center gap-2 mt-3 mb-1">
                      <span className="text-sm font-semibold text-ide-text-muted uppercase tracking-wide">{t('Language Server')}</span>
                      <div className="flex-1 border-t border-ide-border/60" />
                    </div>
                    {onSetLspMultiDef && (
                      <SelectRow labelKey="Multiple Definitions" value={lspMultiDef} onChange={onSetLspMultiDef}
                        options={[
                          { value: 'peek', label: t('List them, let me pick') },
                          { value: 'goto', label: t('Jump to the first') },
                        ]} />
                    )}
                    {onToggleLspIdleKill && (
                      <ToggleRow labelKey="Auto Recycle Idle Server" descKey="Kill the server after 30 min idle. Turn off to keep it running."
                        checked={lspIdleKill} onChange={onToggleLspIdleKill} zone="global" />
                    )}
                    {LSP_SERVERS.map(s => {
                      const on = lspLangs.includes(s.id)
                      const missing = lspStatus?.available?.[s.id] === false
                      const run = lspStatus?.running?.find(r => r.id === s.id)
                      return (
                        <div key={s.id}>
                          <ToggleRow labelKey={s.label}
                            descKey={missing ? (s.installHint ?? 'Server binary not found — install it first.') : undefined}
                            checked={on} onChange={(v) => onToggleLspLang(s.id, v)} zone="global" />
                          {on && !missing && (
                            <div className="flex items-center gap-2 -mt-1 pb-1.5 text-[11px] text-ide-text-muted">
                              <span className={`w-1.5 h-1.5 rounded-full ${run ? 'bg-ide-success' : 'bg-ide-hover'}`} />
                              <span>{run ? `${t('Running')} · PID ${run.pid}` : t('Not running — starts on first jump')}</span>
                              {run && (
                                <button
                                  onClick={() => window.api.lsp.stop(s.id).then(() => window.api.lsp.status()).then(setLspStatus).catch(() => {})}
                                  className="px-1.5 py-0.5 rounded hover:bg-ide-hover hover:text-ide-text transition-colors"
                                >{t('Stop')}</button>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </>
                )}
              </div>
            )}

            {activeCategory === 'pet' && (
              <div className="p-4 flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => { if (petsDir) window.api.file.openExplorer(petsDir) }}
                      className="flex-1 px-3 py-1.5 text-sm flex items-center gap-2 text-ide-text hover:bg-ide-hover rounded transition-colors"
                    >
                      <FolderOpen className="size-3.5" />
                      <span>{t('Open Pet Folder')}</span>
                    </button>
                    <button
                      onClick={() => handlePetReload()}
                      title={t('Refresh Pets')}
                      className="shrink-0 px-2 py-1.5 text-ide-text-muted hover:bg-ide-hover hover:text-ide-text rounded transition-colors"
                    >
                      <RefreshCw className="size-3.5" />
                    </button>
                  </div>
                  <p className="text-[12px] text-ide-text-muted px-1">{t('Drop a folder into pets/ to add a pet. Recommended: https://petdex.dev/')}</p>
                  <div className="border-t border-ide-border my-1" />
                  <div className="overflow-y-auto max-h-[50vh] -mr-1 pr-1">
                    {petsList.length === 0 ? (
                      <div className="px-3 py-2 text-[12px] text-ide-text-muted">{t('No pets found.')}</div>
                    ) : (
                      petsList.map(p => (
                        <div key={p.id} className="flex items-center gap-2 py-1.5 px-1 rounded hover:bg-ide-hover transition-colors">
                          <button onClick={() => handlePetSelect(p.id)} className="flex items-center gap-2 flex-1 min-w-0 text-left">
                            <span className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${activePetId === p.id ? 'bg-ide-accent border-ide-accent' : 'border-ide-border'}`}>
                              {activePetId === p.id && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                            </span>
                            <span className={`text-sm truncate ${activePetId === p.id ? 'text-ide-text' : 'text-ide-text-muted'}`}>{p.displayName}</span>
                          </button>
                          <button
                            onClick={() => handlePetDelete(p.id)}
                            disabled={petsList.length <= 1}
                            title={t('Delete Pet')}
                            className="shrink-0 p-1 text-ide-text-muted hover:text-ide-danger disabled:opacity-30 disabled:cursor-not-allowed rounded transition-colors"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="border-t border-ide-border" />
                </div>
                <ToggleRow labelKey="Show Pet" descKey="Show the desktop pet." checked={petVisible} onChange={handlePetVisibleToggle} zone="global" compact />
                <ToggleRow labelKey="Pet Listen Claude" descKey="Show the latest Claude reply as a pet bubble." checked={petListenAi} onChange={handlePetListenAiToggle} zone="global" compact />
                <StepperRow labelKey="Pet Scale" descKey="Pet display size."
                  value={Math.round(petScale * 100)} display={`${Math.round(petScale * 100)}%`}
                  onDelta={handlePetScaleDelta} min={Math.round(PET_SCALE_MIN * 100)} max={Math.round(PET_SCALE_MAX * 100)} zone="global" compact />
                <StepperRow labelKey="Pet Frame Rate" descKey="Pet animation speed."
                  value={Math.round(petFrameRate * 100)} display={`${Math.round(petFrameRate * 100)}%`}
                  onDelta={handlePetFrameRateDelta} min={Math.round(PET_FRAME_RATE_MIN * 100)} max={Math.round(PET_FRAME_RATE_MAX * 100)} zone="global" compact />
                <div className="border-t border-ide-border" />
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[12px] text-ide-text-muted">{t('Pet States')}</span>
                    <button
                      onClick={() => window.api.petWin.resetPosition()}
                      title={t('Reset Position')}
                      className="shrink-0 p-1 text-ide-text-muted hover:bg-ide-hover hover:text-ide-text rounded transition-colors"
                    >
                      <RotateCcw className="size-3.5" />
                    </button>
                  </div>
                  {petStateOptions.length === 0 ? (
                    <div className="px-3 py-2 text-[12px] text-ide-text-muted">{t('No pets found.')}</div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1">
                      {PET_LOGICAL_STATES.map(ls => {
                        const rawName = getPetLogicalStateOverride(ls) ?? DEFAULT_PET_LOGICAL_STATE[ls]
                        const resolved = resolveStateName(ls)
                        const st = activePetManifest?.states[resolved] ?? activePetManifest?.states['idle'] ?? (activePetManifest ? Object.values(activePetManifest.states)[0] : undefined)
                        const maxFrames = Math.max(st?.frames ?? 1, 8)
                        const frames = getPetLogicalFramesOverride(ls) ?? st?.frames ?? maxFrames
                        const isEmpty = rawName === ''
                        const options = ls === 'idle' ? petStateOptions : [{ value: '', label: '—' }, ...petStateOptions]
                        return (
                          <SelectRow
                            key={ls}
                            labelKey={PET_LOGICAL_LABEL[ls]}
                            value={rawName}
                            options={options}
                            onChange={(v) => setPetLogicalState(ls, v)}
                            maxFrames={isEmpty ? undefined : maxFrames}
                            frames={isEmpty ? undefined : frames}
                            onFramesChange={isEmpty ? undefined : (n) => setPetLogicalFrames(ls, n)}
                          />
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalOverlay>
  )
}

export default AppearancePanel
