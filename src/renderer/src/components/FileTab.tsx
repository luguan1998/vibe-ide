import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Lightbulb, X, Search, FilePlus, FolderPlus, ClipboardPaste, Scissors, Copy, Check, FolderOpen, GitCompare, Trash2, Route, Globe } from 'lucide-react'
import { FileNode, GrepMatch, CodeSymbol, ClipboardDescriptor } from '@shared/types'
import { getFileInfo, FileIcon, FolderIcon } from './FileIcons'
import { PanelDirIcon } from '../panelIcons'
import { ModalOverlay } from './ModalOverlay'
import { trimToMatch, highlightMatches } from './SearchPanel'
import { parseDocTree, DocTreeItem, DocTreeNode, loadMdContent } from './DocTree'
import { loadFilterRules } from '../utils/fileFilter'
import { hasExternalFileDrag, droppedFilePaths } from '../utils/fileDrop'
import { baseName } from '../fileTabs'
import { useI18n } from '../i18n'
import { ADD_ANNOTATION_EVENT, QUICK_OPEN_EVENT } from './vibeEvents'
import { EditIcon } from './EditIcon'

function parentDirOf(path: string, workspacePath?: string | null): string {
  const idx = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))
  return idx > 0 ? path.slice(0, idx) : (workspacePath || path)
}

// ── FileTab section visibility (arch) ──

interface FileTabSectionVis { arch: boolean }

const DEFAULT_SECTION_VIS: FileTabSectionVis = { arch: true }

// ──

interface FileTabProps {
  workspacePath: string | null
  onOpenFileFromExplorer?: (fullPath: string) => void
  onCompareWithCurrent?: (fullPath: string) => void
  currentEditFilePath?: string | null
  onPreviewMarkdown?: (fullPath: string, fileName: string) => void
  onPreviewImage?: (fullPath: string, fileName: string) => void
  onOpenInBrowser?: (fullPath: string) => void
  refreshKey?: number
  navigateToFile?: { trigger: number; filePath: string } | null
  onRefresh?: () => void
  onOpenFileAtLine?: (fullPath: string, lineNumber?: number) => void
  isActive?: boolean
  pauseWhenHidden?: boolean
  brushActive?: boolean
  onExploreNode?: (node: CodeSymbol) => void
  onExternalFilesDrop?: (destDir: string, paths: string[]) => void
  onFileDeleted?: (fullPath: string) => void
}

// Workspace-root inline input (new file/folder at root level)
function RootInput({ editingState, onEditSubmit, onEditCancel, t }: {
  editingState: { type: 'rename' | 'newFile' | 'newFolder'; nodePath: string; error?: string }
  onEditSubmit: (value: string) => void
  onEditCancel: () => void
  t: (key: string) => string
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      onEditSubmit(inputRef.current?.value || '')
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onEditCancel()
    }
  }

  return (
    <div className="flex flex-col py-1">
      <div className="pr-2 py-0.5 text-xs flex items-center gap-0.5 bg-ide-accent/10" style={{ paddingLeft: 16 }}>
        <span className="w-3 shrink-0" />
        {editingState.type === 'newFolder' ? (
          <FolderIcon className="ft-icon text-ide-warning" />
        ) : (
          <FileIcon name="" className="ft-icon" />
        )}
        <input
          ref={inputRef}
          className="flex-1 min-w-0 bg-ide-bg border border-ide-accent rounded px-1 py-px text-xs text-ide-text outline-none"
          placeholder={editingState.type === 'newFolder' ? t('Folder name') : t('File name')}
          onKeyDown={handleKeyDown}
          onBlur={() => onEditCancel()}
          onClick={(e) => e.stopPropagation()}
        />
      </div>
      {editingState?.error && (
        <div style={{ paddingLeft: 16 }} className="py-0.5 text-[11px] text-ide-danger">
          {editingState.error}
        </div>
      )}
    </div>
  )
}

// Normalize path separators for cross-platform comparison
function norm(p: string): string {
  return p.replace(/\\/g, '/')
}

const normRoot = (p: string) => norm(p).replace(/\/+$/, '')

