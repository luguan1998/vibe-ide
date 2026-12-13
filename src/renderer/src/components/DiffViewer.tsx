import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import type { ReactNode } from 'react'
import { Editor, DiffEditor } from '@monaco-editor/react'
import { useTheme } from '../themes'
import { ENCODING_GROUPS, DEFAULT_ENCODING } from '@shared/encodings'
import { useI18n } from '../i18n'
import { FileIcon } from './FileIcons'
import OutlineTrigger from './OutlineTrigger'
import { ADD_ANNOTATION_EVENT } from './vibeEvents'
import { LSP_LANG_TO_SERVER } from '@shared/types'
import { baseName } from '../fileTabs'
import type { TabSnapshot, TabRuntime } from '../fileTabs'

let _monacoConfigured = false
function configureMonacoBase(monaco: any) {
  if (_monacoConfigured) return
  _monacoConfigured = true
  const compilerOpts = {
    target: monaco.languages.typescript.ScriptTarget.ES2020,
    allowNonTsExtensions: true,
    moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
    module: monaco.languages.typescript.ModuleKind.CommonJS,
    jsx: monaco.languages.typescript.JsxEmit.React,
    noEmit: true
  }
  monaco.languages.typescript.typescriptDefaults.setCompilerOptions(compilerOpts)
  monaco.languages.typescript.javascriptDefaults.setCompilerOptions({ ...compilerOpts, allowJs: true })
  monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: true })
  monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: true })
}

// 语言映射表提至模块层 — 避免每次渲染重建 100+ 键值
const langMap: Record<string, string> = {
  'ts': 'typescript', 'tsx': 'typescript', 'mts': 'typescript', 'cts': 'typescript',
  'js': 'javascript', 'mjs': 'javascript', 'cjs': 'javascript', 'jsx': 'javascript',
  'py': 'python', 'pyw': 'python',
  'rs': 'rust', 'go': 'go', 'java': 'java', 'kt': 'kotlin', 'kts': 'kotlin',
  'c': 'c', 'cpp': 'cpp', 'h': 'c', 'hpp': 'cpp',
  'cc': 'cpp', 'cxx': 'cpp', 'c++': 'cpp', 'hh': 'cpp', 'hxx': 'cpp', 'h++': 'cpp',
  'inl': 'cpp', 'ipp': 'cpp', 'tpp': 'cpp',
  'cs': 'csharp', 'csx': 'csharp', 'cake': 'csharp',
  'rb': 'ruby', 'php': 'php', 'swift': 'swift', 'dart': 'dart',
  'scala': 'scala', 'sc': 'scala', 'sbt': 'scala',
  'clj': 'clojure', 'cljs': 'clojure', 'cljc': 'clojure', 'edn': 'clojure',
  'fs': 'fsharp', 'fsx': 'fsharp', 'jl': 'julia',
  'ex': 'elixir', 'exs': 'elixir',
  'pl': 'perl', 'pm': 'perl', 'lua': 'lua', 'r': 'r', 'coffee': 'coffeescript',
  'sol': 'sol', 'proto': 'protobuf',
  'json': 'json', 'lock': 'json',
  'yaml': 'yaml', 'yml': 'yaml', 'toml': 'toml', 'xml': 'xml',
  'html': 'html', 'htm': 'html', 'vue': 'html', 'cshtml': 'razor',
  'css': 'css', 'scss': 'scss', 'less': 'less',
  'md': 'markdown', 'mdx': 'mdx',
  'sql': 'sql',
  'sh': 'shell', 'bash': 'shell',
  'bat': 'bat', 'cmd': 'bat',
  'ps1': 'powershell', 'psm1': 'powershell', 'psd1': 'powershell',
  'dockerfile': 'dockerfile',
  'tf': 'hcl', 'tfvars': 'hcl',
  'ini': 'ini', 'properties': 'ini',
  'gd': 'gdscript', 'gdshader': 'gdshader',
  'tscn': 'ini', 'tres': 'ini',
  'graphql': 'graphql', 'gql': 'graphql',
  'handlebars': 'handlebars', 'hbs': 'handlebars',
  'pug': 'pug', 'jade': 'pug', 'twig': 'twig',
  'sv': 'systemverilog', 'svh': 'systemverilog',
  'v': 'verilog', 'vh': 'verilog',
  'gitignore': 'plaintext', 'env': 'plaintext', 'txt': 'plaintext'
}
function getLanguageFromFile(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || ''
  return langMap[ext] || 'plaintext'
}

const COMPILE_DB_PROMPT = "Create a compile_flags.txt in this project's root so clangd can resolve #include paths: detect the build system, write one -I<dir> line per header search directory, and confirm no headers are reported missing. If the build system can export compile_commands.json instead, prefer that. This IDE ships its own clangd, so no install is needed — use it to verify the result."

// 引用可能上百条，浮层只渲染前这么多，其余在标题上标出来
const REFERENCES_MAX = 200
// 引用数不超过这个值的文件在结果里默认展开，省掉逐组点开
const REFS_AUTO_EXPAND_MAX = 3

// 列表里的代码缩略：把命中的符号点亮，与编辑器里的引用高亮同观感
function highlightMatches(text: string, word: string): React.ReactNode {
  if (!word || !text.includes(word)) return text
  return text.split(word).map((part, i) => (
    i === 0 ? part : <span key={i}><span className="text-ide-accent">{word}</span>{part}</span>
  ))
}

// 取某行源码做列表缩略。当前文件用内存 buffer（含未保存改动），异文件返回空串由调用方回落
function makeLineReader(targetPath: string, buffer: string | undefined) {
  const targetNorm = targetPath.replace(/\\/g, '/').toLowerCase()
  let lines: string[] | null = null
  return (p: string, ln: number): string => {
    if (p.replace(/\\/g, '/').toLowerCase() !== targetNorm) return ''
    if (!lines) lines = (buffer ?? '').split(/\r\n|\r|\n/)
    return (lines[ln - 1] ?? '').trim().slice(0, 120)
  }
}

// 跳转候选里的测试文件。目录段逐段精确匹配，不做子串 —— 否则 contest/、test-utils/ 会被误伤
const TEST_DIR_SEGMENTS = new Set(['test', 'tests', '__tests__', 'spec', 'specs', 'e2e', '__mocks__', 'fixtures'])
function isTestPath(fullPath: string): boolean {
  const norm = fullPath.replace(/\\/g, '/')
  const lower = norm.toLowerCase()
  const segs = lower.split('/')
  const file = segs[segs.length - 1] || ''
  if (segs.slice(0, -1).some(s => TEST_DIR_SEGMENTS.has(s))) return true
  if (/\.(test|spec)\.[^.]+$/.test(file)) return true
  if (/^test_.+\.py$/.test(file)) return true
  if (/_test\.(py|go|rs|rb|js|ts)$/.test(file)) return true
  if (/_spec\.rb$/.test(file)) return true
  // Java/Kotlin/C# 惯例是 FooTest，保留大小写以免 Latest.java 撞上
  if (/Tests?\.(java|kt|cs|scala)$/.test(norm)) return true
  return false
}

interface DefHintCtx {
  root?: string
  langId: string
  serverEnabled: boolean
  fullPath: string
  text: string
}

// Ctrl+hover 下划线（VS Code 同款）。必须由 LSP 确认真有定义才划线，否则关键字、字符串里的词
// 也会被标上，反馈就是错的。点击仍由 handleJumpMouseDown 处理，这里只管视觉。
function attachDefHint(
  editor: any,
  monaco: any,
  isVisible: () => boolean,
  getCtx: () => DefHintCtx,
): { dispose: () => void } {
  let decoIds: string[] = []
  let gen = 0
  let lastKey = ''
  let hoverPos: { lineNumber: number; column: number } | null = null

  const clearDeco = () => {
    if (decoIds.length) {
      try { editor.deltaDecorations(decoIds, []) } catch {}
      decoIds = []
    }
  }
  // gen 一并推进：松手/移开时正在飞的那次查询返回后不得再把下划线画回来
  const reset = () => { clearDeco(); lastKey = ''; gen++ }

  const evaluate = async (ctrl: boolean) => {
    if (!ctrl || !isVisible()) { reset(); return }
    const pos = hoverPos
    const ctx = getCtx()
    if (!pos || !ctx.serverEnabled || !ctx.root) { reset(); return }
    // IWordAtPosition 只有 word/startColumn/endColumn，行号得从 pos 取
    const wordInfo = editor.getModel()?.getWordAtPosition(pos)
    if (!wordInfo?.word || wordInfo.word.length > 120) { reset(); return }
    const lineNumber = pos.lineNumber
    const key = `${lineNumber}:${wordInfo.startColumn}:${wordInfo.endColumn}`
    // lastKey 记的是"已问过的词"，与是否划上线无关 —— 否则同一个词上未命中时会反复重问
    if (key === lastKey) return
    lastKey = key
    const g = ++gen
    let hit = false
    try {
      const r = await window.api.lsp.definition({
        root: ctx.root, langId: ctx.langId, fullPath: ctx.fullPath, text: ctx.text,
        line: lineNumber, column: wordInfo.startColumn,
      })
      // 冷启动那一次必然失败；放开去重让服务器就绪后的下一次移动能补上，否则同一词上永远不重试
      if (r?.state === 'warming') lastKey = ''
      hit = r?.state === 'ok' && !!r.locations?.length
    } catch {}
    if (g !== gen) return
    if (!hit) { clearDeco(); return }
    try {
      decoIds = editor.deltaDecorations(decoIds, [{
        range: new monaco.Range(lineNumber, wordInfo.startColumn, lineNumber, wordInfo.endColumn),
        options: { inlineClassName: 'vibe-def-link', stickiness: 0 },
      }])
    } catch {}
  }

  const moveD = editor.onMouseMove((e: any) => {
    hoverPos = e.target?.position ?? null
    evaluate(!!(e.event?.ctrlKey || e.event?.metaKey))
  })
  // onMouseMove 只在移动时触发；鼠标停着按下 Ctrl 也应立刻提示，故补一组键监听
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return
    if (e.key !== 'Control' && e.key !== 'Meta') return
    evaluate(true)
  }
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key !== 'Control' && e.key !== 'Meta') return
    reset()
  }
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)

  return {
    dispose: () => {
      reset()
      try { moveD.dispose() } catch {}
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    },
  }
}

// 调用图请求：codegraph 走 word（索引里按名查符号），LSP 走 position（语言服务器只看光标处）
export interface CallGraphRequest {
  word: string
  fullPath: string
  line: number
  column: number
  text: string
  langId: string
  root: string
}

