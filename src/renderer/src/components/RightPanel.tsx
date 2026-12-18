import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { FolderOpen, Clock } from 'lucide-react'
import { useI18n } from '../i18n'

import GitTab from './GitTab'
import AuxTab from './AuxTab'
import FileTab from './FileTab'
import { FileIcon } from './FileIcons'
import { baseName } from '../fileTabs'
import { ModalOverlay } from './ModalOverlay'
import { hasExternalFileDrag, droppedFilePaths, copyExternalFilesInto } from '../utils/fileDrop'
import { PanelGitIcon, PanelDirIcon } from '../panelIcons'
import GameLauncher from './GameLauncher'
import BrowserView, { BrowserViewHandle } from './BrowserView'
import { getShortcuts, eventMatchesBinding } from '../shortcuts'
import { AuxTerminalTab, RecentFileEntry } from '@shared/types'

interface RightPanelProps {
  workspacePath: string | null
  onEnsureSession?: () => void
  onFileSelect?: (filePath: string, isStaged: boolean, commitHash: string | undefined, fullPath: string | undefined, gitStats: { additions: number; deletions: number }) => void
  refreshKey?: number
  onOpenFileFromRightTerminal?: (fullPath: string, lineNumber?: number) => void
  onOpenFileFromSearch?: (fullPath: string, lineNumber?: number) => void
  rightTerminalSessions?: Record<string, AuxTerminalTab[]>
  activeSessionId?: string | null
  onCreateRightTerminal?: (sessionId: string, cwd?: string, launchCommand?: string) => void
  onCloseRightTerminal?: (sessionId: string) => void
  activeAuxIndex?: Record<string, number>
  onCloseAuxTerminal?: (sessionId: string, tabId: string) => void
  onSelectAuxTab?: (sessionId: string, index: number) => void
  onSplitAuxTerminal?: (sessionId: string, tabIndex: number) => void
  onResizeAuxSplit?: (sessionId: string, tabId: string, sizes: number[]) => void
  clearAuxBufferTrigger?: { sid: string; n: number }

  onOpenFileFromExplorer?: (fullPath: string) => void
  onFileDeleted?: (fullPath: string) => void
  onCompareWithCurrent?: (fullPath: string) => void
  currentEditFilePath?: string | null
  onPreviewMarkdown?: (fullPath: string, fileName: string) => void
  onPreviewImage?: (fullPath: string, fileName: string) => void
  onOpenFileInBrowser?: (fullPath: string) => void
  onDiffScroll?: (delta: number) => void
  onHunkNav?: () => void
  capsuleTabs?: boolean
  onToggleCapsuleTabs?: () => void
  navigateToFilePayload?: { trigger: number; filePath: string } | null
  onNavigateToFile?: (filePath: string) => void
  onExploreNode?: (node: any) => void
  lineHistoryPayload?: { filePath: string; lineNumber: number; rev?: string; staged?: boolean } | null
  brushActive?: boolean
  sessionWorktreeNav: Record<string, { originalPath: string; worktreePath: string; originalBranch: string }>
  onWorktreeNavChange: React.Dispatch<React.SetStateAction<Record<string, { originalPath: string; worktreePath: string; originalBranch: string }>>>
  sessionSubmoduleNav: Record<string, { originalPath: string; submodulePath: string; submoduleName: string }>
  onSubmoduleNavChange: React.Dispatch<React.SetStateAction<Record<string, { originalPath: string; submodulePath: string; submoduleName: string }>>>
  browserDocked?: boolean
  browserVisible?: boolean
  browserDockNonce?: number
  browserViewRef?: React.MutableRefObject<BrowserViewHandle | null>
  onBrowserBack?: () => void
  onBrowserAnnotate?: (line: string) => void
  onBrowserToggleDock?: () => void
  panelWide?: boolean
  panelWidth?: number
  contentOverlay?: React.ReactNode
  contentOverlayKind?: 'files' | 'graph' | null
  onOpenBrowser?: () => void
  onOpenSessionHistory?: () => void
  recentFiles?: RecentFileEntry[]
  onOpenRecent?: (fullPath: string, lineNumber?: number) => void
}

type GitSection = 'git' | 'terminal' | 'file' | 'game'

// 停靠覆盖层（网状会话 / 网页调试）：整栏铺满，卡片外框与右栏内容区同一套
const DOCK_SHELL_CLS = 'absolute inset-0 z-30 flex flex-col px-1 pt-0.5 pb-2'
const DOCK_CARD_CLS = 'flex-1 min-h-0 flex flex-col bg-ide-sidebar border border-ide-border rounded-lg overflow-hidden right-panel__content'

const ALL_SECTIONS: GitSection[] = ['file', 'git', 'terminal', 'game']

