import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PetDispatchState, PetManifest, PetListResult, PetWinRect } from '@shared/types'
import { PetSprite } from './PetSprite'
import { injectPetKeyframes } from './keyframes'
import { resolveStateName, type PetLogicalState, TRANSIENT_LOGICAL_STATES } from './stateMap'
export type { PetLogicalState }
import { loadKeypadItems, type KeypadItem } from '../keypadItems'
import { ADD_ANNOTATION_EVENT, BTW_REPLY_EVENT, PET_OUTSIDE_CLICK_EVENT } from '../vibeEvents'
import { getPetScale, getPetVisible, onPetPrefsChanged, getPetFrameRate, getPetLogicalFramesOverride, getPetLogicalStateOverride, getPetListenAi } from './petSettings'
import { AiReplyBubble } from './AiReplyBubble'
import { DispatchHud } from './DispatchHud'
import { QuickPanel } from './QuickPanel'
import { addInterjectRecord, loadInterjectRecords, removeInterjectRecord, setInterjectReply, type InterjectRecord } from './interjectHistory'

const QUICK_W = 440
const AI_REPLY_W = 320

export interface PetWindowBridge {
  sendLine(text: string): void
  getInput(): Promise<string>
  openKeypadConfig(): void
  dispatchSend(text: string): void
  dispatchFocus(disabledCwds: string[]): void
}