interface DiffViewerProps {
  filePath: string          // 相对路径（用于 git 操作）
  fullPath: string          // 完整路径（用于 file read/write）
  gitRoot?: string          // 指定仓库根（跨会话审阅 worktree 时用）
  isStaged: boolean
  commitHash?: string       // 查看历史 commit 时的 commit hash
  lineNumber?: number       // 跳转到指定行
  fontSize?: number         // 编辑器字体大小
  wordWrap?: boolean        // 是否自动换行
  scrollTrigger?: number    // PageUp/PageDown 触发滚动，变化时滚动一页
  hunkNavTrigger?: number   // 递增以跳到下一处改动（Git 面板空格）
  revision?: number         // 递增以强制重新加载内容
  onDismiss?: () => void  // 收起文件区回终端（ESC / 标题栏返回钮），tab 保活不关闭
  onOpenPreview?: () => void  // md 文件：编辑态用眼睛钮替换 Diff 钮，切回预览 tab
  onSaved?: (path: string) => Promise<void>
  defaultEdit?: boolean
  inlineDiff?: boolean      // 强制内联 diff 模式
  diffSplitRatio?: number   // 左右分栏占比（0.1~0.9，分隔线位置=左边占比）
  cursorRef?: React.MutableRefObject<{ fullPath: string; line: number; column: number } | null>
  visibleLineRef?: React.MutableRefObject<{ fullPath: string; line: number } | null>  // 视口中间可见行（居中还原用），供最近文件回写行号
  onOpenCallGraph?: (req: CallGraphRequest) => void          // 右键菜单 → 调用图（CodeGraph 索引）
  onOpenCallHierarchy?: (req: CallGraphRequest) => void       // 右键菜单 → 调用层级（LSP 实时）
  onViewLineHistory?: (fullPath: string, lineNumber: number, rev?: string, staged?: boolean) => void  // 右键菜单 → 查看这行修改记录
  jumpCwd?: string                              // 跳转：LSP 根目录（会话 cwd）
  lspLangs?: string[]                          // 已启用的语言服务器 id（App 侧 localStorage 状态）
  lspMultiDef?: string                         // 多结果处理：peek（列出选）| goto（直接跳第一个）
  onJumpToFile?: (fullPath: string, line: number) => void  // Ctrl+Click 跳转：打开文件并定位
  compareOriginalContent?: string  // 左侧对比文件内容（文件对比模式）
  compareOriginalPath?: string     // 左侧对比文件路径（文件对比模式）
  onAnnotationTrigger?: (start: number, end: number) => void
  brushActive?: boolean
  onOutlineNavigate?: (line: number, headingName?: string) => void
  headerLeading?: ReactNode   // 容器注入的标题栏左组（tab 条等），null 时非激活 tab
  isActive?: boolean          // display 可见性（多 tab 保活）
  tabId?: string
  jumpNonce?: number          // 递增以强制重复跳转到同一行
  getSnapshot?: () => TabSnapshot | null
  onPushSnapshot?: (s: TabSnapshot) => void
  onRuntimeChange?: (rt: TabRuntime | null) => void
  onViewModeChange?: (mode: ViewMode) => void
  viewMode?: ViewMode           // 容器回传 tab.viewMode：外部改值（git 面板以 diff 复用已开 tab）时采纳切换
  onUnreadableChange?: (fullPath: string, unreadable: boolean) => void  // 过大/二进制读不出内容（只剩 Force Open 占位）
}

type ViewMode = 'diff' | 'edit'

// 单行回退：从 ILineChange[] 构建 modified 侧改动行集合。纯 deleted（mE===0）跳过——
// modified 侧无真实行，inline 模式虚拟行 hover 不可靠，让用户用现有 gutter 圆钮。
function buildChangedModifiedLines(changes: any[]): Set<number> {
  const s = new Set<number>()
  for (const c of changes) {
    const mE = c.modifiedEndLineNumber
    if (!mE || mE === 0) continue
    for (let ln = c.modifiedStartLineNumber; ln <= mE; ln++) s.add(ln)
  }
  return s
}

// 单行回退：计算单个 edit { range, text }，三态（纯 added 删行 / 单行替换 / 多行或 deleted 整块）
function computeRevertEdit(monaco: any, modEd: any, origEd: any, change: any, hoverLn: number): { range: any; text: string } | null {
  const modModel = modEd.getModel()
  const origModel = origEd?.getModel()
  if (!modModel || !origModel) return null
  if (hoverLn > modModel.getLineCount()) return null

  const oS = change.originalStartLineNumber
  const oE = change.originalEndLineNumber
  const mS = change.modifiedStartLineNumber
  const mE = change.modifiedEndLineNumber

  if (oE === 0) {
    const lineCount = modModel.getLineCount()
    if (hoverLn < lineCount) {
      return { range: new monaco.Range(hoverLn, 1, hoverLn + 1, 1), text: '' }
    }
    return { range: new monaco.Range(hoverLn, 1, hoverLn, modModel.getLineMaxColumn(hoverLn)), text: '' }
  }

  if (mS === mE && oS === oE) {
    return {
      range: new monaco.Range(mS, 1, mS, modModel.getLineMaxColumn(mS)),
      text: origModel.getLineContent(oS)
    }
  }

  if (mE === 0) {
    const origText = origModel.getValueInRange(
      new monaco.Range(oS, 1, oE, origModel.getLineMaxColumn(oE))
    )
    const lineCount = modModel.getLineCount()
    const suffix = mS <= lineCount ? '\n' : ''
    return { range: new monaco.Range(mS, 1, mS, 1), text: origText + suffix }
  }
  const offset = hoverLn - mS
  if (offset >= 0 && offset <= oE - oS) {
    const origLine = oS + offset
    return {
      range: new monaco.Range(hoverLn, 1, hoverLn, modModel.getLineMaxColumn(hoverLn)),
      text: origModel.getLineContent(origLine)
    }
  }
  const lineCount = modModel.getLineCount()
  if (hoverLn < lineCount) {
    return { range: new monaco.Range(hoverLn, 1, hoverLn + 1, 1), text: '' }
  }
  return { range: new monaco.Range(hoverLn, 1, hoverLn, modModel.getLineMaxColumn(hoverLn)), text: '' }
}

// 取编辑器实际行高（EditorLayoutInfo.lineHeight 在 0.52 类型上不存在，用 getTopForLineNumber 实测）
function getEditorLineHeight(ed: any): number {
  try {
    const lc = ed?.getModel()?.getLineCount?.() || 0
    if (lc >= 2) {
      const h = ed.getTopForLineNumber(2) - ed.getTopForLineNumber(1)
      if (h > 0) return h
    }
  } catch {}
  return 19
}

// 单行回退浮钮：根据编辑器当前视口计算行的绝对 top
function computeRevertBtnTop(editor: any, ln: number): number {
  const top = editor.getTopForLineNumber(ln) - editor.getScrollTop()
  const lh = getEditorLineHeight(editor)
  return top + (lh - 22) / 2
}

// 中缝 gutter（内置撤销按钮所在竖框）宽度 Monaco 硬编码 35px（gutterFeature.js const width），无 options 可调：
// 取内部实例同时改写 width 可观测值（布局）与 DOM 宽度，两处必须同源；sash 拖拽条仍按 35px 定位需补差
const MONACO_DIFF_GUTTER_WIDTH = 35
const DIFF_GUTTER_WIDTH = 24

function applyNarrowDiffGutter(editor: any) {
  try {
    const gutter = editor?._gutter?.get?.()
    const width = gutter?.width
    const dom: HTMLElement | undefined = gutter?.elements?.gutter
    if (!width?.read || !dom) return
    if (!gutter.__narrowed) {
      gutter.__narrowed = true
      gutter.width = {
        get: () => (width.get() ? DIFF_GUTTER_WIDTH : 0),
        read: (r: any) => (width.read(r) ? DIFF_GUTTER_WIDTH : 0)
      }
    }
    dom.style.width = DIFF_GUTTER_WIDTH + 'px'
    const sash = editor.getDomNode?.()?.querySelector(':scope > .monaco-sash') as HTMLElement | null
    if (sash) sash.style.marginLeft = MONACO_DIFF_GUTTER_WIDTH - DIFF_GUTTER_WIDTH + 'px'
  } catch {}
}

interface JumpItem {
  fullPath: string
  line: number
  label: string
  detail?: string
}

// 跳转候选浮层的可见行：引用按文件合并成「组头 + 展开的条目」，定义候选仍是平铺条目
type JumpRow =
  | { kind: 'group'; key: string; label: string; count: number }
  | { kind: 'item'; item: JumpItem }