function toRelPath(fullPath: string, workspace: string | null): string {
  if (!workspace) return fullPath
  const f = norm(fullPath)
  const w = norm(workspace).replace(/\/+$/, '')
  if (!w) return fullPath
  const lower = w.toLowerCase()
  if (f.toLowerCase() === lower) return fullPath
  if (f.toLowerCase().startsWith(lower + '/')) {
    return f.slice(w.length + 1).replace(/\//g, '\\')
  }
  return fullPath
}

function findNodeByPath(nodes: FileNode[], targetPath: string): FileNode | null {
  const t = norm(targetPath)
  for (const n of nodes) {
    if (norm(n.path) === t) return n
    if (n.children) {
      const found = findNodeByPath(n.children, targetPath)
      if (found) return found
    }
  }
  return null
}

function setNodeChildren(nodes: FileNode[], targetPath: string, children: FileNode[]): FileNode[] {
  const t = norm(targetPath)
  let changed = false
  const next = nodes.map(n => {
    if (norm(n.path) === t) { changed = true; return { ...n, children } }
    if (n.children && findNodeByPath(n.children, targetPath)) {
      changed = true
      return { ...n, children: setNodeChildren(n.children, targetPath, children) }
    }
    return n
  })
  return changed ? next : nodes
}

function setNodesChildrenMap(nodes: FileNode[], map: Map<string, FileNode[]>): FileNode[] {
  if (map.size === 0) return nodes
  return nodes.map(n => {
    const key = norm(n.path)
    if (map.has(key)) return { ...n, children: setNodesChildrenMap(map.get(key)!, map) }
    return n
  })
}

// Context menu item with leading icon
export function ContextMenuItem({ icon, label, danger, onClick }: { icon: React.ReactNode; label: React.ReactNode; danger?: boolean; onClick: () => void }) {
  return (
    <button
      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left text-xs whitespace-nowrap ${danger ? 'text-ide-danger' : 'text-ide-text'} hover:bg-ide-hover`}
      onClick={onClick}
    >
      <span className="ft-icon flex items-center justify-center shrink-0">{icon}</span>
      <span>{label}</span>
    </button>
  )
}

// File tree item component
function FileTreeItem({ node, depth, expandedDirs, onToggle, onOpenFile, onContextMenu, editingState, onEditSubmit, onEditCancel, highlightedFilePath, onPreviewMarkdown, onPreviewImage, onOpenInBrowser, onSearchInFolder, onNewFile, onNewFolder, inlineSearch, onCopyPath, brushActive, workspacePath, externalDropTarget, onExternalDragOver, onExternalDrop, selectedPath, onSelect }: {
  node: FileNode
  depth: number
  expandedDirs: Set<string>
  onToggle: (path: string) => void
  onOpenFile: (fullPath: string) => void
  onContextMenu: (e: React.MouseEvent, node: FileNode) => void
  editingState: { type: 'rename' | 'newFile' | 'newFolder'; nodePath: string; error?: string } | null
  onEditSubmit: (value: string) => void
  onEditCancel: () => void
  highlightedFilePath: string | null
  onPreviewMarkdown?: (fullPath: string, fileName: string) => void
  onPreviewImage?: (fullPath: string, fileName: string) => void
  onOpenInBrowser?: (fullPath: string) => void
  onSearchInFolder?: (path: string) => void
  onNewFile?: (dirPath: string) => void
  onNewFolder?: (dirPath: string) => void
  inlineSearch?: InlineSearch
  onCopyPath?: (fullPath: string) => void
  brushActive?: boolean
  workspacePath?: string | null
  externalDropTarget?: string | null
  onExternalDragOver?: (dir: string | null) => void
  onExternalDrop?: (dir: string, e: React.DragEvent) => void
  selectedPath?: string | null
  onSelect?: (node: FileNode) => void
}) {
  const { t } = useI18n()
  const isDir = node.type === 'directory'
  const dropDir = isDir ? node.path : parentDirOf(node.path, workspacePath)
  const isExternalDropTarget = isDir && !!externalDropTarget && norm(externalDropTarget) === norm(node.path)
  const isSelected = !!selectedPath && selectedPath === norm(node.path)
  const isSearchFolder = isDir && !!inlineSearch?.activePath && norm(inlineSearch.activePath) === norm(node.path)
  const isExpanded = expandedDirs.has(norm(node.path))
  const paddingLeft = 16 + depth * 16
  const isRenaming = editingState?.type === 'rename' && editingState.nodePath === node.path
  const isCreating = editingState && editingState.nodePath === node.path && (editingState.type === 'newFile' || editingState.type === 'newFolder')
  const inputRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    if ((isRenaming || isCreating) && inputRef.current) {
      inputRef.current.focus()
      if (isRenaming) {
        const dotIdx = node.name.lastIndexOf('.')
        if (dotIdx > 0) {
          inputRef.current.setSelectionRange(0, dotIdx)
        } else {
          inputRef.current.select()
        }
      }
    }
  }, [isRenaming, isCreating])

  const handleClick = (e: React.MouseEvent) => {
    if (isRenaming || isCreating) return
    onSelect?.(node)
    if (brushActive && !isDir) {
      e.preventDefault()
      e.stopPropagation()
      const rel = toRelPath(node.path, workspacePath ?? null)
      window.dispatchEvent(new CustomEvent(ADD_ANNOTATION_EVENT, { detail: { rel } }))
      return
    }
    if (e.ctrlKey && onCopyPath) {
      e.preventDefault()
      e.stopPropagation()
      onCopyPath(node.path)
      return
    }
    if (isDir) {
      onToggle(node.path)
    } else if (node.name.toLowerCase().endsWith('.md') && onPreviewMarkdown) {
      onPreviewMarkdown(node.path, node.name)
    } else if (getFileInfo(node.name).kind === 'image' && onPreviewImage) {
      onPreviewImage(node.path, node.name)
    } else {
      onOpenFile(node.path)
    }
  }

  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      onEditSubmit(inputRef.current?.value || '')
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onEditCancel()
    }
  }

  return (
    <>
      <div
        className={`group pr-2 py-0.5 ft-fname cursor-pointer hover:bg-ide-hover flex items-center gap-0.5 select-none file-tree-item${isDir ? ' file-tree-item--folder' : ' file-tree-item--file'}${highlightedFilePath === norm(node.path) ? ' file-tree-item--active bg-ide-accent/10' : ''}${isExternalDropTarget ? ' bg-ide-accent/15 ring-1 ring-inset ring-ide-accent' : ''}${isSelected ? ' bg-ide-accent/15' : ''}`}
        style={{ paddingLeft }}
        onClick={handleClick}
        onContextMenu={(e) => { if (!isRenaming && !isCreating) onContextMenu(e, node) }}
        data-file-highlighted={highlightedFilePath === norm(node.path) ? 'true' : undefined}
        draggable={!isRenaming && !isCreating && !brushActive}
        onDragStart={(e) => {
          if (isRenaming || isCreating || (e.target as HTMLElement).closest('input')) {
            e.preventDefault()
            return
          }
          e.preventDefault()
          window.api.file.startDrag(node.path)
        }}
        onDragOver={(e) => {
          if (!hasExternalFileDrag(e)) return
          e.preventDefault()
          e.stopPropagation()
          e.dataTransfer!.dropEffect = 'copy'
          onExternalDragOver?.(dropDir)
        }}
        onDragLeave={(e) => {
          if (!hasExternalFileDrag(e)) return
          onExternalDragOver?.(null)
        }}
        onDrop={(e) => {
          if (!hasExternalFileDrag(e)) return
          e.preventDefault()
          e.stopPropagation()
          onExternalDragOver?.(null)
          onExternalDrop?.(dropDir, e)
        }}
      >
        {isDir ? (
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={`w-3 h-3 text-ide-text-muted transition-transform shrink-0 file-tree-item__toggle ${isExpanded ? 'rotate-0' : '-rotate-90'}`}>
            <path d="M4 6l4 4 4-4" />
          </svg>
        ) : (
          <span className="w-3 shrink-0" />
        )}
        {isRenaming ? (
          isDir ? (
            <FolderIcon name={node.name} expanded={isExpanded} className="ft-icon" />
          ) : (
            <FileIcon name={node.name} className="ft-icon" />
          )
        ) : (
          isDir ? (
            <FolderIcon name={node.name} expanded={isExpanded} className="ft-icon" />
          ) : (
            <FileIcon name={node.name} className="ft-icon" />
          )
        )}
        {isRenaming ? (
          <input
            ref={inputRef}
            className="flex-1 min-w-0 bg-ide-hover border border-ide-accent rounded px-1 py-px text-xs text-ide-text outline-none"
            defaultValue={node.name}
            onKeyDown={handleInputKeyDown}
            onBlur={() => onEditCancel()}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <>
            <span className="truncate text-ide-text file-tree-item__name">{node.name}</span>
            {isSearchFolder && inlineSearch ? (
              <div
                className="ml-1 flex items-center gap-0.5 bg-ide-border/30 border border-ide-border group-focus-within:border-ide-accent rounded-full px-2 py-0.5 shrink-0 transition-colors"
                onClick={(e) => e.stopPropagation()}
              >
                <Search className="w-3 h-3 text-ide-text-muted shrink-0" />
                <input
                  ref={inlineSearch.inputRef}
                  value={inlineSearch.query}
                  onChange={(e) => inlineSearch.onQueryChange(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') inlineSearch.onClose() }}
                  onBlur={() => { if (!inlineSearch.query.trim()) inlineSearch.onClose() }}
                  placeholder={t('Search')}
                  className="w-16 bg-transparent text-xs text-ide-text outline-none focus-visible:outline-none caret-ide-accent placeholder:text-ide-text-muted/50"
                />
                <button
                  onClick={() => inlineSearch.onToggleCaseSensitive()}
                  title={t('Match case')}
                  className={`shrink-0 px-1 py-0.5 rounded-full text-[11px] font-mono leading-none transition-colors ${inlineSearch.useCaseSensitive ? 'bg-ide-accent/25 text-ide-accent' : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'}`}
                >Aa</button>
                <button
                  onClick={() => inlineSearch.onToggleRegex()}
                  title={t('Use regular expression')}
                  className={`shrink-0 px-1 py-0.5 rounded-full text-[11px] font-mono leading-none transition-colors ${inlineSearch.useRegex ? 'bg-ide-accent/25 text-ide-accent' : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'}`}
                >.*</button>
                <button
                  onClick={() => inlineSearch.onClose()}
                  title={t('Close')}
                  className="shrink-0 w-4 h-4 flex items-center justify-center rounded-full text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : isDir ? (
              <div className="ml-auto flex items-center gap-0.5 shrink-0">
                {onSearchInFolder && (
                  <button
                    className="shrink-0 w-5 h-5 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-accent hover:bg-ide-accent/10 row-action"
                    onClick={(e) => {
                      e.stopPropagation()
                      onSearchInFolder(node.path)
                    }}
                    title={t('Search in folder')}
                  >
                    <Search className="ft-icon" />
                  </button>
                )}
                {onNewFile && (
                  <button
                    className="shrink-0 w-5 h-5 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-accent hover:bg-ide-accent/10 row-action"
                    onClick={(e) => {
                      e.stopPropagation()
                      onNewFile(node.path)
                    }}
                    title={t('New File')}
                  >
                    <FilePlus className="ft-icon" />
                  </button>
                )}
                {onNewFolder && (
                  <button
                    className="shrink-0 w-5 h-5 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-accent hover:bg-ide-accent/10 row-action"
                    onClick={(e) => {
                      e.stopPropagation()
                      onNewFolder(node.path)
                    }}
                    title={t('New Folder')}
                  >
                    <FolderPlus className="ft-icon" />
                  </button>
                )}
              </div>
            ) : !isDir && /\.(html?|xhtml)$/i.test(node.name) && onOpenInBrowser ? (
              <button
                className="ml-1 shrink-0 w-5 h-5 flex items-center justify-center rounded text-ide-text-muted hover:text-ide-accent hover:bg-ide-accent/10 row-action"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenInBrowser(node.path)
                }}
                title={t('Open in Browser')}
              >
                <Globe className="ft-icon" />
              </button>
            ) : null}
          </>
        )}
      </div>
      {isRenaming && editingState?.error && (
        <div style={{ paddingLeft }} className="py-0.5 text-[11px] text-ide-danger">
          {editingState.error}
        </div>
      )}
      {isDir && isExpanded && (
        <>
          {isCreating && (
            <div
              className="pr-2 py-0.5 text-xs flex items-center gap-0.5 bg-ide-accent/10"
              style={{ paddingLeft: 16 + (depth + 1) * 16 }}
            >
              <span className="w-3 shrink-0" />
              {editingState!.type === 'newFolder' ? (
                <FolderIcon className="ft-icon text-ide-warning" />
              ) : (
                <FileIcon name="" className="ft-icon" />
              )}
              <input
                ref={inputRef}
                className="flex-1 min-w-0 bg-ide-bg border border-ide-accent rounded px-1 py-px text-xs text-ide-text outline-none"
                placeholder={editingState!.type === 'newFolder' ? t('Folder name') : t('File name')}
                onKeyDown={handleInputKeyDown}
                onBlur={() => onEditCancel()}
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          )}
          {isCreating && editingState?.error && (
            <div style={{ paddingLeft: 16 + (depth + 1) * 16 }} className="py-0.5 text-[11px] text-ide-danger">
              {editingState.error}
            </div>
          )}
          {isSearchFolder && inlineSearch && inlineSearch.query.trim() ? (
            <>
              {inlineSearch.searching && (
                <div style={{ paddingLeft: 16 + (depth + 1) * 16 }} className="pr-2 py-0.5 text-xs text-ide-text-muted">{t('Searching...')}</div>
              )}
              {!inlineSearch.searching && inlineSearch.resultTree.length === 0 && (
                <div style={{ paddingLeft: 16 + (depth + 1) * 16 }} className="pr-2 py-0.5 text-xs text-ide-text-muted">{t('No results')}</div>
              )}
              {inlineSearch.resultTree.map(rn => (
                <ResultTreeItem
                  key={rn.path}
                  node={rn}
                  depth={depth + 1}
                  collapsedDirs={inlineSearch.collapsedResultDirs}
                  expandedFiles={inlineSearch.expandedResultFiles}
                  onToggleDir={inlineSearch.onToggleResultDir}
                  onToggleFile={inlineSearch.onToggleResultFile}
                  onOpenFileAtLine={inlineSearch.onOpenFileAtLine}
                  searchQuery={inlineSearch.query}
                  useRegex={inlineSearch.useRegex}
                  useCaseSensitive={inlineSearch.useCaseSensitive}
                />
              ))}
            </>
          ) : (
            node.children?.map(child => (
              <FileTreeItem
                key={child.path}
                node={child}
                depth={depth + 1}
                expandedDirs={expandedDirs}
                onToggle={onToggle}
                onOpenFile={onOpenFile}
                onContextMenu={onContextMenu}
                editingState={editingState}
                onEditSubmit={onEditSubmit}
                onEditCancel={onEditCancel}
                highlightedFilePath={highlightedFilePath}
                onPreviewMarkdown={onPreviewMarkdown}
                onPreviewImage={onPreviewImage}
                onOpenInBrowser={onOpenInBrowser}
                onSearchInFolder={onSearchInFolder}
                onNewFile={onNewFile}
                onNewFolder={onNewFolder}
                inlineSearch={inlineSearch}
                onCopyPath={onCopyPath}
                brushActive={brushActive}
                workspacePath={workspacePath}
              />
            ))
          )}
        </>
      )}
    </>
  )
}