const TAB_DEFS: Record<GitSection, { label: string; icon: React.ReactNode }> = {
  git: {
    label: 'Git',
    icon: <PanelGitIcon className="w-4 h-4" />,
  },
  terminal: {
    label: 'Aux',
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5">
        <path d="M5,10c-2.8,0-5-2.2-5-5s2.2-5,5-5s5,2.2,5,5c0,0.6-0.4,1-1,1S8,5.6,8,5c0-1.7-1.3-3-3-3S2,3.3,2,5s1.3,3,3,3 c0.6,0,1,0.4,1,1S5.6,10,5,10z" />
        <path d="M19,10c-0.6,0-1-0.4-1-1s0.4-1,1-1c1.7,0,3-1.3,3-3s-1.3-3-3-3s-3,1.3-3,3c0,0.6-0.4,1-1,1s-1-0.4-1-1c0-2.8,2.2-5,5-5 s5,2.2,5,5S21.8,10,19,10z" />
        <path d="M5,24c-2.8,0-5-2.2-5-5s2.2-5,5-5c0.6,0,1,0.4,1,1s-0.4,1-1,1c-1.7,0-3,1.3-3,3s1.3,3,3,3s3-1.3,3-3c0-0.6,0.4-1,1-1 s1,0.4,1,1C10,21.8,7.8,24,5,24z" />
        <path d="M19,24c-2.8,0-5-2.2-5-5c0-0.6,0.4-1,1-1s1,0.4,1,1c0,1.7,1.3,3,3,3s3-1.3,3-3s-1.3-3-3-3c-0.6,0-1-0.4-1-1s0.4-1,1-1 c2.8,0,5,2.2,5,5S21.8,24,19,24z" />
        <path d="M9,20c-0.6,0-1-0.4-1-1V5c0-0.6,0.4-1,1-1s1,0.4,1,1v14C10,19.6,9.6,20,9,20z" />
        <path d="M15,20c-0.6,0-1-0.4-1-1V5c0-0.6,0.4-1,1-1s1,0.4,1,1v14C16,19.6,15.6,20,15,20z" />
        <path d="M19,10H5c-0.6,0-1-0.4-1-1s0.4-1,1-1h14c0.6,0,1,0.4,1,1S19.6,10,19,10z" />
        <path d="M19,16H5c-0.6,0-1-0.4-1-1s0.4-1,1-1h14c0.6,0,1,0.4,1,1S19.6,16,19,16z" />
      </svg>
    ),
  },
  file: {
    label: 'Dir',
    icon: <PanelDirIcon className="w-4 h-4" />,
  },
  game: {
    label: 'Nga',
    icon: (
      <svg viewBox="0 0 100 100" fill="currentColor" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke" className="w-[17px] h-[17px]">
        <path d="M50.3,87.7c-1.1,0-2.2-0.3-3.1-1l-10.1-7c-0.8-0.5-1.8-0.6-2.6-0.1l-8.8,5.2c-1.7,1-3.7,1-5.5,0c-1.7-1-2.7-2.7-2.7-4.7 V43.9c0-17.9,14.6-32.5,32.5-32.5s32.5,14.6,32.5,32.5v36.4c0,2-1,3.7-2.7,4.7c-1.7,1-3.7,1-5.4,0l-8.9-5.2 c-0.8-0.5-1.9-0.4-2.7,0.1l-9.3,6.8C52.5,87.4,51.4,87.7,50.3,87.7z M35.7,76.4c1.1,0,2.2,0.3,3.1,1l10.1,7c0.9,0.6,2,0.6,2.8,0 l9.3-6.8c1.7-1.3,4.1-1.4,6-0.3l8.9,5.2l0,0c0.8,0.4,1.7,0.4,2.4,0c0.8-0.4,1.2-1.2,1.2-2.1V43.9c0-16.3-13.2-29.5-29.5-29.5 S20.5,27.6,20.5,43.9v36.4c0,0.9,0.5,1.7,1.2,2.1c0.8,0.4,1.7,0.4,2.4,0l8.8-5.2C33.8,76.6,34.7,76.4,35.7,76.4z M35.9,54.1 c-4.9,0-8.8-4-8.8-8.8c0-4.9,4-8.8,8.8-8.8s8.8,4,8.8,8.8C44.7,50.1,40.7,54.1,35.9,54.1z M35.9,39.5c-3.2,0-5.8,2.6-5.8,5.8 c0,3.2,2.6,5.8,5.8,5.8s5.8-2.6,5.8-5.8C41.7,42.1,39.1,39.5,35.9,39.5z M64.3,54.1c-4.9,0-8.8-4-8.8-8.8c0-4.9,4-8.8,8.8-8.8 s8.8,4,8.8,8.8C73.1,50.1,69.2,54.1,64.3,54.1z M64.3,39.5c-3.2,0-5.8,2.6-5.8,5.8c0,3.2,2.6,5.8,5.8,5.8s5.8-2.6,5.8-5.8 C70.1,42.1,67.5,39.5,64.3,39.5z M32.4,30.6c0.1-0.1,5.8-7.2,13.8-7.7c0.8,0,1.5-0.8,1.4-1.6c0-0.8-0.7-1.4-1.6-1.4 c-9.3,0.5-15.7,8.5-16,8.8c-0.5,0.6-0.4,1.6,0.2,2.1c0.3,0.2,0.6,0.3,0.9,0.3C31.7,31.1,32.1,30.9,32.4,30.6z" />
      </svg>
    ),
  },
}