export function DesktopPet({ logicalState, activeSessionId, activeSessionCwd, sessions, aiConfigDir, dispatch, bridge }: {
  logicalState: PetLogicalState
  activeSessionId: string | null
  activeSessionCwd: string | null
  sessions: { id: string; cwd: string; kind?: string }[]
  aiConfigDir?: string
  dispatch?: PetDispatchState
  bridge: PetWindowBridge
}) {
  const [manifest, setManifest] = useState<PetManifest | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [scale, setScale] = useState(() => getPetScale())
  const [visible, setVisible] = useState(() => getPetVisible())
  const [popupOpen, setPopupOpen] = useState(false)
  const [popupAbove, setPopupAbove] = useState(true)
  const [bubbleAlign, setBubbleAlign] = useState<'default' | 'left' | 'right'>('default')
  const [btwDraft, setBtwDraft] = useState('')
  const [interjectDraft, setInterjectDraft] = useState('')
  const [interjectRefs, setInterjectRefs] = useState<string[]>([])
  const [agentDraft, setAgentDraft] = useState('')
  const activeKind = sessions.find(s => s.id === activeSessionId)?.kind
  const [keypadItems, setKeypadItems] = useState<ReturnType<typeof loadKeypadItems>>([])
  const [, setConfigTick] = useState(0)
  const [frameRate, setFrameRate] = useState(() => getPetFrameRate())
  const [transientState, setTransientState] = useState<PetLogicalState | null>(null)
  const [listenAi, setListenAi] = useState(() => getPetListenAi())
  const [aiBubbleOpen, setAiBubbleOpen] = useState(false)
  const [hudOpen, setHudOpen] = useState(false)
  const [latestReply, setLatestReply] = useState<{ messageId: string; text: string } | null>(null)
  const [interjectRecords, setInterjectRecords] = useState<InterjectRecord[]>(() => activeSessionId ? loadInterjectRecords(activeSessionId) : [])
  const [dragDir, setDragDir] = useState<'left' | 'right' | null>(null)

  const wrapperRef = useRef<HTMLDivElement>(null)
  const agentInputRef = useRef<HTMLTextAreaElement>(null)
  const btwInputRef = useRef<HTMLTextAreaElement>(null)
  const interjectInputRef = useRef<HTMLTextAreaElement>(null)
  const dragRef = useRef<{ pointerId: number; rect: DOMRect } | null>(null)
  const singleClickTimerRef = useRef<ReturnType<typeof setTimeout>>()
  const transientTimerRef = useRef<ReturnType<typeof setTimeout>>()
  const lastShownReplyIdRef = useRef<string | null>(null)
  const pendingBtwRecordRef = useRef<{ sessionId: string; id: string } | null>(null)

  // 加载 active manifest + 订阅 PET_CHANGED（设置里切换/删除后热重载）
  useEffect(() => {
    let cancelled = false
    const reload = async () => {
      const r: PetListResult = await window.api.pet.list()
      if (cancelled) return
      setManifest(r.pets.find(p => p.id === r.activeId) ?? r.pets[0] ?? null)
    }
    reload()
    const handler = () => { reload() }
    window.api.pet.onChanged(handler)
    return () => { cancelled = true; window.api.pet.removeChangedListener(handler) }
  }, [])

  // manifest 变化时注入对应 keyframes
  useEffect(() => {
    if (manifest) injectPetKeyframes(manifest)
  }, [manifest])

  useEffect(() => {
    return () => {
      clearTimeout(singleClickTimerRef.current)
      clearTimeout(transientTimerRef.current)
    }
  }, [])

  useEffect(() => {
    setInterjectRecords(activeSessionId ? loadInterjectRecords(activeSessionId) : [])
  }, [activeSessionId])

  // 订阅偏好变化（缩放/可见性/状态→row 配置）
  useEffect(() => onPetPrefsChanged(() => {
    setScale(getPetScale())
    setVisible(getPetVisible())
    setFrameRate(getPetFrameRate())
    setConfigTick(v => v + 1)
    setListenAi(getPetListenAi())
  }), [])

  const sendLine = useCallback((text: string) => {
    bridge.sendLine(text)
  }, [bridge])

  // 中间栏 AI 输入框的草稿（跨窗口异步取，取回来时目标输入框已有内容则不覆盖）
  const fillDraftFromCenter = useCallback((apply: (text: string) => void) => {
    bridge.getInput().then((v) => {
      const text = (v || '').trim()
      if (text) apply(text)
    }).catch(() => {})
  }, [bridge])

  const triggerTransient = useCallback((state: PetLogicalState) => {
    if (!TRANSIENT_LOGICAL_STATES.includes(state)) return
    if (getPetLogicalStateOverride(state) === '') return
    setTransientState(state)
    clearTimeout(transientTimerRef.current)
    const st = manifest?.states[resolveStateName(state)]
    const dur = st ? (st.frameDurationMs ?? manifest?.frameDurationMs ?? 183) * (st.frames ?? 1) / frameRate : 2000
    transientTimerRef.current = setTimeout(() => setTransientState(null), Math.max(dur, 400))
  }, [manifest, frameRate])

  // AI 回复监听：只对当前目录（activeSessionCwd）的会话初始化回复游标，
  // 目录切换时重建，避免为无关目录的会话维护游标
  useEffect(() => {
    if (!listenAi) return
    const targets = activeSessionCwd ? sessions.filter(s => s.cwd === activeSessionCwd) : sessions
    for (const s of targets) {
      window.api.ai.initReplyCursor(s.id, s.cwd, aiConfigDir).catch(() => {})
    }
    return () => {
      for (const s of targets) window.api.ai.stopReplyCursor(s.id)
    }
  }, [listenAi, sessions, activeSessionCwd, aiConfigDir])

  useEffect(() => {
    if (!listenAi) return
    const handler = window.api.ai.onReply((r) => {
      if (!r?.text || r.messageId === lastShownReplyIdRef.current) return
      lastShownReplyIdRef.current = r.messageId
      setLatestReply({ messageId: r.messageId, text: r.text })
      setPopupOpen(false)
      setAiBubbleOpen(true)
    })
    return () => window.api.ai.removeReplyListener(handler)
  }, [listenAi])


  // 气泡贴边判定：容器自身 clamp 到窗口内两侧时贴边，居中时回 default
  const alignFor = useCallback((cardW: number) => {
    const el = wrapperRef.current
    if (!el) return 'default' as const
    const rect = el.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const left = cx - cardW / 2
    const right = cx + cardW / 2
    if (left < 8) return 'left' as const
    if (right > window.innerWidth - 8) return 'right' as const
    return 'default' as const
  }, [])

  const handlePetClick = useCallback((rect: DOMRect) => {
    if (singleClickTimerRef.current) {
      clearTimeout(singleClickTimerRef.current)
      singleClickTimerRef.current = undefined
      setPopupOpen(false)
      setAiBubbleOpen(false)
      setHudOpen(false)
      triggerTransient('doubleTap')
      return
    }
    singleClickTimerRef.current = setTimeout(() => {
      singleClickTimerRef.current = undefined
      setKeypadItems(loadKeypadItems())
      setPopupAbove(rect.top > window.innerHeight - rect.bottom)
      setAiBubbleOpen(false)
      setHudOpen(false)
      setPopupOpen(!popupOpen)
    }, 300)
  }, [triggerTransient, popupOpen, activeKind])

  // 拖拽由主进程按屏幕坐标驱动（支持跨显示器）；渲染层只区分点击/拖动
  const finishDrag = useCallback(() => {
    const d = dragRef.current
    if (!d) return
    dragRef.current = null
    void window.api.petWin.drag('end').then((res) => {
      setDragDir(null)
      if (res?.moved) return
      handlePetClick(d.rect)
    })
  }, [handlePetClick])

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return
    const el = e.currentTarget as HTMLElement
    const rect = el.getBoundingClientRect()
    dragRef.current = { pointerId: e.pointerId, rect }
    try { el.setPointerCapture(e.pointerId) } catch {}
    void window.api.petWin.drag('start', { x: rect.x, y: rect.y })
  }, [])

  // 窗口跨屏搬移/改变大小时可能丢 pointer capture，松手事件落到页面而非精灵上
  useEffect(() => {
    const handler = () => finishDrag()
    window.addEventListener('pointerup', handler)
    window.addEventListener('pointercancel', handler)
    return () => {
      window.removeEventListener('pointerup', handler)
      window.removeEventListener('pointercancel', handler)
    }
  }, [finishDrag])

  useEffect(() => {
    const h = window.api.petWin.onSpritePos((p) => setPos({ left: p.x, top: p.y }))
    return () => window.api.petWin.removeSpritePosListener(h)
  }, [])

  useEffect(() => {
    const h = window.api.petWin.onDragState((state) => {
      setDragDir(state.dir)
      if (state.moved) {
        setPopupOpen(false)
        setHudOpen(false)
        setAiBubbleOpen(false)
      }
    })
    return () => window.api.petWin.removeDragStateListener(h)
  }, [])

  // 可点击矩形 + 精灵矩形上报给主进程（透明窗口靠它决定穿透与窗口尺寸）。next frame 上报，
  // 等 textarea 自增高、气泡内容渲染完，避免命中区比实际气泡小
  const reportLayout = useCallback(() => {
    const root = wrapperRef.current
    if (!root) return
    const rects: PetWinRect[] = []
    root.querySelectorAll('.desktop-pet__hitarea, .desktop-pet__quick, .desktop-pet__ai-reply, .desktop-pet__hud, .vibe-ui').forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) rects.push({ x: r.x, y: r.y, w: r.width, h: r.height })
    })
    const sr = (root.querySelector('.desktop-pet__hitarea') as HTMLElement | null)?.getBoundingClientRect()
    window.api.petWin.reportLayout({
      hits: rects,
      sprite: sr && sr.width > 0 && sr.height > 0 ? { x: sr.x, y: sr.y, w: sr.width, h: sr.height } : null,
      hud: hudOpen,
      quick: popupOpen
    })
  }, [hudOpen, popupOpen])

  useEffect(() => {
    const id = requestAnimationFrame(reportLayout)
    return () => cancelAnimationFrame(id)
  })

  useEffect(() => {
    const h = window.api.petWin.onResetPos(() => setPos(null))
    return () => window.api.petWin.removeResetPosListener(h)
  }, [])

  const onContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    if (hudOpen) {
      agentInputRef.current?.focus({ preventScroll: true })
      return
    }
    setPopupOpen(false)
    setAiBubbleOpen(false)
    fillDraftFromCenter(text => setAgentDraft(prev => prev.trim() ? prev : text))
    setHudOpen(true)
  }, [hudOpen, fillDraftFromCenter])

  // 浮层共用一套贴边判定（左键双栏面板 340，右栏 HUD 340，AI 回复 320）
  useEffect(() => {
    if (hudOpen) setBubbleAlign(alignFor(340))
    else if (popupOpen) setBubbleAlign(alignFor(QUICK_W))
    else if (aiBubbleOpen && latestReply) setBubbleAlign(alignFor(AI_REPLY_W))
  }, [hudOpen, popupOpen, aiBubbleOpen, latestReply, alignFor, pos])

  const recordBtw = useCallback((text: string) => {
    if (activeKind !== 'gui' || !activeSessionId) return
    const added = addInterjectRecord(activeSessionId, text.replace(/^\s*\/btw\b\s*/i, ''))
    setInterjectRecords(added.records)
    if (added.id) pendingBtwRecordRef.current = { sessionId: activeSessionId, id: added.id }
  }, [activeKind, activeSessionId])

  const sendBtwInput = useCallback(() => {
    const text = btwDraft.replace(/^\s*\/btw\b\s*/i, '').trim()
    if (!text) return
    bridge.sendLine(`/btw ${text}`)
    recordBtw(text)
    triggerTransient('sendMessage')
    setBtwDraft('')
    setPopupOpen(false)
  }, [btwDraft, recordBtw, triggerTransient, bridge])

  const sendInterject = useCallback(() => {
    const text = interjectDraft.trim()
    const refsPart = interjectRefs.join('; ')
    const merged = refsPart ? (text ? refsPart + '\n' + text : refsPart) : text
    if (!merged) return
    const rawBtw = /^\s*\/btw\b/i.test(text)
    bridge.sendLine(merged)
    if (rawBtw) recordBtw(text)
    triggerTransient('sendMessage')
    setInterjectDraft('')
    setInterjectRefs([])
    setPopupOpen(false)
  }, [interjectDraft, interjectRefs, recordBtw, triggerTransient, bridge])

  const sendAgent = useCallback(() => {
    const text = agentDraft.trim()
    if (!text) return
    bridge.dispatchSend(text)
    triggerTransient('sendMessage')
    setAgentDraft('')
  }, [agentDraft, triggerTransient, bridge])

  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent).detail as { pending?: boolean; text?: string | null; error?: string }
      const stamp = `btw-${Date.now()}`
      if (d.pending) {
        setLatestReply({ messageId: `${stamp}-pending`, text: '旁路提问思考中…' })
      } else {
        const reply = d.error ? `⚠️ ${d.error}` : (d.text || '').trim() || '（无回答）'
        setLatestReply({ messageId: stamp, text: reply })
        const pending = pendingBtwRecordRef.current
        if (pending) {
          pendingBtwRecordRef.current = null
          const next = setInterjectReply(pending.sessionId, pending.id, reply)
          if (pending.sessionId === activeSessionId) setInterjectRecords(next)
        }
      }
      setAiBubbleOpen(true)
    }
    window.addEventListener(BTW_REPLY_EVENT, handler)
    return () => window.removeEventListener(BTW_REPLY_EVENT, handler)
  }, [activeSessionId])

  useEffect(() => {
    if (!hudOpen && !popupOpen) return
    const id = requestAnimationFrame(() => {
      const el = hudOpen ? agentInputRef.current : interjectInputRef.current
      if (!el) return
      el.focus({ preventScroll: true })
      el.selectionStart = el.selectionEnd = el.value.length
    })
    return () => cancelAnimationFrame(id)
  }, [hudOpen, popupOpen])

  const closeBubbles = useCallback(() => {
    setPopupOpen(false)
    setHudOpen(false)
    setAiBubbleOpen(false)
  }, [])

  // 独立窗口内的点击全部落在 wrapper 内（其余区域点击穿透），窗口外点击靠主窗口转发 + 失焦收起
  useEffect(() => {
    if (!popupOpen && !aiBubbleOpen && !hudOpen) return
    window.addEventListener('blur', closeBubbles)
    window.addEventListener(PET_OUTSIDE_CLICK_EVENT, closeBubbles)
    return () => {
      window.removeEventListener('blur', closeBubbles)
      window.removeEventListener(PET_OUTSIDE_CLICK_EVENT, closeBubbles)
    }
  }, [popupOpen, aiBubbleOpen, hudOpen, closeBubbles])

  useLayoutEffect(() => {
    if (!popupOpen && !aiBubbleOpen && !hudOpen) return
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      setPopupOpen(false)
      setAiBubbleOpen(false)
      setHudOpen(false)
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [popupOpen, aiBubbleOpen, hudOpen])

  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent).detail as { rel: string; start?: number; end?: number }
      const ref = (d.start != null && d.end != null)
        ? (d.start === d.end ? `@${d.rel}:${d.start}` : `@${d.rel}:${d.start}-${d.end}`)
        : `@${d.rel}`
      setInterjectRefs(prev => prev.includes(ref) ? prev : [...prev, ref])
      fillDraftFromCenter(text => setInterjectDraft(prev => prev.trim() ? prev : text))
      setKeypadItems(loadKeypadItems())
      const rect = wrapperRef.current?.getBoundingClientRect()
      if (rect) setPopupAbove(rect.top > window.innerHeight - rect.bottom)
      setHudOpen(false)
      setAiBubbleOpen(false)
      setPopupOpen(true)
    }
    window.addEventListener(ADD_ANNOTATION_EVENT, handler)
    return () => window.removeEventListener(ADD_ANNOTATION_EVENT, handler)
  }, [fillDraftFromCenter])

  useEffect(() => {
    const els = [
      hudOpen ? agentInputRef.current : null,
      popupOpen && activeKind === 'gui' ? btwInputRef.current : null,
      popupOpen ? interjectInputRef.current : null,
    ].filter((el): el is HTMLTextAreaElement => !!el)
    for (const el of new Set(els)) {
      el.style.height = 'auto'
      const maxH = el === agentInputRef.current ? Math.min(140, window.innerHeight * 0.4) : 120
      const h = el.scrollHeight
      el.style.height = Math.min(h, maxH) + 'px'
      el.style.overflowY = h > maxH ? '' : 'hidden'
    }
  }, [agentDraft, btwDraft, interjectDraft, hudOpen, popupOpen, activeKind])

  const handleKeyItem = useCallback((k: KeypadItem) => {
    const btw = k.mode === 'btw' && activeKind === 'gui'
    sendLine(btw ? `/btw ${k.text}` : k.text)
    if (btw) recordBtw(k.text)
    setPopupOpen(false)
  }, [activeKind, sendLine, recordBtw])

  const previewReply = useCallback((record: InterjectRecord) => {
    if (!record.reply) return
    setLatestReply({ messageId: `history-${record.id}`, text: record.reply })
    setAiBubbleOpen(true)
    setPopupOpen(false)
  }, [])

  if (!manifest) return null

  const effectiveLogicalState = transientState ?? logicalState
  const stateName = dragDir
    ? (dragDir === 'right' ? 'running-right' : 'running-left')
    : resolveStateName(effectiveLogicalState)
  const stateFrames = manifest.states[stateName]?.frames ?? 1
  const frames = dragDir ? stateFrames : getPetLogicalFramesOverride(effectiveLogicalState) ?? stateFrames
  const wrapperStyle: React.CSSProperties = pos
    ? { left: pos.left, top: pos.top }
    : { left: 8, bottom: 8 }
  const hudBelow = !!pos && pos.top < window.innerHeight / 2

  return (
    <div className="desktop-pet__wrapper" ref={wrapperRef} style={wrapperStyle}>
      {visible && (
        <div
          className="desktop-pet__hitarea"
          onPointerDown={onPointerDown}
          onPointerUp={finishDrag}
          onContextMenu={onContextMenu}
        >
          <PetSprite manifest={manifest} stateName={stateName} scale={scale} frameRate={frameRate} frames={frames} />
        </div>
      )}
      {popupOpen && (
        <QuickPanel
          items={keypadItems}
          activeKind={activeKind}
          records={interjectRecords}
          btwDraft={btwDraft}
          onBtwDraftChange={setBtwDraft}
          onSendBtw={sendBtwInput}
          btwInputRef={btwInputRef}
          interjectDraft={interjectDraft}
          onInterjectDraftChange={setInterjectDraft}
          onSendInterject={sendInterject}
          interjectInputRef={interjectInputRef}
          interjectRefs={interjectRefs}
          onRemoveRef={(ref) => setInterjectRefs(prev => prev.filter(r => r !== ref))}
          onKeyItem={handleKeyItem}
          onPreviewReply={previewReply}
          onRemoveRecord={(id) => { if (activeSessionId) setInterjectRecords(removeInterjectRecord(activeSessionId, id)) }}
          onOpenConfig={() => { setPopupOpen(false); bridge.openKeypadConfig() }}
          above={popupAbove}
          align={bubbleAlign}
        />
      )}
      {visible && (
        <DispatchHud
          dispatch={dispatch}
          align={bubbleAlign === 'default' ? 'center' : bubbleAlign}
          below={hudBelow}
          open={hudOpen}
          draft={agentDraft}
          onDraftChange={setAgentDraft}
          onSend={sendAgent}
          inputRef={agentInputRef}
          onLayoutChange={reportLayout}
          onFocusChange={(disabledCwds) => bridge.dispatchFocus(disabledCwds)}
        />
      )}
      {visible && activeSessionId && aiBubbleOpen && latestReply && (
        <AiReplyBubble text={latestReply.text} align={bubbleAlign === 'default' ? 'center' : bubbleAlign} />
      )}
    </div>
  )
}