// ── in-tree search result tree (reuses FileTreeItem visual style) ──
type ResultNode =
  | { type: 'dir'; name: string; path: string; children: ResultNode[]; matchCount: number }
  | { type: 'file'; name: string; path: string; matches: GrepMatch[]; matchCount: number }

// In-place folder search payload (passed into the target FileTreeItem node).
interface InlineSearch {
  activePath: string
  query: string
  resultTree: ResultNode[]
  useRegex: boolean
  useCaseSensitive: boolean
  searching: boolean
  inputRef: React.RefObject<HTMLInputElement>
  onQueryChange: (v: string) => void
  onToggleRegex: () => void
  onToggleCaseSensitive: () => void
  onClose: () => void
  onToggleResultDir: (p: string) => void
  onToggleResultFile: (p: string) => void
  collapsedResultDirs: Set<string>
  expandedResultFiles: Set<string>
  onOpenFileAtLine?: (fp: string, ln?: number) => void
}

function ResultTreeItem({ node, depth, collapsedDirs, expandedFiles, onToggleDir, onToggleFile, onOpenFileAtLine, searchQuery, useRegex, useCaseSensitive }: {
  node: ResultNode
  depth: number
  collapsedDirs: Set<string>
  expandedFiles: Set<string>
  onToggleDir: (path: string) => void
  onToggleFile: (path: string) => void
  onOpenFileAtLine?: (fullPath: string, lineNumber?: number) => void
  searchQuery: string
  useRegex: boolean
  useCaseSensitive: boolean
}) {
  const isDir = node.type === 'dir'
  const expanded = isDir ? !collapsedDirs.has(node.path) : expandedFiles.has(node.path)
  const paddingLeft = 16 + depth * 16
  return (
    <>
      <div
        className="group pr-2 py-0.5 ft-fname cursor-pointer hover:bg-ide-hover flex items-center gap-0.5 select-none"
        style={{ paddingLeft }}
        onClick={() => isDir ? onToggleDir(node.path) : onToggleFile(node.path)}
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={`w-3 h-3 text-ide-text-muted transition-transform shrink-0 ${expanded ? 'rotate-0' : '-rotate-90'}`}>
          <path d="M4 6l4 4 4-4" />
        </svg>
        {isDir ? (
          <FolderIcon name={node.name} expanded={expanded} className="ft-icon" />
        ) : (
          <FileIcon name={node.name} className="ft-icon" />
        )}
        <span className="truncate text-ide-text">{node.name}</span>
        <span className="ml-auto shrink-0 px-1.5 rounded-full text-[10px] bg-ide-border/40 text-ide-text-muted">{node.matchCount}</span>
      </div>
      {isDir && expanded && node.children.map(child => (
        <ResultTreeItem
          key={child.path}
          node={child}
          depth={depth + 1}
          collapsedDirs={collapsedDirs}
          expandedFiles={expandedFiles}
          onToggleDir={onToggleDir}
          onToggleFile={onToggleFile}
          onOpenFileAtLine={onOpenFileAtLine}
          searchQuery={searchQuery}
          useRegex={useRegex}
          useCaseSensitive={useCaseSensitive}
        />
      ))}
      {!isDir && expanded && node.matches.map((match, idx) => {
        const { text, head, tail } = trimToMatch(match.content, match.column)
        return (
          <div
            key={`${match.file}-${match.line}-${match.column}-${idx}`}
            className="pr-2 py-0.5 text-xs cursor-pointer hover:bg-ide-hover flex gap-2 items-start"
            style={{ paddingLeft: 16 + (depth + 1) * 16 }}
            onClick={() => onOpenFileAtLine?.(match.fullPath, match.line)}
          >
            <span className="text-ide-text-muted font-mono shrink-0">{match.line}</span>
            <span className="text-ide-text font-mono overflow-hidden whitespace-nowrap">
              {head && <span className="text-ide-text-muted/50">...</span>}
              {highlightMatches(text, searchQuery, useRegex, useCaseSensitive, false)}
              {tail && <span className="text-ide-text-muted/50">...</span>}
            </span>
          </div>
        )
      })}
    </>
  )
}