const DiffViewer = React.memo(function DiffViewer({ filePath, fullPath, gitRoot, isStaged, commitHash, lineNumber, fontSize = 14, wordWrap = false, scrollTrigger, hunkNavTrigger, revision, onDismiss, onOpenPreview, onSaved, defaultEdit, inlineDiff = false, diffSplitRatio = 0.3, cursorRef, visibleLineRef, onOpenCallGraph, onOpenCallHierarchy, onViewLineHistory, jumpCwd, lspLangs, lspMultiDef, onJumpToFile, compareOriginalContent, compareOriginalPath, onAnnotationTrigger, brushActive, onOutlineNavigate, headerLeading, isActive = true, tabId, jumpNonce, getSnapshot, onPushSnapshot, onRuntimeChange, onViewModeChange, viewMode: externalViewMode, onUnreadableChange }: DiffViewerProps) {
  const { theme: currentTheme } = useTheme()
  const { t } = useI18n()

  // 从容器持续快照读取（仅右栏收起导致 remount 时非空）：恢复 dirty buffer / viewMode / encoding / 滚动行
  const restoreSnapRef = useRef<TabSnapshot | null | undefined>(undefined)
  if (restoreSnapRef.current === undefined) restoreSnapRef.current = getSnapshot ? getSnapshot() : null
  const restoreSnap = restoreSnapRef.current
  const restorePendingRef = useRef(!!restoreSnap)

  const [viewMode, setViewMode] = useState<ViewMode>(externalViewMode ?? restoreSnap?.viewMode ?? (defaultEdit ? 'edit' : 'diff'))
  const viewModeRef = useRef(viewMode)
  viewModeRef.current = viewMode

  const onViewModeChangeRef = useRef(onViewModeChange)
  onViewModeChangeRef.current = onViewModeChange
  useEffect(() => { onViewModeChangeRef.current?.(viewMode) }, [viewMode])

  // 外部 viewMode（git 面板复用已开 tab）→ 直接跟随
  useEffect(() => {
    if (externalViewMode) setViewMode(externalViewMode)
  }, [externalViewMode])

  // Reset viewMode when file changes
  const prevFullPathRef = useRef(fullPath)
  useEffect(() => {
    if (prevFullPathRef.current === fullPath) return
    prevFullPathRef.current = fullPath
    setViewMode(defaultEdit ? 'edit' : 'diff')
  }, [fullPath, defaultEdit])
  const [originalContent, setOriginalContent] = useState<string>('')
  const [modifiedContent, setModifiedContent] = useState<string>('')
  const [, setSaving] = useState(false)
  const [editLoading, setEditLoading] = useState(false)
  const [diffLoading, setDiffLoading] = useState(false)
  const [isDirty, setIsDirty] = useState(false)
  const isDirtyRef = useRef(isDirty)
  isDirtyRef.current = isDirty
  const savedContentRef = useRef('')
  const justLoadedRef = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const [currentEncoding, setCurrentEncoding] = useState<string>(DEFAULT_ENCODING)
  const [currentBom, setCurrentBom] = useState<boolean>(false)
  const [encodingInfo, setEncodingInfo] = useState<string>('')
  const [unreadableReason, setUnreadableReason] = useState<string>('')

  const onUnreadableChangeRef = useRef(onUnreadableChange)
  onUnreadableChangeRef.current = onUnreadableChange
  useEffect(() => { onUnreadableChangeRef.current?.(fullPath, !!unreadableReason) }, [unreadableReason, fullPath])

  const [encodingContextMenu, setEncodingContextMenu] = useState<{ x: number; y: number } | null>(null)
  const contextMenuRef = useRef<HTMLDivElement>(null)

  // Editor refs for imperative line jumping
  const diffEditorRef = useRef<any>(null)
  const editEditorRef = useRef<any>(null)
  const monacoRef = useRef<any>(null)
  const onAnnotationTriggerRef = useRef(onAnnotationTrigger)
  onAnnotationTriggerRef.current = onAnnotationTrigger
  const brushActiveRef = useRef(brushActive)
  brushActiveRef.current = brushActive
  const handleAnnotationClick = useCallback((start: number, end: number) => {
    onAnnotationTriggerRef.current?.(start, end)
  }, [])
  const handleAnnotationClickRef = useRef(handleAnnotationClick)
  handleAnnotationClickRef.current = handleAnnotationClick

  // 单行回退 hover 浮钮
  const revertingRef = useRef(false)
  const lineChangesRef = useRef<any[]>([])
  const changedModifiedLinesRef = useRef<Set<number>>(new Set())
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const enabledRef = useRef(false)
  const diffDisposablesRef = useRef<Array<{ dispose?: () => void }>>([])
  const defHintDisposablesRef = useRef<Array<{ dispose: () => void }>>([])
  // 首次 diff 就绪后自动跳到第一处修改（无指定行号时）；切文件重置
  const autoJumpedRef = useRef(false)
  const pendingEditLineRef = useRef<number | null>(null)
  const [revertBtn, setRevertBtn] = useState<{ visible: boolean; top: number; ln: number }>({ visible: false, top: 0, ln: 0 })
  const revertBtnDomRef = useRef<HTMLButtonElement | null>(null)
  const lastRevertLnRef = useRef<number | null>(null)

  // 仅普通 staged/unstaged diff 启用单行回退（历史只读 / 文件对比 禁用）
  useEffect(() => {
    enabledRef.current = !commitHash && compareOriginalContent === undefined
  }, [commitHash, compareOriginalContent])

  // Dispose Monaco editors before unmount to prevent "TextModel got disposed before DiffEditorWidget model got reset"
  // Use useLayoutEffect so cleanup runs before @monaco-editor/react's useEffect cleanup
  React.useLayoutEffect(() => {
    return () => {
      // Dispose call-graph + line-history actions before disposing editors
      try {
        diffEditorRef.current?.getModifiedEditor()?._goToDefinitionActionDisposable?.dispose?.()
      } catch {}
      try {
        diffEditorRef.current?.getModifiedEditor()?._callGraphActionDisposable?.dispose?.()
      } catch {}
      try {
        diffEditorRef.current?.getModifiedEditor()?._callHierarchyActionDisposable?.dispose?.()
      } catch {}
      try {
        diffEditorRef.current?.getModifiedEditor()?._lineHistoryActionDisposable?.dispose?.()
      } catch {}
      try {
        editEditorRef.current?._goToDefinitionActionDisposable?.dispose?.()
      } catch {}
      try {
        editEditorRef.current?._callGraphActionDisposable?.dispose?.()
      } catch {}
      try {
        editEditorRef.current?._callHierarchyActionDisposable?.dispose?.()
      } catch {}
      try {
        editEditorRef.current?._lineHistoryActionDisposable?.dispose?.()
      } catch {}
      // 单行回退 disposable + hide timer
      for (const d of diffDisposablesRef.current) {
        try { d?.dispose?.() } catch {}
      }
      diffDisposablesRef.current = []
      for (const d of defHintDisposablesRef.current) {
        try { d?.dispose?.() } catch {}
      }
      defHintDisposablesRef.current = []
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
      // 抓取 model 引用：widget dispose 后 getModel 链路不可靠，必须先抓
      let diffOrigModel: any = null
      let diffModModel: any = null
      let editModel: any = null
      try { diffOrigModel = diffEditorRef.current?.getOriginalEditor?.()?.getModel?.() } catch {}
      try { diffModModel = diffEditorRef.current?.getModifiedEditor?.()?.getModel?.() } catch {}
      try { editModel = editEditorRef.current?.getModel?.() } catch {}
      // DiffEditor widget must be disposed before its models are disposed
      if (diffEditorRef.current) {
        try {
          diffEditorRef.current.dispose?.()
        } catch {}
        diffEditorRef.current = null
      }
      if (editEditorRef.current) {
        try {
          editEditorRef.current.dispose?.()
        } catch {}
        editEditorRef.current = null
      }
      // widget 已 dispose，显式释放 model：库 cleanup 此时拿不到 model，不补则每开一文件泄漏一份
      try { diffOrigModel?.dispose?.() } catch {}
      try { diffModModel?.dispose?.() } catch {}
      try { editModel?.dispose?.() } catch {}
    }
  }, [])

  // Jump to lineNumber whenever it changes (handles both mount and prop updates)
  useEffect(() => {
    const targetLn = (lineNumber && lineNumber > 0) ? lineNumber : (restorePendingRef.current ? restoreSnapRef.current?.line : undefined)
    if (!targetLn || targetLn <= 0) return
    if (!containerRef.current?.offsetParent) return
    try {
      // 保活的 tab 在 display:none 期间被 layout 成 0 高，automaticLayout 的 ResizeObserver 晚一帧才恢复，
      // 此时 revealLineInCenter 会按零高视口算滚动量、把目标行顶到顶部。先强制 layout 再滚
      if (viewMode === 'diff' && diffEditorRef.current) {
        diffEditorRef.current.layout()
        const modifiedEditor = diffEditorRef.current.getModifiedEditor()
        const count = modifiedEditor.getModel()?.getLineCount() || 0
        const ln = Math.min(targetLn, count)
        if (ln > 0) {
          modifiedEditor.revealLineInCenter(ln)
          modifiedEditor.setPosition({ lineNumber: ln, column: 1 })
          if (cursorRef) cursorRef.current = { fullPath, line: ln, column: 1 }
          if (visibleLineRef) visibleLineRef.current = { fullPath, line: ln }
        }
      } else if (viewMode === 'edit' && editEditorRef.current) {
        editEditorRef.current.layout()
        const count = editEditorRef.current.getModel()?.getLineCount() || 0
        const ln = Math.min(targetLn, count)
        if (ln > 0) {
          editEditorRef.current.revealLineInCenter(ln)
          editEditorRef.current.setPosition({ lineNumber: ln, column: 1 })
          if (cursorRef) cursorRef.current = { fullPath, line: ln, column: 1 }
          if (visibleLineRef) visibleLineRef.current = { fullPath, line: ln }
        }
      }
    } catch {}
  }, [lineNumber, jumpNonce, viewMode])

  // PageUp/PageDown: 滚动 diff 编辑器一页
  const prevScrollTrigger = useRef(scrollTrigger)
  useEffect(() => {
    if (scrollTrigger === undefined || prevScrollTrigger.current === undefined || prevScrollTrigger.current === scrollTrigger) return
    if (!containerRef.current?.offsetParent) return
    const delta = scrollTrigger - prevScrollTrigger.current
    prevScrollTrigger.current = scrollTrigger
    try {
      const editor = viewMode === 'diff'
        ? diffEditorRef.current?.getModifiedEditor()
        : editEditorRef.current
      if (!editor) return
      const layoutInfo = editor.getLayoutInfo()
      const pageHeight = layoutInfo.height * 0.5
      const newScrollTop = editor.getScrollTop() + delta * pageHeight
      editor.setScrollTop(Math.max(0, newScrollTop))
    } catch {}
  }, [scrollTrigger, viewMode])

  // Git 面板空格：跳到下一处改动（等价 Ctrl+PageDown）
  const prevHunkNavTrigger = useRef(hunkNavTrigger)
  useEffect(() => {
    if (hunkNavTrigger === undefined || prevHunkNavTrigger.current === undefined || prevHunkNavTrigger.current === hunkNavTrigger) return
    if (!containerRef.current?.offsetParent) return
    prevHunkNavTrigger.current = hunkNavTrigger
    try { diffEditorRef.current?.goToDiff('next') } catch {}
  }, [hunkNavTrigger])

  const loadContents = useCallback(async () => {
    setDiffLoading(true)
    try {
      let original: string
      let modified: string

      let worktreeEncoding: { encoding: string; bom: boolean } | undefined
      if (compareOriginalContent !== undefined) {
        // 文件对比模式：左侧 = 对比文件，右侧 = 当前文件
        original = compareOriginalContent
        const result = await window.api.file.readWithEncoding(fullPath)
        modified = result.error ? '' : (result.content || '')
        if (!result.error) worktreeEncoding = { encoding: result.encoding, bom: result.bom }
      } else if (commitHash) {
        // 查看历史 commit：左边是 parent 的文件内容，右边是 commit 时的文件内容
        const [parentResult, commitResult] = await Promise.all([
          window.api.git.showFile(`${commitHash}^`, filePath, gitRoot),
          window.api.git.showFile(commitHash, filePath, gitRoot)
        ])
        original = parentResult.error ? '' : parentResult.content
        modified = commitResult.error ? '' : (commitResult.content || '')
      } else if (isStaged) {
        // Staged: HEAD vs INDEX (git show '' = index)
        const [headResult, indexResult] = await Promise.all([
          window.api.git.showFile('HEAD', filePath, gitRoot),
          window.api.git.showFile('', filePath, gitRoot)
        ])
        original = headResult.error ? '' : headResult.content
        modified = indexResult.error ? '' : (indexResult.content || '')
      } else {
        // Unstaged: INDEX vs WORKTREE (readWithEncoding = working tree)
        const [indexResult, worktreeResult] = await Promise.all([
          window.api.git.showFile('', filePath, gitRoot),
          window.api.file.readWithEncoding(fullPath)
        ])
        original = indexResult.error ? '' : indexResult.content
        modified = worktreeResult.error ? '' : (worktreeResult.content || '')
        if (!worktreeResult.error) worktreeEncoding = { encoding: worktreeResult.encoding, bom: worktreeResult.bom }
      }
      if (worktreeEncoding) {
        setCurrentEncoding(worktreeEncoding.encoding)
        setCurrentBom(worktreeEncoding.bom)
      }

      const rs = restoreSnapRef.current
      const useRestore = restorePendingRef.current && !!rs?.dirty && rs.buffer !== undefined
      const restoreLine = restorePendingRef.current ? rs?.line : undefined
      restorePendingRef.current = false
      setOriginalContent(original)
      if (useRestore) {
        setModifiedContent(rs!.buffer!)
        savedContentRef.current = modified
        setIsDirty(true)
      } else {
        setModifiedContent(modified)
        savedContentRef.current = modified
        setIsDirty(false)
      }
      // Jump to line after content loads (onMount fires too early)
      const jumpLn = (lineNumber && lineNumber > 0) ? lineNumber : restoreLine
      if (jumpLn && jumpLn > 0) {
        setTimeout(() => {
          try {
            if (viewMode === 'diff' && diffEditorRef.current) {
              const e = diffEditorRef.current.getModifiedEditor()
              const c = e.getModel()?.getLineCount() || 0
              const ln = Math.min(jumpLn, c)
              if (ln > 0) { e.revealLineInCenter(ln); e.setPosition({ lineNumber: ln, column: 1 }) }
            } else if (viewMode === 'edit' && editEditorRef.current) {
              const c = editEditorRef.current.getModel()?.getLineCount() || 0
              const ln = Math.min(jumpLn, c)
              if (ln > 0) { editEditorRef.current.revealLineInCenter(ln); editEditorRef.current.setPosition({ lineNumber: ln, column: 1 }) }
            }
          } catch {}
        }, 100)
      }
      justLoadedRef.current = true
    } catch {
      setOriginalContent('')
      setModifiedContent('')
    } finally {
      setDiffLoading(false)
    }
  }, [filePath, fullPath, gitRoot, isStaged, commitHash, revision, compareOriginalContent])

  useEffect(() => {
    // edit 模式内容由 loadForEdit 负责，切回 diff 时再重新拉取
    if (viewMode === 'edit') return
    loadContents()
  }, [loadContents, viewMode])

  const loadForEdit = useCallback(async (encoding?: string, forceOpen?: boolean, keepBuffer?: boolean) => {
    const restoreLine = restorePendingRef.current ? restoreSnapRef.current?.line : undefined
    restorePendingRef.current = false
    try {
      const result = await window.api.file.readWithEncoding(fullPath, encoding, forceOpen)
      if (result.error) {
        setModifiedContent('')
        if (forceOpen) {
          setUnreadableReason('')
          setEncodingInfo(result.error)
        } else {
          setUnreadableReason(result.error)
        }
      } else {
        if (!keepBuffer) setModifiedContent(result.content)
        savedContentRef.current = result.content
        setCurrentBom(!!result.bom)
        setUnreadableReason('')
        if (!encoding && !keepBuffer) {
          setCurrentEncoding(result.encoding)
          if (result.bom) {
            setEncodingInfo(`BOM ${result.encoding.toUpperCase()}`)
          } else if (result.confidence < 1) {
            setEncodingInfo(`${Math.round(result.confidence * 100)}%`)
          } else {
            setEncodingInfo('')
          }
        }
        setIsDirty(keepBuffer ? true : false)
        const jumpLn = (lineNumber && lineNumber > 0) ? lineNumber : restoreLine
        if (jumpLn && jumpLn > 0) {
          setTimeout(() => {
            try {
              if (editEditorRef.current) {
                const c = editEditorRef.current.getModel()?.getLineCount() || 0
                const ln = Math.min(jumpLn, c)
                if (ln > 0) { editEditorRef.current.revealLineInCenter(ln); editEditorRef.current.setPosition({ lineNumber: ln, column: 1 }) }
              }
            } catch {}
          }, 100)
        }
      }
    } catch (err) {
      setModifiedContent('')
      setUnreadableReason('Failed to read file')
    }
    setEditLoading(false)
  }, [fullPath])

  useEffect(() => {
    if (viewMode === 'edit') {
      const rs = restoreSnapRef.current
      const keep = restorePendingRef.current && !!rs?.dirty && rs.buffer !== undefined
      if (keep) {
        setModifiedContent(rs!.buffer!)
        setIsDirty(true)
        if (rs!.encoding) setCurrentEncoding(rs!.encoding)
      }
      setEditLoading(true)
      loadForEdit(undefined, undefined, keep)
    }
  }, [viewMode, loadForEdit])

  // Monaco model 首帧以空内容创建，Windows 默认 EOL=CRLF；内容经 executeEdits 注入不重建 model，
  // LF 文件的 getValue() 会被整篇改写成 CRLF —— SSH 远端 Linux 文件一保存即全文件污染。
  // 内容落地后按文件真实换行拨回 model EOL（setEOL 同时把已污染缓冲归一）。
  useEffect(() => {
    const monaco = monacoRef.current
    if (!monaco) return
    const raw = savedContentRef.current
    // 只看首个换行：\r 开头（CRLF 或裸 CR）判 CRLF，否则 LF。indexOf 在首个命中处停止，不扫全文。
    const firstLf = raw.indexOf('\n')
    const firstCr = raw.indexOf('\r')
    let eol: number | null
    if (firstCr !== -1 && (firstLf === -1 || firstCr < firstLf)) {
      eol = monaco.editor.EndOfLineSequence.CRLF
    } else if (firstLf !== -1) {
      eol = monaco.editor.EndOfLineSequence.LF
    } else if (fullPath.startsWith('/')) {
      eol = monaco.editor.EndOfLineSequence.LF
    } else {
      eol = null
    }
    if (eol === null) return
    const models = viewMode === 'diff'
      ? [diffEditorRef.current?.getModifiedEditor?.()?.getModel?.(), diffEditorRef.current?.getOriginalEditor?.()?.getModel?.()]
      : [editEditorRef.current?.getModel?.()]
    for (const m of models) {
      try { m?.setEOL?.(eol) } catch {}
    }
  }, [modifiedContent, viewMode, fullPath, editLoading, diffLoading])

  const handleSave = useCallback(async () => {
    setSaving(true)
    try {
      await window.api.file.writeWithEncoding(fullPath, modifiedContent, currentEncoding, currentBom)
      if (onSaved) {
        await onSaved(filePath)
      }
    } catch (err) {
    }
    savedContentRef.current = modifiedContent
    setIsDirty(false)
    setSaving(false)
  }, [fullPath, filePath, modifiedContent, currentEncoding, currentBom, onSaved])

  const handleSaveRef = useRef(handleSave)
  handleSaveRef.current = handleSave
  const onOpenCallGraphRef = useRef(onOpenCallGraph)
  onOpenCallGraphRef.current = onOpenCallGraph
  const onOpenCallHierarchyRef = useRef(onOpenCallHierarchy)
  onOpenCallHierarchyRef.current = onOpenCallHierarchy
  const onViewLineHistoryRef = useRef(onViewLineHistory)
  onViewLineHistoryRef.current = onViewLineHistory

  // 运行态注册（容器关 tab 时取 dirty / save）
  const onRuntimeChangeRef = useRef(onRuntimeChange)
  onRuntimeChangeRef.current = onRuntimeChange
  useEffect(() => {
    onRuntimeChangeRef.current?.({ dirty: isDirty, save: () => handleSaveRef.current() })
    return () => onRuntimeChangeRef.current?.(null)
  }, [isDirty])

  // 持续快照推送（ref 写，0 re-render）：右栏收起导致 remount 时供新实例恢复
  const onPushSnapshotRef = useRef(onPushSnapshot)
  onPushSnapshotRef.current = onPushSnapshot
  const buildSnapshot = useCallback((): TabSnapshot => {
    const v = visibleLineRef?.current
    return {
      buffer: isDirtyRef.current ? modifiedContent : undefined,
      dirty: isDirtyRef.current,
      viewMode: viewModeRef.current,
      encoding: currentEncoding,
      bom: currentBom,
      line: v && v.fullPath === fullPath ? v.line : undefined,
    }
  }, [modifiedContent, currentEncoding, currentBom, fullPath, visibleLineRef])
  const buildSnapshotRef = useRef(buildSnapshot)
  buildSnapshotRef.current = buildSnapshot
  const scrollPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pushSnapshot = useCallback(() => {
    if (!tabId) return
    onPushSnapshotRef.current?.(buildSnapshotRef.current())
  }, [tabId])
  const scheduleScrollPush = useCallback(() => {
    if (scrollPushTimerRef.current) clearTimeout(scrollPushTimerRef.current)
    scrollPushTimerRef.current = setTimeout(() => {
      scrollPushTimerRef.current = null
      pushSnapshot()
    }, 250)
  }, [pushSnapshot])
  useEffect(() => {
    pushSnapshot()
  }, [isDirty, modifiedContent, viewMode, currentEncoding, currentBom, pushSnapshot])
  useEffect(() => () => {
    if (scrollPushTimerRef.current) clearTimeout(scrollPushTimerRef.current)
  }, [])

  // 切回 tab 时 display:none → flex，显式 layout + gutter 重算
  useEffect(() => {
    if (!isActive) return
    try {
      diffEditorRef.current?.layout?.()
      editEditorRef.current?.layout?.()
      if (diffEditorRef.current) applyNarrowDiffGutter(diffEditorRef.current)
    } catch {}
  }, [isActive])

  // Ctrl+Click / F12 跳转：只走 LSP，该语言未启用服务器时不动
  const jumpCwdRef = useRef(jumpCwd); jumpCwdRef.current = jumpCwd
  const onJumpToFileRef = useRef(onJumpToFile); onJumpToFileRef.current = onJumpToFile
  const lspLangsRef = useRef(lspLangs); lspLangsRef.current = lspLangs
  const lspMultiDefRef = useRef(lspMultiDef); lspMultiDefRef.current = lspMultiDef
  const fullPathRef = useRef(fullPath); fullPathRef.current = fullPath
  const modifiedContentRef = useRef(modifiedContent); modifiedContentRef.current = modifiedContent

  // 两个调用图菜单项共用的入参：选中文本优先（用户可能框选了名字），否则取光标处的词
  const buildCallGraphRequest = (ed: any): CallGraphRequest | null => {
    const target = fullPathRef.current
    const pos = ed?.getPosition()
    let word: string | undefined
    const sel = ed?.getSelection()
    if (sel && !sel.isEmpty()) word = ed.getModel()?.getValueInRange(sel)
    if (!word) word = pos ? ed.getModel()?.getWordAtPosition(pos)?.word : undefined
    if (!word || !pos) return null
    return {
      word,
      fullPath: target,
      line: pos.lineNumber,
      column: pos.column,
      text: modifiedContentRef.current ?? '',
      langId: getLanguageFromFile(target),
      root: jumpCwdRef.current ?? '',
    }
  }

  const [jumpCandidates, setJumpCandidates] = useState<{ word: string; items: JumpItem[]; x: number; y: number; warming?: boolean; noDb?: boolean; line?: number; column?: number; kind?: 'refs'; total?: number; files?: number } | null>(null)
  const jumpCandidatesRef = useRef(jumpCandidates); jumpCandidatesRef.current = jumpCandidates
  const [jumpSel, setJumpSel] = useState(0)
  const jumpSelRef = useRef(jumpSel); jumpSelRef.current = jumpSel
  // 引用结果同文件合并成一组，组头点击展开/收起（命中集中的默认收起，引用稀疏的默认展开）
  const [expandedRefFiles, setExpandedRefFiles] = useState<Set<string>>(new Set())
  const toggleRefFile = useCallback((key: string) => {
    setExpandedRefFiles(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])
  // 键盘 ↑↓/Enter 走的可见行（索引即 jumpSel 的域，与渲染顺序一一对应）
  const jumpRows = useMemo<JumpRow[]>(() => {
    const c = jumpCandidates
    if (!c) return []
    if (c.kind !== 'refs') return c.items.map(item => ({ kind: 'item', item }))
    const groups = new Map<string, { label: string; items: JumpItem[] }>()
    for (const item of c.items) {
      const g = groups.get(item.fullPath)
      if (g) g.items.push(item)
      else groups.set(item.fullPath, { label: item.label, items: [item] })
    }
    const rows: JumpRow[] = []
    // Map 保持插入序：首次出现的文件在前，组内保持服务器返回的行序
    for (const [key, g] of groups) {
      rows.push({ kind: 'group', key, label: g.label, count: g.items.length })
      if (expandedRefFiles.has(key)) for (const item of g.items) rows.push({ kind: 'item', item })
    }
    return rows
  }, [jumpCandidates, expandedRefFiles])
  const jumpRowsRef = useRef(jumpRows); jumpRowsRef.current = jumpRows
  const jumpInflightRef = useRef<{ word: string; ts: number } | null>(null)
  const [dbBusy, setDbBusy] = useState(false)
  const [dbError, setDbError] = useState(false)
  const [dbPromptCopied, setDbPromptCopied] = useState(false)

  const getDefHintCtx = (): DefHintCtx => {
    const target = fullPathRef.current
    const langId = getLanguageFromFile(target)
    const serverId = LSP_LANG_TO_SERVER[langId]
    return {
      root: jumpCwdRef.current,
      langId,
      serverEnabled: !!(serverId && lspLangsRef.current?.includes(serverId)),
      fullPath: target,
      text: modifiedContentRef.current ?? '',
    }
  }
  const defHintVisible = () => !!containerRef.current?.offsetParent
  // 换编辑器（diff ↔ edit）时新挂载方直接顶掉旧的，避免残留 window 键监听
  const mountDefHint = (editor: any, monaco: any) => {
    for (const d of defHintDisposablesRef.current) { try { d?.dispose?.() } catch {} }
    defHintDisposablesRef.current = [attachDefHint(editor, monaco, defHintVisible, getDefHintCtx)]
  }

  const closeJump = useCallback(() => {
    setJumpCandidates(null)
    setJumpSel(0)
    setExpandedRefFiles(new Set())
  }, [])

  const jumpToItem = useCallback((item: JumpItem) => {
    closeJump()
    onJumpToFileRef.current?.(item.fullPath, item.line)
  }, [closeJump])

  const queryDefinition = useCallback(async (line?: number, column?: number) => {
    const cwd = jumpCwdRef.current
    const target = fullPathRef.current
    const langId = getLanguageFromFile(target)
    const serverId = LSP_LANG_TO_SERVER[langId]
    let items: JumpItem[] = []
    let warming = false
    let noDb = false

    if (cwd && serverId && line && column && lspLangsRef.current?.includes(serverId)) {
      try {
        const r = await window.api.lsp.definition({
          root: cwd, langId, fullPath: target,
          // 传内存 buffer 而非磁盘内容，未保存的改动也能解析
          text: modifiedContentRef.current ?? '', line, column,
        })
        if (r?.state === 'warming') warming = true
        if (r?.state === 'no-db') noDb = true
        if (r?.state === 'ok' && r.locations?.length) {
          const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase()
          const prefix = norm(cwd).replace(/\/+$/, '') + '/'
          // 服务器常对变量返回同文件多个赋值点，只给路径+行号会看着像重复，补上该行源码
          const snippet = makeLineReader(target, modifiedContentRef.current)
          const mapped: JumpItem[] = r.locations.map(loc => ({
            fullPath: loc.path,
            line: loc.line,
            label: norm(loc.path).startsWith(prefix) ? loc.path.slice(prefix.length).replace(/\\/g, '/') : loc.path,
            detail: snippet(loc.path, loc.line) || 'LSP',
          }))
          // 符号重名时服务器可能把 test 里的定义排在前面。先排序再截断，避免非 test 候选落在第 8 个之后被丢掉；
          // 从 test 文件出发时不重排 —— 测试之间互相跳是正常操作
          if (!isTestPath(target)) {
            mapped.sort((a, b) => Number(isTestPath(a.fullPath)) - Number(isTestPath(b.fullPath)))
          }
          items = mapped.slice(0, 8)
        }
      } catch {}
    }
    return { items, warming, noDb }
  }, [])

  const performJumpQuery = useCallback(async (word: string, x: number, y: number, line?: number, column?: number) => {
    const now = Date.now()
    const inflight = jumpInflightRef.current
    if (inflight && inflight.word === word && now - inflight.ts < 300) return
    jumpInflightRef.current = { word, ts: now }
    const { items, warming, noDb } = await queryDefinition(line, column)
    jumpInflightRef.current = null
    if (noDb) { setDbError(false); setJumpCandidates({ word, items, x, y, noDb, line, column }); return }
    if (!items.length) {
      if (warming) setJumpCandidates({ word, items, x, y, warming })
      return
    }
    if (items.length === 1 || lspMultiDefRef.current === 'goto') { jumpToItem(items[0]); return }
    setJumpCandidates({ word, items, x, y })
    setJumpSel(0)
  }, [jumpToItem, queryDefinition])

  // 引用查找：结果几乎全在别的文件，故只给路径 + 行号，不取源码行
  const queryReferences = useCallback(async (line?: number, column?: number) => {
    const cwd = jumpCwdRef.current
    const target = fullPathRef.current
    const langId = getLanguageFromFile(target)
    const serverId = LSP_LANG_TO_SERVER[langId]
    if (!cwd || !serverId || !line || !column || !lspLangsRef.current?.includes(serverId)) {
      return { items: [] as JumpItem[], warming: false, total: 0, files: 0, defaultExpanded: new Set<string>() }
    }
    try {
      const r = await window.api.lsp.references({
        root: cwd, langId, fullPath: target,
        text: modifiedContentRef.current ?? '', line, column,
      })
      if (r?.state !== 'ok' || !r.locations?.length) {
        return { items: [] as JumpItem[], warming: r?.state === 'warming', total: 0, files: 0, defaultExpanded: new Set<string>() }
      }
      const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase()
      const prefix = norm(cwd).replace(/\/+$/, '') + '/'
      // 当前文件的那几行取内存 buffer，异文件用主进程读盘带回的 loc.text
      const lineOf = makeLineReader(target, modifiedContentRef.current)
      // 服务器有时把声明与引用位置重复给出
      const seen = new Set<string>()
      const items: JumpItem[] = []
      for (const loc of r.locations) {
        const key = `${norm(loc.path)}:${loc.line}:${loc.column}`
        if (seen.has(key)) continue
        seen.add(key)
        items.push({
          fullPath: loc.path,
          line: loc.line,
          label: norm(loc.path).startsWith(prefix) ? loc.path.slice(prefix.length).replace(/\\/g, '/') : loc.path,
          detail: lineOf(loc.path, loc.line) || loc.text,
        })
      }
      // 引用稀疏的文件默认展开；计数用截断前的全量，否则引用多的文件会被截掉一部分而误判成"少"
      const counts = new Map<string, number>()
      for (const it of items) counts.set(it.fullPath, (counts.get(it.fullPath) ?? 0) + 1)
      const defaultExpanded = new Set<string>()
      for (const [fp, n] of counts) if (n <= REFS_AUTO_EXPAND_MAX) defaultExpanded.add(fp)
      // 文件数按截断前的全量算，标题栏「N 个文件中有 M 个结果」才对得上真实结果数
      return { items: items.slice(0, REFERENCES_MAX), warming: false, total: items.length, files: new Set(items.map(i => norm(i.fullPath))).size, defaultExpanded }
    } catch {
      return { items: [] as JumpItem[], warming: true, total: 0, files: 0, defaultExpanded: new Set<string>() }
    }
  }, [])

  const runReferences = useCallback(async (word: string, x: number, y: number, line: number, column: number) => {
    const { items, warming, total, files, defaultExpanded } = await queryReferences(line, column)
    setExpandedRefFiles(defaultExpanded)
    setJumpCandidates({ word, items, x, y, warming, kind: 'refs', total, files })
    setJumpSel(0)
  }, [queryReferences])

  // 一键补 compile_flags.txt（主进程写 -I<工程根> 并重启 clangd），随后重试这次跳转
  const createCompileDb = useCallback(async () => {
    const c = jumpCandidatesRef.current
    if (!c?.noDb || dbBusy) return
    setDbBusy(true)
    setDbError(false)
    try {
      const r = await window.api.lsp.createCompileDb({ root: jumpCwdRef.current ?? '', fullPath: fullPathRef.current })
      if (!r?.ok) { setDbError(true); return }
      await performJumpQuery(c.word, c.x, c.y, c.line, c.column)
    } catch {
      setDbError(true)
    } finally {
      setDbBusy(false)
    }
  }, [dbBusy, performJumpQuery])

  const copyDbPrompt = useCallback(() => {
    navigator.clipboard.writeText(t(COMPILE_DB_PROMPT)).then(() => {
      setDbPromptCopied(true)
      setTimeout(() => setDbPromptCopied(false), 1500)
    })
  }, [t])

  // IMouseEvent 没有 button 字段（只有 leftButton/browserEvent），用 !leftButton 判左键
  const handleJumpMouseDown = useCallback((editor: any, e: any) => {
    const be = e.event
    if (!be || !(be.ctrlKey || be.metaKey) || !be.leftButton) return
    const pos = e.target?.position
    if (!pos) return
    const word = editor.getModel()?.getWordAtPosition(pos)?.word
    if (!word || word.length > 120) return
    performJumpQuery(word, be.clientX, be.clientY, pos.lineNumber, pos.column)
  }, [performJumpQuery])

  // 取光标处的词与浮层落点（贴近光标，不挡住它）
  const anchorAt = (ed: any): { word: string; x: number; y: number; line: number; column: number } | null => {
    const pos = ed?.getPosition()
    const word = pos ? ed.getModel()?.getWordAtPosition(pos)?.word : undefined
    if (!pos || !word || word.length > 120) return null
    let x = 300, y = 200
    try {
      const sp = ed.getScrolledVisiblePosition(pos)
      const rect = ed.getDomNode?.()?.getBoundingClientRect()
      if (sp && rect) { x = rect.left + sp.left; y = rect.top + sp.top + sp.height }
    } catch {}
    return { word, x, y, line: pos.lineNumber, column: pos.column }
  }

  // F12 / 右键「Go to Definition」
  const goToDefinitionRef = useRef<(ed: any) => void>(() => {})
  goToDefinitionRef.current = (ed: any) => {
    const a = anchorAt(ed)
    if (a) performJumpQuery(a.word, a.x, a.y, a.line, a.column)
  }

  // Shift+F12 / 右键「Find All References」
  const findReferencesRef = useRef<(ed: any) => void>(() => {})
  findReferencesRef.current = (ed: any) => {
    const a = anchorAt(ed)
    if (a) void runReferences(a.word, a.x, a.y, a.line, a.column)
  }

  // 右键「Add to Chat」= Ctrl+左键注解：多行选区取起止行，否则取光标行
  const addToChatRef = useRef<(ed: any) => void>(() => {})
  addToChatRef.current = (ed: any) => {
    const sel = ed?.getSelection()
    if (sel && sel.startLineNumber !== sel.endLineNumber) {
      handleAnnotationClickRef.current(sel.startLineNumber, sel.endLineNumber)
      return
    }
    const ln = ed?.getPosition()?.lineNumber
    if (ln) handleAnnotationClickRef.current(ln, ln)
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only handle keys when visible (not display:none)
      if (!containerRef.current?.offsetParent) return
      if (e.ctrlKey && e.key.toLowerCase() === 's') {
        if (commitHash && viewModeRef.current === 'diff') return
        e.preventDefault()
        handleSaveRef.current()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onDismiss, commitHash])

  // Escape 必须在 capture 阶段拦截，否则 Monaco 会先清掉选区
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !onDismiss) return
      if (!containerRef.current?.offsetParent) return
      if (jumpCandidatesRef.current) {
        closeJump()
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      onDismiss()
    }
    window.addEventListener('keydown', handleEsc, true)
    return () => window.removeEventListener('keydown', handleEsc, true)
  }, [onDismiss, closeJump])

  // 跳转候选浮层：↑↓ 选择 + Enter 跳转（浮层开着时拦截）
  useEffect(() => {
    const handleJumpKeys = (e: KeyboardEvent) => {
      const c = jumpCandidatesRef.current
      if (!c) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const rows = jumpRowsRef.current
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopImmediatePropagation()
        setJumpSel(i => rows.length ? Math.min(i + 1, rows.length - 1) : 0)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopImmediatePropagation()
        setJumpSel(i => Math.max(i - 1, 0))
      } else if (e.key === 'Enter') {
        e.preventDefault()
        e.stopImmediatePropagation()
        const row = rows[jumpSelRef.current]
        if (!row) return
        if (row.kind === 'group') toggleRefFile(row.key)
        else jumpToItem(row.item)
      }
    }
    window.addEventListener('keydown', handleJumpKeys, true)
    return () => window.removeEventListener('keydown', handleJumpKeys, true)
  }, [jumpToItem, toggleRefFile])

  // Encoding context menu outside-click dismissal
  useEffect(() => {
    if (!encodingContextMenu) return
    const handleClick = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setEncodingContextMenu(null)
      }
    }
    const timer = setTimeout(() => {
      window.addEventListener('click', handleClick)
    }, 0)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('click', handleClick)
    }
  }, [encodingContextMenu])

  // Reset encoding state when file changes
  const prevEncFullPathRef = useRef(fullPath)
  useEffect(() => {
    if (prevEncFullPathRef.current === fullPath) return
    prevEncFullPathRef.current = fullPath
    setCurrentEncoding(DEFAULT_ENCODING)
    setEncodingInfo('')
    setUnreadableReason('')
    setRevertBtn({ visible: false, top: 0, ln: 0 })
    lastRevertLnRef.current = null
    autoJumpedRef.current = false
    pendingEditLineRef.current = null
    if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null }
  }, [fullPath])

  const handleReopenWithEncoding = useCallback(async (encoding: string) => {
    setEncodingContextMenu(null)
    setCurrentEncoding(encoding)
    setEncodingInfo('')
    setSaving(true)
    try {
      const result = await window.api.file.readWithEncoding(fullPath, encoding)
      if (!result.error) {
        setModifiedContent(result.content)
        savedContentRef.current = result.content
        setIsDirty(false)
      }
    } catch {}
    setSaving(false)
  }, [fullPath])

  const handleForceOpen = useCallback(async () => {
    setEditLoading(true)
    await loadForEdit(undefined, true)
  }, [loadForEdit])

  const handleSaveWithEncoding = useCallback(async (encoding: string) => {
    setEncodingContextMenu(null)
    setSaving(true)
    try {
      await window.api.file.writeWithEncoding(fullPath, modifiedContent, encoding, currentBom)
      setCurrentEncoding(encoding)
      setEncodingInfo('')
      savedContentRef.current = modifiedContent
      setIsDirty(false)
      if (onSaved) await onSaved(filePath)
    } catch {}
    setSaving(false)
  }, [fullPath, filePath, modifiedContent, currentBom, onSaved])

  const diffOptions = useMemo(() => ({
    // addExtraSpaceOnTop 默认按 Ctrl+F 在首行上方插入 view zone；短文件 scrollTop 钳制后
    // 补偿失效，正文会被顶下去。改为浮动覆盖：bar 由 globals.css top:16px 下移留白
    find: { addExtraSpaceOnTop: false },
    renderSideBySide: !inlineDiff,
    splitViewDefaultRatio: diffSplitRatio,
    readOnly: !!commitHash,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    fontSize,
    lineNumbers: 'on' as const,
    lineNumbersMinChars: 3,
    // diff 内层编辑器被 Monaco 强制 folding:false，没有折叠列留白；用装饰列补出行号与正文的间隙（≈edit 模式的 2+16）
    lineDecorationsWidth: 12,
    glyphMargin: true,
    wordWrap: (wordWrap ? 'on' : 'off') as 'on' | 'off',
    // 行装饰栏仅 2px，renderIndicators 的 +/− 图标会被裁成小点，故关闭（两种模式共用此开关）
    renderIndicators: false,
    originalEditable: false,
    renderOverviewRuler: true,
    ignoreTrimWhitespace: false,
    diffAlgorithm: 'advanced' as const,
    // gutter 撤销条两种模式都保留：inline 下无原文件编辑器占位，gutter 落在最左（宽度由 applyNarrowDiffGutter 收窄）
    renderGutterMenu: true,
    automaticLayout: true,
    scrollbar: { verticalScrollbarSize: 0, horizontalScrollbarSize: 16, useShadows: false }
  }), [inlineDiff, commitHash, fontSize, wordWrap, diffSplitRatio])

  const editOptions = useMemo(() => ({
    find: { addExtraSpaceOnTop: false },
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    fontSize,
    lineNumbers: 'on' as const,
    lineNumbersMinChars: 4,
    lineDecorationsWidth: 2,
    glyphMargin: false,
    wordWrap: (wordWrap ? 'on' : 'off') as 'on' | 'off',
    automaticLayout: true,
    padding: { top: 8 },
    scrollbar: { verticalScrollbarSize: 14, horizontalScrollbarSize: 16, useShadows: false }
  }), [fontSize, wordWrap])

  // diff 两侧的 gutter 瘦身：左（原文件）行号两种模式都不显示；glyph 栏本 app 无任何装饰、只归 Monaco 内置回退箭头用，一并关掉让位。
  // Monaco 无分侧 options，且 widget 随 options 重推（本 app 传整个 options 对象）会盖回来，故 diffOptions 变化时重放；child effect 先于本 effect 执行
  const applyDiffPerSideOptions = useCallback((editor: any) => {
    if (!editor) return
    try {
      editor.getOriginalEditor?.().updateOptions({ lineNumbers: 'off', glyphMargin: false })
      editor.getModifiedEditor?.().updateOptions({ glyphMargin: false })
    } catch {}
  }, [])
  useEffect(() => {
    applyDiffPerSideOptions(diffEditorRef.current)
    applyNarrowDiffGutter(diffEditorRef.current)
    // gutter 随 renderGutterMenu 重建，重建若发生在 options 提交后一帧，此处补一次
    const raf = requestAnimationFrame(() => applyNarrowDiffGutter(diffEditorRef.current))
    return () => cancelAnimationFrame(raf)
  }, [applyDiffPerSideOptions, diffOptions])

  // 单行回退浮钮：延迟隐藏（从行移到按钮不闪）
  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => {
        setRevertBtn(s => (s.visible ? { ...s, visible: false } : s))
      lastRevertLnRef.current = null
      hideTimerRef.current = null
    }, 150)
  }, [])

  // 单行回退：查 change → executeEdits → 写盘 → onSaved
  const handleRevertLine = async (ln: number) => {
    if (revertingRef.current) return
    const diffEditor = diffEditorRef.current
    const monaco = monacoRef.current
    if (!diffEditor || !monaco) return
    const modEd = diffEditor.getModifiedEditor()
    const origEd = diffEditor.getOriginalEditor()
    const change = lineChangesRef.current.find((c: any) => {
      const mE = c.modifiedEndLineNumber
      if (!mE || mE === 0) return ln === c.modifiedStartLineNumber
      return ln >= c.modifiedStartLineNumber && ln <= mE
    })
    if (!change) return
    const edit = computeRevertEdit(monaco, modEd, origEd, change, ln)
    if (!edit) return

    revertingRef.current = true
    const pos = modEd.getPosition()
    try {
      modEd.executeEdits('revert-line', [edit])
      lastRevertLnRef.current = null
      setRevertBtn(s => ({ ...s, visible: false }))
      if (pos) modEd.setPosition(pos)
      const val = modEd.getValue()
      setModifiedContent(val)
      await window.api.file.writeWithEncoding(fullPath, val, currentEncoding, currentBom)
      savedContentRef.current = val
      setIsDirty(false)
      if (onSaved) await onSaved(filePath)
    } catch {
      setIsDirty(true)
    } finally {
      revertingRef.current = false
    }
  }

  // diff→edit：把 diff 右侧当前行带到 edit。光标不在视口内（纯滚动过）→ 用视口中间行
  const switchToEdit = () => {
    let target: number | null = null
    try {
      const ed = diffEditorRef.current?.getModifiedEditor()
      if (ed) {
        const vr = ed.getVisibleRanges()
        const v = vr && vr.length ? vr[0] : null
        const pos = ed.getPosition()
        const inView = !!(v && pos && pos.lineNumber >= v.startLineNumber && pos.lineNumber <= v.endLineNumber)
        target = inView && pos ? pos.lineNumber : v ? v.startLineNumber + Math.round((v.endLineNumber - v.startLineNumber) / 2) : (pos?.lineNumber ?? null)
      }
    } catch {}
    pendingEditLineRef.current = target
    setViewMode('edit')
  }

  return (
    <div ref={containerRef} className={`flex flex-col h-full animate-fade-in${brushActive ? ' diff-brush-mode' : ''}`}>
      <div
        className="diff-titlebar h-8 px-3 flex items-center justify-between gap-2 bg-ide-sidebar border-b border-ide-border shrink-0"
        onContextMenu={!commitHash ? (e) => {
          const tabEl = (e.target as HTMLElement).closest?.('[data-tab-id]')
          if (tabEl && tabEl.getAttribute('data-tab-id') !== tabId) return
          e.preventDefault()
          setEncodingContextMenu({ x: e.clientX, y: e.clientY })
        } : undefined}
      >
        {headerLeading}

        <div
          className="flex items-center gap-2 shrink-0"
          onClick={(e) => {
            if (!brushActive || !fullPath) return
            e.preventDefault()
            e.stopPropagation()
            window.dispatchEvent(new CustomEvent(ADD_ANNOTATION_EVENT, { detail: { rel: filePath } }))
          }}
        >
          {compareOriginalPath && (
            <div className="flex items-center gap-1 text-xs min-w-0" title={`${compareOriginalPath} vs ${fullPath}`}>
              <FileIcon name={baseName(compareOriginalPath)} className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[100px] text-ide-text-muted">{baseName(compareOriginalPath)}</span>
              <span className="text-ide-accent shrink-0">↔</span>
              <FileIcon name={baseName(fullPath)} className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[100px]">{baseName(fullPath)}</span>
            </div>
          )}
          {isDirty && <span className="text-[11px] text-ide-warning font-medium">● 未保存</span>}
          {currentEncoding !== DEFAULT_ENCODING && (
            <span className="text-[10px] text-ide-accent font-mono" title={encodingInfo || undefined}>{currentEncoding.toUpperCase()}</span>
          )}
          {!unreadableReason && (
            viewMode === 'diff' ? (
              <button
                onClick={switchToEdit}
                className="w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors shrink-0"
                title="编辑"
              >
                <svg viewBox="0 0 16 16" fill="currentColor" className="w-3.5 h-3.5">
                  <path d="M9.94076 1.34942C10.7047 0.90231 11.6503 0.902415 12.4143 1.34942C12.7061 1.52015 12.9688 1.79118 13.3104 2.13284C13.6521 2.47448 13.9231 2.73721 14.0939 3.02894C14.5408 3.79294 14.5409 4.73856 14.0939 5.50251C13.9231 5.79415 13.652 6.05704 13.3104 6.39861L6.65932 13.0497C6.28068 13.4284 6.00695 13.7108 5.66543 13.9097C5.32391 14.1085 4.94315 14.2074 4.42705 14.3498L3.24394 14.6761C2.77527 14.8054 2.34538 14.9262 2.00131 14.9684C1.65196 15.0112 1.17964 15.0013 0.810764 14.6325C0.441921 14.2637 0.432107 13.7913 0.47486 13.442C0.517035 13.0979 0.6379 12.668 0.767181 12.1993L1.09352 11.0162C1.23588 10.5001 1.33481 10.1193 1.5336 9.77784C1.7325 9.43632 2.0149 9.1626 2.39355 8.78395L9.04466 2.13284C9.38625 1.79126 9.64911 1.52016 9.94076 1.34942ZM15.5427 14.8398H7.55223L8.96707 13.425H15.5427V14.8398ZM3.39382 9.78422C2.965 10.213 2.84244 10.3436 2.75709 10.49C2.67183 10.6366 2.61862 10.8079 2.45733 11.3925L2.13099 12.5756C2.00183 13.0439 1.92194 13.3419 1.88863 13.5536C2.10041 13.5204 2.39872 13.4416 2.86764 13.3123L4.05075 12.9859C4.63544 12.8246 4.80669 12.7715 4.95323 12.6862C5.09968 12.6008 5.23022 12.4783 5.65905 12.0494L10.721 6.98644L8.45577 4.72121L3.39382 9.78422ZM11.7 2.57079C11.3774 2.38198 10.9777 2.38198 10.6551 2.57079C10.5602 2.62647 10.4487 2.72931 10.0449 3.13311L9.45604 3.72094L11.7213 5.98617L12.3102 5.39833C12.7139 4.99457 12.8168 4.88307 12.8725 4.78818C13.0613 4.46561 13.0612 4.06585 12.8725 3.74326C12.8169 3.64827 12.7146 3.53752 12.3102 3.13311C11.9057 2.72863 11.795 2.6264 11.7 2.57079Z" />
                </svg>
              </button>
            ) : onOpenPreview ? (
              <button
                onClick={onOpenPreview}
                className="w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors shrink-0"
                title="预览 (Ctrl+L)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            ) : (
              <button
                onClick={() => setViewMode('diff')}
                className="w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors shrink-0"
                title="Diff"
              >
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="w-3.5 h-3.5">
                  <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
                  <line x1="8" y1="2.75" x2="8" y2="13.25" />
                </svg>
              </button>
            )
          )}
          {onOutlineNavigate && (
            <OutlineTrigger
              content={modifiedContent}
              filePath={filePath}
              fullPath={fullPath}
              onNavigate={onOutlineNavigate}
            />
          )}
        </div>
      </div>

      <div className={`relative flex-1 min-h-0 overflow-hidden${inlineDiff ? ' diff-inline' : ''}`}>
        {diffLoading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-ide-text-muted text-sm bg-ide-bg/60">
            Loading...
          </div>
        )}
        {viewMode === 'diff' ? (
          <DiffEditor
            height="100%"
            language={getLanguageFromFile(filePath)}
            theme={currentTheme.monacoTheme}
            original={originalContent}
            modified={modifiedContent}
            options={diffOptions}
            beforeMount={(m: any) => { configureMonacoBase(m) }}
            onMount={(editor, monaco) => {
              diffEditorRef.current = editor
              monacoRef.current = monaco
              applyDiffPerSideOptions(editor)
              applyNarrowDiffGutter(editor)
              const modifiedEditor = editor.getModifiedEditor()
              mountDefHint(modifiedEditor, monaco)
              modifiedEditor.onMouseDown((e: any) => {
                const ctrlClick = !!(e.event?.ctrlKey || e.event?.metaKey)
                const pos = e.target?.position
                const ch = pos ? (modifiedEditor.getModel()?.getLineContent(pos.lineNumber) ?? '')[pos.column - 1] ?? '' : ''
                const onWord = ctrlClick && !!pos && /[\w$_]/.test(ch)
                if (brushActiveRef.current || ctrlClick) {
                  e.event?.preventDefault()
                  e.event?.stopPropagation()
                  const sel = modifiedEditor.getSelection()
                  const clicked = pos?.lineNumber
                  if (sel && sel.startLineNumber !== sel.endLineNumber) {
                    handleAnnotationClickRef.current?.(sel.startLineNumber, sel.endLineNumber)
                  } else if (onWord) {
                    handleJumpMouseDown(modifiedEditor, e)
                  } else if (clicked) {
                    handleAnnotationClickRef.current?.(clicked, clicked)
                  }
                  return
                }
                if (ctrlClick) handleJumpMouseDown(modifiedEditor, e)
              })
              modifiedEditor.onDidChangeCursorPosition((e: any) => {
                if (!containerRef.current?.offsetParent) return
                if (cursorRef) cursorRef.current = { fullPath, line: e.position.lineNumber, column: e.position.column }
              })
              // 滚动时回写视口顶部可见行（用户眼睛实际看到的位置）→ 最近文件行号
              modifiedEditor.onDidScrollChange(() => {
                if (!containerRef.current?.offsetParent) return
                scheduleScrollPush()
                if (!visibleLineRef) return
                const r = modifiedEditor.getVisibleRanges()
                const v = r && r.length ? r[0] : null
                visibleLineRef.current = { fullPath, line: v ? v.startLineNumber + Math.round((v.endLineNumber - v.startLineNumber) / 2) : 1 }
              })
              modifiedEditor.onDidChangeModelContent(() => {
                if (revertingRef.current) return
                const val = modifiedEditor.getValue()
                setModifiedContent(val)
                if (justLoadedRef.current) {
                  justLoadedRef.current = false
                  return
                }
                setIsDirty(val !== savedContentRef.current)
              })
              if (lineNumber && lineNumber > 0) {
                try {
                  const count = modifiedEditor.getModel()?.getLineCount() || 0
                  const ln = Math.min(lineNumber, count)
                  if (ln > 0) {
                    modifiedEditor.revealLineInCenter(ln)
                    modifiedEditor.setPosition({ lineNumber: ln, column: 1 })
                  }
                } catch {}
              }
              ;(modifiedEditor as any)._addToChatActionDisposable = modifiedEditor.addAction({
                id: 'add-to-chat',
                label: t('Add to Chat'),
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.4,
                run: (ed: any) => addToChatRef.current(ed)
              })
              ;(modifiedEditor as any)._goToDefinitionActionDisposable = modifiedEditor.addAction({
                id: 'lsp-go-to-definition',
                label: t('Go to Definition'),
                keybindings: [monaco.KeyCode.F12],
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.45,
                run: (ed: any) => goToDefinitionRef.current(ed)
              })
              ;(modifiedEditor as any)._findReferencesActionDisposable = modifiedEditor.addAction({
                id: 'lsp-find-references',
                label: t('Find All References'),
                keybindings: [monaco.KeyMod.Shift | monaco.KeyCode.F12],
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.46,
                run: (ed: any) => findReferencesRef.current(ed)
              })
              ;(modifiedEditor as any)._callGraphActionDisposable = modifiedEditor.addAction({
                id: 'open-call-graph',
                label: t('Open Call Graph by CodeGraph'),
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.5,
                run: (ed: any) => {
                  const req = buildCallGraphRequest(ed)
                  if (req) onOpenCallGraphRef.current?.(req)
                }
              })
              ;(modifiedEditor as any)._callHierarchyActionDisposable = modifiedEditor.addAction({
                id: 'open-call-hierarchy',
                label: t('Call Hierarchy'),
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.48,
                run: (ed: any) => {
                  const req = buildCallGraphRequest(ed)
                  if (req) onOpenCallHierarchyRef.current?.(req)
                }
              })
              ;(modifiedEditor as any)._lineHistoryActionDisposable = modifiedEditor.addAction({
                id: 'view-line-history',
                label: t('View Line History'),
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.6,
                run: (ed: any) => {
                  const pos = ed.getPosition()
                  if (pos && onViewLineHistoryRef.current) {
                    onViewLineHistoryRef.current(fullPath, pos.lineNumber, commitHash, isStaged)
                  }
                }
              })
              // 单行回退 hover 浮钮：监听 diff 变更 + 鼠标 hover + 滚动/布局跟随
              // 先清理上一轮 diff 挂载的 disposable（viewMode 切换 edit→diff 时旧 editor 已 dispose）
              for (const d of diffDisposablesRef.current) { try { d?.dispose?.() } catch {} }
              diffDisposablesRef.current = []
              const revertDisposables: Array<{ dispose?: () => void }> = []
              revertDisposables.push(editor.onDidUpdateDiff(() => {
                const changes = editor.getLineChanges()
                lineChangesRef.current = changes ? changes.slice() : []
                changedModifiedLinesRef.current = buildChangedModifiedLines(lineChangesRef.current)
                // 首次 diff 就绪：无指定行号时自动跳到第一处修改
                if (!autoJumpedRef.current && !lineNumber && changes && changes.length > 0) {
                  autoJumpedRef.current = true
                  try { editor.goToDiff('next') } catch {}
                }
              }))
              setTimeout(() => {
                try {
                  const changes = editor.getLineChanges()
                  if (changes) {
                    lineChangesRef.current = changes.slice()
                    changedModifiedLinesRef.current = buildChangedModifiedLines(changes)
                  }
                } catch {}
              }, 0)
              const positionRevertBtn = (ln: number) => {
                lastRevertLnRef.current = ln
                setRevertBtn({
                  visible: true,
                  top: computeRevertBtnTop(modifiedEditor, ln),
                  ln
                })
              }
              revertDisposables.push(modifiedEditor.onMouseMove((e: any) => {
                if (!enabledRef.current || revertingRef.current) return
                const ln = e.target?.position?.lineNumber
                if (!ln || !changedModifiedLinesRef.current.has(ln)) { scheduleHide(); return }
                if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null }
                if (lastRevertLnRef.current !== ln) {
                  positionRevertBtn(ln)
                }
              }))
              revertDisposables.push(modifiedEditor.onMouseLeave((e: any) => {
                // 浮钮是编辑器的 DOM 兄弟节点（overlay 层，视觉压在编辑器上），移到按钮会触发编辑器 mouseleave。
                // 仅当鼠标坐标真在浮钮 rect 内时跳过隐藏，否则真离开才隐藏 → 避免移到按钮时闪烁。
                const be = e?.event?.browserEvent
                const btn = revertBtnDomRef.current
                if (be && btn) {
                  const r = btn.getBoundingClientRect()
                  if (be.clientX >= r.left && be.clientX <= r.right && be.clientY >= r.top && be.clientY <= r.bottom) {
                    return
                  }
                }
                scheduleHide()
              }))
              const updateVisibleRevertBtn = () => {
                if (lastRevertLnRef.current === null) return
                setRevertBtn(prev => {
                  if (!prev.visible) { lastRevertLnRef.current = null; return prev }
                  const vr = modifiedEditor.getVisibleRanges()
                  if (!vr?.length || prev.ln < vr[0].startLineNumber || prev.ln > vr[vr.length - 1].endLineNumber) {
                    lastRevertLnRef.current = null
                    return { ...prev, visible: false }
                  }
                  return {
                    ...prev,
                    top: computeRevertBtnTop(modifiedEditor, prev.ln)
                  }
                })
              }
              revertDisposables.push(modifiedEditor.onDidScrollChange(updateVisibleRevertBtn))
              revertDisposables.push(modifiedEditor.onDidLayoutChange(updateVisibleRevertBtn))
              diffDisposablesRef.current = revertDisposables
            }}
          />
        ) : editLoading ? (
          <div className="flex-1 flex items-center justify-center text-ide-text-muted text-sm">Loading...</div>
        ) : unreadableReason ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 text-ide-text-muted">
            <span className="text-sm">{unreadableReason}</span>
            <button
              onClick={handleForceOpen}
              className="px-4 py-1.5 text-xs rounded bg-ide-accent text-white hover:brightness-110 transition-colors"
            >
              {t('Force Open')}
            </button>
          </div>
        ) : (
          <Editor
            height="100%"
            language={getLanguageFromFile(filePath)}
            theme={currentTheme.monacoTheme}
            value={modifiedContent}
            onChange={(value) => {
              setModifiedContent(value || '')
              setIsDirty((value || '') !== savedContentRef.current)
            }}
            options={editOptions}
            beforeMount={(m: any) => { configureMonacoBase(m) }}
            onMount={(editor, monaco) => {
              editEditorRef.current = editor
              monacoRef.current = monaco
              mountDefHint(editor, monaco)
              editor.onMouseDown((e: any) => {
                const ctrlClick = !!(e.event?.ctrlKey || e.event?.metaKey)
                const pos = e.target?.position
                const ch = pos ? (editor.getModel()?.getLineContent(pos.lineNumber) ?? '')[pos.column - 1] ?? '' : ''
                const onWord = ctrlClick && !!pos && /[\w$_]/.test(ch)
                if (brushActiveRef.current || ctrlClick) {
                  e.event?.preventDefault()
                  e.event?.stopPropagation()
                  const sel = editor.getSelection()
                  const clicked = pos?.lineNumber
                  if (sel && sel.startLineNumber !== sel.endLineNumber) {
                    handleAnnotationClickRef.current?.(sel.startLineNumber, sel.endLineNumber)
                  } else if (onWord) {
                    handleJumpMouseDown(editor, e)
                  } else if (clicked) {
                    handleAnnotationClickRef.current?.(clicked, clicked)
                  }
                  return
                }
                if (ctrlClick) handleJumpMouseDown(editor, e)
              })
              editor.onDidChangeCursorPosition((e: any) => {
                if (!containerRef.current?.offsetParent) return
                if (cursorRef) cursorRef.current = { fullPath, line: e.position.lineNumber, column: e.position.column }
              })
              // 滚动时回写视口顶部可见行（用户眼睛实际看到的位置）→ 最近文件行号
              editor.onDidScrollChange(() => {
                if (!containerRef.current?.offsetParent) return
                scheduleScrollPush()
                if (!visibleLineRef) return
                const r = editor.getVisibleRanges()
                const v = r && r.length ? r[0] : null
                visibleLineRef.current = { fullPath, line: v ? v.startLineNumber + Math.round((v.endLineNumber - v.startLineNumber) / 2) : 1 }
              })
              if (lineNumber && lineNumber > 0) {
                try {
                  const count = editor.getModel()?.getLineCount() || 0
                  const ln = Math.min(lineNumber, count)
                  if (ln > 0) {
                    editor.revealLineInCenter(ln)
                    editor.setPosition({ lineNumber: ln, column: 1 })
                  }
                } catch {}
              }
              if (pendingEditLineRef.current) {
                setTimeout(() => {
                  const t = pendingEditLineRef.current
                  if (!t) return
                  pendingEditLineRef.current = null
                  const e = editEditorRef.current
                  const c = e?.getModel()?.getLineCount() || 0
                  const ln = Math.min(t, c)
                  if (e && ln > 0) {
                    e.revealLineInCenter(ln)
                    e.setPosition({ lineNumber: ln, column: 1 })
                  }
                }, 100)
              }
              ;(editor as any)._addToChatActionDisposable = editor.addAction({
                id: 'add-to-chat',
                label: t('Add to Chat'),
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.4,
                run: (ed: any) => addToChatRef.current(ed)
              })
              ;(editor as any)._goToDefinitionActionDisposable = editor.addAction({
                id: 'lsp-go-to-definition',
                label: t('Go to Definition'),
                keybindings: [monaco.KeyCode.F12],
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.45,
                run: (ed: any) => goToDefinitionRef.current(ed)
              })
              ;(editor as any)._findReferencesActionDisposable = editor.addAction({
                id: 'lsp-find-references',
                label: t('Find All References'),
                keybindings: [monaco.KeyMod.Shift | monaco.KeyCode.F12],
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.46,
                run: (ed: any) => findReferencesRef.current(ed)
              })
              ;(editor as any)._callGraphActionDisposable = editor.addAction({
                id: 'open-call-graph',
                label: t('Open Call Graph by CodeGraph'),
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.5,
                run: (ed: any) => {
                  const req = buildCallGraphRequest(ed)
                  if (req) onOpenCallGraphRef.current?.(req)
                }
              })
              ;(editor as any)._callHierarchyActionDisposable = editor.addAction({
                id: 'open-call-hierarchy',
                label: t('Call Hierarchy'),
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.48,
                run: (ed: any) => {
                  const req = buildCallGraphRequest(ed)
                  if (req) onOpenCallHierarchyRef.current?.(req)
                }
              })
              ;(editor as any)._lineHistoryActionDisposable = editor.addAction({
                id: 'view-line-history',
                label: t('View Line History'),
                contextMenuGroupId: 'navigation',
                contextMenuOrder: 1.6,
                run: (ed: any) => {
                  const pos = ed.getPosition()
                  // edit 模式内容始终是工作区文件（commit 也读工作区），行号按「工作区 vs HEAD」映射
                  if (pos && onViewLineHistoryRef.current) {
                    onViewLineHistoryRef.current(fullPath, pos.lineNumber, undefined, false)
                  }
                }
              })
            }}
          />
        )}
        {viewMode === 'diff' && revertBtn.visible && (
          <div className="diff-revert-overlay">
            <button
              ref={revertBtnDomRef}
              className="diff-revert-btn"
              style={{ top: revertBtn.top }}
              title={t('Revert this line')}
              onMouseEnter={() => { if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null } }}
              onMouseLeave={() => scheduleHide()}
              onClick={() => handleRevertLine(revertBtn.ln)}
            >
              <span aria-hidden>↩</span>
              <span>{t('单行')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Ctrl+Click 跳转候选浮层 */}
      {jumpCandidates && (
        <div
          className={`jump-candidates fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1 z-50 min-w-[280px] max-w-[520px] overflow-y-auto ${jumpCandidates.kind === 'refs' ? 'max-h-[min(70vh,520px)]' : 'max-h-72'}`}
          style={{ left: Math.max(8, Math.min(jumpCandidates.x - 40, window.innerWidth - 540)), top: Math.min(jumpCandidates.y + 16, window.innerHeight - 300) }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-1 text-[10px] text-ide-text-muted font-semibold uppercase tracking-wider flex items-center gap-1.5">
            {jumpCandidates.kind === 'refs' ? (
              !!jumpCandidates.total && (
                <span className="font-mono text-[11px]">
                  {t('{hits} results in {files} files')
                    .replace('{hits}', String(jumpCandidates.total))
                    .replace('{files}', String(jumpCandidates.files ?? 1))}
                </span>
              )
            ) : (
              <>
                <span className="truncate min-w-0">{jumpCandidates.word}</span>
                <span className="shrink-0">→</span>
              </>
            )}
          </div>
          {jumpCandidates.noDb ? (
            <>
              <div className="px-3 py-1 text-[11px] text-ide-text max-w-[380px] leading-snug">
                {t("clangd can't resolve header includes without a compile database, and this project has none")}
              </div>
              <div className="px-3 pb-1 max-w-[380px]">
                <div className="px-2 py-1.5 rounded border border-ide-border bg-ide-panel text-[10px] text-ide-text-muted leading-snug select-text max-h-24 overflow-y-auto">
                  {t(COMPILE_DB_PROMPT)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void copyDbPrompt()}
                className="w-full px-3 py-1 text-left text-xs text-ide-accent hover:bg-ide-accent/15 transition-colors"
              >
                {dbPromptCopied ? t('✓ Copied') : t('Copy prompt')}
              </button>
              <button
                onClick={() => void createCompileDb()}
                disabled={dbBusy}
                className="w-full px-3 py-1 text-left text-xs text-ide-accent hover:bg-ide-accent/15 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {dbBusy ? t('Generating...') : t('Generate compile_flags.txt (-I<project root>)')}
              </button>
              {dbError && (
                <div className="px-3 py-1 text-[10px] text-ide-danger">{t('Failed to write compile_flags.txt')}</div>
              )}
            </>
          ) : (
            <>
              {jumpRows.map((row, i) => {
                const selCls = i === jumpSel ? 'bg-ide-accent/15' : ''
                if (row.kind === 'group') {
                  const open = expandedRefFiles.has(row.key)
                  return (
                    <button
                      key={`g:${row.key}`}
                      type="button"
                      onClick={() => toggleRefFile(row.key)}
                      onMouseEnter={() => setJumpSel(i)}
                      className={`w-full px-3 py-1 text-left flex items-center gap-1 transition-colors ${selCls}`}
                    >
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className={`w-3 h-3 text-ide-text-muted transition-transform shrink-0 ${open ? 'rotate-0' : '-rotate-90'}`}>
                        <path d="M4 6l4 4 4-4" />
                      </svg>
                      <span className="text-xs text-ide-text truncate min-w-0">{row.label}</span>
                      <span className="ml-auto shrink-0 font-mono text-[10px] text-ide-text-muted">{row.count}</span>
                    </button>
                  )
                }
                if (jumpCandidates.kind === 'refs') {
                  return (
                    <button
                      key={`r:${row.item.fullPath}:${row.item.line}:${i}`}
                      type="button"
                      onClick={() => jumpToItem(row.item)}
                      onMouseEnter={() => setJumpSel(i)}
                      className={`w-full pl-7 pr-3 py-1 text-left flex items-center gap-2 transition-colors ${selCls}`}
                    >
                      <span className="text-[10px] text-ide-text-muted shrink-0 font-mono">{row.item.line}</span>
                      {row.item.detail && (
                        <span className="text-xs text-ide-text truncate min-w-0 font-mono">
                          {highlightMatches(row.item.detail, jumpCandidates.word)}
                        </span>
                      )}
                    </button>
                  )
                }
                return (
                  <button
                    key={`${row.item.fullPath}:${row.item.line}:${i}`}
                    type="button"
                    onClick={() => jumpToItem(row.item)}
                    onMouseEnter={() => setJumpSel(i)}
                    className={`w-full px-3 py-1 text-left flex items-center gap-2 transition-colors ${selCls}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-ide-text truncate">{row.item.label}</div>
                      {row.item.detail && (
                        <div className="text-[10px] text-ide-text-muted truncate font-mono">
                          {highlightMatches(row.item.detail, jumpCandidates.word)}
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] text-ide-text-muted shrink-0 font-mono">{row.item.line}</span>
                  </button>
                )
              })}
              {jumpCandidates.warming && (
                <div className="px-3 py-1 text-[10px] text-ide-text-muted border-t border-ide-border/60">
                  {t('Language server starting — retry in a moment')}
                </div>
              )}
              {jumpCandidates.kind === 'refs' && !jumpCandidates.items.length && !jumpCandidates.warming && (
                <div className="px-3 py-1 text-[11px] text-ide-text-muted">{t('No references found')}</div>
              )}
            </>
          )}
        </div>
      )}

      {/* Encoding Context Menu */}
      {encodingContextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed bg-ide-bg border border-ide-border rounded shadow-lg py-1 z-50 min-w-[180px] max-h-80 overflow-y-auto"
          style={{ left: encodingContextMenu.x, top: encodingContextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-1 text-[10px] text-ide-text-muted font-semibold uppercase tracking-wider">{t('Reopen With Encoding')}</div>
          {ENCODING_GROUPS.map(group => (
            <div key={group.name}>
              <div className="px-3 py-0.5 text-[10px] text-ide-text-muted">{t(group.name)}</div>
              {group.encodings.map(enc => (
                <button
                  key={enc.value}
                  onClick={() => handleReopenWithEncoding(enc.value)}
                  className={`w-full px-3 py-1 text-xs text-left hover:bg-ide-hover transition-colors flex items-center justify-between ${
                    currentEncoding === enc.value ? 'text-ide-accent' : 'text-ide-text'
                  }`}
                >
                  <span>{enc.label}</span>
                  {currentEncoding === enc.value && (
                    <span className="text-[10px] text-ide-accent">✓</span>
                  )}
                </button>
              ))}
            </div>
          ))}
          <div className="border-t border-ide-border mt-1 pt-1">
            <div className="px-3 py-1 text-[10px] text-ide-text-muted font-semibold uppercase tracking-wider">{t('Save With Encoding')}</div>
            {ENCODING_GROUPS.map(group => (
              <div key={`save-${group.name}`}>
                <div className="px-3 py-0.5 text-[10px] text-ide-text-muted">{t(group.name)}</div>
                {group.encodings.map(enc => (
                  <button
                    key={`save-${enc.value}`}
                    onClick={() => handleSaveWithEncoding(enc.value)}
                    className="w-full px-3 py-1 text-xs text-left hover:bg-ide-hover transition-colors text-ide-text"
                  >
                    {enc.label}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
})

export default DiffViewer