// ── localStorage helpers ──

function loadTabOrder(): GitSection[] {
  try {
    const raw = localStorage.getItem('vibe-ide-right-tab-order')
    if (raw) {
      const arr = JSON.parse(raw) as GitSection[]
      if (Array.isArray(arr) && arr.length > 0 && arr.every(s => ALL_SECTIONS.includes(s))) {
        const missing = ALL_SECTIONS.filter(s => !arr.includes(s))
        if (missing.length > 0) {
          const merged = [...arr, ...missing]
          saveTabOrder(merged)
          return merged
        }
        return arr
      }
    }
  } catch {}
  return [...ALL_SECTIONS]
}

function saveTabOrder(order: GitSection[]) {
  try { localStorage.setItem('vibe-ide-right-tab-order', JSON.stringify(order)) } catch {}
}

const DEFAULT_VISIBLE_TABS: Record<GitSection, boolean> = { git: true, terminal: true, file: true, game: true }

// ── Context Menu ──

function ContextMenu({
  x, y, visibleTabs, onToggle, onClose,
  capsuleTabs, onToggleCapsuleTabs,
}: {
  x: number; y: number;
  visibleTabs: Record<GitSection, boolean>;
  onToggle: (s: GitSection) => void;
  onClose: () => void;
  capsuleTabs?: boolean;
  onToggleCapsuleTabs?: () => void;
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handle = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    // delay so the right-click that opened it doesn't immediately close it
    const timer = setTimeout(() => document.addEventListener('mousedown', handle), 0)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mousedown', handle)
    }
  }, [onClose])

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [onClose])

  // clamp to viewport
  const style: React.CSSProperties = {
    position: 'fixed',
    left: Math.min(x, window.innerWidth - 180),
    top: Math.min(y, window.innerHeight - 180),
    zIndex: 100,
  }

  return (
    <div
      ref={ref}
      style={style}
      className="bg-ide-sidebar border border-ide-border rounded-md shadow-2xl py-1 min-w-[160px]"
    >
      {(() => {
        const visibleCount = Object.values(visibleTabs).filter(Boolean).length
        return ALL_SECTIONS.map(s => {
          const visible = visibleTabs[s]
          const def = TAB_DEFS[s]
          const isLast = visible && visibleCount === 1
          return (
          <button
            key={s}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-ide-text hover:bg-ide-hover transition-colors"
            onClick={() => {
              if (isLast) return
              onToggle(s)
            }}
          >
            <span className={`w-4 h-4 flex items-center justify-center ${visible ? 'text-ide-text' : 'text-ide-text-muted/30'}`}>
              {visible ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5 opacity-30" />
              )}
            </span>
            <span className="text-ide-text-muted">{def.icon}</span>
            <span>{def.label}</span>
          </button>
        )
      })})()}
      {onToggleCapsuleTabs && (
        <>
          <div className="border-t border-ide-border my-1" />
          <button
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-ide-text hover:bg-ide-hover transition-colors"
            onClick={() => onToggleCapsuleTabs()}
          >
            <span className="w-4 h-4 flex items-center justify-center text-ide-text">
              {capsuleTabs ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5 opacity-30" />
              )}
            </span>
            <span>{t('Capsule Tabs')}</span>
          </button>
        </>
      )}
    </div>
  )
}

// ── Tab Bar ──