export default function FileTab({ workspacePath, onOpenFileFromExplorer, onCompareWithCurrent, currentEditFilePath, onPreviewMarkdown, onPreviewImage, onOpenInBrowser, refreshKey, navigateToFile, onRefresh, onOpenFileAtLine, isActive, pauseWhenHidden, brushActive, onExploreNode, onExternalFilesDrop, onFileDeleted }: FileTabProps) {
  const [fileTree, setFileTree] = useState<FileNode[]>([])
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set())
  const [editingState, setEditingState] = useState<{ type: 'rename' | 'newFile' | 'newFolder'; nodePath: string; error?: string } | null>(null)
  const [fileContextMenu, setFileContextMenu] = useState<{ x: number; y: number; node: FileNode } | null>(null)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [confirmAction, setConfirmAction] = useState<{ type: string; filePath: string; fileName: string } | null>(null)
  const [highlightedFilePath, setHighlightedFilePath] = useState<string | null>(null)
  // ── in-tree content search (reuses search.grep) ──
  const [searchQuery, setSearchQuery] = useState('')
  const [searchScope, setSearchScope] = useState<string | null>(null)
  const [useRegex, setUseRegex] = useState(false)
  const [useCaseSensitive, setUseCaseSensitive] = useState(false)
  const [searchResults, setSearchResults] = useState<GrepMatch[]>([])
  const [searchTotal, setSearchTotal] = useState(0)
  const [searching, setSearching] = useState(false)
  const [expandedResultFiles, setExpandedResultFiles] = useState<Set<string>>(new Set())
  const [collapsedResultDirs, setCollapsedResultDirs] = useState<Set<string>>(new Set())
  const [, setSearchJustClosed] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [docTree, setDocTree] = useState<DocTreeNode[]>([])
  const [expandedDocDirs, setExpandedDocDirs] = useState<Set<string>>(new Set())
  const [archExpanded, setArchExpanded] = useState(false)
  const [clipboardDesc, setClipboardDesc] = useState<ClipboardDescriptor | null>(null)
  const [externalDropDir, setExternalDropDir] = useState<string | null>(null)
  const [selectedNode, setSelectedNode] = useState<FileNode | null>(null)
  const fileRootRef = useRef<HTMLDivElement>(null)
  const { t } = useI18n()

  useEffect(() => { setSelectedNode(null) }, [workspacePath])

  const [sectionVis, setSectionVis] = useState<FileTabSectionVis>(DEFAULT_SECTION_VIS)
  const [sectionMenu, setSectionMenu] = useState<{ x: number; y: number } | null>(null)
  const isActiveRef = useRef(isActive)
  isActiveRef.current = isActive

  // pauseWhenHidden：隐藏期间攒下的树变更，显示时补刷一次（gate 常驻实例的重复刷新）
  const fsDirtyRef = useRef(false)

  const treeCacheRef = useRef<Map<string, { tree: FileNode[]; expanded: string[] }>>(new Map())
  const prevWsRef = useRef<string | null>(null)
  const navAbortRef = useRef<AbortController | null>(null)
  const fileTreeRef = useRef<FileNode[]>([])
  const expandedDirsRef = useRef<Set<string>>(new Set())
  expandedDirsRef.current = expandedDirs
  // 跨 workspace 剪切后，源 workspace 的缓存不可信，切回时需重拉
  const dirtyWorkspacesRef = useRef<Set<string>>(new Set())

  // 状态与 ref 必须同步更新：ref 供连续 await 读取最新树，state 负责渲染。
  // 不在 render 里写 ref——并发渲染的过期 render 会把 ref 回滚到旧树。
  const applyFileTree = useCallback((next: FileNode[]) => {
    fileTreeRef.current = next
    setFileTree(next)
  }, [])

  // Load file tree (root level only, depth=1 lazy load).
  const loadFileTree = useCallback(async (): Promise<void> => {
    if (!workspacePath) return
    try {
      const skipPatterns = loadFilterRules()
      const result = await window.api.file.tree(workspacePath, 1, skipPatterns)
      if (!result.error) {
        applyFileTree(result)
        treeCacheRef.current.set(norm(workspacePath), {
          tree: structuredClone(result),
          expanded: [...expandedDirsRef.current],
        })
      }
    } catch {}
  }, [workspacePath, applyFileTree])

  // Lazy-load children of a directory (single level); no-op if already loaded.
  // Syncs fileTreeRef before setFileTree so consecutive awaits (navigateToFile) see the latest tree.
  const ensureChildrenLoaded = useCallback(async (dirPath: string, signal?: AbortSignal): Promise<void> => {
    const node = findNodeByPath(fileTreeRef.current, dirPath)
    if (!node || node.children !== undefined) return
    if (signal?.aborted) return
    try {
      const skipPatterns = loadFilterRules()
      const result = await window.api.file.tree(dirPath, 1, skipPatterns)
      if (signal?.aborted) return
      if (!result.error) {
        applyFileTree(setNodeChildren(fileTreeRef.current, dirPath, result))
      }
    } catch {}
  }, [applyFileTree])

  // Reload a single directory's children (local refresh after file ops); invalidates cwd cache.
  const refreshDir = useCallback(async (dirPath: string): Promise<void> => {
    try {
      const skipPatterns = loadFilterRules()
      const result = await window.api.file.tree(dirPath, 1, skipPatterns)
      if (!result.error) {
        const isRoot = !!workspacePath && normRoot(dirPath) === normRoot(workspacePath)
        if (isRoot) {
          applyFileTree(result)
        } else {
          const next = setNodeChildren(fileTreeRef.current, dirPath, result)
          if (next !== fileTreeRef.current) applyFileTree(next)
        }
      }
    } catch {}
    if (workspacePath) treeCacheRef.current.delete(norm(workspacePath))
  }, [workspacePath, applyFileTree])

  // Coarse refresh: reload root + every expanded directory in one pass (filter/refresh/fs events).
  const refreshAllExpanded = useCallback(async (expandedOverride?: string[]): Promise<void> => {
    if (!workspacePath) return
    const skipPatterns = loadFilterRules()
    let rootTree: FileNode[]
    try {
      const r = await window.api.file.tree(workspacePath, 1, skipPatterns)
      if (r.error) return
      rootTree = r
    } catch { return }
    const expanded = expandedOverride ?? [...expandedDirsRef.current]
    const childrenMap = new Map<string, FileNode[]>()
    for (const dir of expanded) {
      try {
        const r = await window.api.file.tree(dir, 1, skipPatterns)
        if (!r.error) childrenMap.set(norm(dir), r)
      } catch {}
    }
    const next = setNodesChildrenMap(rootTree, childrenMap)
    applyFileTree(next)
    treeCacheRef.current.set(norm(workspacePath), {
      tree: structuredClone(next),
      expanded: expandedOverride ?? [...expandedDirsRef.current],
    })
  }, [workspacePath, applyFileTree])

  const handleCopyPath = useCallback((fullPath: string) => {
    const rel = toRelPath(fullPath, workspacePath)
    window.dispatchEvent(new CustomEvent(ADD_ANNOTATION_EVENT, { detail: { rel } }))
  }, [workspacePath])

  useEffect(() => {
    if (!workspacePath) return
    const nws = norm(workspacePath)
    if (prevWsRef.current && prevWsRef.current !== nws && fileTreeRef.current.length > 0) {
      treeCacheRef.current.set(prevWsRef.current, {
        tree: structuredClone(fileTreeRef.current),
        expanded: [...expandedDirsRef.current],
      })
    }
    prevWsRef.current = nws
    const cached = treeCacheRef.current.get(nws)
    if (cached) {
      const restored = structuredClone(cached.tree)
      applyFileTree(restored)
      setExpandedDirs(new Set(cached.expanded))
      // 源 workspace 的树可能已在别处被改动，恢复缓存后立刻重拉
      if (dirtyWorkspacesRef.current.delete(normRoot(workspacePath))) {
        void refreshAllExpanded(cached.expanded)
      }
    } else {
      dirtyWorkspacesRef.current.delete(normRoot(workspacePath))
      loadFileTree()
    }
  }, [workspacePath, loadFileTree, applyFileTree, refreshAllExpanded])

  // Reload file tree when filter rules change
  useEffect(() => {
    const handler = () => {
      treeCacheRef.current.clear()
      if (pauseWhenHidden && !isActiveRef.current) { fsDirtyRef.current = true; return }
      refreshAllExpanded()
    }
    window.addEventListener('file-filter-rules-changed', handler)
    return () => window.removeEventListener('file-filter-rules-changed', handler)
  }, [refreshAllExpanded, pauseWhenHidden])

  // Reload when manual refresh triggered
  useEffect(() => {
    if (refreshKey !== undefined && refreshKey > 0) {
      refreshAllExpanded()
      loadClaudeDocTree()
    }
  }, [refreshKey])

  // Reload when filesystem changes (file watcher push from main process)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const handler = window.api.file.onChanged(() => {
      if (pauseWhenHidden && !isActiveRef.current) { fsDirtyRef.current = true; return }
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (workspacePath) treeCacheRef.current.delete(norm(workspacePath))
        refreshAllExpanded()
      }, 300)
    })
    return () => { clearTimeout(timer); window.api.file.removeChangedListener(handler) }
  }, [workspacePath, refreshAllExpanded, pauseWhenHidden])

  useEffect(() => {
    const handler = (e: Event) => {
      const cwd = (e as CustomEvent).detail?.cwd
      if (!cwd || !workspacePath || norm(cwd) !== norm(workspacePath)) return
      if (pauseWhenHidden && !isActiveRef.current) { fsDirtyRef.current = true; return }
      treeCacheRef.current.delete(norm(workspacePath))
      refreshAllExpanded()
    }
    window.addEventListener('vibe-agent-idle', handler)
    return () => window.removeEventListener('vibe-agent-idle', handler)
  }, [workspacePath, refreshAllExpanded, pauseWhenHidden])

  // 隐藏期间攒下的变更，切回时补刷一次
  useEffect(() => {
    if (!pauseWhenHidden || !isActive) return
    if (!fsDirtyRef.current) return
    fsDirtyRef.current = false
    if (workspacePath) treeCacheRef.current.delete(norm(workspacePath))
    refreshAllExpanded()
  }, [isActive, workspacePath, refreshAllExpanded, pauseWhenHidden])

  // SSH 会话恢复连接完成：主进程此时才注册远程根，重拉目录树
  useEffect(() => {
    const handler = (e: Event) => {
      const cwd = (e as CustomEvent).detail?.cwd
      if (!cwd || !workspacePath) return
      if (norm(cwd) !== norm(workspacePath)) return
      if (pauseWhenHidden && !isActiveRef.current) { fsDirtyRef.current = true; return }
      treeCacheRef.current.delete(norm(workspacePath))
      refreshAllExpanded()
    }
    window.addEventListener('remote-session-ready', handler)
    return () => window.removeEventListener('remote-session-ready', handler)
  }, [workspacePath, refreshAllExpanded, pauseWhenHidden])

  // Load CLAUDE.md (or AGENTS.md) doc tree
  const loadClaudeDocTree = useCallback(async () => {
    if (!workspacePath) { setDocTree([]); return }
    const content = await loadMdContent(workspacePath)
    if (!content) { setDocTree([]); return }
    const docTreeResult = parseDocTree(content)
    setDocTree(docTreeResult)
    setExpandedDocDirs(new Set(docTreeResult.filter(n => n.isDir).map(n => n.path)))
  }, [workspacePath])

  useEffect(() => { loadClaudeDocTree() }, [workspacePath])

  // Toggle directory expand
  const toggleDir = useCallback(async (path: string) => {
    const n = norm(path)
    const willExpand = !expandedDirsRef.current.has(n)
    setExpandedDirs(prev => {
      const next = new Set(prev)
      if (next.has(n)) next.delete(n)
      else next.add(n)
      return next
    })
    if (willExpand) await ensureChildrenLoaded(path)
  }, [ensureChildrenLoaded])

  // ── in-tree search handlers (被调先于主调:定义在 return 之前) ──
  const openSearch = useCallback((scope: string | null) => {
    setSearchScope(scope)
    if (scope) {
      setExpandedDirs(prev => { const next = new Set(prev); next.add(norm(scope)); return next })
      // 未展开过的目录 children 未加载，仅加 expandedDirs 会渲染成空，须同步懒加载
      ensureChildrenLoaded(scope)
    }
  }, [ensureChildrenLoaded])

  // Focus the in-place search input once it renders (display:none can't focus → wait for scope→render).
  useEffect(() => {
    if (searchScope !== null) {
      requestAnimationFrame(() => searchInputRef.current?.focus())
    }
  }, [searchScope])

  const closeSearch = useCallback(() => {
    setSearchQuery('')
    setSearchScope(null)
    setSearchJustClosed(true)
    searchInputRef.current?.blur()
  }, [])

  const toggleResultFileExpand = useCallback((file: string) => {
    setExpandedResultFiles(prev => {
      const next = new Set(prev)
      if (next.has(file)) next.delete(file)
      else next.add(file)
      return next
    })
  }, [])

  const groupedResults = useMemo(() => {
    const groups: Record<string, GrepMatch[]> = {}
    for (const m of searchResults) {
      if (!groups[m.file]) groups[m.file] = []
      groups[m.file].push(m)
    }
    return groups
  }, [searchResults])

  const toggleResultDir = useCallback((path: string) => {
    setCollapsedResultDirs(prev => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const compactResultNodes = (nodes: ResultNode[]) => {
    const compact = (n: ResultNode) => {
      if (n.type !== 'dir') return
      for (const ch of n.children) compact(ch)
      let kids = n.children
      while (kids.length === 1 && kids[0].type === 'dir') {
        const child = kids[0]
        n.name = n.name ? `${n.name}/${child.name}` : child.name
        n.path = child.path
        n.children = child.children
        kids = child.children
      }
    }
    nodes.forEach(compact)
  }

  // Build a directory-nested tree from the flat grouped results (dirs first, then by name asc).
  const resultTree = useMemo<ResultNode[]>(() => {
    const root: ResultNode[] = []
    for (const [file, matches] of Object.entries(groupedResults)) {
      const segs = norm(file).split('/').filter(seg => seg && seg !== '.')
      let level = root
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i]
        const path = segs.slice(0, i + 1).join('/')
        if (i === segs.length - 1) {
          level.push({ type: 'file', name: seg, path, matches, matchCount: matches.length })
        } else {
          let dir = level.find((n): n is Extract<ResultNode, { type: 'dir' }> => n.type === 'dir' && n.name === seg)
          if (!dir) {
            dir = { type: 'dir', name: seg, path, children: [], matchCount: 0 }
            level.push(dir)
          }
          dir.matchCount += matches.length
          level = dir.children
        }
      }
    }
    const sortRec = (nodes: ResultNode[]) => {
      nodes.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
        return a.name < b.name ? -1 : 1
      })
      nodes.forEach(n => { if (n.type === 'dir') sortRec(n.children) })
    }
    sortRec(root)
    compactResultNodes(root)
    return root
  }, [groupedResults])

  // In-place folder search payload (built only when a folder is the search target).
  const inlineSearchPayload = useMemo<InlineSearch | undefined>(() => {
    if (!searchScope) return undefined
    return {
      activePath: searchScope,
      query: searchQuery,
      resultTree,
      useRegex,
      useCaseSensitive,
      searching,
      inputRef: searchInputRef,
      onQueryChange: setSearchQuery,
      onToggleRegex: () => setUseRegex(v => !v),
      onToggleCaseSensitive: () => setUseCaseSensitive(v => !v),
      onClose: closeSearch,
      onToggleResultDir: toggleResultDir,
      onToggleResultFile: toggleResultFileExpand,
      collapsedResultDirs,
      expandedResultFiles,
      onOpenFileAtLine,
    }
  }, [searchScope, searchQuery, resultTree, useRegex, useCaseSensitive, searching, closeSearch, toggleResultDir, toggleResultFileExpand, collapsedResultDirs, expandedResultFiles, onOpenFileAtLine])

  // Debounced content search (reuses search.grep; cwd limits the scope to a folder or the whole workspace)
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([])
      setSearchTotal(0)
      setSearching(false)
      return
    }
    const cwd = searchScope || workspacePath
    if (!cwd) return
    let cancelled = false
    setSearching(true)
    const timer = setTimeout(async () => {
      try {
        const res = await window.api.search.grep({
          query: searchQuery,
          cwd,
          regex: useRegex,
          caseSensitive: useCaseSensitive,
        })
        if (!cancelled) {
          setSearchResults(res.matches)
          setSearchTotal(res.total)
        }
      } catch {
        if (!cancelled) {
          setSearchResults([])
          setSearchTotal(0)
        }
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 300)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [searchQuery, useRegex, useCaseSensitive, searchScope, workspacePath])

  // Handle navigateToFile prop
  const navTriggerRef = useRef<number>(0)
  useEffect(() => {
    if (!navigateToFile || !workspacePath) return
    if (navigateToFile.trigger === navTriggerRef.current) return
    if (pauseWhenHidden && !isActiveRef.current) return
    navTriggerRef.current = navigateToFile.trigger

    const normalizedWs = norm(workspacePath).replace(/\/$/, '')
    const normalizedTarget = norm(navigateToFile.filePath)

    if (!normalizedTarget.startsWith(normalizedWs)) return

    const relPath = normalizedTarget.slice(normalizedWs.length).replace(/^\//, '')
    const segments = relPath.split('/')
    const dirPaths: string[] = []
    for (let i = 0; i < segments.length - 1; i++) {
      dirPaths.push(normalizedWs + '/' + segments.slice(0, i + 1).join('/'))
    }

    navAbortRef.current?.abort()
    const ac = new AbortController()
    navAbortRef.current = ac
    ;(async () => {
      for (const dp of dirPaths) {
        if (ac.signal.aborted) return
        await ensureChildrenLoaded(dp, ac.signal)
      }
      if (ac.signal.aborted) return
      setExpandedDirs(prev => {
        const next = new Set(prev)
        dirPaths.forEach(p => next.add(p))
        return next
      })
      setHighlightedFilePath(normalizedTarget)
    })()
  }, [navigateToFile, workspacePath, ensureChildrenLoaded])

  // Scroll highlighted file into view after it appears in the DOM
  useEffect(() => {
    if (!highlightedFilePath) return
    const tryScroll = () => {
      const el = document.querySelector('[data-file-highlighted="true"]')
      if (el) {
        el.scrollIntoView({ block: 'nearest' })
        return true
      }
      return false
    }
    if (!tryScroll()) {
      const id = setTimeout(() => { if (!tryScroll()) setTimeout(tryScroll, 100) }, 50)
      return () => clearTimeout(id)
    }
  }, [highlightedFilePath])

  // Dismiss context menus on outside click
  useEffect(() => {
    const handleClick = () => { setFileContextMenu(null) }
    window.addEventListener('click', handleClick)
    return () => window.removeEventListener('click', handleClick)
  }, [])

  // 切换 arch 显隐（标题栏右键菜单与文件树空白处菜单共享）
  const toggleArch = useCallback(() => {
    setSectionVis(prev => ({ arch: !prev.arch }))
  }, [])

  // 关闭标题栏右键菜单：外部点击 / ESC（照抄 RightPanel.ContextMenu 的 contains 判定）
  const sectionMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!sectionMenu) return
    const handleDown = (e: MouseEvent) => {
      if (sectionMenuRef.current && !sectionMenuRef.current.contains(e.target as Node)) setSectionMenu(null)
    }
    const handleEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSectionMenu(null) }
    const timer = setTimeout(() => document.addEventListener('mousedown', handleDown), 0)
    window.addEventListener('keydown', handleEsc)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mousedown', handleDown)
      window.removeEventListener('keydown', handleEsc)
    }
  }, [sectionMenu])

  // File context menu handlers
  const handleFileDeleteFromMenu = useCallback((node: FileNode) => {
    setFileContextMenu(null)
    setConfirmAction({ type: 'deleteFile', filePath: node.path, fileName: node.name })
  }, [])

  const handleFileRename = useCallback((node: FileNode) => {
    setFileContextMenu(null)
    setEditingState({ type: 'rename', nodePath: node.path })
  }, [])

  const handleNewFile = useCallback((dirPath: string) => {
    setFileContextMenu(null)
    setExpandedDirs(prev => { const next = new Set(prev); next.add(norm(dirPath)); return next })
    setEditingState({ type: 'newFile', nodePath: dirPath })
  }, [])

  const handleNewFolder = useCallback((dirPath: string) => {
    setFileContextMenu(null)
    setExpandedDirs(prev => { const next = new Set(prev); next.add(norm(dirPath)); return next })
    setEditingState({ type: 'newFolder', nodePath: dirPath })
  }, [])

  const handleEditSubmit = useCallback(async (value: string) => {
    if (!editingState || !value.trim()) { setEditingState(null); return }
    const trimmed = value.trim()
    switch (editingState.type) {
      case 'rename': {
        const nodePath = editingState.nodePath
        const sep = nodePath.includes('\\') ? '\\' : '/'
        const oldName = nodePath.split(sep).pop()!
        if (trimmed === oldName) { setEditingState(null); return }
        const dir = nodePath.substring(0, nodePath.lastIndexOf(sep))
        const newPath = dir + sep + trimmed
        const result = await window.api.file.rename(nodePath, newPath)
        if (result.error) {
          setEditingState(prev => prev ? { ...prev, error: result.error } : null)
          return
        }
        setEditingState(null)
        setExpandedDirs(prev => { const next = new Set(prev); next.delete(norm(nodePath)); return next })
        await refreshDir(dir)
        break
      }
      case 'newFile': {
        const sep = editingState.nodePath.includes('\\') ? '\\' : '/'
        const newPath = editingState.nodePath + sep + trimmed
        const result = await window.api.file.write(newPath, '')
        if (result.error) {
          setEditingState(prev => prev ? { ...prev, error: result.error } : null)
          return
        }
        setEditingState(null)
        await refreshDir(editingState.nodePath)
        break
      }
      case 'newFolder': {
        const sep = editingState.nodePath.includes('\\') ? '\\' : '/'
        const newPath = editingState.nodePath + sep + trimmed
        const result = await window.api.file.createDir(newPath)
        if (result.error) {
          setEditingState(prev => prev ? { ...prev, error: result.error } : null)
          return
        }
        setEditingState(null)
        await refreshDir(editingState.nodePath)
        break
      }
    }
  }, [editingState, refreshDir])

  const handleEditCancel = useCallback(() => {
    setEditingState(null)
  }, [])

  const handleOpenExplorer = useCallback(async (node: FileNode) => {
    setFileContextMenu(null)
    await window.api.file.openExplorer(node.path)
  }, [])

  const handleCopyFilePath = useCallback((path: string) => {
    navigator.clipboard.writeText(path)
    setCopied(true)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => {
      setCopied(false)
      setFileContextMenu(null)
    }, 600)
  }, [])

  const refreshClipboard = useCallback(async (): Promise<ClipboardDescriptor | null> => {
    try {
      const desc = await window.api.clipboard.describe()
      setClipboardDesc(desc)
      return desc
    } catch {
      setClipboardDesc(null)
      return null
    }
  }, [])

  useEffect(() => {
    void refreshClipboard()
    const onFocus = () => { void refreshClipboard() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refreshClipboard])

  const openFileContextMenu = useCallback((x: number, y: number, node: FileNode) => {
    setFileContextMenu({ x, y, node })
    void refreshClipboard()
  }, [refreshClipboard])

  const handleCut = useCallback((node: FileNode) => {
    setFileContextMenu(null)
    void window.api.clipboard.write([node.path], 'cut').then(desc => setClipboardDesc(desc))
  }, [])

  const handleCopy = useCallback((node: FileNode) => {
    setFileContextMenu(null)
    void window.api.clipboard.write([node.path], 'copy').then(desc => setClipboardDesc(desc))
  }, [])

  const handlePaste = useCallback(async (destDir: string) => {
    setFileContextMenu(null)
    if (!destDir) return
    const desc = await refreshClipboard()
    if (!desc || desc.paths.length === 0) return

    const sep = destDir.includes('\\') ? '\\' : '/'
    const destBase = destDir.replace(/[\\/]+$/, '')
    let srcDir: string | null = null
    let movedAll = true

    for (const p of desc.paths) {
      const name = baseName(p)
      if (!name) { movedAll = false; continue }
      const destPath = destBase + sep + name
      const result = desc.operation === 'cut'
        ? await window.api.file.move(p, destPath)
        : await window.api.file.copy(p, destPath)
      if (result?.error) { movedAll = false; continue }
      if (desc.operation === 'cut') srcDir = parentDirOf(p, workspacePath)
    }

    if (desc.operation === 'cut' && movedAll) await window.api.clipboard.consume()

    // 剪切后源目录不会自动刷新（远程没有 watcher），目标之后显式刷一次源目录
    await refreshDir(destDir)
    if (srcDir && norm(srcDir) !== norm(destDir)) {
      const srcRoot = normRoot(srcDir)
      const current = workspacePath ? normRoot(workspacePath) : ''
      if (current && (srcRoot === current || srcRoot.startsWith(current + '/'))) {
        await refreshDir(srcDir)
      } else {
        // 跨 workspace 剪切：源目录不在当前树里，把包含它的 workspace 缓存标脏，切回时重拉
        for (const root of treeCacheRef.current.keys()) {
          const r = normRoot(root)
          if (srcRoot === r || srcRoot.startsWith(r + '/')) dirtyWorkspacesRef.current.add(r)
        }
      }
    }
    await refreshClipboard()
  }, [refreshClipboard, refreshDir, workspacePath])

  const handleExternalDrop = useCallback((destDir: string, e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setExternalDropDir(null)
    const paths = droppedFilePaths(e)
    if (paths.length > 0) onExternalFilesDrop?.(destDir, paths)
  }, [onExternalFilesDrop])

  const focusFileTree = useCallback((e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return
    fileRootRef.current?.focus({ preventScroll: true })
  }, [])

  // Ctrl+C / Ctrl+X / Ctrl+V 仅在 Dir 面板内、焦点属于文件树时生效
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!isActiveRef.current || confirmAction) return
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      const key = e.key.toLowerCase()
      if (key !== 'c' && key !== 'x' && key !== 'v') return
      const root = fileRootRef.current
      const active = document.activeElement as HTMLElement | null
      if (!root || !active) return
      if (!root.parentElement?.contains(active)) return
      if (active !== root && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable || active.closest('.xterm, .monaco-editor'))) return

      if (key === 'v') {
        const dest = selectedNode
          ? (selectedNode.type === 'directory' ? selectedNode.path : parentDirOf(selectedNode.path, workspacePath))
          : workspacePath
        if (!dest) return
        e.preventDefault()
        e.stopPropagation()
        void handlePaste(dest)
        return
      }
      if (!selectedNode) return
      e.preventDefault()
      e.stopPropagation()
      if (key === 'c') handleCopy(selectedNode)
      else handleCut(selectedNode)
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [handleCopy, handleCut, handlePaste, selectedNode, workspacePath, confirmAction])

  return (
    <div
      ref={fileRootRef}
      tabIndex={-1}
      onMouseDown={focusFileTree}
      className={`flex-1 flex flex-col min-h-0 outline-none focus:outline-none file-tab${brushActive ? ' brush-copy-mode' : ''}`}
      onDragOver={(e) => {
        if (!hasExternalFileDrag(e)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer!.dropEffect = 'copy'
        if (workspacePath) setExternalDropDir(workspacePath)
      }}
      onDragLeave={(e) => {
        if (!hasExternalFileDrag(e)) return
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setExternalDropDir(null)
      }}
      onDrop={(e) => {
        if (!hasExternalFileDrag(e) || !workspacePath) return
        handleExternalDrop(workspacePath, e)
      }}
    >
      {workspacePath && (
        <div className="h-9 pl-5 pr-4 flex items-center border-b border-ide-border shrink-0 gap-2 acrylic-titlebar-clean file-tab__header"
          onContextMenu={(e) => { e.preventDefault(); setSectionMenu({ x: e.clientX, y: e.clientY }) }}
          onMouseLeave={() => setSearchJustClosed(false)}
        >
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <PanelDirIcon className="w-3.5 h-3.5 text-ide-accent shrink-0" />
            <span className="text-sm text-ide-text font-medium truncate">
              {workspacePath.split(/[\\/]/).pop()}
            </span>
          </div>
          <button
            className="header-action text-ide-text-muted hover:text-ide-text shrink-0 w-5 flex items-center justify-center"
            onClick={() => window.dispatchEvent(new CustomEvent(QUICK_OPEN_EVENT))}
            title={t('Quick Open File')}
          >
            <Search className="ft-icon" />
          </button>
          <button
            className="header-action text-ide-text-muted hover:text-ide-text shrink-0 w-5 flex items-center justify-center"
            onClick={() => handleNewFile(workspacePath)}
            title={t('New File')}
          >
            <FilePlus className="ft-icon" />
          </button>
          <button
            className="header-action text-ide-text-muted hover:text-ide-text shrink-0 w-5 flex items-center justify-center"
            onClick={() => handleNewFolder(workspacePath)}
            title={t('New Folder')}
          >
            <FolderPlus className="ft-icon" />
          </button>
          <button
            className="text-ide-text-muted hover:text-ide-text transition-colors shrink-0 w-5 flex items-center justify-center"
            onClick={() => setExpandedDirs(new Set())}
            title={t('Collapse All')}
          >
            <svg viewBox="0 0 16 16" fill="currentColor" className="size-3.5">
              <path fillRule="evenodd" d="M2 2.75A.75.75 0 0 1 2.75 2h9.5a.75.75 0 0 1 0 1.5h-9.5A.75.75 0 0 1 2 2.75ZM2 6.25a.75.75 0 0 1 .75-.75h5.5a.75.75 0 0 1 0 1.5h-5.5A.75.75 0 0 1 2 6.25Zm0 3.5A.75.75 0 0 1 2.75 9h3.5a.75.75 0 0 1 0 1.5h-3.5A.75.75 0 0 1 2 9.75ZM9.22 9.53a.75.75 0 0 1 0-1.06l2.25-2.25a.75.75 0 0 1 1.06 0l2.25 2.25a.75.75 0 0 1-1.06 1.06l-.97-.97v5.69a.75.75 0 0 1-1.5 0V8.56l-.97.97a.75.75 0 0 1-1.06 0Z" clipRule="evenodd" />
            </svg>
          </button>
          {onRefresh && (
            <button
              className="text-ide-text-muted hover:text-ide-text transition-colors shrink-0 w-5 flex items-center justify-center"
              onClick={onRefresh}
              title={t('Refresh')}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="ft-icon">
                <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2" />
              </svg>
            </button>
          )}
        </div>
      )}
      <div
        className={`flex-1 min-h-0 overflow-y-auto file-tab__tree${workspacePath && externalDropDir && norm(externalDropDir) === norm(workspacePath) ? ' ring-1 ring-inset ring-ide-accent/60' : ''}`}
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest('.file-tree-item')) setSelectedNode(null)
        }}
        onContextMenu={(e) => {
          if (!workspacePath) return
          e.preventDefault()
          setSelectedNode(null)
          const rootNode: FileNode = { name: workspacePath.split(/[\\/]/).pop() || workspacePath, path: workspacePath, type: 'directory' }
          openFileContextMenu(e.clientX, e.clientY, rootNode)
        }}
      >
        {workspacePath && editingState && editingState.nodePath === workspacePath && (
          <RootInput
            editingState={editingState}
            onEditSubmit={handleEditSubmit}
            onEditCancel={handleEditCancel}
            t={t}
          />
        )}
        {(searchScope === null && searchQuery.trim()) ? (
          <div className="flex flex-col py-1">
            {searching && (
              <div className="px-3 py-2 text-xs text-ide-text-muted">{t('Searching...')}</div>
            )}
            {!searching && resultTree.length === 0 && (
              <div className="px-3 py-2 text-xs text-ide-text-muted">{t('No results')}</div>
            )}
            {resultTree.map(node => (
              <ResultTreeItem
                key={node.path}
                node={node}
                depth={0}
                collapsedDirs={collapsedResultDirs}
                expandedFiles={expandedResultFiles}
                onToggleDir={toggleResultDir}
                onToggleFile={toggleResultFileExpand}
                onOpenFileAtLine={onOpenFileAtLine}
                searchQuery={searchQuery}
                useRegex={useRegex}
                useCaseSensitive={useCaseSensitive}
              />
            ))}
            {!searching && searchTotal > searchResults.length && (
              <div className="px-3 py-1 text-[11px] text-ide-text-muted">
                {t('Showing first {n} of {total}').replace('{n}', String(searchResults.length)).replace('{total}', String(searchTotal))}
              </div>
            )}
          </div>
        ) : fileTree.length === 0 && !(editingState && editingState.nodePath === workspacePath) ? (
          <div className="flex items-center justify-center h-full text-ide-text-muted text-xs">
            {workspacePath ? t('Empty directory') : t('No workspace')}
          </div>
        ) : (
          <div className="flex flex-col py-1">
            {fileTree.map(node => (
              <FileTreeItem
                key={node.path}
                node={node}
                depth={0}
                expandedDirs={expandedDirs}
                onToggle={toggleDir}
                onOpenFile={(fullPath) => onOpenFileFromExplorer?.(fullPath)}
                onContextMenu={(e, node) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setSelectedNode(node)
                  openFileContextMenu(e.clientX, e.clientY, node)
                }}
                editingState={editingState}
                onEditSubmit={handleEditSubmit}
                onEditCancel={handleEditCancel}
                highlightedFilePath={highlightedFilePath}
                onPreviewMarkdown={onPreviewMarkdown}
                onPreviewImage={onPreviewImage}
                onOpenInBrowser={onOpenInBrowser}
                onSearchInFolder={(p) => openSearch(p)}
                onNewFile={handleNewFile}
                onNewFolder={handleNewFolder}
                inlineSearch={inlineSearchPayload}
                onCopyPath={handleCopyPath}
                brushActive={brushActive}
                workspacePath={workspacePath}
                externalDropTarget={externalDropDir}
                onExternalDragOver={setExternalDropDir}
                onExternalDrop={handleExternalDrop}
                selectedPath={selectedNode ? norm(selectedNode.path) : null}
                onSelect={setSelectedNode}
              />
            ))}
          </div>
        )}
      </div>
      {sectionVis.arch && docTree.length > 0 && (
        <div className="shrink-0 border-t border-ide-border file-tab__section" style={{ maxHeight: '45%', overflowY: 'auto' }}>
          <div
            className={`pl-5 pr-2 py-1 text-xs uppercase tracking-wider sticky top-0 bg-ide-sidebar/95 backdrop-blur-sm flex items-center gap-1 cursor-pointer hover:bg-ide-hover select-none border-b border-ide-border file-tab__section-header ${archExpanded ? 'text-ide-accent' : 'text-ide-text-muted'}`}
            onClick={() => setArchExpanded(!archExpanded)}
          >
            <Lightbulb size={12} className={archExpanded ? 'text-ide-warning' : 'text-ide-text-muted'} />
            <span className="file-tab__section-title">arch</span>
          </div>
          {archExpanded && docTree.map(node => (
            <DocTreeItem
              key={node.path}
              node={node}
              depth={0}
              expandedDirs={expandedDocDirs}
              onToggle={(path) => setExpandedDocDirs(prev => {
                const next = new Set(prev)
                if (next.has(path)) next.delete(path)
                else next.add(path)
                return next
              })}
              onOpenFile={(fullPath) => onOpenFileFromExplorer?.(fullPath)}
              workspacePath={workspacePath || ''}
            />
          ))}
        </div>
      )}

      {/* Confirm Dialog */}
      {confirmAction && (
        <ModalOverlay onClose={() => setConfirmAction(null)}>
          <div className="bg-ide-bg border border-ide-border rounded shadow-lg p-4 max-w-sm mx-4" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm text-ide-text mb-4">
              {t('Delete {fileName}?').replace('{fileName}', confirmAction.fileName)}
            </p>
            <div className="flex justify-end gap-2">
              <button
                className="px-3 py-1.5 text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover rounded"
                onClick={() => setConfirmAction(null)}
              >
                {t('Cancel')}
              </button>
              <button
                className="px-3 py-1.5 text-xs bg-ide-danger hover:bg-red-600 text-white rounded"
                onClick={async () => {
                  const { filePath } = confirmAction
                  setConfirmAction(null)
                  const result = await window.api.file.delete(filePath)
                  if (!result?.error) onFileDeleted?.(filePath)
                  const sep = filePath.includes('\\') ? '\\' : '/'
                  const parentDir = filePath.substring(0, filePath.lastIndexOf(sep))
                  await refreshDir(parentDir)
                }}
              >
                {t('Confirm')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Context Menu for file explorer */}
      {fileContextMenu && (() => {
        const isRoot = fileContextMenu.node.path === workspacePath
        const pasteLabel = clipboardDesc && clipboardDesc.paths.length > 0
          ? <>{t('Paste')} ({clipboardDesc.operation === 'cut' ? t('Move') : t('Copy')}: {baseName(clipboardDesc.paths[0])}{clipboardDesc.paths.length > 1 ? ` +${clipboardDesc.paths.length - 1}` : ''})</>
          : null
        return (
        <div
          className="fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1 z-50"
          style={{ left: fileContextMenu.x, top: fileContextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {fileContextMenu.node.type === 'directory' ? (
            <>
              <ContextMenuItem
                icon={<FolderOpen className="ft-icon" />}
                label={t('Open Folder in Explorer')}
                onClick={() => handleOpenExplorer(fileContextMenu.node)}
              />
              {isRoot && (
                <>
                  <ContextMenuItem
                    icon={<FilePlus className="ft-icon" />}
                    label={t('New File')}
                    onClick={() => handleNewFile(fileContextMenu.node.path)}
                  />
                  <ContextMenuItem
                    icon={<FolderPlus className="ft-icon" />}
                    label={t('New Folder')}
                    onClick={() => handleNewFolder(fileContextMenu.node.path)}
                  />
                </>
              )}
              {(pasteLabel || !isRoot) && <div className="border-t border-ide-border my-1" />}
              {pasteLabel && (
                <ContextMenuItem
                  icon={<ClipboardPaste className="ft-icon" />}
                  label={pasteLabel}
                  onClick={() => handlePaste(fileContextMenu.node.path)}
                />
              )}
              {!isRoot && (
                <>
                  <ContextMenuItem
                    icon={<Scissors className="ft-icon" />}
                    label={t('Cut')}
                    onClick={() => handleCut(fileContextMenu.node)}
                  />
                  <ContextMenuItem
                    icon={<Copy className="ft-icon" />}
                    label={t('Copy')}
                    onClick={() => handleCopy(fileContextMenu.node)}
                  />
                </>
              )}
            </>
          ) : (
            <>
              <ContextMenuItem
                icon={<FolderOpen className="ft-icon" />}
                label={t('Open in Explorer')}
                onClick={() => handleOpenExplorer(fileContextMenu.node)}
              />
              <ContextMenuItem
                icon={copied
                  ? <Check className="ft-icon text-ide-success" strokeWidth={3} />
                  : <Route className="ft-icon" />}
                label={t('Copy Path')}
                onClick={() => handleCopyFilePath(fileContextMenu.node.path)}
              />
              {onCompareWithCurrent && currentEditFilePath && currentEditFilePath !== fileContextMenu.node.path && (
                <>
                  <div className="border-t border-ide-border my-1" />
                  <ContextMenuItem
                    icon={<GitCompare className="ft-icon" />}
                    label={t('Compare with Current')}
                    onClick={() => {
                      onCompareWithCurrent(fileContextMenu.node.path)
                      setFileContextMenu(null)
                    }}
                  />
                </>
              )}
              <div className="border-t border-ide-border my-1" />
              {pasteLabel && (
                <ContextMenuItem
                  icon={<ClipboardPaste className="ft-icon" />}
                  label={pasteLabel}
                  onClick={() => handlePaste(parentDirOf(fileContextMenu.node.path, workspacePath))}
                />
              )}
              <ContextMenuItem
                icon={<Scissors className="ft-icon" />}
                label={t('Cut')}
                onClick={() => handleCut(fileContextMenu.node)}
              />
              <ContextMenuItem
                icon={<Copy className="ft-icon" />}
                label={t('Copy')}
                onClick={() => handleCopy(fileContextMenu.node)}
              />
            </>
          )}
          {!isRoot && (
            <>
              <div className="border-t border-ide-border my-1" />
              <ContextMenuItem
                icon={<EditIcon size={14} className="ft-icon" />}
                label={t('Rename')}
                onClick={() => handleFileRename(fileContextMenu.node)}
              />
              <ContextMenuItem
                icon={<Trash2 className="ft-icon" />}
                danger
                label={t('Delete')}
                onClick={() => handleFileDeleteFromMenu(fileContextMenu.node)}
              />
            </>
          )}
          {isRoot && (
            <>
              <div className="border-t border-ide-border my-1" />
              <button
                className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-ide-text hover:bg-ide-hover whitespace-nowrap"
                onClick={() => toggleArch()}
              >
                <span className={`ft-icon flex items-center justify-center ${sectionVis.arch ? 'text-ide-text' : 'text-ide-text-muted/30'}`}>
                  {sectionVis.arch ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="ft-icon">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="ft-icon opacity-30" />
                  )}
                </span>
                <span>arch</span>
              </button>
            </>
          )}
        </div>
      )})()}

      {/* 标题栏右键菜单：切换 arch 显隐 */}
      {sectionMenu && (
        <div
          ref={sectionMenuRef}
          className="fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1 z-50 min-w-[140px]"
          style={{ left: Math.min(sectionMenu.x, window.innerWidth - 180), top: Math.min(sectionMenu.y, window.innerHeight - 120) }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-ide-text hover:bg-ide-hover whitespace-nowrap"
            onClick={() => toggleArch()}
          >
            <span className={`ft-icon flex items-center justify-center ${sectionVis.arch ? 'text-ide-text' : 'text-ide-text-muted/30'}`}>
              {sectionVis.arch ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="ft-icon">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="ft-icon opacity-30" />
              )}
            </span>
            <span>arch</span>
          </button>
        </div>
      )}

    </div>
  )
}