function TabBar({
  tabs,
  activeSection,
  onSelect,
  visibleTabs,
  onReorder,
  onToggleVisibility,
  capsuleTabs = true,
  onToggleCapsuleTabs,
  divided = false,
  compact = false,
}: {
  tabs: GitSection[]
  activeSection: GitSection
  onSelect: (s: GitSection) => void
  visibleTabs: Record<GitSection, boolean>
  onReorder: (fromSection: GitSection, toSection: GitSection) => void
  onToggleVisibility: (s: GitSection) => void
  capsuleTabs?: boolean
  onToggleCapsuleTabs?: () => void
  divided?: boolean
  compact?: boolean
}) {
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const [dragOverSection, setDragOverSection] = useState<GitSection | null>(null)
  const dragSection = useRef<GitSection | null>(null)

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setContextMenu({ x: e.clientX, y: e.clientY })
  }, [])

  const handleDragStart = useCallback((e: React.DragEvent, section: GitSection) => {
    dragSection.current = section
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', section)
    // 拖拽时降低透明度
    const el = e.currentTarget as HTMLElement
    requestAnimationFrame(() => { el.style.opacity = '0.4' })
  }, [])

  const handleDragEnd = useCallback((e: React.DragEvent) => {
    const el = e.currentTarget as HTMLElement
    el.style.opacity = '1'
    dragSection.current = null
    setDragOverSection(null)
  }, [])

  const handleDragOver = useCallback((e: React.DragEvent, section: GitSection) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dragSection.current && dragSection.current !== section) {
      setDragOverSection(section)
    }
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    // 只在真正离开按钮时清除高亮
    const target = e.currentTarget as HTMLElement
    if (!target.contains(e.relatedTarget as Node)) {
      setDragOverSection(prev => prev === (target as any).__section ? null : prev)
    }
  }, [])

  const handleDrop = useCallback((e: React.DragEvent, targetSection: GitSection) => {
    e.preventDefault()
    const sourceSection = dragSection.current
    setDragOverSection(null)
    dragSection.current = null
    if (!sourceSection || sourceSection === targetSection) return
    onReorder(sourceSection, targetSection)
  }, [onReorder])

  return (
    <div className={`h-9 flex items-center justify-center shrink-0 px-3 right-panel__tab-bar${divided ? ' border-b border-ide-border' : ''}`} onContextMenu={handleContextMenu}>
      {capsuleTabs ? (
        <>
          <div className="flex-1" />
          <div className="flex items-center rounded-lg bg-ide-hover p-0.5">
            {tabs.map(section => {
              const active = section === activeSection
              return (
                <button
                  key={section}
                  className={`flex items-center ${compact ? 'gap-1 px-1.5' : 'gap-1.5 px-3'} py-1 rounded-md text-xs font-medium transition-colors right-panel__tab${active ? ' right-panel__tab--active' : ''} ${
                    active ? 'bg-ide-accent/15 text-ide-accent' : 'text-ide-text-muted hover:text-ide-text'
                  } ${dragOverSection === section ? 'ring-1 ring-ide-accent' : ''}`}
                  onClick={() => onSelect(section)}
                  title={TAB_DEFS[section].label}
                  draggable
                  onDragStart={(e) => handleDragStart(e, section)}
                  onDragEnd={handleDragEnd}
                  onDragOver={(e) => handleDragOver(e, section)}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, section)}
                  ref={(el) => { if (el) (el as any).__section = section }}
                >
                  {TAB_DEFS[section].icon}
                  <span className="whitespace-nowrap" style={{ fontFamily: 'var(--ide-app-name-font)' }}>{TAB_DEFS[section].label}</span>
                </button>
              )
            })}
          </div>
          <div className="flex-1" />
        </>
      ) : (
        <>
        <div className="flex-1" />
        <div className="flex items-center gap-0.5">
            {tabs.map(section => {
              const active = section === activeSection
              return (
                <button
                  key={section}
                  className={`w-7 h-7 flex items-center justify-center rounded transition-colors right-panel__tab${active ? ' right-panel__tab--active' : ''} ${
                    active ? 'text-ide-accent bg-ide-accent/10' : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'
                  } ${dragOverSection === section ? 'ring-1 ring-ide-accent bg-ide-accent/10' : ''}`}
                  onClick={() => onSelect(section)}
                  title={TAB_DEFS[section].label}
                  draggable
                  onDragStart={(e) => handleDragStart(e, section)}
                  onDragEnd={handleDragEnd}
                  onDragOver={(e) => handleDragOver(e, section)}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, section)}
                  ref={(el) => { if (el) (el as any).__section = section }}
                >
                  <span className="scale-100">{TAB_DEFS[section].icon}</span>
                </button>
              )
            })}
          </div>
        <div className="flex-1" />
        </>
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          visibleTabs={visibleTabs}
          onToggle={onToggleVisibility}
          onClose={() => setContextMenu(null)}
          capsuleTabs={capsuleTabs}
          onToggleCapsuleTabs={onToggleCapsuleTabs}
        />
      )}
    </div>
  )
}

function RightPanel({
  workspacePath, onEnsureSession, onFileSelect, refreshKey,
  onOpenFileFromRightTerminal, onOpenFileFromSearch,
  rightTerminalSessions, activeSessionId,
  onCreateRightTerminal, onCloseRightTerminal,
  activeAuxIndex, onCloseAuxTerminal, onSelectAuxTab, onSplitAuxTerminal, onResizeAuxSplit,
  clearAuxBufferTrigger, onOpenFileFromExplorer, onFileDeleted, onCompareWithCurrent, currentEditFilePath, onPreviewMarkdown, onPreviewImage, onOpenFileInBrowser,
  onDiffScroll,
  onHunkNav,
  capsuleTabs = true,
  onToggleCapsuleTabs,
  navigateToFilePayload, onNavigateToFile,
  onExploreNode,
  lineHistoryPayload,
  brushActive,
  sessionWorktreeNav,
  onWorktreeNavChange,
  sessionSubmoduleNav,
  onSubmoduleNavChange,
  browserDocked,
  browserVisible = true,
  browserDockNonce,
  browserViewRef,
  onBrowserBack,
  onBrowserAnnotate,
  onBrowserToggleDock,
  panelWide,
  panelWidth,
  contentOverlay,
  contentOverlayKind,
  onOpenBrowser,
  onOpenSessionHistory,
  recentFiles = [],
  onOpenRecent,
}: RightPanelProps) {
  const { t } = useI18n()
  const [activeSection, setActiveSection] = useState<GitSection>('file')
  // 用户切换面板即视为对该会话的一次操作：恢复出来的 SSH 会话此时才建连接
  const selectSection = useCallback((section: GitSection) => {
    setActiveSection(section)
    onEnsureSession?.()
  }, [onEnsureSession])
  const [tabOrder, setTabOrder] = useState<GitSection[]>(loadTabOrder)
  const [visibleTabs, setVisibleTabs] = useState<Record<GitSection, boolean>>(DEFAULT_VISIBLE_TABS)
  const [fileRefreshKey, setFileRefreshKey] = useState(0)
  const [splitRightWidth, setSplitRightWidth] = useState(240)
  const [splitDragging, setSplitDragging] = useState(false)

  const worktreeNav = activeSessionId ? sessionWorktreeNav[activeSessionId] ?? null : null
  const submoduleNav = activeSessionId ? sessionSubmoduleNav[activeSessionId] ?? null : null
  const effectiveGitPath = submoduleNav?.submodulePath || worktreeNav?.worktreePath || workspacePath
  const auxArr = activeSessionId && rightTerminalSessions ? rightTerminalSessions[activeSessionId] : undefined
  const activeAuxIdx = activeSessionId && activeAuxIndex ? (activeAuxIndex[activeSessionId] ?? 0) : 0
  const activeRightTerminal = auxArr?.[activeAuxIdx]?.terminals?.[0] ?? null

  const visibleList = useMemo(() => tabOrder.filter(s => visibleTabs[s]), [tabOrder, visibleTabs])

  const [externalDrop, setExternalDrop] = useState<{ destDir: string; paths: string[] } | null>(null)
  const externalDragRevealRef = useRef(false)
  const revealFileSection = useCallback(() => {
    setVisibleTabs(prev => prev.file ? prev : { ...prev, file: true })
    selectSection('file')
  }, [selectSection])
  useEffect(() => { externalDragRevealRef.current = false }, [activeSection])
  const handleExternalFilesDrop = useCallback((destDir: string, paths: string[]) => {
    if (!destDir || paths.length === 0) return
    setExternalDrop({ destDir, paths })
  }, [])
  const confirmExternalDrop = useCallback(async () => {
    if (!externalDrop) return
    const pending = externalDrop
    setExternalDrop(null)
    await copyExternalFilesInto(pending.paths, pending.destDir)
    setFileRefreshKey(k => k + 1)
  }, [externalDrop])

  // 分栏右列宽度拖拽（仅本次会话内有效，不持久化）
  const handleSplitResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = splitRightWidth
    const maxW = Math.max(240, ((e.currentTarget as HTMLElement).parentElement?.clientWidth ?? 700) - 240)
    setSplitDragging(true)
    const onMove = (ev: MouseEvent) => {
      setSplitRightWidth(Math.max(200, Math.min(maxW, startW - (ev.clientX - startX))))
    }
    const onUp = () => {
      setSplitDragging(false)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [splitRightWidth])

  // 右栏图层互斥：一次只画一层。absolute 盖住≠隐藏，透明主题下叠层会层层透出串色
  // dockKind 为独占停靠层（browser 盖 graph，同旧 DOM 渲染序）；独占时基础层整体 display:none
  const dockKind: 'browser' | 'graph' | null =
    browserDocked && browserVisible ? 'browser' : contentOverlayKind === 'graph' && contentOverlay ? 'graph' : null
  // 宽栏下右栏统一拆两列：右列固定宽度的树 / 变更 / 终端 / Nga，左列文件预览（四栏布局）
  // 文件落中栏（宽栏是打开后才拖宽的）时不拆，避免预览列空占位
  const splitWide = !!panelWide
    && !dockKind
    && (!!contentOverlay || contentOverlayKind == null)
  // 窄栏文件预览：卡片内嵌独占内容区，四个 tab 区隐藏保活（不再 absolute 叠加）
  const filesNarrow = !!contentOverlay && !splitWide && contentOverlayKind !== 'graph'

  // 切 tab 时聚焦到 tab 内容（search tab 需聚焦到输入框）
  const gitContentRef = useRef<HTMLDivElement>(null)
  const terminalContentRef = useRef<HTMLDivElement>(null)
  const fileContentRef = useRef<HTMLDivElement>(null)
  const gameContentRef = useRef<HTMLDivElement>(null)
  const sectionRefs: Record<GitSection, React.RefObject<HTMLDivElement>> = {
    git: gitContentRef,
    terminal: terminalContentRef,
    file: fileContentRef,
    game: gameContentRef,
  }
  useEffect(() => {
    if (activeSection === 'game') {
      setTimeout(() => {
        const input = gameContentRef.current?.querySelector('input, textarea') as HTMLInputElement | null
        input?.focus()
      })
    } else {
      sectionRefs[activeSection]?.current?.focus({ preventScroll: true })
    }
  }, [activeSection])

  // 切换 visibleTabs 后确保持久化
  const handleToggleVisibility = useCallback((section: GitSection) => {
    setVisibleTabs(prev => {
      const next = { ...prev, [section]: !prev[section] }
      // 至少保留一个可见
      if (!Object.values(next).some(Boolean)) return prev
      return next
    })
  }, [])

  // 拖拽重排
  const handleReorder = useCallback((fromSection: GitSection, toSection: GitSection) => {
    setTabOrder(prev => {
      const fromIdx = prev.indexOf(fromSection)
      const toIdx = prev.indexOf(toSection)
      if (fromIdx === -1 || toIdx === -1) return prev
      const next = [...prev]
      const [moved] = next.splice(fromIdx, 1)
      next.splice(toIdx, 0, moved)
      saveTabOrder(next)
      return next
    })
  }, [])

  // ── 键盘切换 tab（跳过隐藏的）──
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const bindings = getShortcuts()
      if (eventMatchesBinding(e, bindings['panel.tabRight'])) {
        e.preventDefault()
        e.stopImmediatePropagation()
        const idx = visibleList.indexOf(activeSection)
        if (idx !== -1) {
          selectSection(visibleList[(idx + 1) % visibleList.length])
        }
      }
      if (eventMatchesBinding(e, bindings['panel.tabLeft'])) {
        e.preventDefault()
        e.stopImmediatePropagation()
        const idx = visibleList.indexOf(activeSection)
        if (idx !== -1) {
          selectSection(visibleList[(idx - 1 + visibleList.length) % visibleList.length])
        }
      }
      for (let i = 1; i <= 5; i++) {
        if (eventMatchesBinding(e, bindings[`panel.tab${i}`])) {
          e.preventDefault()
          e.stopImmediatePropagation()
          if (visibleList[i - 1]) {
            selectSection(visibleList[i - 1])
          }
        }
      }
    }
    window.addEventListener('keydown', handleKey, true)
    return () => window.removeEventListener('keydown', handleKey, true)
  }, [activeSection, visibleList, selectSection])

  // navigateToFilePayload → 切换到 File 面板
  useEffect(() => {
    if (navigateToFilePayload && navigateToFilePayload.trigger > 0) {
      setVisibleTabs(prev => {
        if (prev['file']) return prev
        const next = { ...prev, file: true }
        return next
      })
      selectSection('file')
    }
  }, [navigateToFilePayload, selectSection])

  // lineHistoryPayload → 切换到 Git 面板
  useEffect(() => {
    if (lineHistoryPayload) {
      setVisibleTabs(prev => {
        if (prev['git']) return prev
        const next = { ...prev, git: true }
        return next
      })
      selectSection('git')
    }
  }, [lineHistoryPayload, selectSection])

  // 浏览器停靠右栏 → 切到 Nga tab 展示覆盖层
  useEffect(() => {
    if (browserDocked && browserVisible && browserDockNonce) {
      setVisibleTabs(prev => {
        if (prev['game']) return prev
        const next = { ...prev, game: true }
        return next
      })
      setActiveSection('game')
    }
  }, [browserDocked, browserVisible, browserDockNonce])

  // 确保 activeSection 始终可见（处理隐藏当前 tab 的情况）
  useEffect(() => {
    if (!visibleTabs[activeSection] && visibleList.length > 0) {
      setActiveSection(visibleList[0])
    }
  }, [visibleTabs, activeSection, visibleList])

  const renderTabBar = (divided = false) => (
    <TabBar
      tabs={visibleList}
      activeSection={activeSection}
      onSelect={selectSection}
      visibleTabs={visibleTabs}
      onReorder={handleReorder}
      onToggleVisibility={handleToggleVisibility}
      capsuleTabs={splitWide ? false : capsuleTabs}
      onToggleCapsuleTabs={onToggleCapsuleTabs}
      divided={divided}
      compact={!!panelWidth && panelWidth < 260}
    />
  )

  if (!workspacePath) {
    return (
      <div className="flex flex-col h-full relative">
        {renderTabBar()}
        <div className={`flex-1 min-h-0 mx-1 mb-1 mt-0.5 bg-ide-sidebar border border-ide-border rounded-lg overflow-hidden flex items-center justify-center right-panel__content`}>
          <span className="text-ide-text-muted text-xs">No active session</span>
        </div>
      </div>
    )
  }

  return (
    <div
      className="flex flex-col h-full right-panel relative"
      onDragOver={(e) => {
        if (!hasExternalFileDrag(e)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer!.dropEffect = 'copy'
        if (!externalDragRevealRef.current) {
          externalDragRevealRef.current = true
          if (activeSection !== 'file') revealFileSection()
        }
      }}
      onDragLeave={(e) => {
        if (!hasExternalFileDrag(e)) return
        if (!e.currentTarget.contains(e.relatedTarget as Node)) externalDragRevealRef.current = false
      }}
      onDrop={(e) => {
        externalDragRevealRef.current = false
        if (!hasExternalFileDrag(e) || !workspacePath) return
        e.preventDefault()
        e.stopPropagation()
        const paths = droppedFilePaths(e)
        if (paths.length > 0) handleExternalFilesDrop(workspacePath, paths)
      }}
    >
      {!splitWide && !dockKind && renderTabBar()}

      <div
        style={{ display: dockKind ? 'none' : undefined }}
        className={`relative flex-1 min-h-0 mx-1 mb-2 mt-0.5 bg-ide-sidebar border border-ide-border rounded-lg overflow-hidden flex right-panel__content ${splitWide ? 'flex-row' : 'flex-col'}${splitDragging ? ' select-none cursor-col-resize' : ''}`}>

      {splitWide && (
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          {contentOverlay ?? (recentFiles.length > 0 ? (
            <div className="flex-1 min-h-0 flex items-center justify-center px-8 py-6 select-none">
              <div className="w-full max-w-[340px] flex flex-col min-h-0">
                <div className="flex items-center gap-1.5 px-2 pb-1.5 text-[11px] text-ide-text-muted">
                  <Clock size={11} />
                  <span>{t('Recently Opened')}</span>
                </div>
                <div className="rounded-lg border border-ide-border bg-ide-bg/30 overflow-y-auto">
                  {recentFiles.map(f => {
                    const name = baseName(f.path)
                    return (
                      <div
                        key={f.path}
                        title={`${f.path}${f.line ? ':' + f.line : ''}`}
                        onClick={() => onOpenRecent?.(f.path, f.line)}
                        className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
                      >
                        <FileIcon name={name} className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate flex-1">{name}</span>
                        {f.line ? <span className="text-[10px] text-ide-accent shrink-0">{f.line}</span> : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-1.5 text-ide-text-muted select-none">
              <FolderOpen className="w-7 h-7 mb-1 opacity-60" strokeWidth={1.5} />
              <span className="text-xs font-medium text-ide-text">{t('Open file')}</span>
              <span className="text-[11px]">{t('Select a file from the workspace tree')}</span>
            </div>
          ))}
        </div>
      )}

      {splitWide && (
        <div
          className="relative z-10 w-px shrink-0 bg-ide-border hover:bg-ide-accent cursor-col-resize transition-colors"
          onMouseDown={handleSplitResizeStart}
        >
          <div className="absolute inset-y-0 -left-2 -right-2" />
        </div>
      )}

      <div className={splitWide ? 'shrink-0 flex flex-col min-h-0' : 'contents'} style={splitWide ? { width: splitRightWidth, maxWidth: 'calc(100% - 200px)' } : undefined}>
      {splitWide && renderTabBar(true)}
      <div ref={gitContentRef} tabIndex={-1} style={{ display: !filesNarrow && activeSection === 'git' ? 'flex' : 'none' }} className="group flex-1 min-h-0 flex flex-col outline-none focus:outline-none">
        <GitTab
          workspacePath={workspacePath}
          effectiveGitPath={effectiveGitPath}
          worktreeNav={worktreeNav}
          submoduleNav={submoduleNav}
          onFileSelect={onFileSelect}
          refreshKey={refreshKey}
          activeSessionId={activeSessionId ?? null}
          isActive={activeSection === 'git'}
          rightTerminalSession={activeRightTerminal}
          onCloseRightTerminal={onCloseRightTerminal}
          onWorktreeNavChange={onWorktreeNavChange}
          onSubmoduleNavChange={onSubmoduleNavChange}
          onDiffScroll={onDiffScroll}
          onHunkNav={onHunkNav}
          onNavigateToFile={onNavigateToFile}
          lineHistoryPayload={lineHistoryPayload}
          brushActive={brushActive}
        />
      </div>

      <div ref={terminalContentRef} tabIndex={-1} style={{ display: !filesNarrow && activeSection === 'terminal' ? 'flex' : 'none' }} className="flex-1 min-h-0 flex flex-col outline-none focus:outline-none">
        <AuxTab
          rightTerminalSessions={rightTerminalSessions ?? {}}
          activeSessionId={activeSessionId ?? null}
          effectiveGitPath={effectiveGitPath}
          worktreeNav={worktreeNav}
          onCreateRightTerminal={onCreateRightTerminal}
          onOpenFileFromRightTerminal={onOpenFileFromRightTerminal}
          isActive={activeSection === 'terminal'}
          clearAuxBufferTrigger={clearAuxBufferTrigger}
          activeAuxIndex={activeAuxIndex ?? {}}
          onCloseAuxTerminal={onCloseAuxTerminal}
          onSelectAuxTab={onSelectAuxTab}
          onSplitAuxTerminal={onSplitAuxTerminal}
          onResizeAuxSplit={onResizeAuxSplit}
        />
      </div>

      <div ref={fileContentRef} tabIndex={-1} style={{ display: !filesNarrow && activeSection === 'file' ? 'flex' : 'none' }} className="flex-1 flex flex-col outline-none focus:outline-none overflow-hidden">
        <FileTab
          workspacePath={workspacePath}
          onOpenFileFromExplorer={onOpenFileFromExplorer}
          onOpenFileAtLine={onOpenFileFromSearch}
          onCompareWithCurrent={onCompareWithCurrent}
          currentEditFilePath={currentEditFilePath}
          onPreviewMarkdown={onPreviewMarkdown}
          onPreviewImage={onPreviewImage}
          onOpenInBrowser={onOpenFileInBrowser}
          refreshKey={fileRefreshKey}
          navigateToFile={navigateToFilePayload}
          onRefresh={() => setFileRefreshKey(k => k + 1)}
          isActive={activeSection === 'file'}
          brushActive={brushActive}
          onExploreNode={onExploreNode}
          onExternalFilesDrop={handleExternalFilesDrop}
          onFileDeleted={onFileDeleted}
        />
      </div>

      <div ref={gameContentRef} tabIndex={-1} style={{ display: !filesNarrow && activeSection === 'game' ? 'flex' : 'none' }} className="flex-1 flex flex-col outline-none focus:outline-none overflow-hidden relative">
        <GameLauncher workspacePath={workspacePath} panelWide={panelWide && !splitWide} onOpenFileFromExplorer={onOpenFileFromExplorer} onPreviewMarkdown={onPreviewMarkdown} onOpenBrowser={onOpenBrowser} onOpenSessionHistory={onOpenSessionHistory} />
      </div>
      </div>

      {/* 窄栏文件预览：内嵌填满内容区（tab 区保活隐藏） */}
      {filesNarrow && (
        <div className="flex-1 min-h-0 flex flex-col">{contentOverlay}</div>
      )}

      </div>

      {/* 独占停靠层（网状会话 / 网页调试）：整栏铺满，与内容区同一套卡片外框；盖 graph 而非并挂 */}
      {dockKind === 'graph' && (
        <div className={DOCK_SHELL_CLS}>
          <div className={DOCK_CARD_CLS}>{contentOverlay}</div>
        </div>
      )}

      {browserDocked && (
        <div className={DOCK_SHELL_CLS} style={browserVisible ? undefined : { display: 'none' }}>
          <div className={DOCK_CARD_CLS}>
            <BrowserView
              ref={browserViewRef ?? undefined}
              docked
              onBack={onBrowserBack ?? (() => {})}
              onAnnotate={onBrowserAnnotate ?? (() => {})}
              onToggleDock={onBrowserToggleDock}
              workspacePath={workspacePath}
            />
          </div>
        </div>
      )}

      {externalDrop && (
        <ModalOverlay onClose={() => setExternalDrop(null)}>
          <div className="bg-ide-bg border border-ide-border rounded shadow-lg p-4 w-[min(420px,90vw)]" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm text-ide-text mb-1">
              {t('Copy {n} item(s) to this folder?').replace('{n}', String(externalDrop.paths.length))}
            </p>
            <div className="text-[11px] text-ide-text-muted font-mono truncate mb-2" title={externalDrop.destDir}>
              {externalDrop.destDir}
            </div>
            <div className="max-h-32 overflow-y-auto text-xs text-ide-text mb-4 flex flex-col gap-0.5">
              {externalDrop.paths.slice(0, 8).map(p => (
                <span key={p} className="truncate">{baseName(p)}</span>
              ))}
              {externalDrop.paths.length > 8 && (
                <span className="text-ide-text-muted">+{externalDrop.paths.length - 8}</span>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                className="px-3 py-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded"
                onClick={() => setExternalDrop(null)}
              >
                {t('Cancel')}
              </button>
              <button
                className="px-3 py-1.5 text-xs bg-ide-accent hover:bg-ide-accent-hover text-white rounded"
                onClick={confirmExternalDrop}
              >
                {t('Copy')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}

    </div>
  )
}

export default RightPanel
