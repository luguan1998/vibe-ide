import React, { useState, useCallback, useMemo, lazy, Suspense, useRef, useEffect } from 'react'
import type { ReactNode } from 'react'
import { loadSessionWorkspace, saveSessionWorkspace, resolveDefaultIcon, defaultSessionName, sessionGroupKey, isDefaultSessionName, isSshSession, type Session, type SessionTab } from './sessionRestore'
import { hasSchedTask } from './schedStore'
import type { SessionMode } from './components/DirectoryPicker'
import SessionPanel, { GROUP_TIDY_LIMIT, type SessionPanelHandle } from './components/SessionPanel'
import RightPanel from './components/RightPanel'
import DiffViewer, { type CallGraphRequest } from './components/DiffViewer'
import { FileTabsView } from './components/FileTabsView'
import { useFileTabs } from './utils/useFileTabs'
import { FileTab as FileTabState, DiffFileTab, baseName, makeTabId, autoViewKind, isTextSheet } from './fileTabs'
import type { TabSnapshot, TabRuntime } from './fileTabs'
import MarkdownPreview, { MD_SEARCH_OPEN } from './components/MarkdownPreview'
import ImagePreview from './components/ImagePreview'
import SheetPreview from './components/SheetPreview'
import PdfPreview from './components/PdfPreview'
import BrowserView, { BrowserViewHandle, setBrowserStartUrl } from './components/BrowserView'
import WelcomeScreen from './components/WelcomeScreen'
import CallGraphOverlay from './components/CallGraphOverlay'
import { getPetPrefs, onPetPrefsChanged } from './components/DesktopPet/petSettings'
import SearchPanel from './components/SearchPanel'
import { ModalOverlay } from './components/ModalOverlay'
import { KeypadConfigModal } from './components/KeypadConfigModal'
import { DirectoryPicker } from './components/DirectoryPicker'
import QuickOpen from './components/QuickOpen'
import HistoryView from './components/HistoryView'
import AiTab, { AiTabHandle } from './components/AiTab'
import type { RevertTurnRef } from './components/AiTab/messages'
import ConversationGraph from './components/AiTab/ConversationGraph'
import { aiStore, readAiCliConfig, queuePendingSend } from './aiStore'
import { botsStore, useBots, isCwdDisabledForBot, normalizeCwdKey } from './botsStore'
import { pixelMascot, mascotColorValue, loadCwdMascots, loadCwdMascotColors, CWD_MASCOTS_CHANGED_EVENT } from './pixelMascots'
import { DISPATCH_SOUL } from './bots/defaults'
import { draftStore } from './draftStore'
import { useSelectedGraphArtifact } from './bots/graphArtifactStore'
import { registerWait, removeWaitsForSession, createTriggerFromSpec, setBotDisabledCwds } from './botAutomation'
import { localTimeInfo } from '@shared/localTime'
import type { Bot } from './bots/types'
import { BotsSection } from './components/Bots/BotsSection'
import { BotChat } from './components/Bots/BotChat'
import { BotPanel } from './components/Bots/BotPanel'
import { BotCreateModal, type BotDraft } from './components/Bots/BotCreateModal'
import { CodeGraphSearch } from './components/CodeGraphSearch'
import { CodeGraphExploreResult } from './components/CodeGraphExploreResult'
import { ADD_ANNOTATION_EVENT, QUICK_OPEN_EVENT, toRelPath } from './components/vibeEvents'
import { TerminalSession, AuxTerminalTab, RenameTerminalResult, AiPermissionMode, RecentFileEntry, PrProviderView, PrProviderInput, PrRemoteInfo, CreatePrPayload, PrResult, PrTestInput, PrTestResult, PrListResult, PrConflictResult, AiGraphNode, LSP_SERVERS, LSP_LANG_TO_SERVER, type PetLogicalState, type PetWinState, type PetDispatchState, type PetDispatchEntry, type BotSessionRestoreInfo } from '@shared/types'
import { useTheme } from './themes'
import { THEMES } from './themes/definitions'
import { getShortcuts, eventMatchesBinding, eventIsModifierPress, parseKeybinding, SHORTCUTS_CHANGED_EVENT } from './shortcuts'
import { startVoiceInput, stopVoiceInput, cancelVoiceInput, isVoiceActive, markVoiceKeyReleased, clearPendingVoiceRelease } from './voiceInput'
import VoiceInputOverlay from './components/VoiceInputOverlay'
import { useI18n } from './i18n'
import { cwdStore, useGroupOrder, useEmptyGroups, orderGroups } from './cwdStore'
import type { TerminalViewHandle } from './components/TerminalView'
import { getMainShellType, getAuxShellType } from './utils/shellPrefs'
import { getLastNewMode } from './utils/sessionModePrefs'
import { isLocalAbsPath, resolveAbsPath, toFileUrl } from './utils/filePathUtils'
import { applySnippetsCss } from './utils/snippetsApply'
import type { ProgramStatus } from './programStatus'
import tomoriHeySound from './assets/tomori-hey.mp3'

const TerminalView = lazy(() => import('./components/TerminalView'))

const PANEL_TAB_RAIL_MIN_W = 700
const RIGHT_PANEL_DEFAULT_W = 308
const RIGHT_PANEL_MIN_W = 240
const RIGHT_PANEL_EXPAND_W = 760
const BROWSER_DOCK_W = 860
const BROWSER_DOCK_MIN_CENTER_W = 450

// Declare the window API type
declare global {
  interface Window {
    api: {
      terminal: {
        rename(id: string, newName: string): Promise<RenameTerminalResult>
        create: (options?: { id?: string; cwd?: string; name?: string; shell?: string; initCommand?: string; sshConnectionId?: string }) => Promise<TerminalSession>
        getShells: () => Promise<{ value: string; label: string }[]>
        refreshEnv: () => Promise<{ success: boolean; count?: number; error?: string }>
        write: (id: string, data: string) => void
        resize: (id: string, cols: number, rows: number) => void
        close: (id: string) => Promise<boolean>
        onData: (callback: (data: { id: string; data: string }) => void) => any
        onExit: (callback: (data: { id: string; exitCode: number }) => void) => any
        removeDataListener: (handler?: any) => void
        removeExitListener: (handler?: any) => void
      }
      git: {
        setWorkspace: (path: string) => Promise<any>
        status: (paths?: string[]) => Promise<any>
        log: (opts?: { count?: number; skip?: number }) => Promise<any>
        add: (files: string | string[]) => Promise<any>
        reset: (files: string | string[]) => Promise<any>
        commit: (options: any) => Promise<any>
        amend: (options: any) => Promise<any>
        branches: () => Promise<any>
        checkout: (branch: string) => Promise<any>
        applyBranch: (branch: string) => Promise<any>
        discard: (filePath: string, fromHead?: boolean) => Promise<any>
        stashList: () => Promise<any>
        stashPush: (message?: string, filePath?: string) => Promise<any>
        stashPop: () => Promise<any>
        stashDrop: () => Promise<any>
        push: (remote?: string, branch?: string, force?: boolean) => Promise<any>
        remoteBranches: () => Promise<any>
        init: () => Promise<any>
        show: (hash: string) => Promise<any>
        showFile: (ref: string, filePath: string, gitRoot?: string) => Promise<any>
        summaryBatch: (paths: string[]) => Promise<import('@shared/types').GitWorkspaceSummary[]>
        getWorktreePath: (branch: string) => Promise<any>
        worktreeInfo: (cwd: string) => Promise<{ worktreePath: string; branch: string; repoRoot: string; originalBranch: string } | null>
        applyBranchRetry: (branch: string) => Promise<any>
        deleteWorktree: (branch: string, force?: boolean) => Promise<any>
        deleteBranch: (branch: string) => Promise<any>
        setFilterRules: (rules: string[]) => Promise<any>
        lineLog: (filePath: string, lineNumber: number, opts?: { rev?: string; staged?: boolean }) => Promise<any>
        graph: (opts?: { count?: number; skip?: number; prune?: boolean }) => Promise<any>
        submodules: (repoPath: string) => Promise<any>
        prProviders: () => Promise<PrProviderView[]>
        prProviderSave: (input: PrProviderInput) => Promise<PrProviderView[]>
        prProviderDelete: (id: string) => Promise<PrProviderView[]>
        prRemoteInfo: () => Promise<PrRemoteInfo>
        createPr: (payload: CreatePrPayload) => Promise<PrResult>
        prTest: (input: PrTestInput) => Promise<PrTestResult>
        prList: () => Promise<PrListResult>
        prTemplate: (base?: string) => Promise<{ content: string }>
        prCheckConflict: (base: string) => Promise<PrConflictResult>
        onMetaChanged: (callback: (data?: { commonDir?: string; kind?: 'status' | 'full' }) => void) => any
        removeMetaChangedListener: (handler?: any) => void
      }
      file: {
        read: (filePath: string) => Promise<any>
        write: (filePath: string, content: string | Uint8Array) => Promise<any>
        readWithEncoding: (filePath: string, encoding?: string, forceOpen?: boolean) => Promise<{ content: string; encoding: string; bom: boolean; confidence: number; error?: string }>
        readBinary: (filePath: string) => Promise<{ data?: Uint8Array; error?: string }>
        writeWithEncoding: (filePath: string, content: string, encoding?: string, bom?: boolean) => Promise<{ success: boolean; error?: string }>
        list: (dirPath: string) => Promise<any>
        exists: (paths: string[]) => Promise<Record<string, boolean>>
        getDrives: () => Promise<string[]>
        getSpecialDirs: () => Promise<{ key: 'downloads' | 'home' | 'desktop'; label: string; path: string }[]>
        getPathForFile: (file: File) => string
        tree: (dirPath: string, depth?: number, skipPatterns?: string[]) => Promise<any>
        delete: (filePath: string) => Promise<any>
        rename: (oldPath: string, newPath: string) => Promise<any>
        createDir: (dirPath: string) => Promise<any>
        openExplorer: (filePath: string) => Promise<any>
        openTerminal: (dirPath: string) => Promise<any>
        copy: (srcPath: string, destPath: string) => Promise<any>
        move: (srcPath: string, destPath: string) => Promise<any>
        startDrag: (filePath: string) => void
        find: (cwd: string, filename: string, skipPatterns?: string[]) => Promise<any>
        searchByName: (cwd: string, query: string, skipPatterns?: string[], nameOnly?: boolean) => Promise<any>
        pickFiles: (defaultPath?: string) => Promise<{ paths: string[] }>
        onChanged: (callback: () => void) => any
        removeChangedListener: (handler?: any) => void
      }
      clipboard: {
        describe: () => Promise<{ paths: string[]; operation: 'copy' | 'cut'; source: 'app' | 'os'; error?: string }>
        write: (paths: string[], operation: 'copy' | 'cut') => Promise<{ paths: string[]; operation: 'copy' | 'cut'; source: 'app' | 'os'; error?: string }>
        consume: () => Promise<{ paths: string[]; operation: 'copy' | 'cut'; source: 'app' | 'os'; error?: string }>
      }
      claudeConfig: {
        dir: (configDir?: string) => Promise<string>
      }
      piConfig: {
        modelsPath: () => Promise<string>
        applyModelConfig: (payload: import('@shared/types').PiModelConfigPayload) => Promise<{ success: boolean; error?: string }>
      }
      workspace: {
        open: () => Promise<any>
        current: () => Promise<{ path: string }>
        pickDir: () => Promise<{ path: string; canceled: boolean }>
      }
      search: {
        grep: (options: {
          query: string
          cwd: string
          regex?: boolean
          caseSensitive?: boolean
          wholeWord?: boolean
          include?: string
        }) => Promise<any>
        replace: (options: {
          query: string
          replacement: string
          cwd: string
          regex?: boolean
          caseSensitive?: boolean
          wholeWord?: boolean
          include?: string
          excludeFiles?: string[]
        }) => Promise<{ filesModified: number; totalReplacements: number; errors: string[] }>
      }
      code: {
        setWorkspace: (root: string) => Promise<{ success: boolean; error?: string }>
        isInitialized: (root: string) => Promise<{ initialized: boolean; error?: string }>
        init: (root: string) => Promise<{ success: boolean; error?: string }>
        searchNodes: (query: string, opts?: { limit?: number; kinds?: string[]; filePath?: string; excludePatterns?: string[] }) => Promise<{ nodes: import('@shared/types').CodeSymbol[]; total: number; error?: string }>
        getCallers: (id: string, maxDepth?: number) => Promise<{ nodes: any[]; error?: string }>
        getCallees: (id: string, maxDepth?: number) => Promise<{ nodes: any[]; error?: string }>
        isIndexing: () => Promise<{ isIndexing: boolean; error?: string }>
        cancelInit: () => Promise<{ success: boolean; error?: string }>
        getStats: () => Promise<any>
        installMcp: (targets: string[], workspacePath: string) => Promise<{ success: boolean; error?: string }>
        findRelevantContext: (query: string, opts?: { searchLimit?: number; traversalDepth?: number; maxNodes?: number }) => Promise<{ nodes: import('@shared/types').CodeSymbol[]; roots: string[]; confidence?: 'high' | 'low'; error?: string }>
        explore: (query: string, opts?: any) => Promise<{ nodes: import('@shared/types').CodeSymbol[]; roots: string[]; error?: string }>
        checkAvailable: () => Promise<{ available: boolean; cliAvailable?: boolean; installCmd?: string; error?: string }>
        onProgress: (callback: (progress: any) => void) => any
        removeProgressListener: (handler?: any) => void
        setEnabled: (enabled: boolean) => Promise<{ enabled: boolean }>
      }
      lsp: {
        setEnabled: (serverId: string, enabled: boolean) => Promise<{ enabled: boolean; error?: string }>
        setIdleKill: (enabled: boolean) => Promise<{ enabled: boolean }>
        definition: (args: import('@shared/types').LspDefinitionArgs) => Promise<import('@shared/types').LspDefinitionResult>
        references: (args: import('@shared/types').LspDefinitionArgs) => Promise<import('@shared/types').LspReferencesResult>
        callPrepare: (args: import('@shared/types').LspDefinitionArgs) => Promise<import('@shared/types').LspCallResult>
        callIncoming: (args: import('@shared/types').LspCallRelationArgs) => Promise<import('@shared/types').LspCallResult>
        callOutgoing: (args: import('@shared/types').LspCallRelationArgs) => Promise<import('@shared/types').LspCallResult>
        status: () => Promise<import('@shared/types').LspStatus>
        stop: (serverId?: string) => Promise<{ ok: boolean }>
        setScopes: (cwds: string[]) => Promise<{ ok: boolean }>
        createCompileDb: (args: import('@shared/types').LspCreateDbArgs) => Promise<import('@shared/types').LspCreateDbResult>
      }
      voice: {
        info: (refresh?: boolean) => Promise<import('@shared/types').VoiceInfo>
        ensureServer: () => Promise<import('@shared/types').VoiceServerResult>
        transcribe: (samples: Float32Array) => Promise<import('@shared/types').VoiceTranscribeResult>
        toggleServer: () => Promise<import('@shared/types').VoiceInfo>
        openModelDir: () => Promise<{ ok: boolean; dir: string; error?: string }>
        setModel: (name: string) => Promise<import('@shared/types').VoiceInfo>
        chooseModelRoot: () => Promise<import('@shared/types').VoiceRootResult>
        setModelRoot: (root: string) => Promise<import('@shared/types').VoiceRootResult>
        setShortcut: (binding: string) => Promise<{ accelerator: string | null; registered: boolean }>
        setGlobalEnabled: (enabled: boolean) => Promise<boolean>
        onToggle: (callback: () => void) => any
        removeToggleListener: (handler?: any) => void
      }
      bot: {
        onControl: (callback: (req: import('@shared/types').BotControlRequest) => void) => any
        removeControlListener: (handler?: any) => void
        controlReply: (reply: import('@shared/types').BotControlReply) => void
        listEvents: (since?: number) => Promise<import('@shared/types').BotActivityEvent[]>
        onEvent: (callback: (event: import('@shared/types').BotActivityEvent) => void) => any
        removeEventListener: (handler?: any) => void
        mailboxInfo: () => Promise<import('@shared/types').BotMailboxInfo | null>
        latestReply: (sessionId: string) => Promise<import('@shared/types').BotLatestReply>
        onExternalEvent: (callback: (event: import('@shared/types').BotExternalEvent) => void) => any
        removeExternalEventListener: (handler?: any) => void
        avatars: () => Promise<import('@shared/types').BotAvatarImage[]>
        memoryFile: (botId: string) => Promise<string>
        historyFile: (botId: string, date?: string) => Promise<string>
        historyDays: (botId: string) => Promise<string[]>
        historyDay: (botId: string, date: string) => Promise<import('@shared/types').BotHistoryEntry[]>
        historySearch: (botId: string, query: string) => Promise<import('@shared/types').BotHistoryHit[]>
        historyPrune: (botId: string, days: number) => Promise<number>
        trpgState: (botId: string) => Promise<import('@shared/types').TrpgSnapshot>
        onTrpgChanged: (callback: (botId: string) => void) => any
        removeTrpgChangedListener: (handler?: any) => void
        alchemyState: (botId: string) => Promise<import('@shared/types').AlchemySnapshot>
        onAlchemyChanged: (callback: (botId: string) => void) => any
        removeAlchemyChangedListener: (handler?: any) => void
        playbooks: (botId: string) => Promise<import('@shared/types').BrowserPlaybook[]>
        savePlaybook: (botId: string, input: import('@shared/types').BrowserPlaybookInput) => Promise<import('@shared/types').BrowserPlaybook[]>
        deletePlaybook: (botId: string, id: string) => Promise<import('@shared/types').BrowserPlaybook[]>
        onPlaybooksChanged: (callback: (botId: string) => void) => any
        removePlaybooksChangedListener: (handler?: any) => void
      }
      ssh: {
        hosts: () => Promise<import('@shared/types').SshHost[]>
        saveHost: (host: import('@shared/types').SshHostInput) => Promise<import('@shared/types').SshHost>
        deleteHost: (id: string) => Promise<{ success: boolean }>
        connect: (options: import('@shared/types').SshConnectOptions) => Promise<import('@shared/types').SshConnectResult>
        disconnect: (id: string) => Promise<boolean>
        home: (id: string) => Promise<string>
        listDir: (id: string, path: string) => Promise<{ name: string; path: string; type: string }[]>
      }
      theme: {
        setTitleBar: (options: { color: string; symbolColor: string; backgroundColor: string }) => void
      }
      appVersion: () => Promise<string>
      appHome: (cwd?: string) => Promise<string>
      perf: { snapshot: () => Promise<any> }
      system: { listFonts: () => Promise<string[]> }
      onFontAdjust: (callback: (delta: number) => void) => any
      removeFontAdjustListener: (handler?: any) => void
      onFocusSettings: (callback: () => void) => any
      removeFocusSettingsListener: (handler?: any) => void
      onStartupOpenPath: (callback: (data: { type: 'directory' | 'file'; path: string }) => void) => any
      removeStartupOpenPathListener: (handler?: any) => void
      onBrowserOpen: (callback: (data: { url?: string } | undefined) => void) => any
      removeBrowserOpenListener: (handler?: any) => void
      ai: {
        checkAvailable: (cliCommand?: string, backend?: 'claude' | 'pi') => Promise<{ available: boolean; installCmd?: string; error?: string }>
        create: (options: { sessionId: string; cwd: string; name?: string; autoApprove?: boolean; permissionMode?: string; backend: 'claude' | 'pi'; resumeSessionId?: string; cliCommand?: string; configDir?: string; model?: string; enableWorktree?: boolean; computerUse?: boolean; browserUse?: boolean; bot?: import('@shared/types').AiBotCreateOptions; lazy?: boolean }) => Promise<{ success: boolean; error?: string }>
        renameSession: (sessionId: string, name: string, opts?: { claudeSessionId?: string; cwd?: string; configDir?: string }) => Promise<{ success: boolean }>
        send: (sessionId: string, message: string) => Promise<{ success: boolean; error?: string }>
        cancel: (sessionId: string) => Promise<boolean>
        forceStop: (sessionId: string) => Promise<{ success: boolean; error?: string }>
        destroy: (sessionId: string) => Promise<boolean>
        respondPermission: (sessionId: string, requestId: string, approved: boolean, tool?: string, toolInput?: Record<string, any>, feedback?: string) => Promise<{ success: boolean }>
        clearAndExecutePlan: (sessionId: string, planFilePath: string, model?: string, resume?: boolean) => Promise<{ success: boolean; error?: string }>
        listUserTurns: (sessionId: string, cwd: string) => Promise<any>
        sessionGraph: (sessionId: string, cwd?: string, configDir?: string) => Promise<import('@shared/types').AiGraph | null>
        forkTurn: (payload: { sessionId: string; sourceClaudeSessionId: string; cwd: string; content: string; occurrence: number; sourceCwd?: string; targetCwd?: string }) => Promise<{ success: boolean; newClaudeSessionId?: string; error?: string }>
        createBranchWorktree: (payload: { sessionId: string; cwd?: string; configDir?: string; name?: string }) => Promise<{ path: string; branch: string; repoRoot: string; originalBranch: string } | { error: string }>
        setPermissionMode: (sessionId: string, mode: string) => Promise<{ success: boolean; error?: string }>
        setModel: (sessionId: string, model: string) => Promise<{ success: boolean; error?: string }>
        resolveModels: (sessionId?: string) => Promise<{ default: string; opus: string; sonnet: string; haiku: string }>
        resolvePiModels: () => Promise<import('@shared/types').AiPiModelRow[]>
        listPiSessions: (currentCwd?: string) => Promise<{ sessions: import('@shared/types').AiSessionSummary[]; total: number }>
        searchPiSessions: (query: string, opts?: any) => Promise<{ sessions: import('@shared/types').AiSessionSearchGroup[]; truncated: boolean }>
        loadPiSessionMessages: (sessionId: string, projectDir: string) => Promise<{ messages: any[]; model: string }>
        deletePiSession: (sessionId: string, projectDir: string) => Promise<{ success: boolean; error?: string }>
        piThinkingLevels: (sessionId: string) => Promise<{ levels: string[]; current: string | null } | null>
        setPiThinkingLevel: (sessionId: string, level: string) => Promise<{ success: boolean; error?: string }>
        resolveSkills: (sessionId?: string, cwd?: string) => Promise<import('@shared/types').AiSlashCommand[]>
        sideQuestion: (sessionId: string, question: string) => Promise<{ success: boolean; response?: string | null; synthetic?: boolean; error?: string }>
        savePastedImage: (data: { buffer: Uint8Array; ext: string }) => Promise<{ path?: string; error?: string }>
        setContextWindow: (sessionId: string, contextWindow: number) => Promise<{ success: boolean; contextPercent?: number | null; error?: string }>
        getContextInfo: (sessionId: string) => Promise<{ usedTokens: number | null; contextWindow: number | null; contextPercent: number | null; avgTokensPerSec?: number | null } | null>
        setVisible: (visible: boolean) => Promise<void>
        setBusy: (busy: boolean) => void
        onModelChanged: (callback: (data: { sessionId: string; model: string }) => void) => any
        removeModelChangedListener: (handler?: any) => void
        resolveConfigDir: (configDir?: string) => Promise<string>
        resolveProjectDir: (cwd: string, configDir?: string) => Promise<string | null>
        sessionFilePath: (sessionId: string) => Promise<string | null>
        listSessions: (cwd?: string, configDir?: string) => Promise<{ sessions: any[]; error?: string }>
        deleteSession: (sessionId: string, cwd: string, configDir?: string) => Promise<{ success: boolean; error?: string }>
        loadSessionMessages: (resumeSessionId: string, cwd: string, configDir?: string) => Promise<{ messages: any[]; model?: string; slashCommands?: any[]; computerUse?: boolean; browserUse?: boolean; error?: string; actualCwd?: string }>
        listAllSessions: (configDir?: string, currentCwd?: string) => Promise<{ sessions: import('@shared/types').AiSessionSummary[]; total?: number }>
        searchSessions: (query: string, opts?: import('@shared/types').AiSearchOptions) => Promise<{ sessions: import('@shared/types').AiSessionSearchGroup[]; truncated?: boolean }>
        loadSessionMessagesByDir: (resumeSessionId: string, projectDir: string, configDir?: string) => Promise<{ messages: any[]; model?: string; slashCommands?: any[]; error?: string; actualCwd?: string }>
        deleteSessionByDir: (sessionId: string, projectDir: string, configDir?: string) => Promise<{ success: boolean; error?: string }>
        revert: (payload: { sessionId: string; scope: 'conversation' | 'both'; cwd: string; lineIdx?: number; content?: string; userMessageIndex?: number; occurrence?: number }) => Promise<{ success: boolean; error?: string; stale?: boolean }>
        fork: (payload: { sessionId: string; cwd: string; lineIdx?: number; content?: string; userMessageIndex?: number; occurrence?: number }) => Promise<{ success: boolean; newClaudeSessionId?: string; error?: string; stale?: boolean }>
        onMessage: (callback: (data: any) => void) => any
        removeMessageListener: (handler?: any) => void
        onStreamToken: (callback: (data: { sessionId: string; token: string }) => void) => any
        removeStreamTokenListener: (handler?: any) => void
        onPermission: (callback: (data: any) => void) => any
        removePermissionListener: (handler?: any) => void
        onReady: (callback: (data: { sessionId: string; session_id?: string; cwd?: string }) => void) => any
        removeReadyListener: (handler?: any) => void
        onProgress: (callback: (data: any) => void) => any
        removeProgressListener: (handler?: any) => void
        onError: (callback: (data: { sessionId: string; error: string }) => void) => any
        removeErrorListener: (handler?: any) => void
        initReplyCursor: (sessionId: string, cwd: string, configDir?: string) => Promise<import('@shared/types').AiReply | null>
        stopReplyCursor: (sessionId: string) => Promise<boolean>
        readReply: (sessionId: string) => Promise<boolean>
        onReply: (callback: (data: import('@shared/types').AiReply) => void) => any
        removeReplyListener: (handler?: any) => void
      }
      snippets: {
        load: () => Promise<import('@shared/types').SnippetsLoadResult>
        toggle: (filename: string, enabled: boolean) => Promise<import('@shared/types').SnippetsLoadResult>
        onChanged: (callback: () => void) => any
        removeChangedListener: (handler?: any) => void
      }
      pet: {
        list: () => Promise<import('@shared/types').PetListResult>
        setActive: (id: string) => Promise<import('@shared/types').PetListResult>
        delete: (id: string) => Promise<import('@shared/types').PetListResult>
        onChanged: (callback: () => void) => any
        removeChangedListener: (handler?: any) => void
      }
      petWin: {
        ready: () => void
        pushState: (state: import('@shared/types').PetWinState) => void
        pushEvent: (evt: import('@shared/types').PetWinEvent) => void
        onState: (callback: (state: import('@shared/types').PetWinState) => void) => any
        removeStateListener: (handler?: any) => void
        onEvent: (callback: (evt: import('@shared/types').PetWinEvent) => void) => any
        removeEventListener: (handler?: any) => void
        sendIntent: (intent: import('@shared/types').PetWinIntent) => void
        onIntent: (callback: (intent: import('@shared/types').PetWinIntent) => void) => any
        removeIntentListener: (handler?: any) => void
        replyIntent: (id: number, result: string) => void
        onIntentReply: (callback: (payload: { id: number; result: string }) => void) => any
        removeIntentReplyListener: (handler?: any) => void
        reportLayout: (layout: import('@shared/types').PetWinLayout) => void
        onSpritePos: (callback: (p: import('@shared/types').PetWinPoint) => void) => any
        removeSpritePosListener: (handler?: any) => void
        drag: (action: 'start' | 'end', rect?: import('@shared/types').PetWinPoint) => Promise<import('@shared/types').PetWinDragResult | null>
        onDragState: (callback: (state: { moved: boolean; dir: 'left' | 'right' | null }) => void) => any
        removeDragStateListener: (handler?: any) => void
        onResetPos: (callback: () => void) => any
        removeResetPosListener: (handler?: any) => void
        onFocus: (callback: (focused: boolean) => void) => any
        removeFocusListener: (handler?: any) => void
        resetPosition: () => void
      }
    }
  }
}

type CenterView = 'terminal' | 'files' | 'browser' | 'search' | 'bots'

// 右栏是否处于宽栏模式（承当主内容区）：文件 tab / 网页调试落右栏的同一判据
const isRightPanelWide = (collapsed: boolean, width: number) => !collapsed && width >= PANEL_TAB_RAIL_MIN_W

// cwd 桶键：分隔符/尾斜杠/大小写归一（Windows 路径大小写不敏感），按 cwd 分桶的状态共用
const cwdBucketKey = (cwd: string | null | undefined) => (cwd ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
const EMPTY_RECENT: RecentFileEntry[] = []

type OpenFileMode = 'auto' | 'edit' | 'diff' | 'text'

interface OpenFileOpts {
  mode?: OpenFileMode
  lineNumber?: number
  record?: boolean
  relPath?: string
  gitRoot?: string
  git?: { isStaged?: boolean; commitHash?: string; gitStats?: { additions: number; deletions: number } }
  compare?: { content: string; path: string }
}

function readDefaultAgent(): string {
  try { return localStorage.getItem('vibe-ide-default-agent') || '' } catch { return '' }
}

function HistoryCopyButton({ cmd }: { cmd: string }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  return (
    <button
      className="shrink-0 text-ide-text-muted/40 hover:text-ide-text transition-colors"
      onClick={(e) => {
        e.stopPropagation()
        navigator.clipboard.writeText(cmd).then(() => {
          setCopied(true)
          if (timerRef.current) clearTimeout(timerRef.current)
          timerRef.current = setTimeout(() => setCopied(false), 1500)
        })
      }}
      title="Copy"
    >
      {copied ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5 text-ide-success">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" fill="currentColor" className="size-3.5">
          <path fillRule="evenodd" d="M4 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V2Zm2-1a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H6ZM2 5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1h1v1a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1v1H2Z" clipRule="evenodd" />
        </svg>
      )}
    </button>
  )
}

// /btw side-question result → 独立宠物窗口气泡
function dispatchBtwReply(detail: { pending?: boolean; text?: string | null; error?: string }): void {
  window.api.petWin.pushEvent({ type: 'btwReply', detail })
}

export default function App() {
  const { t } = useI18n()
  const { currentThemeId, setTheme } = useTheme()
  const [initialWorkspace] = useState(loadSessionWorkspace)
  // 所有 terminal 一律恢复（按需加载：首次成为 active 时才建真实 PTY，见 ensureSessionLoaded）
  const initialTabs = useMemo(
    () => initialWorkspace?.sessions.flatMap(s => s.tabs) ?? [],
    [initialWorkspace],
  )
  const [sessions, setSessions] = useState<SessionTab[]>(initialTabs)
  // 组序唯一真源：cwdStore 持久化的 groupOrder。会话增删只影响组内会话，不影响组序。
  const groupOrder = useGroupOrder()
  const emptyGroups = useEmptyGroups()
  // SSH 会话不进 cwd 分组（远端路径不是工作区目录），对应面板「固定底部」的排布
  const effectiveGroupOrder = useMemo(
    () => orderGroups(sessions.filter(s => !isSshSession(s)).map(sessionGroupKey), groupOrder, emptyGroups),
    [sessions, groupOrder, emptyGroups],
  )
  useEffect(() => { cwdStore.setGroupOrder(effectiveGroupOrder) }, [effectiveGroupOrder])
  // 与面板视觉顺序一致：先按组序的非 SSH 会话，再底部 SSH 会话（各自保持原相对顺序）
  const stableSessions = useMemo(() => {
    const pos = new Map<string, number>(effectiveGroupOrder.map((k, i) => [k, i]))
    const nonSsh = sessions.filter(s => !isSshSession(s))
    nonSsh.sort((a, b) => (pos.get(sessionGroupKey(a)) ?? Infinity) - (pos.get(sessionGroupKey(b)) ?? Infinity))
    return [...nonSsh, ...sessions.filter(isSshSession)]
  }, [sessions, effectiveGroupOrder])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() => {
    const id = initialWorkspace?.activeTabId ?? null
    return id && initialTabs.some(t => t.id === id) ? id : (initialTabs[0]?.id ?? null)
  })
  const bots = useBots()
  const [activeBotId, setActiveBotId] = useState<string | null>(null)
  const activeBot = useMemo(() => bots.find(b => b.id === activeBotId) ?? null, [bots, activeBotId])
  const selectedBotGraph = useSelectedGraphArtifact(activeBotId)
  const activeBotRef = useRef<Bot | null>(null)
  activeBotRef.current = activeBot
  const botsRef = useRef(bots)
  botsRef.current = bots
  const [botModal, setBotModal] = useState<{ bot: Bot | null } | null>(null)
  const [botSessionNonce, setBotSessionNonce] = useState(0)
  const projectSessions = stableSessions
  const [rightTerminalSessions, setRightTerminalSessions] = useState<Record<string, AuxTerminalTab[]>>({})  // 每个 session 独立的 aux terminal tabs（每 tab 含 1-3 个 terminal）
  const [activeAuxIndex, setActiveAuxIndex] = useState<Record<string, number>>({})  // 每个 session 当前 active 的 aux terminal 下标
  // Get cwd of the currently active session
  const activeSessionCwd = sessions.find(s => s.id === activeSessionId)?.cwd ?? null
  // 右栏宽度按 cwd 记忆（仅内存，不落 localStorage）；Bot 面板按 bot id 独立记忆，
  // 与 cwd 桶同理 —— 不同 Bot 的面板内容不同，共用一份宽度会互相牵动
  const [rightPanelWidthByCwd, setRightPanelWidthByCwd] = useState<Record<string, number>>({})
  const rightPanelWidthKey = activeBotId ? `bot:${activeBotId}` : (activeSessionCwd ?? '')
  const rightPanelWidth = rightPanelWidthByCwd[rightPanelWidthKey] ?? RIGHT_PANEL_DEFAULT_W
  const setRightPanelWidth = useCallback((next: number) => {
    setRightPanelWidthByCwd(prev => {
      if ((prev[rightPanelWidthKey] ?? RIGHT_PANEL_DEFAULT_W) === next) return prev
      return { ...prev, [rightPanelWidthKey]: next }
    })
  }, [rightPanelWidthKey])
  const rightPanelPrevWidth = useRef(380)
  const [rightPanelCollapsed, setRightPanelCollapsed] = useState(false)
  useEffect(() => {
    if (!selectedBotGraph) return
    if (rightPanelCollapsed) setRightPanelCollapsed(false)
    const maxWidth = Math.max(280, window.innerWidth - 240)
    const target = Math.min(RIGHT_PANEL_EXPAND_W, maxWidth)
    if (rightPanelWidth < target) setRightPanelWidth(target)
  }, [selectedBotGraph])
  const [showSessionHistory, setShowSessionHistory] = useState(false)
  const showSessionHistoryRef = useRef(false)

  const handleOpenHistoryTab = useCallback(() => setShowSessionHistory(true), [])

  const handleToggleRightPanel = useCallback(() => {
    const delta = rightPanelWidth + 1 // panel + resize handle
    if (rightPanelCollapsed) {
      window.resizeBy(delta, 0)
      setRightPanelCollapsed(false)
    } else {
      rightPanelPrevWidth.current = rightPanelWidth
      setRightPanelCollapsed(true)
      window.resizeBy(-delta, 0)
    }
  }, [rightPanelCollapsed, rightPanelWidth])
  const [leftPanelWidth, setLeftPanelWidth] = useState(240)
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false)
  const handleToggleLeftPanel = useCallback(() => setLeftPanelCollapsed(v => !v), [])
  // ── 窄窗口只留中栏（Codex 式）：窗口宽度低于阈值时自动收起左右栏，变宽后只恢复自动收起的那几个 ──
  const NARROW_PANEL_W = 900
  const [narrowMode, setNarrowMode] = useState(() => window.innerWidth < NARROW_PANEL_W)
  useEffect(() => {
    const onResize = () => setNarrowMode(window.innerWidth < NARROW_PANEL_W)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const autoCollapsedRef = useRef({ left: false, right: false })
  useEffect(() => {
    if (narrowMode) {
      if (!leftPanelCollapsed) {
        autoCollapsedRef.current.left = true
        setLeftPanelCollapsed(true)
      }
      if (!rightPanelCollapsed) {
        autoCollapsedRef.current.right = true
        setRightPanelCollapsed(true)
      }
    } else {
      if (autoCollapsedRef.current.left) {
        autoCollapsedRef.current.left = false
        setLeftPanelCollapsed(false)
      }
      if (autoCollapsedRef.current.right) {
        autoCollapsedRef.current.right = false
        setRightPanelCollapsed(false)
      }
    }
  }, [narrowMode])
  const [isDragging, setIsDragging] = useState(false)
  const [isDragOverEdit, setIsDragOverEdit] = useState(false)
  const [centerView, setCenterView] = useState<CenterView>('terminal')
  const petTargetBot = centerView === 'bots' ? activeBot : null
  const petSessionId = petTargetBot ? petTargetBot.id : activeSessionId
  const petSessionCwd = petTargetBot ? (petTargetBot.cwd || activeSessionCwd) : activeSessionCwd
  // ── 文件 Tab 系统（全局共享一份，见 doc/file-tabs）──
  const [tabDirtyMap, setTabDirtyMap] = useState<Record<string, boolean>>({})
  const tabRuntimeRef = useRef(new Map<string, TabRuntime>())
  const tabSnapshotsRef = useRef<Record<string, TabSnapshot>>({})
  const [closeAsk, setCloseAsk] = useState<{ tabId: string } | null>(null)
  const closeAskRef = useRef(false); closeAskRef.current = closeAsk !== null
  const [sessionSwitchAsk, setSessionSwitchAsk] = useState<{ count: number } | null>(null)
  const sessionSwitchAskRef = useRef(false); sessionSwitchAskRef.current = sessionSwitchAsk !== null
  const tabPopoverGuardRef = useRef<null | (() => boolean)>(null)
  const fileTabs = useFileTabs(useCallback((id: string) => !tabRuntimeRef.current.get(id)?.dirty, []))
  const { tabs, activeTab, activeTabId, tabsRef, openTab, activateTab, closeTab, closeAll, updateTab } = fileTabs
  const activeTabRef = useRef<FileTabState | null>(null); activeTabRef.current = activeTab

  const [quickOpenOpen, setQuickOpenOpen] = useState(false)
  const [keypadConfigOpen, setKeypadConfigOpen] = useState(false)
  const quickOpenOpenRef = useRef(false)
  const openQuickOpen = useCallback((v: boolean) => {
    quickOpenOpenRef.current = v
    setQuickOpenOpen(v)
  }, [])
  const closeQuickOpen = useCallback(() => {
    quickOpenOpenRef.current = false
    setQuickOpenOpen(false)
  }, [])
  useEffect(() => {
    const onQuickOpen = () => openQuickOpen(true)
    window.addEventListener(QUICK_OPEN_EVENT, onQuickOpen)
    return () => window.removeEventListener(QUICK_OPEN_EVENT, onQuickOpen)
  }, [openQuickOpen])
  // useEffect 延迟同步,渲染帧内读到的是打开 overlay 前的 centerView(用于定侧/回落判断)
  const centerViewRef = React.useRef<CenterView>('terminal')
  // 网状视图按会话绑定：分支即会话，切分支必然切会话，放 AiTab 局部会被切没；
  // 但做成全局开关会漏给所有会话（空会话发第一条消息时凭空跳进图），所以记"图开在哪个会话上"
  const [graphOpenFor, setGraphOpenFor] = useState<string | null>(null)
  const [graphSentTick, setGraphSentTick] = useState(0)
  const graphOpenForRef = useRef<string | null>(null)
  graphOpenForRef.current = graphOpenFor
  // 会落右栏 overlay 的中栏视图：文件 tab（优先占位）与网状图（AI tab 顶栏开）
  const overlayKind: 'files' | 'graph' | null =
    centerView === 'files' && tabs.length > 0 ? 'files' : graphOpenFor ? 'graph' : null
  const overlaySnapRef = useRef<{ key: string | null; right: boolean; base: 'terminal' | 'bots' }>({ key: null, right: false, base: 'terminal' })
  if (overlayKind && overlaySnapRef.current.key !== overlayKind) {
    const firstOpen = overlaySnapRef.current.key === null
    const base = firstOpen && centerViewRef.current === 'bots' && activeBotRef.current ? 'bots' : overlaySnapRef.current.base
    overlaySnapRef.current = {
      key: overlayKind,
      right: isRightPanelWide(rightPanelCollapsed, rightPanelWidth),
      base,
    }
  } else if (overlayKind) {
    // 右栏宽窄变化时预览跟随：变宽落右栏预览列，变窄回中栏
    overlaySnapRef.current.right = isRightPanelWide(rightPanelCollapsed, rightPanelWidth)
  }
  if (!overlayKind && overlaySnapRef.current.key !== null) {
    overlaySnapRef.current = { key: null, right: false, base: 'terminal' }
  }
  // Bot 模式下右栏挂的是 BotPanel（不是 RightPanel），文件 overlay 没有落点 → 强制走中栏。
  // 否则点调用图节点后 tab 已开、centerView 已切 'files'，但右栏被 BotPanel 占着、中栏又因
  // overlayOnRight 不渲染 → 文件"打不开"（实为两边都不显示）。
  const overlayOnRight = overlayKind !== null && overlaySnapRef.current.right && !rightPanelCollapsed && !activeBot
  const overlayOnRightRef = useRef(false); overlayOnRightRef.current = overlayOnRight
  // 宽栏预览被收窄/收起时，文件视图退回 term/AI 背后（tab 保活，不再挡住中栏）
  const wasOverlayOnRightRef = useRef(false)
  React.useLayoutEffect(() => {
    if (wasOverlayOnRightRef.current && !overlayOnRight && overlayKind === 'files') {
      setCenterView(overlaySnapRef.current.base === 'bots' && activeBotRef.current ? 'bots' : 'terminal')
    }
    wasOverlayOnRightRef.current = overlayOnRight
  }, [overlayOnRight, overlayKind])
  const [gitRefreshKey, setGitRefreshKey] = useState(0)

  const [searchFocusTrigger, setSearchFocusTrigger] = useState(0)
  // source 决定浮层数据源与左上角徽标（by CodeGraph / by LSP · tsserver）
  const [callGraphFocalNode, setCallGraphFocalNode] = useState<{ node: any; source: 'codegraph' | 'lsp'; serverLabel?: string } | null>(null)
  const callGraphFocalNodeRef = useRef<any>(null); callGraphFocalNodeRef.current = callGraphFocalNode
  // 调用图是工作区级视图：cwd 变了旧图即失效（LSP 实例退役、跳转路径解析错），直接关掉。
  // 与 applySessionTabPolicy 同一套 cwd 归一化，同 cwd 不同写法的会话不误清
  const callGraphPrevCwdRef = useRef<string | null>(null)
  useEffect(() => {
    const norm = (p: string | null) => (p ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    const prev = callGraphPrevCwdRef.current
    callGraphPrevCwdRef.current = activeSessionCwd
    if (prev && norm(prev) !== norm(activeSessionCwd)) setCallGraphFocalNode(null)
  }, [activeSessionCwd])
  const [callGraphPanelH, setCallGraphPanelH] = useState(() => Math.round(window.innerHeight * 0.42))
  const handleCallGraphResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startY = e.clientY
    const startH = callGraphPanelH
    const containerH = (e.currentTarget as HTMLElement).parentElement?.clientHeight ?? window.innerHeight
    const maxH = Math.max(160, containerH - 160)
    const onMove = (ev: MouseEvent) => setCallGraphPanelH(Math.max(160, Math.min(maxH, startH - (ev.clientY - startY))))
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [callGraphPanelH])
  const handleViewLineHistory = useCallback((filePath: string, lineNumber: number, rev?: string, staged?: boolean) => {
    setLineHistoryPayload({ filePath, lineNumber, rev, staged })
  }, [])
  const [showCodeSearch, setShowCodeSearch] = useState(false)
  const [codeSearchFocusTrigger, setCodeSearchFocusTrigger] = useState(0)
  const [exploreResult, setExploreResult] = useState<{ query: string; content: string } | null>(null)
  const [showSearchDropdown, setShowSearchDropdown] = useState(false)
  const [searchPinned, setSearchPinned] = useState(false)
  const [searchPos, setSearchPos] = useState<{ x: number; y: number } | null>(null)
  const searchPanelRef = useRef<HTMLDivElement>(null)
  const startSearchDrag = useCallback((e: React.PointerEvent) => {
    const panel = searchPanelRef.current
    if (!panel) return
    const rect = panel.getBoundingClientRect()
    const startX = e.clientX, startY = e.clientY
    const move = (ev: PointerEvent) => {
      const nx = Math.max(0, Math.min(rect.left + ev.clientX - startX, window.innerWidth - rect.width))
      const ny = Math.max(0, Math.min(rect.top + ev.clientY - startY, window.innerHeight - rect.height))
      setSearchPos({ x: nx, y: ny })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }, [])
  const openSearchDropdown = useCallback(() => {
    setSearchPos(null)
    setShowSearchDropdown(true)
    setSearchFocusTrigger(k => k + 1)
  }, [])

  const showCodeSearchRef = useRef(false); showCodeSearchRef.current = showCodeSearch
  const showSearchDropdownRef = useRef(false); showSearchDropdownRef.current = showSearchDropdown
  const exploreResultRef = useRef(exploreResult); exploreResultRef.current = exploreResult
  const closeCodeSearch = useCallback(() => {
    setShowCodeSearch(false)
    setCodeSearchFocusTrigger(0)
  }, [])
  const [navigateToFilePayload, setNavigateToFilePayload] = useState<{ trigger: number; filePath: string } | null>(null)

  // ── Recently opened files (in-memory only, not persisted) ──
  // 按 cwd 分桶：切到另一个仓库会话时，最近文件列表不能串台（桶键用 cwdBucketKey）
  const [recentFilesByCwd, setRecentFilesByCwd] = useState<Record<string, RecentFileEntry[]>>({})
  const recentFiles = recentFilesByCwd[cwdBucketKey(activeSessionCwd)] ?? EMPTY_RECENT

  // Line history payload — triggered by Monaco right-click "View Line History"
  const [lineHistoryPayload, setLineHistoryPayload] = useState<{ filePath: string; lineNumber: number; rev?: string; staged?: boolean } | null>(null)
  const lineHistoryPayloadRef = useRef(lineHistoryPayload)
  lineHistoryPayloadRef.current = lineHistoryPayload

  const [focusSettingsTrigger, setFocusSettingsTrigger] = useState(0)
  const [diffScrollTrigger, setDiffScrollTrigger] = useState(0)
  const [diffHunkNavTrigger, setDiffHunkNavTrigger] = useState(0)
  const [commandHistory, setCommandHistory] = useState<Record<string, string[]>>({})
  const [clearAuxBufferTrigger, setClearAuxBufferTrigger] = useState<{ sid: string; n: number }>({ sid: '', n: 0 })
  const [showHistory, setShowHistory] = useState(false)
  const [historySelectedIndex, setHistorySelectedIndex] = useState(0)
  const showHistoryRef = useRef(false)
  const historySelectedIndexRef = useRef(0)
  const sessionsRef = useRef(sessions)
  sessionsRef.current = sessions
  const manuallyRenamedRef = useRef<Set<string>>(new Set())
  const commandHistoryRef = useRef(commandHistory)
  const historyListRef = useRef<HTMLDivElement>(null)

  const recordRecentFile = useCallback((fullPath: string, lineNumber?: number, endLineNumber?: number) => {
    if (!fullPath) return
    const line = typeof lineNumber === 'number' && lineNumber > 0 ? lineNumber : undefined
    const endLine = typeof endLineNumber === 'number' && endLineNumber > 0 ? endLineNumber : undefined
    const entry = { path: fullPath, line, endLine }
    // 桶按「文件落在哪个 cwd 下」取最长前缀匹配，与记录时机无关（切会话确认弹窗延迟 flush 时 active 已变，按 active 归桶会串台）
    const fp = fullPath.replace(/\\/g, '/').toLowerCase()
    let bucketKey = ''
    let bestLen = -1
    for (const s of sessionsRef.current) {
      const c = cwdBucketKey(s.cwd)
      if (c && fp.startsWith(c + '/') && c.length > bestLen) { bucketKey = c; bestLen = c.length }
    }
    if (!bucketKey) bucketKey = cwdBucketKey(sessionsRef.current.find(s => s.id === activeSessionIdRef.current)?.cwd)
    const norm = (p: string) => p.replace(/\\/g, '/')
    const target = norm(fullPath)
    setRecentFilesByCwd(prev => {
      const prevList = prev[bucketKey] ?? []
      const existingIdx = prevList.findIndex(r => norm(r.path) === target)
      if (existingIdx >= 0) {
        const existing = prevList[existingIdx]
        const mergedLine = line ?? existing.line
        const mergedEndLine = endLine ?? existing.endLine
        if (existing.line === mergedLine && existing.endLine === mergedEndLine) return prev
        const nextList = prevList.map((r, i) => i === existingIdx ? { ...r, line: mergedLine, endLine: mergedEndLine } : r)
        return { ...prev, [bucketKey]: nextList }
      }
      const nextList = [{ path: fullPath, line, endLine }, ...prevList]
      return { ...prev, [bucketKey]: nextList.length <= 7 ? nextList : nextList.slice(0, 7) }
    })
  }, [])

  const [terminalBusy, setTerminalBusy] = useState<Record<string, boolean>>({})
  const [aiBusy, setAiBusy] = useState<Record<string, boolean>>({})
  const [idleSoundEnabled, setIdleSoundEnabled] = useState(() => {
    try { return localStorage.getItem('vibe-ide-idle-sound') === '1' } catch { return false }
  })
  const [pipeRunning, setPipeRunning] = useState<Record<string, boolean>>({})
  const [pipeProgress, setPipeProgress] = useState<Record<string, { current: number; total: number }>>({})
  const pipeRunnersRef = useRef<Map<string, { cancelled: boolean; resolveIdle: (() => void) | null; sleepTimer: ReturnType<typeof setTimeout> | null; sleepResolve: (() => void) | null }>>(new Map())
  const pipeQueueRef = useRef<Map<string, string[]>>(new Map())
  const pipeProcessingRef = useRef<Map<string, boolean>>(new Map())
  // pipe 前需确保目标 session 已加载出真实 PTY（定时任务命中未点开过的会话时用）
  const ensureSessionLoadedRef = useRef<((id: string) => Promise<void>) | null>(null)
  const switchSessionRef = useRef<((id: string) => Promise<void>) | null>(null)
  const openTargetRef = useRef<((id: string) => void) | null>(null)
  const dispatchBotCreateRef = useRef<Promise<Bot | null> | null>(null)
  const dispatchBotInitRef = useRef<Promise<Bot | null> | null>(null)
  const terminalBusyRef = useRef<Record<string, boolean>>({})
  const aiBusyRef = useRef<Record<string, boolean>>({})
  const [warnSessions, setWarnSessions] = useState<Record<string, boolean>>({})
  const warnSessionsRef = useRef<Record<string, boolean>>({})
  warnSessionsRef.current = warnSessions
  const [programStatus, setProgramStatus] = useState<Record<string, ProgramStatus>>({})
  const prevBusyRef = useRef<Record<string, boolean>>({})
  const remoteIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const remoteIdleCwdsRef = useRef<Set<string>>(new Set())
  const remoteIdleLastAtRef = useRef(0)
  const idleAudioRef = useRef<HTMLAudioElement | null>(null)
  const lastIdleSoundRef = useRef(0)
  const idleSoundEnabledRef = useRef(idleSoundEnabled)
  idleSoundEnabledRef.current = idleSoundEnabled
  const playIdleSound = useCallback(() => {
    if (!idleSoundEnabledRef.current) return
    const now = Date.now()
    if (now - lastIdleSoundRef.current < 1200) return
    lastIdleSoundRef.current = now
    if (!idleAudioRef.current) idleAudioRef.current = new Audio(tomoriHeySound)
    idleAudioRef.current.currentTime = 0
    idleAudioRef.current.play().catch(() => {})
  }, [])
  // 整个 app 是否聚焦（window blur / 最小化 → false），用于宠物 unfocused 状态
  const [appFocused, setAppFocused] = useState(true)
  // 独立宠物窗口有自己的焦点；点宠物本体不应让宠物自己变睡眠态
  const [petFocused, setPetFocused] = useState(false)
  // 当前会话在失焦期间跑完 → 保持警告态，直到用户回到 IDE
  const [completedUnfocused, setCompletedUnfocused] = useState(false)
  const petPrevBusyRef = useRef<{ sid: string | null; busy: boolean }>({ sid: null, busy: false })
  // 会话忙碌唯一真相源：有 7501 上报时以程序状态为准（blocked/error 仍算忙碌，避免权限弹窗误判完成），否则回落启发式
  const sessionBusy = useMemo(() => {
    const result: Record<string, boolean> = {}
    for (const s of sessions) {
      const state = programStatus[s.id]?.state
      result[s.id] = state
        ? state === 'working' || state === 'blocked' || state === 'error'
        : !!(terminalBusy[s.id] || aiBusy[s.id])
    }
    for (const b of bots) result[b.id] = !!aiBusy[b.id]
    return result
  }, [sessions, bots, programStatus, terminalBusy, aiBusy])
  const agentStatus = useMemo(() => {
    const result: Record<string, 'running' | 'idle' | 'warn'> = {}
    for (const s of sessions) {
      // blocked/error 优先于忙碌：权限弹窗等待期 TUI 若有重绘，旧逻辑会一直显示 running
      const waiting = programStatus[s.id]?.state === 'blocked' || programStatus[s.id]?.state === 'error'
      result[s.id] = waiting ? 'warn' : sessionBusy[s.id] ? 'running' : (warnSessions[s.id] ? 'warn' : 'idle')
    }
    return result
  }, [sessions, sessionBusy, warnSessions, programStatus])
  // 每会话 idleSince：running→(idle|warn) 转换时盖戳 now；首次见到的非 running 会话用 createdAt 初始化
  const [idleSinceMap, setIdleSinceMap] = useState<Record<string, number>>({})
  const prevAgentStatusRef = useRef<Record<string, 'running' | 'idle' | 'warn'>>({})
  useEffect(() => {
    const prev = prevAgentStatusRef.current
    const stamps: Record<string, number> = {}
    for (const s of sessions) {
      const cur = agentStatus[s.id] ?? 'idle'
      const p = prev[s.id]
      if (p === undefined) { if (cur !== 'running') stamps[s.id] = s.createdAt }
      else if (p === 'running' && cur !== 'running') stamps[s.id] = Date.now()
      prev[s.id] = cur
    }
    if (Object.keys(stamps).length) setIdleSinceMap(m => ({ ...m, ...stamps }))
  }, [agentStatus, sessions])
  // 任意 session(AI tab / 主终端输出活动)处于 running → 暂停 git 元数据监听
  // (AI 每轮裸 git 命令刷 .git/index 会反射成 GitTab 刷新风暴);全部非 running 才恢复。
  // 主进程 setGitMetaPaused 幂等,重复上报为 no-op。
  useEffect(() => {
    const anyRunning = Object.values(agentStatus).some(v => v === 'running')
    window.api.ai.setBusy(anyRunning)
  }, [agentStatus])
  useEffect(() => {
    const prev = prevBusyRef.current
    const updates: Record<string, boolean> = {}
    let changed = false
    const remoteIdleCwds = new Set<string>()
    const effSel = activeSessionId
    for (const s of sessions) {
      const sid = s.id
      const busy = !!sessionBusy[sid]
      const prevBusy = prev[sid] ?? false
      if (prevBusy && !busy) {
        playIdleSound()
        if (s.sshConnectionId && s.cwd) remoteIdleCwds.add(s.cwd)
        // 非被选中 session：running→idle 变 warn，并触发一次回复快照读取（游标未注册时主进程 no-op）
        if (sid !== effSel) {
          updates[sid] = true
          changed = true
          window.api.ai.readReply(sid).catch(() => {})
        }
      }
    }
    if (effSel && warnSessionsRef.current[effSel]) {
      updates[effSel] = false
      changed = true
    }
    const cur: Record<string, boolean> = {}
    for (const s of sessions) cur[s.id] = !!sessionBusy[s.id]
    prevBusyRef.current = cur
    if (remoteIdleCwds.size) {
      for (const cwd of remoteIdleCwds) remoteIdleCwdsRef.current.add(cwd)
      if (!remoteIdleTimerRef.current) {
        remoteIdleTimerRef.current = setTimeout(() => {
          remoteIdleTimerRef.current = null
          remoteIdleLastAtRef.current = Date.now()
          for (const cwd of remoteIdleCwdsRef.current) {
            window.dispatchEvent(new CustomEvent('vibe-agent-idle', { detail: { cwd } }))
          }
          remoteIdleCwdsRef.current.clear()
        }, Math.max(0, 2000 - (Date.now() - remoteIdleLastAtRef.current)))
      }
    }
    if (changed) {
      setWarnSessions(p => {
        const n = { ...p }
        for (const [k, v] of Object.entries(updates)) {
          if (v) n[k] = true
          else delete n[k]
        }
        return n
      })
    }
  }, [sessions, sessionBusy, activeSessionId, centerView, playIdleSound])

  // 窗口聚焦/可见性 → appFocused（切走/最小化时宠物切 unfocused）
  useEffect(() => {
    const onWinFocus = () => setAppFocused(true)
    const onWinBlur = () => { setAppFocused(false); setBrushActive(false) }
    const onVis = () => { setAppFocused(document.hasFocus()); if (!document.hasFocus()) setBrushActive(false) }
    window.addEventListener('focus', onWinFocus)
    window.addEventListener('blur', onWinBlur)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('focus', onWinFocus)
      window.removeEventListener('blur', onWinBlur)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  // 宠物逻辑状态：approval(全局) > busy(当前 session terminal|ai) > 失焦完成(警告) > unfocused > idle
  const petLogicalState = useMemo<PetLogicalState>(() => {
    if (Object.values(warnSessions).some(Boolean)) return 'approval'
    const sid = petSessionId ?? ''
    if (sessionBusy[sid]) return 'busy'
    if (!appFocused && !petFocused) return completedUnfocused ? 'approval' : 'unfocused'
    return 'idle'
  }, [warnSessions, sessionBusy, petSessionId, appFocused, petFocused, completedUnfocused])

  // 失焦期间当前会话 busy → idle：标记警告态；回到 IDE 或切会话后清除
  useEffect(() => {
    const sid = petSessionId
    const busy = !!sessionBusy[sid ?? '']
    const prev = petPrevBusyRef.current
    petPrevBusyRef.current = { sid, busy }
    if (appFocused || petFocused) {
      if (completedUnfocused) setCompletedUnfocused(false)
      return
    }
    if (prev.sid !== sid) {
      if (completedUnfocused) setCompletedUnfocused(false)
      return
    }
    if (prev.busy && !busy) setCompletedUnfocused(true)
  }, [sessionBusy, petSessionId, appFocused, petFocused, completedUnfocused])

  // resume 恢复的历史消息不带 sourceKind/sourceLabel，按事件注入模板反推简略事件标签
  const parseSessionEventPrompt = (text: string): { label: string; detail: string } | null => {
    const first = text.split(/\r?\n/)[0] || ''
    let m = /^Session (.+?) finished its turn\b/.exec(first)
    if (m) return { label: 'Session finished', detail: m[1].trim() }
    m = /^Session (.+?) is waiting for permission to use\b/.exec(first)
    if (m) return { label: 'Waiting for permission', detail: m[1].trim() }
    m = /^Session (.+?) is waiting for the user answer\b/.exec(first)
    if (m) return { label: 'Waiting for an answer', detail: m[1].trim() }
    m = /^Session (.+?) exited with code\b/.exec(first)
    if (m) return { label: 'Process exited', detail: m[1].trim() }
    return null
  }
  // 独立宠物窗口：调度 HUD 快照（宠物 = 调度 BOT 的简单显示，数据全部来自该 BOT）
  const [cwdMascots, setCwdMascots] = useState(() => loadCwdMascots())
  const [cwdMascotColors, setCwdMascotColors] = useState(() => loadCwdMascotColors())
  useEffect(() => {
    const reload = () => {
      setCwdMascots(loadCwdMascots())
      setCwdMascotColors(loadCwdMascotColors())
    }
    window.addEventListener(CWD_MASCOTS_CHANGED_EVENT, reload)
    return () => window.removeEventListener(CWD_MASCOTS_CHANGED_EVENT, reload)
  }, [])
  const [petDispatch, setPetDispatch] = useState<PetDispatchState | null>(null)
  useEffect(() => {
    const dirName = (p?: string) => {
      const clean = (p || '').replace(/\\/g, '/').replace(/\/+$/, '')
      return clean.split('/').pop() || clean
    }
    const cwdKeyOf = (p?: string) => normalizeCwdKey(p || '')
    const mascotInfo = (key: string) => {
      const mascot = pixelMascot(key, cwdMascots[key])
      return { mascot: cwdMascots[key], color: mascotColorValue(cwdMascotColors[key]) ?? mascot.color }
    }
    const sessionLabel = (s: SessionTab, st: { name?: string } | null) => {
      const name = (st?.name || s.name || '').trim()
      return name && !isDefaultSessionName(name) ? name : dirName(sessionGroupKey(s)) || name || s.id.slice(0, 6)
    }
    const build = (): PetDispatchState => {
      const agent = botsRef.current.find(b => b.kind === 'dispatch') ?? null
      const agentState = agent ? aiStore.getSessionState(agent.id) : null
      const needs: PetDispatchEntry[] = []
      const running: PetDispatchEntry[] = []
      const cwdMap = new Map<string, string>()
      for (const key of effectiveGroupOrder) {
        const k = cwdKeyOf(key)
        if (k && !cwdMap.has(k)) cwdMap.set(k, dirName(key))
      }
      const addCwd = (path?: string) => {
        if (!path) return undefined
        const key = cwdKeyOf(path)
        if (key && !cwdMap.has(key)) cwdMap.set(key, dirName(path))
        return key
      }
      for (const s of sessionsRef.current) {
        if (isSshSession(s)) continue
        const groupPath = sessionGroupKey(s)
        const cwdKey = addCwd(groupPath)
        const st = s.kind === 'gui' ? aiStore.getSessionState(s.id) : null
        const pending = st?.pendingPermission
        if (pending) {
          needs.push({
            id: s.id, kind: 'session', name: sessionLabel(s, st), cwd: dirName(groupPath), cwdKey,
            status: 'waiting', tool: pending.tool,
            detail: (pending.command || pending.description || '').slice(0, 160),
            requestId: pending.requestId,
            canRespond: pending.tool !== 'AskUserQuestion' && pending.tool !== 'ExitPlanMode',
            toolInput: pending.tool === 'AskUserQuestion' ? pending.toolInput : undefined,
          })
          continue
        }
        if (agentStatus[s.id] === 'warn' || warnSessionsRef.current[s.id]) {
          needs.push({ id: s.id, kind: 'session', name: sessionLabel(s, st), cwd: dirName(groupPath), cwdKey, status: 'done' })
          continue
        }
        if (agentStatus[s.id] === 'running' || st?.busy) {
          const rt = st ? Object.values(st.runningTools || {})[0] : null
          running.push({ id: s.id, kind: 'session', name: sessionLabel(s, st), cwd: dirName(groupPath), cwdKey, status: 'running', tool: rt?.tool })
        }
      }
      const agentPending = agentState?.pendingPermission
      if (agent && agentPending) {
        needs.unshift({
          id: agent.id, kind: 'bot', name: agent.name || '宠物',
          status: 'waiting', tool: agentPending.tool,
          detail: (agentPending.command || agentPending.description || '').slice(0, 160),
          requestId: agentPending.requestId,
          canRespond: agentPending.tool !== 'AskUserQuestion' && agentPending.tool !== 'ExitPlanMode',
          toolInput: agentPending.tool === 'AskUserQuestion' ? agentPending.toolInput : undefined,
        })
      }
      const rounds: PetDispatchState['rounds'] = []
      if (agentState) {
        for (const m of agentState.messages) {
          if (m.type === 'user' && typeof m.content === 'string' && m.content.trim()) {
            const text = m.content.trim().replace(/^<project_update>[\s\S]*?<\/project_update>\s*/, '')
            if (!text || text.startsWith('[session-events]')) continue
            const isEventKind = m.sourceKind === 'session' || m.sourceKind === 'wait' || m.sourceKind === 'batch'
            const inferred = isEventKind ? null : parseSessionEventPrompt(text)
            if (isEventKind || inferred) {
              const detail = m.sourceKind === 'batch'
                ? `${m.sourceDetail || ''} events`.trim()
                : (m.sourceDetail || inferred?.detail)
              rounds.push({ event: { label: m.sourceLabel || inferred?.label || 'Automation', detail: detail || undefined } })
            } else {
              rounds.push({ input: text.slice(0, 400) })
            }
            continue
          }
          if (m.type === 'assistant' && typeof m.content === 'string' && m.content.trim() && rounds.length > 0) {
            rounds[rounds.length - 1].reply = m.content.trim().slice(0, 2000)
          }
        }
      }
      return {
        agentId: agent?.id ?? null,
        agentName: agent?.name || '宠物',
        agentBusy: !!agentState?.busy,
        agentPending: !!agentState?.pendingPermission,
        rounds: rounds.slice(-1),
        needs,
        running,
        cwds: Array.from(cwdMap, ([key, name]) => ({ key, name, ...mascotInfo(key) })),
        disabledCwds: agent?.disabledCwds || [],
      }
    }
    let timer: ReturnType<typeof setTimeout> | null = null
    let lastSig = ''
    const update = () => {
      const next = build()
      const sig = JSON.stringify(next)
      if (sig === lastSig) return
      lastSig = sig
      setPetDispatch(next)
    }
    update()
    const unsub = aiStore.subscribe(() => {
      if (timer) return
      timer = setTimeout(() => { timer = null; update() }, 120)
    })
    return () => { unsub(); if (timer) clearTimeout(timer) }
  }, [sessions, bots, agentStatus, warnSessions, effectiveGroupOrder, cwdMascots, cwdMascotColors])

  const ensureDispatchBotRecord = useCallback((): Promise<Bot | null> => {
    const existing = botsStore.getSnapshot().find(b => b.kind === 'dispatch')
    if (existing) return Promise.resolve(existing)
    if (dispatchBotCreateRef.current) return dispatchBotCreateRef.current
    const run = (async (): Promise<Bot | null> => {
      const home = await window.api.appHome().catch(() => '')
      return botsStore.getSnapshot().find(b => b.kind === 'dispatch')
        ?? botsStore.create({ name: '宠物', kind: 'dispatch', cwd: home, soul: DISPATCH_SOUL })
    })()
    dispatchBotCreateRef.current = run
    run.finally(() => { if (dispatchBotCreateRef.current === run) dispatchBotCreateRef.current = null })
    return run
  }, [])

  useEffect(() => { void ensureDispatchBotRecord() }, [ensureDispatchBotRecord])

  const ensureDispatchBot = useCallback(async (): Promise<Bot | null> => {
    if (dispatchBotInitRef.current) return dispatchBotInitRef.current
    const run = (async (): Promise<Bot | null> => {
      const bot = await ensureDispatchBotRecord()
      if (!bot) return null
      const st = aiStore.getSessionState(bot.id)
      if (!st.ready) {
        const cwd = bot.cwd || await window.api.appHome().catch(() => '')
        if (cwd && !bot.cwd) botsStore.setCwdIfEmpty(bot.id, cwd)
        const { cliCommand, configDir } = readAiCliConfig()
        aiStore.ensureCreated(bot.id, {
          cwd,
          autoApprove: true,
          permissionMode: 'bypassPermissions',
          backend: 'claude',
          ...(bot.resumeSessionId ? { resumeSessionId: bot.resumeSessionId } : {}),
          cliCommand,
          configDir,
          bot: { id: bot.id, kind: bot.kind, soul: bot.soul },
        })
      }
      return bot
    })()
    dispatchBotInitRef.current = run
    try {
      return await run
    } finally {
      if (dispatchBotInitRef.current === run) dispatchBotInitRef.current = null
    }
  }, [ensureDispatchBotRecord])

  const sendDispatchBot = useCallback(async (text: string) => {
    const bot = await ensureDispatchBot()
    if (!bot) return
    const fresh = botsStore.getBot(bot.id) || bot
    const curDisabled = new Set(fresh.disabledCwds || [])
    const toldDisabled = new Set(fresh.focusTold || [])
    const focusSame = curDisabled.size === toldDisabled.size && Array.from(curDisabled).every(k => toldDisabled.has(k))
    let content = text
    if (!focusSame) {
      const pathOf = new Map<string, string>()
      for (const s of sessionsRef.current) {
        if (isSshSession(s)) continue
        const p = sessionGroupKey(s)
        const k = normalizeCwdKey(p)
        if (!pathOf.has(k)) pathOf.set(k, p)
      }
      const keys = Array.from(new Set([...pathOf.keys(), ...curDisabled, ...toldDisabled]))
      const dirName = (p: string) => {
        const clean = p.replace(/\\/g, '/').replace(/\/+$/, '')
        return clean.split('/').pop() || clean
      }
      const fmt = (k: string) => {
        const p = pathOf.get(k) || k
        return `${dirName(p)} (${p})`
      }
      const focus = keys.filter(k => !curDisabled.has(k))
      const removed = keys.filter(k => !toldDisabled.has(k) && curDisabled.has(k))
      const line = `关注：${focus.length ? focus.map(fmt).join('、') : '无'}${removed.length ? ` ｜ 移出：${removed.map(fmt).join('、')}` : ''}。仅关注中的项目参与调度。`
      content = `<project_update>\n${line}\n</project_update>\n${text}`
    }
    const res = await aiStore.deliverUserMessage(bot.id, content, { kind: 'bot', label: bot.name || '宠物' })
    if (!focusSame && res?.ok) botsStore.update(bot.id, { focusTold: Array.from(curDisabled) })
  }, [ensureDispatchBot])

  // 独立宠物窗口：状态快照（app 是唯一真相源，宠物窗口只渲染）
  const [petPrefsTick, setPetPrefsTick] = useState(0)
  useEffect(() => onPetPrefsChanged(() => setPetPrefsTick(v => v + 1)), [])
  useEffect(() => {
    const h = window.api.petWin.onFocus(setPetFocused)
    return () => window.api.petWin.removeFocusListener(h)
  }, [])
  useEffect(() => {
    const state: PetWinState = {
      logicalState: petLogicalState,
      activeSessionId: petSessionId,
      activeSessionCwd: petSessionCwd,
      sessions: petTargetBot
        ? [...sessions.map(s => ({ id: s.id, cwd: s.cwd, kind: s.kind })), { id: petTargetBot.id, cwd: petSessionCwd ?? '', kind: 'gui' }]
        : sessions.map(s => ({ id: s.id, cwd: s.cwd, kind: s.kind })),
      aiConfigDir: readAiCliConfig().configDir,
      themeId: currentThemeId,
      prefs: getPetPrefs(),
      dispatch: petDispatch ?? undefined,
    }
    window.api.petWin.pushState(state)
  }, [petLogicalState, petSessionId, petSessionCwd, petTargetBot, sessions, currentThemeId, petPrefsTick, petDispatch])

  const [aiPermissionModes, setAiPermissionModes] = useState<Record<string, AiPermissionMode>>({})
  // GitTab 手动导航打开的工作树浏览态（仅内存）；会话自身的 worktree 身份从 SessionTab 字段派生，
  // 两者合并后供会话列表图标 / RightPanel 生效路径 / GitTab 使用，浏览态覆盖派生值
  const [worktreeBrowseNav, setWorktreeBrowseNav] = useState<Record<string, { originalPath: string; worktreePath: string; originalBranch: string }>>({})
  const sessionWorktreeNav = useMemo(() => {
    const map: Record<string, { originalPath: string; worktreePath: string; originalBranch: string }> = {}
    for (const s of sessions) {
      if (!s.worktreePath) continue
      map[s.id] = { originalPath: s.worktreeOriginalPath || s.cwd, worktreePath: s.worktreePath, originalBranch: s.worktreeBaseBranch || '' }
    }
    return { ...map, ...worktreeBrowseNav }
  }, [sessions, worktreeBrowseNav])
  const [sessionSubmoduleNav, setSessionSubmoduleNav] = useState<Record<string, { originalPath: string; submodulePath: string; submoduleName: string }>>({})
  const [focusedPanel, setFocusedPanel] = useState<'term' | 'right' | null>(null)
  const [wordWrap, setWordWrap] = useState(() => {
    try { return localStorage.getItem('vibe-ide-word-wrap') === 'true' } catch { return false }
  })
  const [inlineDiff, setInlineDiff] = useState(() => {
    try { return localStorage.getItem('vibe-ide-inline-diff') !== 'false' } catch { return true }
  })
  const [diffSplitRatio, setDiffSplitRatio] = useState(() => {
    const v = Number(localStorage.getItem('vibe-ide-diff-split-ratio'))
    const r = Number.isFinite(v) && v > 0 ? v : 0.3
    return Math.min(0.9, Math.max(0.1, Math.round(r * 10) / 10))
  })
  const [capsuleTabs, setCapsuleTabs] = useState(() => {
    try { return localStorage.getItem('vibe-ide-capsule-tabs') !== 'false' } catch { return true }
  })
  const [showAppInfo, setShowAppInfo] = useState(() => {
    try { return localStorage.getItem('vibe-ide-app-info-row') !== 'false' } catch { return true }
  })
  const [forceDomRenderer, setForceDomRenderer] = useState(() => {
    try { return localStorage.getItem('vibe-ide-force-dom-renderer') === '1' } catch { return false }
  })
  const [cgEnabled, setCgEnabled] = useState(() => {
    try { return localStorage.getItem('vibe-ide-cg-enabled') !== '0' } catch { return true }
  })
  const [lspLangs, setLspLangs] = useState<string[]>(() => {
    const all = LSP_SERVERS.map(s => s.id)
    try {
      const raw = localStorage.getItem('vibe-ide-lsp-langs')
      if (!raw) return all
      const arr = JSON.parse(raw)
      return Array.isArray(arr) ? arr.filter((v: any) => typeof v === 'string') : all
    } catch { return all }
  })
  // 对齐 VS Code 的 editor.gotoLocation.multipleDefinitions：多结果时列出来选，还是直接跳第一个
  const [lspMultiDef, setLspMultiDef] = useState<string>(() => {
    try { return localStorage.getItem('vibe-ide-lsp-multi-def') || 'peek' } catch { return 'peek' }
  })
  const [lspIdleKill, setLspIdleKill] = useState(() => {
    try { return localStorage.getItem('vibe-ide-lsp-idle-kill') !== '0' } catch { return true }
  })
  const toggleLspLang = useCallback((serverId: string, on: boolean) => {
    setLspLangs(prev => on ? (prev.includes(serverId) ? prev : [...prev, serverId]) : prev.filter(x => x !== serverId))
  }, [])

  const [terminalFontSize, setTerminalFontSize] = useState(() => {
    try {
      const v = localStorage.getItem('vibe-ide-terminal-font-size')
      return v ? Math.max(8, Math.min(30, Number(v))) : 14
    } catch { return 14 }
  })
  const [editorFontSize, setEditorFontSize] = useState(() => {
    try {
      const v = localStorage.getItem('vibe-ide-editor-font-size')
      return v ? Math.max(8, Math.min(30, Number(v))) : 14
    } catch { return 14 }
  })
  const [sessionFontFamily, setSessionFontFamily] = useState(() => {
    try {
      return localStorage.getItem('vibe-ide-session-font') || 'Consolas'
    } catch { return 'Consolas' }
  })
  const [fontFamily, setFontFamily] = useState(() => {
    try {
      return localStorage.getItem('vibe-ide-font-family') || 'Consolas'
    } catch { return 'Consolas' }
  })
  const [termFontFamily, setTermFontFamily] = useState(() => {
    try {
      return localStorage.getItem('vibe-ide-term-font') || 'Cascadia Code'
    } catch { return 'Cascadia Code' }
  })
  // Keep ref in sync so IPC listener always sees latest centerView
  React.useEffect(() => {
    centerViewRef.current = centerView
  }, [centerView])

  // 持久化当前打开的所有 tab，按 cwd 聚合为 Session 容器
  // 按稳定组序(stableSessions)保存，保证重启后组排布与删除前一致
  React.useEffect(() => {
    const byCwd = new Map<string, { cwd: string; tabs: SessionTab[] }>()
    for (const s of stableSessions) {
      const key = s.cwd.replace(/\\/g, '/').replace(/\/+$/, '')
      const group = byCwd.get(key) || { cwd: s.cwd, tabs: [] }
      group.tabs.push(s)
      byCwd.set(key, group)
    }
    const sessionContainers: Session[] = []
    for (const group of byCwd.values()) {
      const activeTabId = group.tabs.some(t => t.id === activeSessionId) ? activeSessionId! : group.tabs[0].id
      sessionContainers.push({
        id: group.cwd.replace(/\\/g, '/').replace(/\/+$/, ''),
        cwd: group.cwd,
        name: group.tabs[0].name,
        activeTabId,
        tabs: group.tabs,
      })
    }
    saveSessionWorkspace({ activeTabId: activeSessionId, sessions: sessionContainers })
  }, [stableSessions, activeSessionId])

  // AI ready 时记录 CC GUI 的真实 Claude session id，供重启后 --resume 恢复
  const botResumePendingRef = useRef<Record<string, string>>({})
  React.useEffect(() => {
    const handler = window.api.ai.onReady((data: any) => {
      const sid: string | undefined = data?.sessionId
      const sessionId: string | undefined = data?.session_id
      const cwd: string | undefined = data?.cwd
      if (sid && sessionId) {
        setSessions(prev => prev.map(s => s.id === sid ? { ...s, resumeSessionId: s.resumeSessionId || sessionId } : s))
        if (botsStore.getBot(sid) && aiStore.getSessionState(sid).messages.length === 0) {
          botResumePendingRef.current[sid] = sessionId
        } else {
          botsStore.setResumeSessionId(sid, sessionId)
        }
      }
      if (sid && cwd) {
        setSessions(prev => prev.map(s => s.id === sid ? { ...s, resumeCwd: cwd } : s))
      }
    })
    return () => window.api.ai.removeReadyListener(handler)
  }, [])

  React.useEffect(() => aiStore.subscribe(() => {
    const pending = botResumePendingRef.current
    for (const sid of Object.keys(pending)) {
      if (aiStore.getSessionState(sid).messages.length > 0) {
        botsStore.setResumeSessionId(sid, pending[sid])
        delete pending[sid]
      }
    }
  }), [])

  React.useEffect(() => {
    aiStore.setActiveSession(activeSessionId)
  }, [activeSessionId])

  React.useEffect(() => {
    const handler = window.api.snippets.onChanged(() => {
      window.api.snippets.load().then(r => applySnippetsCss(r.css)).catch(() => {})
    })
    return () => window.api.snippets.removeChangedListener(handler)
  }, [])

  // Terminal refs for focus management (keyed by sessionId)
  const terminalRefs = useRef<Record<string, TerminalViewHandle>>({})
  const aiTabRefs = useRef<Record<string, AiTabHandle>>({})
  const browserViewRef = useRef<BrowserViewHandle | null>(null)
  const [browserDocked, setBrowserDocked] = useState(false)
  const [browserDockNonce, setBrowserDockNonce] = useState(0)
  const browserDockedRef = useRef(false)
  // 单实例浏览器归属某个 cwd 或 bot；切到别处只隐藏保活，切回来恢复
  const activeBrowserOwner = activeBotId ? `bot:${activeBotId}` : (activeSessionCwd ?? '')
  const activeBrowserOwnerRef = useRef(activeBrowserOwner)
  activeBrowserOwnerRef.current = activeBrowserOwner
  const [browserOwner, setBrowserOwner] = useState<string | null>(null)
  const browserOwnerRef = useRef<string | null>(null)
  const browserVisible = browserOwner !== null && browserOwner === activeBrowserOwner
  const centerBrowserHidden = centerView === 'browser' && !browserDocked && !browserVisible
  const browserDockPrevWidth = useRef<{ key: string; width: number } | null>(null)
  const rightPanelRef = useRef<HTMLDivElement>(null)
  const centerPanelRef = useRef<HTMLDivElement>(null)
  const sessionPanelRef = useRef<SessionPanelHandle>(null)
  // Cursor position (DiffViewer 回传，供行历史等使用)
  interface CursorHistoryEntry { fullPath: string; line: number; column: number }
  const cursorRef = useRef<CursorHistoryEntry | null>(null)
  // 视口中间可见行（居中还原用）— DiffViewer 的 onDidScrollChange 实时回写，供最近文件行号
  interface VisibleLineEntry { fullPath: string; line: number }
  const visibleLineRef = useRef<VisibleLineEntry | null>(null)


  const [brushActive, setBrushActive] = useState(false)
  const brushActiveRef = useRef(false)
  brushActiveRef.current = brushActive

  // ── 导航历史（Alt+←/→，VS Code 的 navigateBack/Forward）──
  // list 是走过的位置序列，index 指向当前所在位置；跳转时截断 index 之后的分支再压入新位置。
  // index === list.length 为哨兵：当前停在「不占历史位」的视图上（md/图片预览、不可读文件），
  // 此时 Alt+← 落回「来时的文件」而不是再往前一格
  interface NavPos { fullPath: string; line: number }
  const NAV_HIST_MAX = 100
  const navHistRef = useRef<{ list: NavPos[]; index: number }>({ list: [], index: -1 })
  const navSuppressRef = useRef(false)
  // 不可读文件（过大/二进制，DiffViewer 只渲染 Force Open 占位）：既不压栈，也不作为「来时位置」
  const navUnreadableRef = useRef(new Set<string>())
  const navBackRef = useRef<() => void>(() => {})
  const navForwardRef = useRef<() => void>(() => {})
  // 光标位置优先（DiffViewer 实时回写）；cursorRef 是全局单个，切 tab 后可能残留旧文件，需比对。
  // 预览（md/图片）与不可读文件没有可定位的编辑器内容，返回 null 表示当前位置不计入历史
  const currentNavPos = useCallback((): NavPos | null => {
    const c = cursorRef.current
    const t = activeTabRef.current
    if (t) {
      if (t.kind !== 'diff' || navUnreadableRef.current.has(t.fullPath)) return null
      if (c && c.fullPath === t.fullPath) return { fullPath: t.fullPath, line: c.line }
      return { fullPath: t.fullPath, line: t.lineNumber ?? 1 }
    }
    return c?.fullPath ? { fullPath: c.fullPath, line: c.line } : null
  }, [])
  const navPush = useCallback((pos: NavPos) => {
    const h = navHistRef.current
    const cur = h.list[h.index]
    if (cur && cur.fullPath === pos.fullPath && cur.line === pos.line) return
    h.list = h.list.slice(0, h.index + 1)
    h.list.push(pos)
    if (h.list.length > NAV_HIST_MAX) h.list = h.list.slice(-NAV_HIST_MAX)
    h.index = h.list.length - 1
  }, [])
  const flashPanelRef = useRef<'term' | 'right' | null>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingBlurRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Flash focus indicator on panel switch, auto-hide after 1.5s
  const triggerFlash = useCallback((panel: 'term' | 'right') => {
    if (flashPanelRef.current === panel) return
    flashPanelRef.current = panel
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    setFocusedPanel(panel)
    flashTimerRef.current = setTimeout(() => {
      setFocusedPanel(null)
      flashTimerRef.current = null
    }, 600)
  }, [])

  const handleCenterFocus = useCallback(() => {
    if (pendingBlurRef.current) {
      clearTimeout(pendingBlurRef.current)
      pendingBlurRef.current = null
    }
    triggerFlash('term')
  }, [triggerFlash])

  const handleCenterBlur = useCallback(() => {
    pendingBlurRef.current = setTimeout(() => {
      flashPanelRef.current = null
      pendingBlurRef.current = null
    }, 0)
  }, [])

  const handleRightFocus = useCallback(() => {
    if (pendingBlurRef.current) {
      clearTimeout(pendingBlurRef.current)
      pendingBlurRef.current = null
    }
    triggerFlash('right')
  }, [triggerFlash])

  const handleRightBlur = useCallback(() => {
    pendingBlurRef.current = setTimeout(() => {
      flashPanelRef.current = null
      pendingBlurRef.current = null
    }, 0)
  }, [])

  // Focus input when switching sessions or returning from diff
  // deps 不含 sessions:AI 响应期 OSC 标题/onReady 的 setSessions(map) 会产生新数组引用,
  // 若依赖 sessions 会被误触重跑,反复 focus 抢走宠物气泡等外部输入焦点。mode 取 sessionsRef 即可
  useEffect(() => {
    if (centerView === 'terminal' && activeSessionId) {
      const mode = sessionsRef.current.find(s => s.id === activeSessionId)?.kind
      const timer = setTimeout(() => {
        if (mode === 'gui') {
          aiTabRefs.current[activeSessionId]?.focus()
        } else {
          terminalRefs.current[activeSessionId]?.focus()
        }
      }, 0)
      return () => clearTimeout(timer)
    }
  }, [centerView, activeSessionId])

  // Persist font sizes to localStorage
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-terminal-font-size', String(terminalFontSize)) } catch {}
  }, [terminalFontSize])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-editor-font-size', String(editorFontSize)) } catch {}
  }, [editorFontSize])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-session-font', sessionFontFamily) } catch {}
  }, [sessionFontFamily])
  React.useEffect(() => {
    document.documentElement.style.setProperty('--ide-session-font', sessionFontFamily)
  }, [sessionFontFamily])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-font-family', fontFamily) } catch {}
  }, [fontFamily])
  React.useEffect(() => {
    document.documentElement.style.setProperty('--ide-font-family', fontFamily)
  }, [fontFamily])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-term-font', termFontFamily) } catch {}
  }, [termFontFamily])
  React.useEffect(() => {
    document.documentElement.style.setProperty('--ide-term-font', termFontFamily)
  }, [termFontFamily])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-word-wrap', String(wordWrap)) } catch {}
  }, [wordWrap])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-force-dom-renderer', forceDomRenderer ? '1' : '0') } catch {}
  }, [forceDomRenderer])
  useEffect(() => {
    try { localStorage.setItem('vibe-ide-cg-enabled', cgEnabled ? '1' : '0') } catch {}
    window.api.code.setEnabled(cgEnabled)
  }, [cgEnabled])
  useEffect(() => {
    try { localStorage.setItem('vibe-ide-idle-sound', idleSoundEnabled ? '1' : '0') } catch {}
  }, [idleSoundEnabled])
  useEffect(() => {
    try { localStorage.setItem('vibe-ide-lsp-langs', JSON.stringify(lspLangs)) } catch {}
    for (const { id } of LSP_SERVERS) window.api.lsp.setEnabled(id, lspLangs.includes(id))
  }, [lspLangs])
  useEffect(() => {
    try { localStorage.setItem('vibe-ide-lsp-multi-def', lspMultiDef) } catch {}
  }, [lspMultiDef])
  useEffect(() => {
    try { localStorage.setItem('vibe-ide-lsp-idle-kill', lspIdleKill ? '1' : '0') } catch {}
    window.api.lsp.setIdleKill(lspIdleKill)
  }, [lspIdleKill])

  const openCodeGraphAt = useCallback(async (word: string) => {
    try {
      const r = await window.api.code.searchNodes(word, { limit: 10, kinds: ['function', 'method', 'constructor'] })
      if (r.error || !r.nodes.length) return false
      const exact = r.nodes.find(n => n.name === word)
      setCallGraphFocalNode({ node: exact || r.nodes[0], source: 'codegraph' })
      return true
    } catch {
      return false
    }
  }, [])

  const handleOpenCallGraphFromEditor = useCallback((req: CallGraphRequest) => {
    void openCodeGraphAt(req.word)
  }, [openCodeGraphAt])

  // 优先语言服务器（精确、零索引）；该语言没启用服务器、或该位置不是可调用符号时回落后台索引 ——
  // 菜单项在任何语言下都得有反应，左上角徽标会如实标出结果来自谁
  const handleOpenCallHierarchy = useCallback(async (req: CallGraphRequest) => {
    const serverId = LSP_LANG_TO_SERVER[req.langId]
    if (serverId && lspLangs.includes(serverId) && req.root) {
      try {
        const r = await window.api.lsp.callPrepare(req)
        if (r?.state === 'ok' && r.nodes.length) {
          const short = LSP_SERVERS.find(s => s.id === serverId)?.short ?? serverId
          setCallGraphFocalNode({ node: r.nodes[0], source: 'lsp', serverLabel: short })
          return
        }
      } catch {}
    }
    await openCodeGraphAt(req.word)
  }, [openCodeGraphAt, lspLangs])
  // 会话增删时同步活跃 cwd 集合，主进程据此释放已关闭会话的 LSP 实例（切走不关的会话仍保留）
  const sessionCwds = useMemo(
    () => [...new Set(sessions.map(s => s.cwd).filter((c): c is string => !!c))],
    [sessions],
  )
  useEffect(() => { window.api.lsp.setScopes(sessionCwds) }, [sessionCwds])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-inline-diff', String(inlineDiff)) } catch {}
  }, [inlineDiff])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-diff-split-ratio', String(diffSplitRatio)) } catch {}
  }, [diffSplitRatio])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-capsule-tabs', String(capsuleTabs)) } catch {}
  }, [capsuleTabs])
  React.useEffect(() => {
    try { localStorage.setItem('vibe-ide-app-info-row', String(showAppInfo)) } catch {}
  }, [showAppInfo])
  // Keep refs in sync for use in capture-phase keyboard handlers
  React.useEffect(() => { showHistoryRef.current = showHistory }, [showHistory])
  React.useEffect(() => { showSessionHistoryRef.current = showSessionHistory }, [showSessionHistory])
  React.useEffect(() => { historySelectedIndexRef.current = historySelectedIndex }, [historySelectedIndex])
  React.useEffect(() => { commandHistoryRef.current = commandHistory }, [commandHistory])

  // Auto-scroll selected history item into view
  React.useEffect(() => {
    if (showHistory && historyListRef.current) {
      const selected = historyListRef.current.querySelector('[data-history-index]')
      if (selected) selected.scrollIntoView({ block: 'nearest' })
    }
  }, [showHistory, historySelectedIndex])

  // Listen for font-adjust IPC from main process (for Ctrl+-/= keys eaten by Chromium)
  React.useEffect(() => {
    const handler = window.api.onFontAdjust((delta: number) => {
      const hiddenBrowser = centerViewRef.current === 'browser'
        && browserOwnerRef.current !== activeBrowserOwnerRef.current
      if (centerViewRef.current === 'terminal' || hiddenBrowser) {
        setTerminalFontSize(prev => Math.max(8, Math.min(30, prev + delta)))
      } else {
        setEditorFontSize(prev => Math.max(8, Math.min(30, prev + delta)))
      }
    })
    return () => {
      window.api.removeFontAdjustListener(handler)
    }
  }, [])

  // Drag-and-drop file to compare: edit 模式下拖入文件触发对比
  // 使用 window 级别 capture 监听，确保在 Monaco 等子组件之前拦截事件
  React.useEffect(() => {
    let dragHideTimer: ReturnType<typeof setTimeout> | null = null

    const isFileDrag = (e: DragEvent) =>
      e.dataTransfer?.types.includes('Files') || (e.dataTransfer?.files && e.dataTransfer.files.length > 0)

    const onDragOver = (e: DragEvent) => {
      if (!isFileDrag(e)) return
      const panel = centerPanelRef.current
      if (!panel || !panel.contains(e.target as Node)) return
      // md 预览自身处理图片拖入，diff 对比不拦截
      const at = activeTabRef.current
      if (!(at?.kind === 'diff' && at.defaultEdit && !at.compareOriginalPath)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
      if (dragHideTimer) { clearTimeout(dragHideTimer); dragHideTimer = null }
      setIsDragOverEdit(true)
    }

    const onDragLeave = (e: DragEvent) => {
      const panel = centerPanelRef.current
      if (!panel) return
      if (activeTabRef.current?.kind === 'markdown') return
      // 仅当鼠标离开中心面板区域时隐藏 overlay
      if (e.target === panel || !panel.contains(e.relatedTarget as Node)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        dragHideTimer = setTimeout(() => {
          setIsDragOverEdit(false)
          dragHideTimer = null
        }, 200)
      }
    }

    const onDrop = async (e: DragEvent) => {
      if (!isFileDrag(e)) return
      const panel = centerPanelRef.current
      if (!panel || !panel.contains(e.target as Node)) return
      const baseTab = activeTabRef.current
      if (!(baseTab?.kind === 'diff' && baseTab.defaultEdit && !baseTab.compareOriginalPath)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (dragHideTimer) { clearTimeout(dragHideTimer); dragHideTimer = null }
      setIsDragOverEdit(false)

      const files = e.dataTransfer?.files
      if (!files || files.length === 0) return

      const droppedPath = (files[0] as any).path as string | undefined
      if (droppedPath) {
        if (droppedPath === baseTab.fullPath) return
        await openCompareTab(baseTab, droppedPath)
      } else {
        const file = files[0]
        try {
          const buffer = await file.arrayBuffer()
          const compareContent = new TextDecoder().decode(buffer)
          await openCompareTab(baseTab, file.name, compareContent)
        } catch {
          return
        }
      }
    }

    window.addEventListener('dragover', onDragOver, true)
    window.addEventListener('dragleave', onDragLeave, true)
    window.addEventListener('drop', onDrop, true)

    return () => {
      if (dragHideTimer) clearTimeout(dragHideTimer)
      window.removeEventListener('dragover', onDragOver, true)
      window.removeEventListener('dragleave', onDragLeave, true)
      window.removeEventListener('drop', onDrop, true)
    }
  }, [])

  // Listen for focus:settings IPC from main process menu
  React.useEffect(() => {
    const handler = window.api.onFocusSettings(() => {
      setFocusSettingsTrigger(k => k + 1)
    })
    return () => {
      window.api.removeFocusSettingsListener(handler)
    }
  }, [])

  const draftWaitersRef = useRef<Map<string, Array<() => void>>>(new Map())
  const draftSleepRef = useRef<Map<string, { timer: ReturnType<typeof setTimeout>; resolve: () => void } | null>>(new Map())

  const notifyDraftIdle = useCallback((sessionId: string) => {
    if (terminalBusyRef.current[sessionId] || aiBusyRef.current[sessionId]) return
    const arr = draftWaitersRef.current.get(sessionId)
    if (arr && arr.length) {
      draftWaitersRef.current.delete(sessionId)
      arr.forEach(r => r())
    }
  }, [])

  const waitDraftIdle = useCallback(async (sessionId: string | null | undefined) => {
    if (!sessionId) return
    if (!terminalBusyRef.current[sessionId] && !aiBusyRef.current[sessionId]) return
    return new Promise<void>(resolve => {
      const arr = draftWaitersRef.current.get(sessionId) || []
      arr.push(resolve)
      draftWaitersRef.current.set(sessionId, arr)
    })
  }, [])

  // Track terminal commands per session
  const handleCommandEntered = useCallback((sessionId: string, command: string) => {
    setCommandHistory(prev => {
      const existing = prev[sessionId] || []
      // dedup: skip if same as last command
      if (existing.length > 0 && existing[existing.length - 1] === command) return prev
      const next = [...existing, command]
      if (next.length > 500) return { ...prev, [sessionId]: next.slice(-500) }
      return { ...prev, [sessionId]: next }
    })
  }, [])

  const sendDraftLine = useCallback(async (sessionId: string | null | undefined, text: string) => {
    if (!sessionId) return
    const mode = sessionsRef.current.find(s => s.id === sessionId)?.kind ?? (botsRef.current.some(b => b.id === sessionId) ? 'gui' : undefined)
    if (mode === 'gui') {
      // /btw prefix → non-interrupting side question. This funnel is the single
      // entry for keypad / context input, so detection lives here once and the
      // pet stays dumb. Answer returns via petWin btwReply event.
      const btw = /^\s*\/btw\b\s*([\s\S]*)$/i.exec(text)
      if (btw) {
        const question = btw[1].trim()
        if (question) {
          dispatchBtwReply({ pending: true })
          window.api.ai.sideQuestion(sessionId, question)
            .then((r) => {
              if (r?.success) dispatchBtwReply({ text: r.response })
              else dispatchBtwReply({ error: r?.error || 'Side question failed' })
            })
            .catch((e: any) => dispatchBtwReply({ error: e?.message || String(e) }))
          return
        }
      }
      aiTabRefs.current[sessionId]?.sendText(text)
      aiTabRefs.current[sessionId]?.focus()
      return
    }
    window.api.terminal.write(sessionId, text + '\r')
    await new Promise<void>(resolve => {
      const timer = setTimeout(() => {
        draftSleepRef.current.delete(sessionId)
        resolve()
      }, 2000)
      draftSleepRef.current.set(sessionId, { timer, resolve })
    })
    await waitDraftIdle(sessionId)
  }, [waitDraftIdle])


  // gui session 无 PTY：terminal.rename 失败时本地改名，并把名字同步到 Claude Code 转录（custom-title）
  const applyRename = useCallback(async (id: string, name: string) => {
    const cur = sessionsRef.current.find(s => s.id === id)
    if (cur && cur.name === name) return
    const r = await window.api.terminal.rename(id, name)
    if (r.success && r.session) setSessions(prev => prev.map(s => s.id === id ? { ...s, ...r.session! } : s))
    else {
      setSessions(prev => prev.map(s => s.id === id ? { ...s, name } : s))
      if (cur?.kind === 'gui' && cur.aiBackend !== 'pi') {
        const { configDir } = readAiCliConfig()
        window.api.ai.renameSession(id, name, {
          claudeSessionId: cur.resumeSessionId,
          cwd: cur.resumeCwd || cur.cwd,
          configDir,
        }).catch(() => {})
      }
    }
  }, [])

  const handleAgentStatusChange = useCallback((sessionId: string, status: 'running' | 'idle') => {
    const v = status === 'running'
    setTerminalBusy(prev => {
      if (prev[sessionId] === v) return prev
      return { ...prev, [sessionId]: v }
    })
    if (terminalBusyRef.current[sessionId] !== v) {
      terminalBusyRef.current = { ...terminalBusyRef.current, [sessionId]: v }
    }
    if (status === 'idle') {
      const runner = pipeRunnersRef.current.get(sessionId)
      if (runner && !runner.cancelled && runner.resolveIdle) {
        const resolve = runner.resolveIdle
        runner.resolveIdle = null
        resolve()
      }
      notifyDraftIdle(sessionId)
    }
  }, [notifyDraftIdle])

  const cancelPipe = useCallback((sessionId: string) => {
    pipeQueueRef.current.delete(sessionId)
    pipeProcessingRef.current.delete(sessionId)
    const runner = pipeRunnersRef.current.get(sessionId)
    if (!runner) return
    runner.cancelled = true
    if (runner.resolveIdle) { const r = runner.resolveIdle; runner.resolveIdle = null; r() }
    if (runner.sleepTimer) { clearTimeout(runner.sleepTimer); runner.sleepTimer = null }
    if (runner.sleepResolve) { const r = runner.sleepResolve; runner.sleepResolve = null; r() }
  }, [])

  const processPipeQueue = useCallback(async (sessionId: string) => {
    const queue = pipeQueueRef.current.get(sessionId)
    if (!queue || queue.length === 0) {
      pipeProcessingRef.current.delete(sessionId)
      pipeRunnersRef.current.delete(sessionId)
      setPipeRunning(prev => { const n = { ...prev }; delete n[sessionId]; return n })
      setPipeProgress(prev => { const n = { ...prev }; delete n[sessionId]; return n })
      return
    }
    const command = queue.shift()!
    const target = sessionsRef.current.find(s => s.id === sessionId)
    const isGui = target?.kind === 'gui'
    const PIPE_DETECT_DELAY = 2000
    const lines = command.replace(/\r\n/g, '\n').split('\n').map(l => l.trim()).filter(Boolean)
    const runner = { cancelled: false, resolveIdle: null as (() => void) | null, sleepTimer: null as ReturnType<typeof setTimeout> | null, sleepResolve: null as (() => void) | null }
    pipeRunnersRef.current.set(sessionId, runner)
    setPipeRunning(prev => ({ ...prev, [sessionId]: true }))
    setPipeProgress(prev => ({ ...prev, [sessionId]: { current: 0, total: lines.length + queue.reduce((s, c) => s + c.split('\n').filter(Boolean).length, 0) } }))
    // 未加载的恢复会话（无真实 PTY）先补资源，否则写入丢失；加载前后都校验 runner 未取消
    if (!target?.loaded) {
      await ensureSessionLoadedRef.current?.(sessionId)
      if (runner.cancelled) return
    }
    const sleep = (ms: number) => new Promise<void>(resolve => {
      runner.sleepResolve = resolve
      runner.sleepTimer = setTimeout(() => { runner.sleepResolve = null; resolve() }, ms)
    })
    const isBusy = () => isGui ? aiBusyRef.current[sessionId] === true : terminalBusyRef.current[sessionId] === true
    let globalIdx = 0
    for (let i = 0; i < lines.length; i++) {
      if (runner.cancelled) break
      globalIdx++
      setPipeProgress(prev => {
        const p = prev[sessionId]
        return p ? { ...prev, [sessionId]: { current: Math.min(globalIdx, p.total), total: p.total } } : prev
      })
      if (i === 0) {
        await new Promise<void>(resolve => {
          if (runner.cancelled) { resolve(); return }
          if (!isBusy()) { resolve(); return }
          runner.resolveIdle = resolve
        })
        if (runner.cancelled) break
      }
      if (isGui) {
        aiTabRefs.current[sessionId]?.sendText(lines[i])
      } else {
        window.api.terminal.write(sessionId, lines[i] + '\r')
      }
      await sleep(PIPE_DETECT_DELAY)
      if (runner.cancelled) break
      await new Promise<void>(resolve => {
        if (runner.cancelled) { resolve(); return }
        if (!isBusy()) { resolve(); return }
        runner.resolveIdle = resolve
      })
      if (runner.cancelled) break
    }
    processPipeQueue(sessionId)
  }, [])

  const handlePipeCommand = useCallback(async (command: string) => {
    const sessionId = activeSessionId
    if (!sessionId) return
    if (!pipeQueueRef.current.has(sessionId)) pipeQueueRef.current.set(sessionId, [])
    pipeQueueRef.current.get(sessionId)!.push(command)
    if (!pipeProcessingRef.current.get(sessionId)) {
      pipeProcessingRef.current.set(sessionId, true)
      processPipeQueue(sessionId)
    }
  }, [activeSessionId, processPipeQueue])

  // 定时任务：向指定 session 入管道，不切换当前会话
  const handlePipeToSession = useCallback((sessionId: string, command: string) => {
    if (!pipeQueueRef.current.has(sessionId)) pipeQueueRef.current.set(sessionId, [])
    pipeQueueRef.current.get(sessionId)!.push(command)
    if (!pipeProcessingRef.current.get(sessionId)) {
      pipeProcessingRef.current.set(sessionId, true)
      processPipeQueue(sessionId)
    }
  }, [processPipeQueue])

  const cancelPipeRef = useRef(cancelPipe)
  cancelPipeRef.current = cancelPipe
  const activeSessionIdRef = useRef(activeSessionId)
  activeSessionIdRef.current = activeSessionId
  const petSessionIdRef = useRef(petSessionId)
  petSessionIdRef.current = petSessionId

  // 宠物窗口意图 → 主窗口执行（终端写入 / AI 发送 / 读取中间栏草稿 / 调度 HUD）
  useEffect(() => {
    const h = window.api.petWin.onIntent((intent) => {
      if (intent.type === 'sendLine') {
        void sendDraftLine(petSessionIdRef.current, intent.text || '')
        return
      }
      if (intent.type === 'getInput') window.api.petWin.replyIntent(intent.id, (window as any).__vibeGetInput?.() ?? '')
      else if (intent.type === 'openKeypadConfig') setKeypadConfigOpen(true)
      else if (intent.type === 'dispatchSend') {
        const text = (intent.text || '').trim()
        if (text) void sendDispatchBot(text)
      } else if (intent.type === 'dispatchRespond') {
        const sid = intent.sessionId || ''
        const pending = aiStore.getSessionState(sid).pendingPermission
        if (pending && pending.requestId === intent.requestId) {
          const toolInput = intent.toolInput ?? pending.toolInput
          if (pending.tool === 'AskUserQuestion' || toolInput?.piUiId != null) {
            aiStore.handleAskUserQuestion(sid, pending.requestId, !!intent.approved, pending.tool, toolInput)
          } else {
            aiStore.handlePermissionResponse(sid, pending.requestId, !!intent.approved, pending.tool, toolInput)
          }
        }
      } else if (intent.type === 'dispatchOpen') {
        if (intent.sessionId) openTargetRef.current?.(intent.sessionId)
      } else if (intent.type === 'dispatchFocus') {
        void ensureDispatchBotRecord().then((bot) => {
          if (!bot) return
          setBotDisabledCwds(bot.id, intent.cwds || [], sessionsRef.current.filter(s => !isSshSession(s)).map(s => ({ id: s.id, cwdKey: sessionGroupKey(s) })))
        })
      }
    })
    return () => window.api.petWin.removeIntentListener(h)
  }, [sendDraftLine, sendDispatchBot, ensureDispatchBotRecord])

  const handleProgramStatusChange = useCallback((sessionId: string, status: ProgramStatus | null) => {
    // 全屏 TUI 走 alternate screen，启发式的 running→idle 边沿被旁路，done 只能由协议自己点亮未读
    if (status?.state === 'done' && sessionId !== activeSessionIdRef.current && !warnSessionsRef.current[sessionId]) {
      setWarnSessions(prev => prev[sessionId] ? prev : { ...prev, [sessionId]: true })
      window.api.ai.readReply(sessionId).catch(() => {})
    }
    setProgramStatus(prev => {
      if (!status || status.state === 'clear') {
        if (!(sessionId in prev)) return prev
        const next = { ...prev }
        delete next[sessionId]
        return next
      }
      const cur = prev[sessionId]
      if (cur && cur.state === status.state && cur.kind === status.kind && cur.msg === status.msg && cur.title === status.title) return prev
      return { ...prev, [sessionId]: status }
    })
  }, [])

  // 与文件 tab 落栏同判据：右栏宽栏时浏览器默认停靠右栏
  const rightPanelWideRef = useRef(false)
  rightPanelWideRef.current = isRightPanelWide(rightPanelCollapsed, rightPanelWidth)

  const handleBrowseUrl = useCallback((url: string) => {
    if (!url) return
    const owner = activeBrowserOwnerRef.current
    const hadBrowser = browserOwnerRef.current !== null
    browserOwnerRef.current = owner
    setBrowserOwner(owner)
    if (hadBrowser && browserViewRef.current) {
      if (browserDockedRef.current) setBrowserDockNonce(n => n + 1)
      browserViewRef.current.loadURL(url)
      if (!browserDockedRef.current) setCenterView('browser')
      return
    }
    if (rightPanelWideRef.current && owner) {
      setBrowserStartUrl(url)
      browserDockedRef.current = true
      setBrowserDocked(true)
      setBrowserDockNonce(n => n + 1)
      return
    }
    setBrowserStartUrl(url)
    setCenterView('browser')
  }, [])

  const handleOpenFileInBrowser = useCallback((fullPath: string) => {
    handleBrowseUrl(toFileUrl(fullPath))
  }, [handleBrowseUrl])

  useEffect(() => {
    (window as any).__vibeSendLine = (text: string) => sendDraftLine(activeSessionIdRef.current, text)
    ;(window as any).__vibeSendLineTo = (sid: string | null, text: string) => sendDraftLine(sid, text)
    ;(window as any).__vibeAppendInput = (text: string) => {
      const sid = activeSessionIdRef.current
      if (!sid) return
      if (sessionsRef.current.find(s => s.id === sid)?.kind === 'gui') {
        aiTabRefs.current[sid]?.appendText(text)
        aiTabRefs.current[sid]?.focus()
      } else {
        terminalRefs.current[sid]?.appendText(text)
        terminalRefs.current[sid]?.focus()
      }
    }
    ;(window as any).__vibeGetInput = () => {
      const sid = petSessionIdRef.current
      if (!sid) return ''
      const isGui = sessionsRef.current.find(s => s.id === sid)?.kind === 'gui' || botsRef.current.some(b => b.id === sid)
      if (!isGui) return ''
      return aiTabRefs.current[sid]?.getInputValue() ?? ''
    }
    ;(window as any).__vibeAnnotationToAi = () => {
      const sid = activeSessionIdRef.current
      return !!sid && sessionsRef.current.find(s => s.id === sid)?.kind === 'gui' && rightPanelWideRef.current
    }
    ;(window as any).__vibeBrowse = handleBrowseUrl
    ;(window as any).__vibeIsBrowserOpen = () => {
      if (browserOwnerRef.current !== activeBrowserOwnerRef.current) return false
      return browserDockedRef.current || centerViewRef.current === 'browser'
    }
  }, [waitDraftIdle, sendDraftLine, handleBrowseUrl])

  // 加入对话：AI 对话场景 + 右栏宽栏时直接落 AiTab 输入框（宠物气泡那边按同一判据跳过）
  useEffect(() => {
    const handler = (e: Event) => {
      if (!(window as any).__vibeAnnotationToAi?.()) return
      const sid = activeSessionIdRef.current
      if (!sid) return
      const d = (e as CustomEvent).detail as { rel: string; start?: number; end?: number }
      aiTabRefs.current[sid]?.addRef(d.rel, d.start, d.end)
    }
    window.addEventListener(ADD_ANNOTATION_EVENT, handler)
    return () => window.removeEventListener(ADD_ANNOTATION_EVENT, handler)
  }, [])

  // 未落到 AiTab 的注释转发给独立宠物窗口（用户在主窗口选中文件/代码想插话时）
  useEffect(() => {
    const handler = (e: Event) => {
      if ((window as any).__vibeAnnotationToAi?.()) return
      window.api.petWin.pushEvent({ type: 'annotation', detail: (e as CustomEvent).detail })
    }
    window.addEventListener(ADD_ANNOTATION_EVENT, handler)
    return () => window.removeEventListener(ADD_ANNOTATION_EVENT, handler)
  }, [])

  // 主窗口点击转发给宠物窗口：独立窗口收不到主窗口的 mousedown，气泡靠它收起
  useEffect(() => {
    const handler = () => window.api.petWin.pushEvent({ type: 'outsideClick' })
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const handleAiAgentStatusChange = useCallback((sessionId: string, status: 'running' | 'idle') => {
    const v = status === 'running'
    setAiBusy(prev => {
      if (prev[sessionId] === v) return prev
      return { ...prev, [sessionId]: v }
    })
    if (aiBusyRef.current[sessionId] !== v) {
      aiBusyRef.current = { ...aiBusyRef.current, [sessionId]: v }
    }
    if (status === 'idle') {
      const runner = pipeRunnersRef.current.get(sessionId)
      if (runner && !runner.cancelled && runner.resolveIdle) {
        const resolve = runner.resolveIdle
        runner.resolveIdle = null
        resolve()
      }
      notifyDraftIdle(sessionId)
    }
  }, [notifyDraftIdle])

  const handleResetCache = useCallback((sessionId: string) => {
    terminalRefs.current[sessionId]?.clearBuffer()
    setClearAuxBufferTrigger(prev => ({ sid: sessionId, n: prev.n + 1 }))
    setCommandHistory(prev => {
      const next = { ...prev }
      delete next[sessionId]
      return next
    })
  }, [])

  // ═══ 文件 Tab 系统核心操作 ═══
  const relFromCwd = useCallback((fullPath: string) => {
    const cwd = sessionsRef.current.find(s => s.id === activeSessionIdRef.current)?.cwd
    if (!cwd) return fullPath
    const c = cwd.replace(/\\/g, '/').replace(/\/$/, '')
    const p = fullPath.replace(/\\/g, '/')
    if (p.toLowerCase().startsWith(c.toLowerCase() + '/')) return p.slice(c.length + 1)
    return fullPath
  }, [])

  const openFileView = useCallback((fullPath: string, opts: OpenFileOpts = {}) => {
    const mode: OpenFileMode = opts.mode ?? 'auto'
    const autoKind = autoViewKind(fullPath)
    const kind = mode === 'diff' || mode === 'text' || (mode === 'edit' && autoKind !== 'sheet' && autoKind !== 'pdf')
      ? 'diff' as const
      : autoKind
    // 记录导航历史：先订正"来时位置"（用户可能在文件内滚动过），再压目标位置。
    // 必须早于 openTab —— 那时 activeTab/cursorRef 还指向跳转前的文件。
    // 预览（md/图片）与不可读文件不占历史位，只把 index 推到哨兵位
    if (!navSuppressRef.current) {
      const from = currentNavPos()
      if (from) navPush(from)
      if (kind === 'diff' && !navUnreadableRef.current.has(fullPath)) {
        navPush({ fullPath, line: opts.lineNumber && opts.lineNumber > 0 ? opts.lineNumber : 1 })
      } else {
        navHistRef.current.index = navHistRef.current.list.length
      }
    }
    const name = baseName(fullPath)
    const buildTab = (): FileTabState => kind === 'diff' ? {
      id: makeTabId('diff'),
      kind: 'diff',
      fullPath,
      fileName: name,
      filePath: opts.relPath ?? relFromCwd(fullPath),
      gitRoot: opts.gitRoot,
      isStaged: !!opts.git?.isStaged,
      commitHash: opts.git?.commitHash,
      gitStats: opts.git?.gitStats,
      defaultEdit: mode !== 'diff',
      viewMode: mode === 'diff' ? 'diff' : 'edit',
      lineNumber: opts.lineNumber,
      jumpNonce: 1,
      revision: 1,
      compareOriginalContent: opts.compare?.content,
      compareOriginalPath: opts.compare?.path,
    } : {
      id: makeTabId(kind),
      kind,
      fullPath,
      fileName: name,
      lineNumber: opts.lineNumber,
    }
    const { tab: opened, existed, evicted } = openTab(buildTab)
    if (evicted) {
      delete tabSnapshotsRef.current[evicted.id]
      tabRuntimeRef.current.delete(evicted.id)
      setTabDirtyMap(prev => {
        if (!(evicted.id in prev)) return prev
        const n = { ...prev }
        delete n[evicted.id]
        return n
      })
    }
    if (existed) {
      const patch: Record<string, unknown> = {}
      if (opts.lineNumber && opts.lineNumber > 0) {
        patch.lineNumber = opts.lineNumber
        patch.jumpNonce = (opened.jumpNonce ?? 0) + 1
      }
      // 未保存的 tab 不重拉内容、不切视图，避免覆盖内存 buffer
      if (opened.kind === 'diff' && !tabRuntimeRef.current.get(opened.id)?.dirty) {
        if (opts.git) {
          patch.gitStats = opts.git.gitStats
          patch.isStaged = !!opts.git.isStaged
          patch.revision = opened.revision + 1
        }
        if (opts.compare) {
          patch.compareOriginalContent = opts.compare.content
          patch.revision = ((patch.revision as number | undefined) ?? opened.revision) + 1
        }
        // 视图跟进入口意图：git 面板=diff，文件浏览器/搜索=edit；已是目标视图不写，edit→edit 重复点开保持惰性
        if (mode === 'diff' || mode === 'edit' || mode === 'text') {
          const targetView = mode === 'diff' ? 'diff' : 'edit'
          if (opened.viewMode !== targetView) patch.viewMode = targetView
        }
      }
      if (Object.keys(patch).length) updateTab(opened.id, patch as Partial<FileTabState>)
    }
    if (opts.record !== false) recordRecentFile(fullPath, opts.lineNumber)
    setCenterView('files')
  }, [openTab, updateTab, recordRecentFile, relFromCwd, currentNavPos, navPush])

  // 沿历史移动：抑制 openFileView 自己的记录，否则会边走边改写栈
  const navGoTo = useCallback((pos: NavPos) => {
    navSuppressRef.current = true
    try {
      openFileView(pos.fullPath, { mode: 'edit', lineNumber: pos.line, record: false })
    } finally {
      navSuppressRef.current = false
    }
  }, [openFileView])
  navBackRef.current = () => {
    const h = navHistRef.current
    if (h.index <= 0) return
    h.index--
    navGoTo(h.list[h.index])
  }
  navForwardRef.current = () => {
    const h = navHistRef.current
    if (h.index < 0 || h.index >= h.list.length - 1) return
    h.index++
    navGoTo(h.list[h.index])
  }

  // DiffViewer 读出「不可读」（过大/二进制，只给 Force Open 占位）：把该路径从历史里摘掉。
  // 读成功后（含强行打开）解除标记，位置在下次跳走时由 currentNavPos 重新带回历史
  const handleUnreadableChange = useCallback((fullPath: string, unreadable: boolean) => {
    if (!unreadable) { navUnreadableRef.current.delete(fullPath); return }
    navUnreadableRef.current.add(fullPath)
    const h = navHistRef.current
    if (!h.list.some(p => p.fullPath === fullPath)) return
    const dropped = h.list.slice(0, h.index + 1).filter(p => p.fullPath === fullPath).length
    h.list = h.list.filter(p => p.fullPath !== fullPath)
    // 落在当前tab上的条目被摘掉 → 退回哨兵位，Alt+← 落回"来时的文件"
    h.index = activeTabRef.current?.fullPath === fullPath ? h.list.length : h.index - dropped
  }, [])

  const flushTabVisibleLine = useCallback((tab: FileTabState | null | undefined) => {
    if (!tab || tab.kind !== 'diff') return
    const v = visibleLineRef.current
    if (v && v.fullPath === tab.fullPath && v.line > 0) recordRecentFile(tab.fullPath, v.line)
  }, [recordRecentFile])

  const returnToBaseView = useCallback(() => {
    setCenterView(overlaySnapRef.current.base === 'bots' && activeBotRef.current ? 'bots' : 'terminal')
  }, [])

  const getTabSnapshot = useCallback((tabId: string): TabSnapshot | null => tabSnapshotsRef.current[tabId] ?? null, [])
  const pushTabSnapshot = useCallback((tabId: string, s: TabSnapshot) => { tabSnapshotsRef.current[tabId] = s }, [])
  const handleTabRuntime = useCallback((tabId: string, rt: TabRuntime | null) => {
    if (rt) tabRuntimeRef.current.set(tabId, rt)
    else tabRuntimeRef.current.delete(tabId)
    setTabDirtyMap(prev => {
      const cur = !!rt?.dirty
      if (!!prev[tabId] === cur) return prev
      const n = { ...prev }
      if (cur) n[tabId] = true
      else delete n[tabId]
      return n
    })
  }, [])

  const closeAllTabs = useCallback(() => {
    closeAll()
    tabSnapshotsRef.current = {}
    tabRuntimeRef.current.clear()
    setTabDirtyMap({})
  }, [closeAll])

  const closeTabNow = useCallback((tabId: string) => {
    const tab = tabsRef.current.find(t => t.id === tabId)
    flushTabVisibleLine(tab)
    const nextId = closeTab(tabId)
    delete tabSnapshotsRef.current[tabId]
    tabRuntimeRef.current.delete(tabId)
    setTabDirtyMap(prev => {
      if (!(tabId in prev)) return prev
      const n = { ...prev }
      delete n[tabId]
      return n
    })
    if (!nextId) returnToBaseView()
  }, [closeTab, flushTabVisibleLine, returnToBaseView])

  // 文件/目录被删除：关掉对应的编辑/预览 tab（历史 commit diff 不受影响）
  const handleFileDeleted = useCallback((deletedPath: string) => {
    const norm = (p: string) => {
      const n = p.replace(/\\/g, '/').replace(/\/+$/, '')
      return /^[A-Za-z]:\//.test(n) ? n.toLowerCase() : n
    }
    const target = norm(deletedPath)
    const ids = tabsRef.current
      .filter(t => {
        if (t.kind === 'diff' && t.commitHash) return false
        const p = norm(t.fullPath)
        return p === target || p.startsWith(target + '/')
      })
      .map(t => t.id)
    for (const id of ids) closeTabNow(id)
  }, [closeTabNow])

  const requestCloseTabById = useCallback((tabId: string) => {
    if (closeAskRef.current) return
    if (tabPopoverGuardRef.current?.()) return
    const rt = tabRuntimeRef.current.get(tabId)
    if (rt?.dirty) { activateTab(tabId); setCloseAsk({ tabId }); return }
    closeTabNow(tabId)
  }, [activateTab, closeTabNow])

  const confirmCloseTab = useCallback(async (mode: 'save' | 'discard') => {
    const ask = closeAsk
    if (!ask) return
    setCloseAsk(null)
    if (mode === 'save') {
      try { await tabRuntimeRef.current.get(ask.tabId)?.save() } catch {}
    }
    closeTabNow(ask.tabId)
  }, [closeAsk, closeTabNow])

  const closeAllTabsAndReturn = useCallback(() => {
    for (const tb of tabsRef.current) flushTabVisibleLine(tb)
    closeAllTabs()
    setCenterView('terminal')
  }, [flushTabVisibleLine, closeAllTabs])

  // 切会话时的 tab 处置：中栏显示 → 全关回终端；右栏 overlay 且 cwd 不变 → 保留；
  // 有关闭前有未保存 → 先收起并发确认（保存/不保存/取消，取消则保留在后台）
  const applySessionTabPolicy = useCallback((nextSessionId: string) => {
    if (tabsRef.current.length === 0) { setCenterView('terminal'); return }
    const prevCwd = sessionsRef.current.find(s => s.id === activeSessionIdRef.current)?.cwd
    const nextCwd = sessionsRef.current.find(s => s.id === nextSessionId)?.cwd
    const norm = (p?: string) => (p ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    if (overlayOnRightRef.current && norm(prevCwd) === norm(nextCwd)) return
    if (sessionSwitchAskRef.current) return
    const dirtyCount = tabsRef.current.filter(t => tabRuntimeRef.current.get(t.id)?.dirty).length
    if (dirtyCount > 0) {
      setCenterView('terminal')
      setSessionSwitchAsk({ count: dirtyCount })
      return
    }
    closeAllTabsAndReturn()
  }, [closeAllTabsAndReturn])

  const confirmSessionSwitch = useCallback(async (mode: 'save' | 'discard') => {
    setSessionSwitchAsk(null)
    if (mode === 'save') {
      for (const t of tabsRef.current) {
        const rt = tabRuntimeRef.current.get(t.id)
        if (rt?.dirty) { try { await rt.save() } catch {} }
      }
    }
    closeAllTabsAndReturn()
  }, [closeAllTabsAndReturn])

  // 未保存确认弹窗 ESC 取消
  useEffect(() => {
    if (!closeAsk && !sessionSwitchAsk) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (closeAskRef.current) setCloseAsk(null)
      else setSessionSwitchAsk(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [closeAsk, sessionSwitchAsk])

  // md 预览 ⇄ 编辑：一文件一 tab，切换时关闭旧 tab 再开新视图
  const openMarkdownInEditor = useCallback((fullPath: string) => {
    const prev = tabsRef.current.find(t => t.kind === 'markdown' && t.fullPath === fullPath)
    if (prev) closeTabNow(prev.id)
    openFileView(fullPath, { mode: 'edit' })
  }, [openFileView, closeTabNow])

  const openMarkdownPreview = useCallback((tab: FileTabState) => {
    closeTabNow(tab.id)
    openFileView(tab.fullPath, { mode: 'auto' })
  }, [openFileView, closeTabNow])

  const openSheetInEditor = useCallback(async (fullPath: string) => {
    const prev = tabsRef.current.find(t => t.kind === 'sheet' && t.fullPath === fullPath)
    if (prev) {
      const rt = tabRuntimeRef.current.get(prev.id)
      if (rt?.dirty) { try { await rt.save() } catch {} }
      closeTabNow(prev.id)
    }
    openFileView(fullPath, { mode: 'text' })
  }, [openFileView, closeTabNow])

  const openSheetPreview = useCallback(async (tab: FileTabState) => {
    const rt = tabRuntimeRef.current.get(tab.id)
    if (rt?.dirty) { try { await rt.save() } catch {} }
    closeTabNow(tab.id)
    openFileView(tab.fullPath, { mode: 'auto' })
  }, [openFileView, closeTabNow])

  // OSC 标题变更回调：仅当用户未手动改过名时自动替换
  const handleOscTitleChange = useCallback(async (sessionId: string, title: string) => {
    if (manuallyRenamedRef.current.has(sessionId)) return

    // 去掉前缀 spinner/状态字符（CC 思考动画：✻⠐·等），保留正文
    // braille 区块 U+2800-U+28FF 覆盖所有盲文点字 spinner
    // 变体选择符/零宽/私用区同剥：ConPTY 会把 OSC 1 的图标名重写成 OSC 0 透传，残留 U+FE0F/PUA 会成标题开头的乱码
    const clean = title.replace(/^[\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2060\ufe0e\ufe0f\ue000-\uf8ff✢✳∗✻✽·\*⠀-⣿]+/, '').trim()
    if (!clean) return

    // 过滤无意义的 OSC 标题
    if (/[\\\/]/.test(clean)) return       // 路径类（如 PowerShell 进程路径）
    const shellNames = ['powershell.exe', 'pwsh.exe', 'cmd.exe', 'bash.exe', 'wsl.exe', 'powershell', 'pwsh', 'cmd', 'bash', 'wsl']
    if (shellNames.includes(clean.toLowerCase())) return  // shell 已知名
    if (/^[\w.-]+@[\w.-]+:/.test(clean)) return  // 远端 shell 提示符标题（user@host: ~）

    const result = await window.api.terminal.rename(sessionId, clean)
    if (result.success && result.session) {
      setSessions(prev => prev.map(s => s.id === sessionId ? { ...s, ...result.session! } : s))
    }
  }, [])

  // per-session onCommand 缓存：避免内联箭头击穿 TerminalView 的 React.memo（handleCommandEntered 已 useCallback 稳定）
  const onCommandForSession = useMemo(() => {
    const cache = new Map<string, (cmd: string) => void>()
    return (id: string) => {
      let fn = cache.get(id)
      if (!fn) { fn = (cmd: string) => handleCommandEntered(id, cmd); cache.set(id, fn) }
      return fn
    }
  }, [handleCommandEntered])

  const voiceHeldRef = React.useRef(false)
  // Global keyboard shortcuts
  React.useEffect(() => {
    const syncVoiceShortcut = () => {
      const binding = getShortcuts()['voice.input'] ?? ''
      window.api.voice.setShortcut(binding).catch(() => {})
    }
    syncVoiceShortcut()
    window.addEventListener(SHORTCUTS_CHANGED_EVENT, syncVoiceShortcut)
    const voiceToggleHandler = window.api.voice.onToggle(() => {
      if (startVoiceInput()) voiceHeldRef.current = true
    })
    return () => {
      window.removeEventListener(SHORTCUTS_CHANGED_EVENT, syncVoiceShortcut)
      window.api.voice.removeToggleListener(voiceToggleHandler)
    }
  }, [])

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      clearPendingVoiceRelease()
      if (document.querySelector('[data-shortcut-capture="true"]')) return
      const bindings = getShortcuts()

      if (quickOpenOpenRef.current) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Tab' || e.key === 'Escape') {
          return
        }
      }

      if (eventMatchesBinding(e, bindings['voice.input'])) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (!e.repeat) {
          if (startVoiceInput()) voiceHeldRef.current = true
        }
        return
      }

      // ── Brush modifier keydown: feather pen cursor ──
      if (eventIsModifierPress(e, bindings['brush.activate'])) {
        setBrushActive(true)
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }

      // 吞掉纯 Alt：既不激活 Electron 菜单栏，也不让 xterm 收到 Alt 前缀
      if (e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }

      // navigate.back / navigate.forward → Alt+←/→
      const navBackMatch = eventMatchesBinding(e, bindings['navigate.back'])
      const navForwardMatch = eventMatchesBinding(e, bindings['navigate.forward'])
      // 文件 tab 未展示时，先揭示文件视图（回到当前 tab），不沿导航历史跳到别处
      if ((navBackMatch || navForwardMatch) && centerView !== 'files' && tabsRef.current.length > 0) {
        e.preventDefault()
        e.stopImmediatePropagation()
        setCenterView('files')
        return
      }
      if (navBackMatch) {
        e.preventDefault()
        e.stopImmediatePropagation()
        navBackRef.current()
        return
      }
      if (navForwardMatch) {
        e.preventDefault()
        e.stopImmediatePropagation()
        navForwardRef.current()
        return
      }

      // quickOpen.file → Ctrl+E toggle fuzzy file quick open
      if (eventMatchesBinding(e, bindings['quickOpen.file'])) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (quickOpenOpenRef.current) closeQuickOpen()
        else openQuickOpen(true)
        return
      }

      // codegraph.open → open CodeGraph search and focus input
      if (eventMatchesBinding(e, bindings['codegraph.open'])) {
        e.preventDefault()
        e.stopImmediatePropagation()
        setShowCodeSearch(true)
        setCodeSearchFocusTrigger(k => k + 1)
        return
      }

      // search.focus → open search dropdown (md preview: route to in-page search)
      if (eventMatchesBinding(e, bindings['search.focus'])) {
        if (centerView === 'files' && activeTabRef.current?.kind === 'markdown') {
          e.preventDefault()
          e.stopImmediatePropagation()
          window.dispatchEvent(new CustomEvent(MD_SEARCH_OPEN))
        } else if (centerView !== 'files') {
          e.preventDefault()
          e.stopImmediatePropagation()
          openSearchDropdown()
        }
      }

      // terminal.next / terminal.prev → 左侧面板自上而下 bots + project 会话连成一个循环
      // 用 stableSessions(稳定组序),与左侧面板视觉排布一致:删除会话不改变组序
      const visualOrder = stableSessions
      // 与左侧点击共用 handleSwitchSession：先读历史再切 active，避免新 tab 先闪空态
      const switchTo = (nextId: string) => {
        const nextMode = sessionsRef.current.find(s => s.id === nextId)?.kind
        void (switchSessionRef.current?.(nextId) ?? Promise.resolve()).then(() => {
          setTimeout(() => {
            if (nextMode === 'gui') {
              aiTabRefs.current[nextId]?.focus()
            } else {
              terminalRefs.current[nextId]?.focus()
            }
          }, 0)
        })
      }
      const nextMatch = eventMatchesBinding(e, bindings['terminal.next'])
      const prevMatch = eventMatchesBinding(e, bindings['terminal.prev'])
      if (nextMatch || prevMatch) {
        e.preventDefault()
        e.stopImmediatePropagation()
        ;(document.activeElement as HTMLElement)?.blur()
        const botList = botsRef.current
        const order = [
          ...botList.map(b => ({ kind: 'bot' as const, id: b.id })),
          ...visualOrder.map(s => ({ kind: 'session' as const, id: s.id })),
        ]
        const inBots = centerView === 'bots' && !!activeBotId
        const cur = inBots
          ? order.findIndex(x => x.kind === 'bot' && x.id === activeBotId)
          : order.findIndex(x => x.kind === 'session' && x.id === activeSessionId)
        const dir = nextMatch ? 1 : -1
        const target = cur >= 0 ? order[(cur + dir + order.length) % order.length] : order[dir > 0 ? 0 : order.length - 1]
        if (target?.kind === 'bot') {
          setActiveBotId(target.id)
          setCenterView('bots')
        } else if (target) {
          switchTo(target.id)
        }
        return
      }


      // session.clone → Ctrl+N 克隆当前会话
      if (eventMatchesBinding(e, bindings['session.clone'])) {
        const current = activeSessionId ? sessions.find(s => s.id === activeSessionId) : null
        if (current) {
          e.preventDefault()
          e.stopImmediatePropagation()
          handleCloneSession(current.id, current.cwd, current.shell)
        }
      }

      // terminal.history → toggle command history popup
      if (eventMatchesBinding(e, bindings['terminal.history'])) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (showHistoryRef.current) {
          setShowHistory(false)
        } else if (activeSessionId) {
          const cmds = commandHistoryRef.current[activeSessionId] || []
          setHistorySelectedIndex(Math.max(0, cmds.length - 1))
          setShowHistory(true)
        }
      }

      // font.increase / font.decrease → adjust font size
      // Also match numpad aliases (NumpadAdd ⇔ Equal, NumpadSubtract ⇔ Minus)
      const increaseMatch =
        eventMatchesBinding(e, bindings['font.increase']) ||
        (bindings['font.increase'].endsWith('Equal') &&
         eventMatchesBinding(e, bindings['font.increase'].replace('Equal', 'NumpadAdd')))
      const decreaseMatch =
        eventMatchesBinding(e, bindings['font.decrease']) ||
        (bindings['font.decrease'].endsWith('Minus') &&
         eventMatchesBinding(e, bindings['font.decrease'].replace('Minus', 'NumpadSubtract')))

      if (increaseMatch || decreaseMatch) {
        e.preventDefault()
        e.stopImmediatePropagation()
        const delta = decreaseMatch ? -1 : 1
        if (centerView === 'terminal' || centerBrowserHidden) {
          setTerminalFontSize(prev => Math.max(8, Math.min(30, prev + delta)))
        } else if (centerView === 'files') {
          setEditorFontSize(prev => Math.max(8, Math.min(30, prev + delta)))
        }
      }

      // History popup navigation (when open, intercept arrow/enter/escape)
      if (showHistoryRef.current && activeSessionId) {
        const cmds = commandHistoryRef.current[activeSessionId] || []
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopImmediatePropagation()
          setShowHistory(false)
          return
        }
        if (e.key === 'ArrowUp' && cmds.length > 0) {
          e.preventDefault()
          e.stopImmediatePropagation()
          setHistorySelectedIndex(prev => Math.max(0, prev - 1))
          return
        }
        if (e.key === 'ArrowDown' && cmds.length > 0) {
          e.preventDefault()
          e.stopImmediatePropagation()
          setHistorySelectedIndex(prev => Math.min(cmds.length - 1, prev + 1))
          return
        }
        if (e.key === 'Enter' && cmds.length > 0) {
          e.preventDefault()
          e.stopImmediatePropagation()
          const idx = historySelectedIndexRef.current
          if (cmds[idx]) {
            window.api.terminal.write(activeSessionId, cmds[idx] + '\r')
          }
          setShowHistory(false)
          return
        }
      }

      // view.togglePreview — Ctrl+L: toggle diff/edit ↔ preview
      if (eventMatchesBinding(e, bindings['view.togglePreview'])) {
        const at = activeTabRef.current
        if (at?.kind === 'markdown') {
          e.preventDefault()
          e.stopImmediatePropagation()
          openMarkdownInEditor(at.fullPath)
          return
        } else if (at?.kind === 'sheet' && isTextSheet(at.fullPath)) {
          e.preventDefault()
          e.stopImmediatePropagation()
          openSheetInEditor(at.fullPath)
          return
        } else if (at?.kind === 'diff') {
          const autoKind = autoViewKind(at.fullPath)
          if (autoKind === 'markdown') {
            e.preventDefault()
            e.stopImmediatePropagation()
            openMarkdownPreview(at)
            return
          }
          if (autoKind === 'sheet' && isTextSheet(at.fullPath)) {
            e.preventDefault()
            e.stopImmediatePropagation()
            openSheetPreview(at)
            return
          }
        }
      }

      // Escape priority: directory picker → call graph → code search → explore result → search dropdown → focus return
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        if (isVoiceActive()) {
          e.preventDefault(); e.stopImmediatePropagation()
          cancelVoiceInput()
          return
        }
        if (dirPickerRef.current) {
          e.preventDefault(); e.stopImmediatePropagation()
          setDirPicker(null)
          return
        }
        if (callGraphFocalNodeRef.current) {
          e.preventDefault(); e.stopImmediatePropagation()
          setCallGraphFocalNode(null)
          return
        }
        if (showCodeSearchRef.current) {
          e.preventDefault(); e.stopImmediatePropagation()
          closeCodeSearch()
          return
        }
        if (exploreResultRef.current) {
          e.preventDefault(); e.stopImmediatePropagation()
          setExploreResult(null)
          return
        }
        if (showSearchDropdownRef.current) {
          e.preventDefault(); e.stopImmediatePropagation()
          setShowSearchDropdown(false)
          return
        }
        if (showSessionHistoryRef.current) {
          if (document.querySelector('[data-history-menu-open="true"]')) return
          e.preventDefault(); e.stopImmediatePropagation()
          setShowSessionHistory(false)
          return
        }
        const active = document.activeElement as HTMLElement | null
        if (active && rightPanelRef.current?.contains(active) && centerView === 'terminal') {
          const tag = active.tagName
          const isDraftAddInput = active.classList.contains('draft-plan__add-input')
          if (tag !== 'TEXTAREA' && tag !== 'INPUT' && tag !== 'SELECT' || isDraftAddInput) {
            e.preventDefault()
            e.stopImmediatePropagation()
            active.blur()
            if (activeSessionId) {
              const mode = sessionsRef.current.find(s => s.id === activeSessionId)?.kind
              setTimeout(() => {
                if (mode === 'gui') {
                  aiTabRefs.current[activeSessionId]?.focus()
                } else {
                  terminalRefs.current[activeSessionId]?.focus()
                }
              }, 0)
            }
          }
        }
      }
    }
    // capture phase: intercept before xterm.js gets it
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [centerView, centerBrowserHidden, sessions, activeSessionId, activeBotId])

  // Brush keyup → deactivate feather pen；voice 长按松开 → 结束输入
  React.useEffect(() => {
    const handleKeyUp = (e: KeyboardEvent) => {
      const voiceBinding = parseKeybinding(getShortcuts()['voice.input'])
      if (e.code === voiceBinding.code) {
        if (voiceHeldRef.current) {
          voiceHeldRef.current = false
          stopVoiceInput()
        } else {
          markVoiceKeyReleased()
        }
        return
      }
      const brushBinding = parseKeybinding(getShortcuts()['brush.activate'])
      const brushEKey = brushBinding.ctrl ? 'Control' : brushBinding.alt ? 'Alt' : brushBinding.shift ? 'Shift' : 'Meta'
      if (e.key === brushEKey) {
        setBrushActive(false)
      }
    }
    const handleBlur = () => {
      voiceHeldRef.current = false
      stopVoiceInput()
    }
    window.addEventListener('keyup', handleKeyUp, true)
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('keyup', handleKeyUp, true)
      window.removeEventListener('blur', handleBlur)
    }
  }, [])

  const handleQuickOpenSelect = useCallback((fullPath: string, relativePath: string) => {
    openFileView(fullPath, { mode: 'edit', relPath: relativePath, record: false })
    closeQuickOpen()
  }, [openFileView, closeQuickOpen])

  // 会话增减时让所有图重扫盘：新分支是在别的会话里长出来的，当前图的 messages 不会变
  const branchRevision = useMemo(() => sessions.length, [sessions])

  // 本地构造 gui session 记录（不建 PTY，两者互斥省内存）
  function makeLocalSession(cwd: string, opts?: { name?: string; id?: string }): SessionTab {
    return {
      id: opts?.id || `term-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: opts?.name || '',
      cwd,
      active: true,
      createdAt: Date.now(),
      kind: 'terminal',
      loaded: true,
    }
  }

  const addSessionRecord = useCallback((session: SessionTab, parentId?: string | null, activate = true) => {
    // 新建会话按外观里的"默认会话图标"落 emoji（随机/类型/空白），克隆时父 emoji 优先；
    // name 为空时按类型兜底（Terminal / Claude / Pi）
    const rec = {
      ...session,
      name: session.name || defaultSessionName(session, sessionsRef.current),
      ...(session.emoji === undefined ? { emoji: resolveDefaultIcon(isSshSession(session)) } : {}),
    }
    setSessions(prev => {
      if (prev.some(s => s.id === rec.id)) return prev
      if (parentId == null) return [...prev, rec]
      const parentIndex = prev.findIndex(s => s.id === parentId)
      if (parentIndex === -1) return [...prev, rec]
      const next = [...prev]
      next.splice(parentIndex + 1, 0, rec)
      return next
    })
    if (!activate) return
    setActiveSessionId(session.id)
    applySessionTabPolicy(session.id)
  }, [applySessionTabPolicy])

  // SSH 终端的 shell/init 由远端决定：本地 shell 与默认 agent 命令不参与
  const terminalCreateArgs = (cwd: string, sshConnectionId: string | undefined, shell?: string, initCommand?: string) => ({
    cwd,
    shell: sshConnectionId ? undefined : shell,
    initCommand: sshConnectionId ? undefined : initCommand,
    sshConnectionId,
  })

  const createTermSession = useCallback(async (cwd: string, shell: string = getMainShellType(), initOverride?: string, activate = true, sshConnectionId?: string, sshHostId?: string, botId?: string) => {
    const session = await window.api.terminal.create(terminalCreateArgs(cwd, sshConnectionId, shell, initOverride ?? readDefaultAgent()))
    const tab: SessionTab = { ...session, kind: 'terminal', loaded: true, ...(sshHostId ? { sshHostId } : {}), ...(botId ? { botId } : {}) }
    addSessionRecord(tab, null, activate)
    return session
  }, [addSessionRecord])

  // Create a new session — 打开自建目录选择弹窗（选目录 + 类型）
  const [isOpening, setIsOpening] = useState(false)
  const [dirPicker, setDirPicker] = useState<{ initialDir: string; shell?: string; tab?: 'local' | 'ssh' } | null>(null)
  const dirPickerRef = useRef(dirPicker); dirPickerRef.current = dirPicker
  const handleCreateSession = useCallback((shell: string = getMainShellType()) => {
    let initialDir = 'C:\\'
    try {
      const last = localStorage.getItem('vibe-ide-dirpicker-last-dir')
      if (last && isLocalAbsPath(last)) initialDir = last
      else if (activeSessionCwd && isLocalAbsPath(activeSessionCwd)) initialDir = activeSessionCwd
      else initialDir = cwdStore.getRecentDirs().find(isLocalAbsPath) || initialDir
    } catch {}
    setDirPicker({ initialDir, shell })
  }, [activeSessionCwd])
  const handleCreateSshSession = useCallback(() => {
    handleCreateSession()
    setDirPicker(prev => prev ? { ...prev, tab: 'ssh' } : prev)
  }, [handleCreateSession])

  // 右键「新建」：在当前 cwd 直接创建对应类型，不弹目录选择
  // 新建 AI 会话：gui 落到会话 kind；pi 是 Claude GUI 的另一种后端（kind 仍是 gui）
  const makeAiSessionTab = useCallback((session: SessionTab, mode: Exclude<SessionMode, 'term'>): SessionTab => (
    mode === 'pi'
      ? { ...session, kind: 'gui', aiBackend: 'pi', loaded: true }
      : { ...session, kind: mode, loaded: true }
  ), [])

  const handleNewSessionHere = useCallback(async (cwd: string, mode: SessionMode, sshConnectionId?: string): Promise<SessionTab | null> => {
    try {
      setIsOpening(true)
      if (sshConnectionId) {
        const sshHostId = sessionsRef.current.find(s => s.sshConnectionId === sshConnectionId)?.sshHostId
        return await createTermSession(cwd, undefined, undefined, true, sshConnectionId, sshHostId)
      } else if (mode === 'term') {
        return await createTermSession(cwd)
      } else {
        const session = makeLocalSession(cwd)
        addSessionRecord(makeAiSessionTab(session, mode))
        return session
      }
    } catch (err) {
      console.error('Failed to create session here:', err)
      return null
    } finally {
      setIsOpening(false)
    }
  }, [createTermSession, addSessionRecord, makeAiSessionTab])

  // 组头终端下拉：在指定 cwd 新建终端并执行命令（initOverride 顶掉默认 agent 命令）
  const handleNewTermCommand = useCallback(async (cwd: string, command: string) => {
    try {
      setIsOpening(true)
      await createTermSession(cwd, getMainShellType(), command)
    } catch (err) {
      console.error('Failed to run command in new terminal:', err)
    } finally {
      setIsOpening(false)
    }
  }, [createTermSession])

  const handleDirPickerConfirm = useCallback(async (cwd: string, mode: SessionMode, ssh?: { connectionId: string; hostId: string; hostLabel: string }) => {
    setDirPicker(null)
    if (!ssh) {
      try { localStorage.setItem('vibe-ide-dirpicker-last-dir', cwd) } catch {}
    }
    try {
      setIsOpening(true)
      if (mode === 'term') {
        await createTermSession(cwd, dirPicker?.shell, undefined, true, ssh?.connectionId, ssh?.hostId)
      } else {
        const session = makeLocalSession(cwd)
        addSessionRecord(makeAiSessionTab(session, mode))
      }
    } catch (err) {
      console.error('Failed to create session:', err)
    } finally {
      setIsOpening(false)
    }
  }, [createTermSession, addSessionRecord, dirPicker, makeAiSessionTab])

  // Create a terminal session at a specific path (no directory picker)
  const handleCreateSessionAt = useCallback(async (cwd: string, shell: string = getMainShellType()) => {
    try {
      setIsOpening(true)
      return await createTermSession(cwd, shell)
    } catch (err) {
      console.error('Failed to create terminal session at path:', err)
      return null
    } finally {
      setIsOpening(false)
    }
  }, [createTermSession])

  // Listen for startup:openPath IPC from main process (CLI argument or second instance)
  React.useEffect(() => {
    const handler = window.api.onStartupOpenPath(async (data: { type: 'directory' | 'file'; path: string }) => {
      if (data.type === 'directory') {
        await handleNewSessionHere(data.path, getLastNewMode())
      } else {
        // File: open parent directory as session, then open the file in editor
        const parentDir = data.path.replace(/[/\\][^/\\]*$/, '') || data.path
        const session = await handleNewSessionHere(parentDir, getLastNewMode())
        if (session) {
          let filePath = data.path
          if (parentDir && data.path.startsWith(parentDir)) {
            filePath = data.path.slice(parentDir.length).replace(/^[\\/]+/, '')
          }
          openFileView(data.path, { mode: 'edit', relPath: filePath, record: false })
        }
      }
    })
    return () => {
      window.api.removeStartupOpenPathListener(handler)
    }
  }, [handleNewSessionHere, openFileView])

  // Clone a terminal session (same cwd), insert below parent
  const handleCloneSession = useCallback(async (parentId: string | null, cwd: string, shell?: string, name?: string) => {
    const parent = parentId ? sessions.find(s => s.id === parentId) : undefined
    const parentMode = parent?.kind
    const parentEmoji = parent?.emoji
    if (parentMode === 'gui') {
      const session = makeLocalSession(cwd, { name })
      // 克隆继承父会话后端：pi 会话克隆出来仍是 pi（否则默认回落到 Claude）
      addSessionRecord({ ...session, kind: parentMode, loaded: true, emoji: parentEmoji, ...(parent?.aiBackend ? { aiBackend: parent.aiBackend } : {}) }, parentId)
      return
    }
    try {
      const session = await window.api.terminal.create({
        ...terminalCreateArgs(cwd, parent?.sshConnectionId, shell, readDefaultAgent()),
        name,
      })
      addSessionRecord({ ...session, kind: 'terminal', loaded: true, emoji: parentEmoji, ...(parent?.sshHostId ? { sshHostId: parent.sshHostId } : {}) }, parentId)
    } catch (err) {
      console.error('Failed to clone terminal session:', err)
    }
  }, [sessions, addSessionRecord])

  // 分屏：仅 terminal 生效。主 session 视图下方新增同 cwd 的副屏 PTY；
  // 副屏不进 sessions（左侧列表无感知），也不参与 running/idle/OSC 检测
  const [splitTwins, setSplitTwins] = useState<Record<string, string>>({})
  const [splitRatios, setSplitRatios] = useState<Record<string, number>>({})
  const splitDragRef = useRef<{ parentId: string; startY: number; startRatio: number; containerHeight: number } | null>(null)
  const onSplitDragMove = useCallback((e: MouseEvent) => {
    const d = splitDragRef.current
    if (!d) return
    const ratio = Math.min(0.9, Math.max(0.1, d.startRatio + (e.clientY - d.startY) / d.containerHeight))
    setSplitRatios(prev => prev[d.parentId] === ratio ? prev : { ...prev, [d.parentId]: ratio })
  }, [])
  const onSplitDragUp = useCallback(() => {
    splitDragRef.current = null
    window.removeEventListener('mousemove', onSplitDragMove)
    window.removeEventListener('mouseup', onSplitDragUp)
  }, [onSplitDragMove])
  const startSplitDrag = useCallback((e: React.MouseEvent, parentId: string) => {
    e.preventDefault()
    e.stopPropagation()
    const container = (e.currentTarget as HTMLElement).parentElement
    splitDragRef.current = {
      parentId,
      startY: e.clientY,
      startRatio: splitRatios[parentId] ?? 0.5,
      containerHeight: container?.clientHeight ?? 1,
    }
    window.addEventListener('mousemove', onSplitDragMove)
    window.addEventListener('mouseup', onSplitDragUp)
  }, [onSplitDragMove, onSplitDragUp, splitRatios])

  const handleSplitSession = useCallback(async (sessionId: string) => {
    const session = sessionsRef.current.find(s => s.id === sessionId)
    if (!session || session.kind !== 'terminal' || !session.loaded) return
    if (splitTwins[sessionId]) return
    try {
      const twin = await window.api.terminal.create(
        terminalCreateArgs(session.cwd, session.sshConnectionId, session.shell, readDefaultAgent()),
      )
      setSplitTwins(prev => ({ ...prev, [sessionId]: twin.id }))
      applySessionTabPolicy(sessionId)
    } catch (err) {
      console.error('Failed to split terminal session:', err)
    }
  }, [splitTwins, applySessionTabPolicy])

  // Fork AI conversation at a specific user message
  const handleForkSession = useCallback(async (currentSessionId: string, target: RevertTurnRef, occurrence: number) => {
    try {
      const current = sessions.find(s => s.id === currentSessionId)
      if (!current) return

      // 1. Call fork IPC to create truncated JSONL with new session ID
      const result = await window.api.ai.fork({
        sessionId: currentSessionId,
        cwd: current.cwd,
        ...(target.lineIdx >= 0
          ? { lineIdx: target.lineIdx, content: target.content }
          : { userMessageIndex: target.turnIdx, content: target.content, occurrence }),
      })
      if (!result.success || !result.newClaudeSessionId) {
        console.error('Fork failed:', result.error)
        return
      }

      // 2. Local session record (gui mode, no PTY) — AiTab's auto-create will use resumeSessionId
      const session: SessionTab = {
        ...makeLocalSession(current.cwd),
        kind: 'gui',
        ...(current.aiBackend ? { aiBackend: current.aiBackend } : {}),
        resumeSessionId: result.newClaudeSessionId!,
        resumeCwd: current.cwd,
        loaded: true,
      }

      // 3. Insert session right after the current one
      addSessionRecord(session, currentSessionId)
    } catch (err) {
      console.error('Failed to fork session:', err)
    }
  }, [sessions])

  // ── 网状对话：分支会话按 claudeSessionId 找/建（隐藏，不进左侧列表）──
  // cwd 即该分支实际的工作目录：普通分支 = 源会话目录，worktree 分支 = 那棵树
  const openBranchTab = useCallback((opts: {
    claudeSessionId: string
    cwd: string
    parentId: string | null
    worktree?: { originalPath: string; originalBranch: string; branch: string }
  }): string => {
    // openBranchTab 只由图上的动作触发：图开着就让它跟着切过去，别切了就消失
    const carryGraph = (target: string) => {
      const owner = graphOpenForRef.current
      if (owner && sessionsRef.current.some(s => s.id === owner)) setGraphOpenFor(target)
    }
    // 打开的分支可能本来就住在某棵 worktree 里（图上的 worktree 分支/在其中分叉出的普通分支）：
    // 按 cwd 反查身份补戳，会话列表才能把它归回原仓库
    const stampWorktreeIfAny = (tabId: string) => {
      if (opts.worktree) return
      window.api.git.worktreeInfo(opts.cwd).then((info) => {
        if (!info) return
        setSessions(prev => prev.map(s => (s.id === tabId && !s.worktreePath) ? {
          ...s,
          worktreePath: info.worktreePath,
          worktreeOriginalPath: info.repoRoot,
          worktreeBranch: info.branch,
          worktreeBaseBranch: info.originalBranch,
        } : s))
      }).catch(() => {})
    }
    const existing = sessionsRef.current.find(s => s.resumeSessionId === opts.claudeSessionId)
    if (existing) {
      carryGraph(existing.id)
      setActiveSessionId(existing.id)
      applySessionTabPolicy(existing.id)
      stampWorktreeIfAny(existing.id)
      return existing.id
    }
    // 分支 tab 跟随源会话的后端：pi 的分叉会话必须用 pi 拉起，否则会被当成 claude 会话
    const parentBackend = sessionsRef.current.find(s => s.id === opts.parentId)?.aiBackend
    const tab: SessionTab = {
      ...makeLocalSession(opts.cwd),
      kind: 'gui',
      ...(parentBackend ? { aiBackend: parentBackend } : {}),
      resumeSessionId: opts.claudeSessionId,
      resumeCwd: opts.cwd,
      ...(opts.worktree ? {
        worktreePath: opts.cwd,
        worktreeOriginalPath: opts.worktree.originalPath,
        worktreeBranch: opts.worktree.branch,
        worktreeBaseBranch: opts.worktree.originalBranch,
      } : {}),
      loaded: true,
    }
    carryGraph(tab.id)
    addSessionRecord(tab, opts.parentId)
    stampWorktreeIfAny(tab.id)
    return tab.id
  }, [applySessionTabPolicy, addSessionRecord])

  // 从图上某一轮分叉：复制前缀到新 JSONL → 新分支会话 → 切过去 → 待发文本交给它
  const handleGraphForkSend = useCallback(async (sessionId: string, node: AiGraphNode, text: string): Promise<boolean> => {
    const current = sessionsRef.current.find(s => s.id === sessionId)
    if (!current || !node.fork) return false
    const result = await window.api.ai.forkTurn({
      sessionId,
      sourceClaudeSessionId: node.fork.claudeSessionId,
      cwd: current.cwd,
      sourceCwd: node.fork.sourceCwd,
      content: node.fork.content,
      occurrence: node.fork.occurrence,
    })
    if (!result?.success || !result.newClaudeSessionId) {
      console.error('Fork turn failed:', result?.error)
      return false
    }
    const tabId = openBranchTab({ claudeSessionId: result.newClaudeSessionId, cwd: node.fork.sourceCwd || current.cwd, parentId: sessionId })
    queuePendingSend(tabId, text)
    return true
  }, [openBranchTab])

  const handleGraphSendToBranch = useCallback((sessionId: string, claudeSessionId: string, cwd: string, text: string): boolean => {
    if (!sessionsRef.current.some(s => s.id === sessionId)) return false
    queuePendingSend(openBranchTab({ claudeSessionId, cwd, parentId: sessionId }), text)
    return true
  }, [openBranchTab])

  const handleGraphOpenBranch = useCallback((sessionId: string, claudeSessionId: string, cwd: string, keepGraph = false) => {
    if (!sessionsRef.current.some(s => s.id === sessionId)) return
    // 打开分支 = 去那条对话看：图跟着切到新分支（openBranchTab 里的 carryGraph 已改 graphOpenFor）
    openBranchTab({ claudeSessionId, cwd, parentId: sessionId })
    // 图就地铺着时离开网状视图（不然盖住刚跳过去的对话）；挂在右栏时留着，两边同时可见
    if (!keepGraph) setGraphOpenFor(null)
  }, [openBranchTab])

  // 图上 + ：从该轮分叉，并把这棵对话放进一棵独立的 worktree（内容 = 当前工作区含未提交改动）
  const handleGraphForkWorktree = useCallback(async (sessionId: string, node: AiGraphNode): Promise<string | null> => {
    const current = sessionsRef.current.find(s => s.id === sessionId)
    if (!current || !node.fork) return 'Session not found'
    const wt = await window.api.ai.createBranchWorktree({ sessionId, cwd: current.cwd, name: node.fork.content })
    if ('error' in wt) return wt.error

    const result = await window.api.ai.forkTurn({
      sessionId,
      sourceClaudeSessionId: node.fork.claudeSessionId,
      cwd: current.cwd,
      sourceCwd: node.fork.sourceCwd,
      targetCwd: wt.path,
      content: node.fork.content,
      occurrence: node.fork.occurrence,
    })
    if (!result?.success || !result.newClaudeSessionId) {
      console.error('Fork turn failed:', result?.error)
      return result?.error || 'Fork failed'
    }
    openBranchTab({
      claudeSessionId: result.newClaudeSessionId,
      cwd: wt.path,
      parentId: sessionId,
      worktree: { originalPath: wt.repoRoot, originalBranch: wt.originalBranch, branch: wt.branch },
    })
    return null
  }, [openBranchTab])

  // 按需加载：deferred tab 首次成为 active 时补齐真实资源
  const ensureSessionLoaded = useCallback(async (id: string) => {
    const session = sessionsRef.current.find(s => s.id === id)
    if (!session || session.loaded) return

    // 恢复出来的 Terminal tab 没有真实 PTY，加载时新建一个并替换占位 tab（透传 id 保稳定）
    if (session.kind === 'terminal') {
      try {
        let sshConnectionId = session.sshConnectionId
        if (!sshConnectionId && session.sshHostId) {
          const conn = await window.api.ssh.connect({ hostId: session.sshHostId })
          if (conn.state !== 'connected' || !conn.connectionId) {
            console.error('Failed to reconnect SSH session:', conn.message)
            return
          }
          sshConnectionId = conn.connectionId
        }
        const real = await window.api.terminal.create({
          id: session.id,
          cwd: session.cwd,
          shell: sshConnectionId ? undefined : getMainShellType(),
          initCommand: sshConnectionId ? undefined : readDefaultAgent(),
          sshConnectionId,
        })
        const realTab: SessionTab = { ...session, ...real, kind: 'terminal', loaded: true }
        setSessions(prev => {
          const idx = prev.findIndex(s => s.id === id)
          if (idx === -1) return prev
          const next = prev.filter(s => s.id !== id)
          next.splice(Math.min(idx, next.length), 0, realTab)
          return next
        })
        setActiveSessionId(prev => prev === id ? real.id : prev)
        if (sshConnectionId) {
          // 远程根此时才在主进程注册完成，Dir/Git 面板据此重拉
          window.dispatchEvent(new CustomEvent('remote-session-ready', { detail: { cwd: session.cwd } }))
        }
      } catch (err) {
        console.error('Failed to restore terminal session:', err)
      }
      return
    }

    setSessions(prev => prev.map(s => s.id === id ? { ...s, loaded: true } : s))

    if (session.kind === 'gui') {
      const resumeSessionId = session.resumeSessionId
      if (!resumeSessionId) return
      const resumeCwd = session.resumeCwd || session.cwd
      if (resumeCwd !== session.cwd) {
        setSessions(prev => prev.map(s => s.id === id ? { ...s, cwd: resumeCwd } : s))
      }
      // pi 续聊由 AiTab ensureCreated(backend:'pi') → createPiSession(--session + 历史回放) 负责；
      // 走下面的 claude JSONL resume 会 spawn claude 且占住 createdSessions，pi 永不启动
      if (session.aiBackend === 'pi') return
      try {
        const result = await aiStore.resumeSession(id, resumeSessionId, resumeCwd, {
          autoApprove: false,
          permissionMode: 'bypassPermissions',
          name: session.name,
        })
        if (!result) return
        if (result.cwd && result.cwd !== (sessionsRef.current.find(x => x.id === id)?.resumeCwd || session.cwd)) {
          setSessions(prev => prev.map(s => s.id === id ? { ...s, cwd: result.cwd!, resumeCwd: result.cwd! } : s))
        }
        if (!result.resumed) {
          setSessions(prev => prev.map(s => s.id === id ? { ...s, resumeSessionId: undefined, resumeCwd: undefined } : s))
        }
      } catch {}
    }
  }, [])
  ensureSessionLoadedRef.current = ensureSessionLoaded

  // 恢复的 SSH 会话只在用户操作面板时补建连接（终端本身仍按会话点击懒加载）
  const ensureSshSession = useCallback(() => {
    const s = sessionsRef.current.find(x => x.id === activeSessionIdRef.current)
    if (s?.sshHostId && !s.loaded) void ensureSessionLoaded(s.id)
  }, [ensureSessionLoaded])

  // deferred tab 经任意路径成为 active（点击 / Ctrl+方向键）都自动加载
  // 例外：启动恢复时的 active 若是 gui，不自动加载——否则开机即读入整段
  // 会话历史并渲染 AiTab（数百 MB 内存大头）。终端只多起一个 PTY，开机即用。
  const bootActiveIdRef = useRef(activeSessionId)
  React.useEffect(() => {
    if (!activeSessionId) return
    if (activeSessionId === bootActiveIdRef.current) {
      const s = sessionsRef.current.find(x => x.id === activeSessionId)
      if (s && (s.kind !== 'terminal' || (s.sshHostId && !s.loaded))) return
    }
    void ensureSessionLoaded(activeSessionId)
  }, [activeSessionId, ensureSessionLoaded])

  // Switch active session
  // 先把历史读回 aiStore 再切 active：新 tab 首帧就带着完整内容，不会先闪空态/转圈再跳内容。
  // seq 防连点：等待期间又点了别的会话时，旧的那次切过去作废。
  const switchSeqRef = useRef(0)
  const handleSwitchSession = useCallback(async (id: string) => {
    const seq = ++switchSeqRef.current
    await ensureSessionLoaded(id)
    if (switchSeqRef.current !== seq) return
    setActiveBotId(null)
    if (centerViewRef.current === 'bots') setCenterView('terminal')
    setActiveSessionId(id)
    applySessionTabPolicy(id)
  }, [applySessionTabPolicy, ensureSessionLoaded])
  switchSessionRef.current = handleSwitchSession

  const handleOpenBot = useCallback((botId: string) => {
    setActiveBotId(botId)
    setCenterView('bots')
  }, [])

  const handleOpenBotSession = useCallback(async (botId: string, sessionId: string) => {
    const seq = ++switchSeqRef.current
    await ensureSessionLoaded(sessionId)
    if (switchSeqRef.current !== seq) return
    setActiveBotId(botId)
    setActiveSessionId(sessionId)
    applySessionTabPolicy(sessionId)
    setCenterView('terminal')
  }, [applySessionTabPolicy, ensureSessionLoaded])

  const restartBotChat = useCallback((botId: string) => {
    window.api.ai.destroy(botId)
    aiStore.clearSession(botId)
    draftStore.clear(botId)
    botsStore.resetConversation(botId)
    setBotSessionNonce(v => v + 1)
  }, [])

  const handleSaveBot = useCallback((draft: BotDraft) => {
    if (!botModal) return
    if (botModal.bot) {
      const prev = botModal.bot
      botsStore.update(prev.id, draft)
      if (prev.kind !== draft.kind || prev.cwd !== draft.cwd) restartBotChat(prev.id)
      return
    }
    const created = botsStore.create(draft)
    setActiveBotId(created.id)
    setCenterView('bots')
  }, [botModal, restartBotChat])

  const handleDeleteBot = useCallback((bot: Bot) => {
    window.api.ai.destroy(bot.id)
    aiStore.clearSession(bot.id)
    draftStore.clear(bot.id)
    botsStore.remove(bot.id)
    if (activeBotRef.current?.id === bot.id) {
      setActiveBotId(null)
      setCenterView('terminal')
    }
  }, [])

  openTargetRef.current = (id: string) => {
    const bot = botsStore.getBot(id)
    if (bot) {
      handleOpenBot(id)
    } else {
      void handleSwitchSession(id)
    }
  }

  // session hover 弹窗点某轮：切到该会话 → 回对话视图 → 滚到该轮（等 React 提交后再量 rect）
  const handleRevealUserTurn = useCallback((sessionId: string, turnIdx: number) => {
    const reveal = () => {
      setCenterView('terminal')
      setTimeout(() => aiTabRefs.current[sessionId]?.revealTurnIndex(turnIdx), 0)
    }
    if (sessionId !== activeSessionIdRef.current) void handleSwitchSession(sessionId).then(reveal)
    else reveal()
  }, [handleSwitchSession])

  // Execute a custom command — sends to AI input in GUI mode, terminal otherwise
  const handleExecuteCommand = useCallback((command: string) => {
    if (!activeSessionId) return
    const normalized = command.replace(/\r\n/g, '\n')
    const mode = sessions.find(s => s.id === activeSessionId)?.kind
    if (mode === 'gui') {
      aiTabRefs.current[activeSessionId]?.setValue(normalized)
      aiTabRefs.current[activeSessionId]?.focus()
    } else {
      window.api.terminal.write(activeSessionId, normalized.replace(/\n/g, '\r'))
      applySessionTabPolicy(activeSessionId)
      setTimeout(() => terminalRefs.current[activeSessionId]?.focus(), 0)
    }
  }, [activeSessionId, sessions, applySessionTabPolicy])

  const handleCloneWithInit = useCallback(async (sessionId: string, cwd: string, shell: string | undefined, command: string) => {
    try {
      const session = await window.api.terminal.create({ cwd, shell, initCommand: command })
      const parent = sessionsRef.current.find(s => s.id === sessionId)
      const tab: SessionTab = { ...session, kind: 'terminal', loaded: true, emoji: parent?.emoji ?? resolveDefaultIcon(!!parent?.sshHostId), ...(parent?.sshHostId ? { sshHostId: parent.sshHostId } : {}) }
      setSessions(prev => {
        const parentIndex = prev.findIndex(s => s.id === sessionId)
        if (parentIndex === -1) return [...prev, tab]
        const next = [...prev]
        next.splice(parentIndex + 1, 0, tab)
        return next
      })
      setActiveSessionId(session.id)
      applySessionTabPolicy(session.id)
    } catch (err) {
      console.error('Failed to clone with init:', err)
    }
  }, [applySessionTabPolicy])

  const handleInitCommand = useCallback(async (command: string) => {
    const activeSession = sessions.find(s => s.id === activeSessionId)
    if (!activeSession) return
    await handleCloneWithInit(activeSession.id, activeSession.cwd, activeSession.shell, command)
  }, [activeSessionId, sessions, handleCloneWithInit])

  // Close a terminal session core
  const closeSessionCore = useCallback(async (id: string) => {
    const closingSsh = sessions.find(s => s.id === id)?.sshConnectionId
    if (closingSsh && !sessions.some(s => s.id !== id && s.sshConnectionId === closingSsh)) {
      window.api.ssh.disconnect(closingSsh).catch(() => {})
    }
    const twinId = splitTwins[id]
    cancelPipe(id)
    if (twinId) cancelPipe(twinId)
    await window.api.terminal.close(id)
    if (twinId) await window.api.terminal.close(twinId)
    if (twinId) delete terminalRefs.current[twinId]
    // 清理 terminalRefs / aiTabRefs 中已关闭 session 的 handle 引用
    delete terminalRefs.current[id]
    delete aiTabRefs.current[id]
    setSessions(prev => prev.filter(s => s.id !== id))
    // 关掉组内最后一个会话：保留空组卡（位置由 groupOrder 决定）
    const closing = sessions.find(s => s.id === id)
    if (closing && !isSshSession(closing)) {
      const key = sessionGroupKey(closing)
      if (!sessions.some(s => s.id !== id && sessionGroupKey(s) === key)) cwdStore.keepEmptyGroup(key)
    }
    if (twinId) setSplitTwins(prev => { const n = { ...prev }; delete n[id]; return n })
    if (twinId) setSplitRatios(prev => { const n = { ...prev }; delete n[id]; return n })
    // 清理该 session 的命令历史和 agent 状态
    setCommandHistory(prev => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    setTerminalBusy(prev => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    setProgramStatus(prev => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
    setAiBusy(prev => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    // 清理该 session 的全部右侧终端
    const rightTerms = rightTerminalSessions[id]
    if (rightTerms && rightTerms.length > 0) {
      Promise.all(rightTerms.flatMap(tab => tab.terminals).map(t => window.api.terminal.close(t.id)))
      setRightTerminalSessions(prev => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      setActiveAuxIndex(prev => {
        const next = { ...prev }
        delete next[id]
        return next
      })
    }
    // 清理该 session 的 AI 子进程 + renderer 单例 store 中的状态(消除残骸)
    window.api.ai.destroy(id)
    aiStore.clearSession(id)
    draftStore.clear(id)
    // 图打开的那个会话被关掉：不留下指向已死会话的 graphOpenFor（否则右栏 overlay 判定会一直为真）
    setGraphOpenFor(prev => (prev === id ? null : prev))
    if (activeSessionId === id) {
      const remaining = sessions.filter(s => s.id !== id)
      setActiveSessionId(remaining.length > 0 ? remaining[0].id : null)
    }
  }, [activeSessionId, sessions, rightTerminalSessions, splitTwins, setSplitTwins, setSplitRatios])

  // busy / 定时任务会话关闭需二次确认
  const [busyCloseAsk, setBusyCloseAsk] = useState<{ id: string; busy: boolean; sched: boolean } | null>(null)

  const proceedCloseSession = useCallback(async (id: string) => {
    await closeSessionCore(id)
  }, [closeSessionCore])

  const handleCloseSession = useCallback(async (id: string) => {
    const busy = terminalBusyRef.current[id] || aiBusyRef.current[id]
    const sched = hasSchedTask(id)
    if (busy || sched) {
      setBusyCloseAsk({ id, busy: !!busy, sched })
      return
    }
    await proceedCloseSession(id)
  }, [proceedCloseSession])

  // 关闭工作区：逐个关闭组内全部会话（已在「关闭工作区」弹窗确认，不再逐个弹 busy 确认）
  const handleCloseGroupSessions = useCallback(async (cwd: string) => {
    const ids = sessionsRef.current.filter(s => sessionGroupKey(s) === cwd).map(s => s.id)
    if (ids.length === 0) return
    for (const id of ids) {
      await closeSessionCore(id)
    }
    cwdStore.removeGroup(cwd)
    setActiveSessionId(prev => {
      if (!prev || !ids.includes(prev)) return prev
      const rest = sessionsRef.current.filter(s => !ids.includes(s.id))
      return rest.length > 0 ? rest[0].id : null
    })
  }, [closeSessionCore])

  const confirmBusyClose = useCallback(async () => {
    if (!busyCloseAsk) return
    const sid = busyCloseAsk.id
    setBusyCloseAsk(null)
    await proceedCloseSession(sid)
  }, [busyCloseAsk, proceedCloseSession])

  useEffect(() => {
    if (!busyCloseAsk) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      setBusyCloseAsk(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busyCloseAsk])

  // 组拖拽：索引对应面板展示组序（含空组），只改组序，不碰会话数组
  const handleReorderGroup = useCallback((fromGroupIdx: number, toGroupIdx: number) => {
    const full = effectiveGroupOrder.slice()
    const [moved] = full.splice(fromGroupIdx, 1)
    if (!moved) return
    full.splice(toGroupIdx, 0, moved)
    cwdStore.setGroupOrder(full)
  }, [effectiveGroupOrder])

  // 组内拖拽：只调整 sessions 数组内两项的相对位置，组序不受影响
  const handleReorderSessionInGroup = useCallback((sessionId: string, targetSessionId: string, before: boolean) => {
    setSessions(prev => {
      const moved = prev.find(s => s.id === sessionId)
      const target = prev.find(s => s.id === targetSessionId)
      if (!moved || !target || moved === target || sessionGroupKey(moved) !== sessionGroupKey(target)) return prev
      const next = prev.filter(s => s !== moved)
      const ti = next.indexOf(target)
      next.splice(before ? ti : ti + 1, 0, moved)
      return next
    })
  }, [])

  // 整理排序键：最近一次回复完成时间（running 视为最新），与列表右侧显示的空闲时长同源
  const sessionActivityAt = useCallback((s: SessionTab) => (
    agentStatus[s.id] === 'running' ? Number.MAX_SAFE_INTEGER : (idleSinceMap[s.id] ?? s.createdAt)
  ), [agentStatus, idleSinceMap])
  // 空白处整理：各组清理默认命名会话并按最近回复时间倒序；整理后无会话的 cwd 排到最后，其余组相对顺序不变
  const handleTidyAllSessions = useCallback(async () => {
    const all = sessionsRef.current
    const idSet = new Set(
      all
        .filter(s => isDefaultSessionName(s.name) && !manuallyRenamedRef.current.has(s.id) && !hasSchedTask(s.id))
        .map(s => s.id),
    )
    for (const id of idSet) await closeSessionCore(id)
    const present = new Set(all.filter(s => !idSet.has(s.id)).map(sessionGroupKey))
    const empty = effectiveGroupOrder.filter(k => !present.has(k))
    const extras = [...present].filter(k => !effectiveGroupOrder.includes(k))
    const nextOrder = [...effectiveGroupOrder.filter(k => present.has(k)), ...extras, ...empty]
    for (const k of empty) cwdStore.keepEmptyGroup(k)
    setSessions(prev => {
      const grouped = new Map<string, SessionTab[]>()
      for (const s of prev) {
        if (idSet.has(s.id)) continue
        const key = sessionGroupKey(s)
        if (!grouped.has(key)) grouped.set(key, [])
        grouped.get(key)!.push(s)
      }
      for (const group of grouped.values()) group.sort((a, b) => sessionActivityAt(b) - sessionActivityAt(a))
      const ordered = [...grouped.keys()].sort((a, b) => nextOrder.indexOf(a) - nextOrder.indexOf(b))
      return ordered.flatMap(k => grouped.get(k)!)
    })
    cwdStore.setGroupOrder(nextOrder)
    const counts = new Map<string, number>()
    for (const s of all) {
      if (idSet.has(s.id) || isSshSession(s)) continue
      const key = sessionGroupKey(s)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const limited = [...counts.entries()].filter(([, n]) => n > GROUP_TIDY_LIMIT).map(([k]) => k)
    if (idSet.size !== 0) {
      setActiveSessionId(prev => {
        if (!prev || !idSet.has(prev)) return prev
        const rest = all.filter(s => !idSet.has(s.id))
        return rest.length > 0 ? rest[0].id : null
      })
    }
    return limited
  }, [closeSessionCore, effectiveGroupOrder, sessionActivityAt])

  const handleTidyOthers = useCallback((emptyCwds: string[]) => {
    for (const cwd of emptyCwds) cwdStore.removeGroup(cwd)
    setSessions(prev => {
      const ssh = prev.filter(isSshSession).sort((a, b) => sessionActivityAt(b) - sessionActivityAt(a))
      let i = 0
      return prev.map(s => (isSshSession(s) ? ssh[i++] : s))
    })
  }, [sessionActivityAt])

  // Set session row-icon emoji (undefined = type icon), stored on SessionTab
  const handleSetSessionEmoji = useCallback((id: string, emoji?: string) => {
    setSessions(prev => prev.some(s => s.id === id) ? prev.map(s => s.id === id ? { ...s, emoji: emoji || undefined } : s) : prev)
  }, [])

  // Rename a terminal session
  const handleRenameSession = useCallback(async (id: string, newName: string) => {
    const oldSession = sessionsRef.current.find(s => s.id === id)
    if (oldSession && oldSession.name !== newName) {
      manuallyRenamedRef.current.add(id)
    }
    await applyRename(id, newName)
  }, [applyRename])

  // Handle panel resizing
  const handleRightResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsDragging(true)
    const startX = e.clientX
    const startWidth = rightPanelWidth

    const onMouseMove = (ev: MouseEvent) => {
      const delta = startX - ev.clientX
      const maxWidth = Math.max(RIGHT_PANEL_MIN_W, window.innerWidth - 240)
      const newWidth = Math.max(RIGHT_PANEL_MIN_W, Math.min(maxWidth, startWidth + delta))
      setRightPanelWidth(newWidth)
    }

    const onMouseUp = () => {
      setIsDragging(false)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [rightPanelWidth, setRightPanelWidth])

  // 分界线按钮：窄栏一键拉宽 / 宽栏一键回默认窄栏
  const handleToggleRightWidth = useCallback(() => {
    if (rightPanelWidth >= PANEL_TAB_RAIL_MIN_W) {
      setRightPanelWidth(RIGHT_PANEL_DEFAULT_W)
    } else {
      setRightPanelWidth(Math.min(RIGHT_PANEL_EXPAND_W, Math.max(RIGHT_PANEL_MIN_W, window.innerWidth - 240)))
    }
  }, [rightPanelWidth, setRightPanelWidth])

  const handleLeftResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsDragging(true)
    const startX = e.clientX
    const startWidth = leftPanelWidth

    const onMouseMove = (ev: MouseEvent) => {
      const delta = ev.clientX - startX
      const newWidth = Math.max(150, Math.min(400, startWidth + delta))
      setLeftPanelWidth(newWidth)
    }

    const onMouseUp = () => {
      setIsDragging(false)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [leftPanelWidth])

  // webview guest 进程会吞掉滑过其区域的 mousemove，拖宽期间冻结指针事件否则分隔条拖不动
  useEffect(() => {
    if (isDragging) document.body.classList.add('panel-dragging')
    else document.body.classList.remove('panel-dragging')
    return () => document.body.classList.remove('panel-dragging')
  }, [isDragging])

  const handleFileSelect = useCallback((filePath: string, isStaged: boolean, commitHash: string | undefined, resolvedFullPath: string | undefined, gitStats: { additions: number; deletions: number }) => {
    const fullPath = resolvedFullPath || (activeSessionCwd ? `${activeSessionCwd}/${filePath}` : filePath)
    openFileView(fullPath, { mode: 'diff', relPath: filePath, git: { isStaged, commitHash, gitStats } })
  }, [activeSessionCwd, openFileView])

  const handleDiffScroll = useCallback((delta: number) => {
    setDiffScrollTrigger(prev => prev + delta)
  }, [])

  const handleHunkNav = useCallback(() => {
    setDiffHunkNavTrigger(prev => prev + 1)
  }, [])

  const handleNavigateToFile = useCallback((filePath: string) => {
    setNavigateToFilePayload({ trigger: Date.now(), filePath })
  }, [])

  // 浏览器停靠期间临时加宽的右栏，关闭/移回中栏时还原本来的宽度（回到记录时的 cwd，避免串到别的 cwd）
  const restoreBrowserDockWidth = useCallback(() => {
    const prev = browserDockPrevWidth.current
    browserDockPrevWidth.current = null
    if (!prev) return
    setRightPanelWidthByCwd(m => {
      const cur = m[prev.key] ?? RIGHT_PANEL_DEFAULT_W
      if (cur === prev.width) return m
      return { ...m, [prev.key]: prev.width }
    })
  }, [])

  const handleCloseBrowser = useCallback(() => {
    browserDockedRef.current = false
    setBrowserDocked(false)
    browserOwnerRef.current = null
    setBrowserOwner(null)
    restoreBrowserDockWidth()
    setCenterView(activeBotRef.current ? 'bots' : 'terminal')
  }, [restoreBrowserDockWidth])

  useEffect(() => {
    if (!browserOwner) return
    if (browserOwner.startsWith('bot:')) {
      if (bots.some(b => `bot:${b.id}` === browserOwner)) return
    } else if (sessions.some(s => s.cwd === browserOwner)) return
    browserOwnerRef.current = null
    setBrowserOwner(null)
    browserDockedRef.current = false
    setBrowserDocked(false)
  }, [sessions, bots, browserOwner])

  const handleToggleBrowserDock = useCallback(() => {
    const next = !browserDockedRef.current
    browserDockedRef.current = next
    setBrowserDocked(next)
    if (next) {
      if (centerViewRef.current === 'browser') setCenterView(activeBotRef.current ? 'bots' : 'terminal')
      setBrowserDockNonce(n => n + 1)
    } else {
      restoreBrowserDockWidth()
      setCenterView('browser')
    }
  }, [restoreBrowserDockWidth])

  // 打开网页调试：默认跟随右栏模式（宽栏则落右栏覆盖 Nga tab，否则落中栏），之后仍可在浏览器内手动切换停靠
  const handleOpenWebDebug = useCallback(() => {
    const owner = activeBrowserOwnerRef.current
    browserOwnerRef.current = owner
    setBrowserOwner(owner)
    if (browserDockedRef.current) {
      setBrowserDockNonce(n => n + 1)
      return
    }
    if (isRightPanelWide(rightPanelCollapsed, rightPanelWidth) && owner) {
      if (centerViewRef.current === 'browser') setCenterView(activeBotRef.current ? 'bots' : 'terminal')
      browserDockedRef.current = true
      setBrowserDocked(true)
      setBrowserDockNonce(n => n + 1)
      return
    }
    setCenterView('browser')
  }, [activeSessionCwd, rightPanelCollapsed, rightPanelWidth])

  // Nga 内置浏览器入口：不受右栏模式影响，直接停靠右栏并加宽右栏
  const handleOpenBrowserRight = useCallback(() => {
    const owner = activeBrowserOwnerRef.current
    browserOwnerRef.current = owner
    setBrowserOwner(owner)
    if (centerViewRef.current === 'browser') setCenterView(activeBotRef.current ? 'bots' : 'terminal')
    browserDockedRef.current = true
    setBrowserDocked(true)
    if (browserDockPrevWidth.current === null) {
      browserDockPrevWidth.current = { key: rightPanelWidthKey, width: rightPanelWidth }
      const leftW = leftPanelCollapsed ? 0 : leftPanelWidth + 1
      const maxW = window.innerWidth - leftW - BROWSER_DOCK_MIN_CENTER_W - 1
      setRightPanelWidth(Math.max(RIGHT_PANEL_DEFAULT_W, Math.min(BROWSER_DOCK_W, maxW)))
    }
    setBrowserDockNonce(n => n + 1)
  }, [activeSessionCwd, rightPanelWidth, rightPanelWidthKey, leftPanelWidth, leftPanelCollapsed, setRightPanelWidth])

  useEffect(() => {
    const handler = window.api.onBrowserOpen((data) => {
      if (data?.url) setBrowserStartUrl(data.url)
      if (rightPanelCollapsed) {
        window.resizeBy(rightPanelWidth + 1, 0)
        setRightPanelCollapsed(false)
      }
      handleOpenBrowserRight()
    })
    return () => window.api.removeBrowserOpenListener(handler)
  }, [handleOpenBrowserRight, rightPanelCollapsed, rightPanelWidth])

  const handleRefreshGit = useCallback(async () => {
    setGitRefreshKey(k => k + 1)
  }, [])

  const handleOutlineNavigate = useCallback((line: number, headingName?: string) => {
    const at = activeTabRef.current
    if (at?.kind === 'diff') {
      updateTab(at.id, { lineNumber: line, jumpNonce: (at.jumpNonce ?? 0) + 1 } as Partial<FileTabState>)
    } else if (at?.kind === 'markdown' && headingName) {
      setMdScrollHeading(headingName)
    }
  }, [updateTab])

  const handleAnnotationTrigger = useCallback((start: number, end: number) => {
    const fp = activeTabRef.current?.fullPath
    if (!fp) return
    const rel = toRelPath(fp, activeSessionCwd)
    window.dispatchEvent(new CustomEvent(ADD_ANNOTATION_EVENT, { detail: { rel, start, end } }))
  }, [activeSessionCwd])

  const handleAnnotateFileTab = useCallback((fullPath: string) => {
    if (!fullPath) return
    window.dispatchEvent(new CustomEvent(ADD_ANNOTATION_EVENT, { detail: { rel: toRelPath(fullPath, activeSessionCwd) } }))
  }, [activeSessionCwd])

  const [mdScrollHeading, setMdScrollHeading] = useState<string | undefined>(undefined)

  // 处理从中间终端点击文件路径打开文件
  const handleOpenFileFromTerminal = useCallback((fullPath: string, lineNumber?: number) => {
    openFileView(fullPath, { lineNumber })
  }, [openFileView])

  // 处理从右侧终端点击文件路径打开文件
  const handleOpenFileFromRightTerminal = useCallback((fullPath: string, lineNumber?: number) => {
    openFileView(fullPath, { lineNumber })
  }, [openFileView])

  // 创建右侧终端（每个 session 独立，可多个 tab，append 后自动切到新 tab）
  const handleCreateRightTerminal = useCallback(async (sessionId: string, cwdOverride?: string, launchCommand?: string) => {
    const session = sessions.find(s => s.id === sessionId)
    const cwd = cwdOverride || session?.cwd
    if (!cwd) return
    try {
      const shell = getAuxShellType()
      const term = await window.api.terminal.create({ cwd, shell })
      const prevLen = rightTerminalSessions[sessionId]?.length ?? 0
      const newTab: AuxTerminalTab = { id: term.id, terminals: [term], sizes: [1], launchCommand }
      setRightTerminalSessions(prev => ({
        ...prev,
        [sessionId]: [...(prev[sessionId] || []), newTab]
      }))
      setActiveAuxIndex(prev => ({ ...prev, [sessionId]: prevLen }))
    } catch (err) {
      console.error('Failed to create right terminal:', err)
    }
  }, [sessions, rightTerminalSessions])

  // 关闭该 session 全部右侧终端（worktree 切换/返回用）
  const handleCloseRightTerminal = useCallback(async (sessionId: string) => {
    const tabs = rightTerminalSessions[sessionId]
    if (!tabs || tabs.length === 0) return
    await Promise.all(tabs.flatMap(tab => tab.terminals).map(t => window.api.terminal.close(t.id)))
    setRightTerminalSessions(prev => {
      const next = { ...prev }
      delete next[sessionId]
      return next
    })
    setActiveAuxIndex(prev => {
      const next = { ...prev }
      delete next[sessionId]
      return next
    })
  }, [rightTerminalSessions])

  // 关闭单个 aux terminal tab（含其全部 terminals）
  const handleCloseAuxTerminal = useCallback(async (sessionId: string, tabId: string) => {
    const tabs = rightTerminalSessions[sessionId]
    if (!tabs) return
    const idx = tabs.findIndex(t => t.id === tabId)
    if (idx === -1) return
    const tab = tabs[idx]
    await Promise.all(tab.terminals.map(t => window.api.terminal.close(t.id)))
    setRightTerminalSessions(prev => {
      const arr = prev[sessionId] || []
      const filtered = arr.filter(t => t.id !== tabId)
      const next = { ...prev }
      if (filtered.length === 0) delete next[sessionId]
      else next[sessionId] = filtered
      return next
    })
    setActiveAuxIndex(prev => {
      const oldLen = (rightTerminalSessions[sessionId] || []).length
      const newLen = oldLen - 1
      if (newLen <= 0) {
        const next = { ...prev }
        delete next[sessionId]
        return next
      }
      const cur = prev[sessionId] ?? 0
      const nextIdx = Math.min(Math.max(cur - (idx < cur ? 1 : 0), 0), newLen - 1)
      return { ...prev, [sessionId]: nextIdx }
    })
  }, [rightTerminalSessions])

  // 分屏向下新增：当前 tab 加一个 terminal（最多 3 个）
  const handleSplitAuxTerminal = useCallback(async (sessionId: string, tabIndex: number) => {
    const tabs = rightTerminalSessions[sessionId]
    const tab = tabs?.[tabIndex]
    if (!tab || tab.terminals.length >= 3) return
    const cwd = tab.terminals[0]?.cwd
    if (!cwd) return
    try {
      const shell = getAuxShellType()
      const term = await window.api.terminal.create({ cwd, shell })
      setRightTerminalSessions(prev => {
        const arr = prev[sessionId] || []
        const next = arr.map((t, i) => i === tabIndex
          ? { ...t, terminals: [...t.terminals, term], sizes: Array(t.terminals.length + 1).fill(1) }
          : t)
        return { ...prev, [sessionId]: next }
      })
      setActiveAuxIndex(prev => ({ ...prev, [sessionId]: tabIndex }))
    } catch (err) {
      console.error('Failed to split aux terminal:', err)
    }
  }, [rightTerminalSessions])

  // 拖拽调整分屏比例
  const handleResizeAuxSplit = useCallback((sessionId: string, tabId: string, sizes: number[]) => {
    setRightTerminalSessions(prev => {
      const arr = prev[sessionId] || []
      const next = arr.map(t => t.id === tabId ? { ...t, sizes } : t)
      return { ...prev, [sessionId]: next }
    })
  }, [])

  // 切换 aux terminal active tab
  const handleSelectAuxTab = useCallback((sessionId: string, index: number) => {
    setActiveAuxIndex(prev => ({ ...prev, [sessionId]: index }))
  }, [])

  // 处理从搜索面板打开文件（md/image 预览，其余编辑）
  const handleOpenFileFromSearch = useCallback((fullPath: string, lineNumber?: number) => {
    openFileView(fullPath, { lineNumber })
  }, [openFileView])

  // AI 工具卡：文件编辑类工具的链接默认打开 diff 视图
  const handleOpenFileFromAiTab = useCallback((fullPath: string, lineNumber?: number, mode?: OpenFileMode) => {
    openFileView(fullPath, { lineNumber, mode })
  }, [openFileView])

  // 搜索结果点击打开：即使 md 也默认进编辑模式，区别于最近文件 / AI 链接 / callgraph（md 预览）。
  // 想看渲染预览可按 Ctrl+L（view.togglePreview：diff(md) ↔ markdown）。
  const handleOpenSearchResult = useCallback((fullPath: string, lineNumber?: number) => {
    openFileView(fullPath, { mode: 'edit', lineNumber })
  }, [openFileView])

  // 处理从「最近文件」栏点击打开文件 — 复用 search 打开逻辑（含 markdown 预览 + 行号定位 + 记录）
  const handleOpenRecentFile = useCallback((fullPath: string, lineNumber?: number) => {
    handleOpenFileFromSearch(fullPath, lineNumber)
  }, [handleOpenFileFromSearch])

  // 处理从文件浏览器打开文件 — 默认 edit 模式（铅笔入口可带行号定位）
  const handleOpenFileFromExplorer = useCallback((fullPath: string, lineNumber?: number) => {
    openFileView(fullPath, { mode: 'edit', lineNumber })
  }, [openFileView])

  const openCompareTab = useCallback(async (baseTab: DiffFileTab, compareFullPath: string, contentOverride?: string) => {
    let compareContent: string
    if (contentOverride !== undefined) {
      compareContent = contentOverride
    } else {
      const compareResult = await window.api.file.readWithEncoding(compareFullPath)
      compareContent = compareResult.error ? '' : (compareResult.content || '')
    }
    openFileView(baseTab.fullPath, {
      mode: 'diff',
      relPath: baseTab.filePath,
      compare: { content: compareContent, path: compareFullPath },
      record: false,
    })
  }, [openFileView])

  const handleCompareWithCurrent = useCallback(async (compareFullPath: string) => {
    const at = activeTabRef.current
    if (!(at?.kind === 'diff' && at.defaultEdit && !at.compareOriginalPath)) return
    await openCompareTab(at, compareFullPath)
  }, [openCompareTab])

  // pi 历史恢复：新会话按 pi 后端建，resumeSessionId = pi 会话 id（主进程 --session 续聊 + 历史回放）
  const handleResumePiHistory = useCallback(async (piSessionId: string, cwd: string, name: string, botId?: string, activate = true) => {
    try {
      setIsOpening(true)
      const session = makeLocalSession(cwd, { name: name || undefined })
      addSessionRecord({ ...session, kind: 'gui', aiBackend: 'pi', resumeSessionId: piSessionId, resumeCwd: cwd, loaded: true, ...(botId ? { botId } : {}) }, null, activate)
      return session.id
    } catch (err) {
      console.error('Failed to resume pi history:', err)
      return null
    } finally {
      setIsOpening(false)
    }
  }, [addSessionRecord])

  const handleResumeClaudeHistory = useCallback(async (historySessionId: string, cwd: string, name: string, mode: 'tui' | 'gui', botId?: string, activate = true) => {
    try {
      setIsOpening(true)
      if (mode === 'tui') {
        const shell = getMainShellType()
        let initCommand: string | undefined
        const { cliCommand, configDir } = readAiCliConfig()
        const bin = cliCommand || 'claude'
        const isPosix = shell === 'bash' || shell === 'sh' || shell === 'zsh' || shell === 'gitbash'
        const binPart = bin.includes(' ') ? (shell === 'cmd' ? `"${bin}"` : isPosix ? `'${bin}'` : `& '${bin}'`) : bin
        const base = `${binPart} --resume ${historySessionId}`
        // Bare names (.opencc) resolve to ~/.opencc so the tui launch and the gui history
        // lookup agree on the same config dir. Always resolve (fallback included) and pin
        // it via env var so the resumed tui reads the same dir the gui listed sessions from.
        const resolvedConfigDir = await window.api.ai.resolveConfigDir(configDir || undefined)
        initCommand = !resolvedConfigDir ? base
          : shell === 'cmd' ? `set "CLAUDE_CONFIG_DIR=${resolvedConfigDir}" && ${base}`
          : isPosix ? `CLAUDE_CONFIG_DIR='${resolvedConfigDir}' ${base}`
          : `$env:CLAUDE_CONFIG_DIR='${resolvedConfigDir}'; ${base}`
        const session = await window.api.terminal.create({ cwd, shell, name: name || undefined, initCommand })
        addSessionRecord({ ...session, kind: 'terminal', loaded: true, ...(botId ? { botId } : {}) }, null, activate)
        return session.id
      } else {
        const session: SessionTab = {
          ...makeLocalSession(cwd, { name: name || undefined }),
          kind: 'gui',
          resumeSessionId: historySessionId,
          resumeCwd: cwd,
          loaded: true,
          ...(botId ? { botId } : {}),
        }
        addSessionRecord(session, null, activate)
        const resumeResult = await aiStore.resumeSession(session.id, historySessionId, cwd, { autoApprove: false, permissionMode: 'bypassPermissions', name })
        if (resumeResult.cwd && resumeResult.cwd !== cwd) {
          setSessions(prev => prev.map(s => s.id === session.id ? { ...s, cwd: resumeResult.cwd!, resumeCwd: resumeResult.cwd! } : s))
        }
        if (!resumeResult.resumed) {
          setSessions(prev => prev.map(s => s.id === session.id ? { ...s, resumeSessionId: undefined, resumeCwd: undefined } : s))
        }
        return session.id
      }
    } catch (err) {
      console.error('Failed to resume claude history:', err)
      return null
    } finally {
      setIsOpening(false)
    }
  }, [addSessionRecord])

  const handleBackgroundRestoreSession = useCallback(async (info: BotSessionRestoreInfo) => {
    if (info.backend === 'pi') await handleResumePiHistory(info.resumeSessionId, info.cwd, info.name, undefined, false)
    else await handleResumeClaudeHistory(info.resumeSessionId, info.cwd, info.name, 'gui', undefined, false)
  }, [handleResumeClaudeHistory, handleResumePiHistory])

  const controlHandlersRef = useRef<Record<string, (args: any) => any>>({})
  controlHandlersRef.current = {
    listThemes: () => THEMES.map(t => ({ id: t.id, label: t.label })),
    setTheme: ({ id }: any) => {
      const q = String(id || '').trim().toLowerCase()
      const theme = THEMES.find(t => t.id.toLowerCase() === q || t.label.toLowerCase() === q)
      if (!theme) throw new Error(`unknown theme: ${id}`)
      setTheme(theme.id)
      return { ok: true, id: theme.id, label: theme.label }
    },
    snapshot: ({ botId }: any = {}) => {
      const id = String(botId || '')
      const allowed = (cwd: string) => !isCwdDisabledForBot(id, cwd)
      const visibleSessions = botId ? stableSessions.filter(s => allowed(sessionGroupKey(s))) : stableSessions
      const workspaces = botId ? effectiveGroupOrder.filter(cwd => allowed(cwd)) : effectiveGroupOrder
      const workspaceSet = new Set(workspaces)
      const dirEntry = (cwd: string) => ({
        cwd,
        name: cwd.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || cwd,
      })
      const seenRecent = new Set<string>()
      const recentDirs = cwdStore.getRecentDirs()
        .map(d => d.replace(/\\/g, '/').replace(/\/+$/, ''))
        .filter(d => {
          if (!d || (botId && !allowed(d)) || workspaceSet.has(d) || seenRecent.has(d)) return false
          seenRecent.add(d)
          return true
        })
        .map(dirEntry)
      return {
        sessions: visibleSessions.map(s => {
          const st = s.kind === 'gui' ? aiStore.getSessionState(s.id) : null
          const lastMsg = st?.messages.length ? st.messages[st.messages.length - 1].timestamp || 0 : 0
          return {
            id: s.id,
            name: s.name,
            cwd: s.cwd,
            kind: s.kind,
            botId: s.botId,
            backend: s.kind === 'gui' ? (s.aiBackend ?? 'claude') : 'term',
            resumeSessionId: s.resumeSessionId,
            resumeCwd: s.resumeCwd,
            branch: s.worktreeBranch,
            worktreePath: s.worktreePath,
            busy: !!(terminalBusyRef.current[s.id] || aiBusyRef.current[s.id]),
            waiting: !!st?.pendingPermission || agentStatus[s.id] === 'warn',
            lastAt: lastMsg || idleSinceMap[s.id] || s.createdAt,
            createdAt: s.createdAt,
          }
        }),
        configDir: readAiCliConfig().configDir,
        workspaces: workspaces.map(cwd => ({
          ...dirEntry(cwd),
          sessionCount: visibleSessions.filter(s => !isSshSession(s) && sessionGroupKey(s) === cwd).length,
        })),
        recentDirs,
      }
    },
    isCwdDisabled: ({ botId, cwd }: any) => isCwdDisabledForBot(String(botId || ''), String(cwd || '')),
    isSessionDisabled: ({ botId, sessionId }: any) => {
      const s = sessionsRef.current.find(x => x.id === String(sessionId || ''))
      return s ? isCwdDisabledForBot(String(botId || ''), sessionGroupKey(s)) : false
    },
    registerWait: ({ botId, sessionId, sessionName, events, prompt, once, origin }: any) => {
      const name = sessionName || sessionsRef.current.find(s => s.id === sessionId)?.name || sessionId
      registerWait({ botId, sessionId, sessionName: name, events, prompt, once, origin })
      return { ok: true }
    },
    listTriggers: ({ botId }: any) => {
      const bot = botsStore.getBot(String(botId || ''))
      if (!bot) throw new Error(`no such bot: ${botId}`)
      return { now: localTimeInfo(), automationPaused: !!bot.automationPaused, triggers: bot.triggers || [] }
    },
    createTrigger: ({ botId, trigger }: any) => {
      const created = createTriggerFromSpec(String(botId || ''), trigger || {}, sessionsRef.current.map(s => ({ id: s.id, name: s.name })))
      return { created, now: localTimeInfo() }
    },
    sendToSession: async ({ sessionId, text, botId }: any) => {
      const id = String(sessionId || '')
      const message = String(text || '')
      if (!id || !message.trim()) throw new Error('sessionId and text are required')
      const session = sessionsRef.current.find(s => s.id === id)
      if (!session) throw new Error(`no such session: ${id}`)
      if (session.kind !== 'gui') throw new Error(`not an AI session: ${id}`)
      const bot = botId ? botsStore.getBot(String(botId)) : undefined
      const res = await aiStore.deliverUserMessage(id, message, { kind: 'bot', label: bot?.name || 'Bot' })
      if (!res.ok) throw new Error(res.error || `failed to send to ${id}`)
      return { ok: true }
    },
    ensureSessionLoadedForBot: async ({ sessionId }: any) => {
      const id = String(sessionId || '')
      const session = sessionsRef.current.find(s => s.id === id)
      if (!session) return { found: false }
      if (!session.loaded) await ensureSessionLoaded(id)
      const cur = sessionsRef.current.find(s => s.id === id) || session
      return { found: true, kind: cur.kind, backend: cur.kind === 'gui' ? (cur.aiBackend || 'claude') : 'term' }
    },
    removeWait: ({ botId, sessionId }: any) => {
      removeWaitsForSession(String(botId || ''), String(sessionId || ''))
      return { ok: true }
    },
    removeSessionWaits: ({ sessionId }: any) => {
      for (const b of botsStore.getSnapshot()) removeWaitsForSession(b.id, String(sessionId || ''))
      return { ok: true }
    },
    createSession: async ({ cwd, name, prompt, worktree, requestedBy }: any) => {
      const target = String(cwd || activeSessionCwd || '')
      if (!target) throw new Error('cwd is required when no active workspace exists')
      if (requestedBy && isCwdDisabledForBot(String(requestedBy), target)) throw new Error(`workspace is disabled: ${target}`)
      const givenName = typeof name === 'string' ? name.trim() : ''
      const base = makeLocalSession(target, { name: givenName || undefined })
      const tab = makeAiSessionTab(base, 'gui')
      const withWorktree = {
        ...tab,
        ...(worktree ? { enableWorktree: true } : {}),
        ...(requestedBy ? { botId: String(requestedBy) } : {}),
      }
      addSessionRecord(withWorktree, null, false)
      if (givenName) manuallyRenamedRef.current.add(withWorktree.id)
      if (prompt) queuePendingSend(withWorktree.id, String(prompt))
      if (requestedBy) {
        registerWait({
          botId: String(requestedBy),
          sessionId: withWorktree.id,
          sessionName: name || String(prompt || '').split('\n')[0].trim().slice(0, 60) || withWorktree.id,
          once: true,
          origin: 'action',
        })
      }
      return { sessionId: withWorktree.id }
    },
    resumeHistory: async ({ historySessionId, cwd, name, prompt, requestedBy }: any) => {
      const target = String(cwd || '')
      if (!target) throw new Error('cwd is required')
      const botId = requestedBy ? String(requestedBy) : undefined
      if (botId && isCwdDisabledForBot(botId, target)) throw new Error(`workspace is disabled: ${target}`)
      const id = await handleResumeClaudeHistory(String(historySessionId), target, String(name || ''), 'gui', botId)
      if (!id) throw new Error('resume failed')
      if (prompt) queuePendingSend(id, String(prompt))
      if (requestedBy) {
        registerWait({
          botId: String(requestedBy),
          sessionId: id,
          sessionName: name || '',
          once: true,
          origin: 'action',
        })
      }
      return { sessionId: id }
    },
    closeSession: async ({ sessionId }: any) => {
      await closeSessionCore(String(sessionId))
      return { closed: sessionId }
    },
    listHistory: ({ cwd, configDir, botId }: any) => {
      if (botId && cwd && isCwdDisabledForBot(String(botId), String(cwd))) throw new Error(`workspace is disabled: ${cwd}`)
      return window.api.ai.listAllSessions(configDir, cwd)
    },
    openFile: ({ path, line }: any) => {
      openFileView(String(path), { mode: 'edit', lineNumber: line })
      return { ok: true }
    },
  }

  useEffect(() => {
    const handler = window.api.bot.onControl(async (req) => {
      try {
        const fn = controlHandlersRef.current[req.op]
        if (!fn) throw new Error(`unknown op: ${req.op}`)
        const result = await fn(req.args || {})
        window.api.bot.controlReply({ id: req.id, ok: true, result })
      } catch (e: any) {
        window.api.bot.controlReply({ id: req.id, ok: false, error: e?.message || String(e) })
      }
    })
    return () => window.api.bot.removeControlListener(handler)
  }, [])

  const handlePreviewMarkdown = useCallback((fullPath: string, _fileName: string) => {
    openFileView(fullPath, { mode: 'auto' })
  }, [openFileView])

  const handlePreviewImage = useCallback((fullPath: string, _fileName: string) => {
    openFileView(fullPath, { mode: 'auto' })
  }, [openFileView])

  // 无任何 cwd（含空组）才视为空应用，空组存在时左侧面板可见、可直接在该组新建
  const isWelcome = sessions.length === 0 && effectiveGroupOrder.length === 0

  const currentEditFilePath = activeTab?.kind === 'diff' && activeTab.defaultEdit && !activeTab.compareOriginalPath ? activeTab.fullPath : null

  const renderTab = useCallback((tab: FileTabState, isActive: boolean, headerLeading: ReactNode) => {
    if (tab.kind === 'diff') {
      const autoKind = autoViewKind(tab.fullPath)
      const openPreview = !tab.defaultEdit
        ? undefined
        : autoKind === 'markdown'
          ? () => openMarkdownPreview(tab)
          : autoKind === 'sheet' && isTextSheet(tab.fullPath)
            ? () => openSheetPreview(tab)
            : undefined
      return (
        <DiffViewer
          headerLeading={headerLeading}
          isActive={isActive}
          tabId={tab.id}
          getSnapshot={() => getTabSnapshot(tab.id)}
          onPushSnapshot={(s) => pushTabSnapshot(tab.id, s)}
          onRuntimeChange={(rt) => handleTabRuntime(tab.id, rt)}
          onViewModeChange={(m) => updateTab(tab.id, { viewMode: m })}
          viewMode={tab.viewMode}
          filePath={tab.filePath}
          fullPath={tab.fullPath}
          gitRoot={tab.gitRoot}
          isStaged={tab.isStaged}
          commitHash={tab.commitHash}
          lineNumber={tab.lineNumber}
          jumpNonce={tab.jumpNonce}
          revision={tab.revision}
          onDismiss={returnToBaseView}
          onOpenPreview={openPreview}
          onSaved={handleRefreshGit}
          defaultEdit={tab.defaultEdit}
          fontSize={editorFontSize}
          wordWrap={wordWrap}
          inlineDiff={inlineDiff}
          diffSplitRatio={diffSplitRatio}
          scrollTrigger={diffScrollTrigger}
          hunkNavTrigger={diffHunkNavTrigger}
          cursorRef={cursorRef}
          visibleLineRef={visibleLineRef}
          onOpenCallGraph={handleOpenCallGraphFromEditor}
          onOpenCallHierarchy={handleOpenCallHierarchy}
          onViewLineHistory={handleViewLineHistory}
          jumpCwd={activeSessionCwd ?? undefined}
          lspLangs={lspLangs}
          lspMultiDef={lspMultiDef}
          onJumpToFile={handleOpenFileFromSearch}
          compareOriginalContent={tab.compareOriginalContent}
          compareOriginalPath={tab.compareOriginalPath}
          onAnnotationTrigger={handleAnnotationTrigger}
          brushActive={brushActive}
          onOutlineNavigate={handleOutlineNavigate}
          onUnreadableChange={handleUnreadableChange}
        />
      )
    }
    if (tab.kind === 'markdown') {
      return (
        <MarkdownPreview
          headerLeading={headerLeading}
          tabId={tab.id}
          getSnapshot={() => getTabSnapshot(tab.id)}
          onPushSnapshot={(s) => pushTabSnapshot(tab.id, s)}
          onRuntimeChange={(rt) => handleTabRuntime(tab.id, rt)}
          fullPath={tab.fullPath}
          fileName={tab.fileName}
          onDismiss={returnToBaseView}
          onToggleEdit={() => openMarkdownInEditor(tab.fullPath)}
          scrollToHeading={mdScrollHeading}
          brushActive={brushActive}
          onOutlineNavigate={handleOutlineNavigate}
        />
      )
    }
    if (tab.kind === 'sheet') {
      return (
        <SheetPreview
          headerLeading={headerLeading}
          fullPath={tab.fullPath}
          fileName={tab.fileName}
          onDismiss={returnToBaseView}
          onToggleEdit={isTextSheet(tab.fullPath) ? () => openSheetInEditor(tab.fullPath) : undefined}
          onStats={(rows, cols) => updateTab(tab.id, { rowCount: rows, colCount: cols })}
          tabId={tab.id}
          getSnapshot={() => getTabSnapshot(tab.id)}
          onPushSnapshot={(s) => pushTabSnapshot(tab.id, s)}
          onRuntimeChange={(rt) => handleTabRuntime(tab.id, rt)}
        />
      )
    }
    if (tab.kind === 'pdf') {
      return (
        <PdfPreview
          headerLeading={headerLeading}
          fullPath={tab.fullPath}
          fileName={tab.fileName}
          onDismiss={returnToBaseView}
        />
      )
    }
    return (
      <ImagePreview
        headerLeading={headerLeading}
        fullPath={tab.fullPath}
        fileName={tab.fileName}
        onDismiss={returnToBaseView}
        brushActive={brushActive}
      />
    )
  }, [getTabSnapshot, pushTabSnapshot, handleTabRuntime, updateTab, requestCloseTabById, handleRefreshGit, editorFontSize, wordWrap, inlineDiff, diffSplitRatio, diffScrollTrigger, diffHunkNavTrigger, activeSessionCwd, lspLangs, lspMultiDef, handleOpenFileFromSearch, handleAnnotationTrigger, brushActive, handleOutlineNavigate, openMarkdownInEditor, openSheetInEditor, openSheetPreview, mdScrollHeading, handleUnreadableChange])

  const fileTabsNode = (
    <FileTabsView
      tabs={tabs}
      activeTabId={activeTabId}
      dirtyMap={tabDirtyMap}
      recentFiles={recentFiles}
      onActivate={activateTab}
      onAnnotateFile={handleAnnotateFileTab}
      brushActive={brushActive}
      onRequestClose={requestCloseTabById}
      onDismissView={returnToBaseView}
      onOpenRecent={handleOpenRecentFile}
      popoverGuardRef={tabPopoverGuardRef}
      renderTab={renderTab}
      t={t}
    />
  )

  // 网状图落右栏：props 都在 App 侧可得，只有「滚到该轮/就地发送」走 AiTab 句柄（消息态与滚动容器在那边）。
  // 刷新信号用 agentStatus（busy 边沿，等价于 AiTab 里的 busy?0:messages.length）+ branchRevision
  const graphDockSession = graphOpenFor ? sessions.find(s => s.id === graphOpenFor) : undefined
  const graphDockStatus = graphOpenFor ? agentStatus[graphOpenFor] || 'idle' : 'idle'
  const graphOnRight = overlayKind === 'graph' && overlayOnRight && graphOpenFor === activeSessionId
  const graphDockNode = graphOnRight && graphOpenFor && graphDockSession ? (
    <ConversationGraph
      sessionId={graphOpenFor}
      workspacePath={graphDockSession.cwd}
      isActive
      refreshSignal={`${graphDockStatus}:${branchRevision}:${graphSentTick}`}
      busy={graphDockStatus === 'running'}
      onForkSend={(node, text) => handleGraphForkSend(graphOpenFor, node, text)}
      onSendInThisSession={(text) => {
        setGraphSentTick(v => v + 1)
        aiTabRefs.current[graphOpenFor]?.sendText(text)
      }}
      onSendToBranch={async (claudeSessionId, cwd, text) => handleGraphSendToBranch(graphOpenFor, claudeSessionId, cwd, text)}
      onOpenBranch={(claudeSessionId, cwd) => handleGraphOpenBranch(graphOpenFor, claudeSessionId, cwd, true)}
      onRevealTurn={(content, occurrence) => aiTabRefs.current[graphOpenFor]?.revealTurn(content, occurrence)}
      onForkWorktree={graphDockSession.aiBackend === 'pi' ? undefined : (node) => handleGraphForkWorktree(graphOpenFor, node)}
    />
  ) : null

  const callGraphEl = callGraphFocalNode ? (
    <CallGraphOverlay
      focalNode={callGraphFocalNode.node}
      source={callGraphFocalNode.source}
      serverLabel={callGraphFocalNode.serverLabel}
      onClose={() => setCallGraphFocalNode(null)}
      onJumpToFile={(filePath, line) => {
        handleOpenFileFromSearch(resolveAbsPath(filePath, activeSessionCwd ?? undefined), line)
      }}
    />
  ) : null
  const callGraphDockedRight = !!callGraphEl && overlayOnRight && overlayKind === 'files'

  const rightOverlay = overlayOnRight ? (
    overlayKind === 'graph' ? graphDockNode : (
      <div className="flex-1 min-h-0 flex flex-col">
        {fileTabsNode}
        {callGraphDockedRight && (
          <>
            <div className="shrink-0 h-1 cursor-ns-resize bg-ide-border hover:bg-ide-accent/60 transition-colors" onMouseDown={handleCallGraphResizeStart} />
            <div className="shrink-0 border-t border-ide-border overflow-hidden flex flex-col" style={{ height: callGraphPanelH }}>
              {callGraphEl}
            </div>
          </>
        )}
      </div>
    )
  ) : null

  const hasBots = bots.length > 0
  const panelWide = (!isWelcome || !!activeBot) && rightPanelWidth >= PANEL_TAB_RAIL_MIN_W
  const leftPanelShown = (!isWelcome || hasBots) && !leftPanelCollapsed
  const rightPanelShown = (!isWelcome || !!activeBot) && !rightPanelCollapsed
  // 右面板宽栏时收紧中间卡片与右面板的间隙（原始宽度保持对称），并去掉中间栏边框使两栏融合
  // 右栏收起时中间栏就是最后一栏，右侧不再留缝（否则卡片右边空出 4px + 边框 + 圆角，贴窗口缘看着像缺口）
  // 左栏收起时中间栏是第一栏，左侧同样不留缝，否则卡片左缘的竖线与窗口左缘对不齐
  // 左栏可见时中间栏整体左移压住会话栏右缘（圆角缺口由会话栏底色补齐，见 globals.css .center-panel--flush-left）
  const centerFirst = (!isWelcome || hasBots) && leftPanelCollapsed
  const centerGapX = `${centerFirst ? '' : 'ml-1'} ${panelWide || !rightPanelShown ? 'mr-0' : 'mr-1'}`
  // 中间栏所有内容块同一套卡片：终端 / AiTab / 浏览器 / 文件（diff·md·图片）/ Bot
  const centerCardCls = `flex-1 ${centerGapX} border-2 border-ide-border rounded-lg overflow-hidden flex flex-col center-card`
  const callGraphDock = callGraphEl && !callGraphDockedRight ? (
    <>
      <div className={`${centerGapX} shrink-0 h-1 cursor-ns-resize bg-ide-border hover:bg-ide-accent/60 transition-colors`} onMouseDown={handleCallGraphResizeStart} />
      <div className={`${centerGapX} shrink-0 border-2 border-ide-border rounded-lg overflow-hidden flex flex-col center-card`} style={{ height: callGraphPanelH }}>
        {callGraphEl}
      </div>
    </>
  ) : null

  return (
    <div className="h-full w-full flex flex-col bg-ide-bg">
      {/* Title Bar — 34px 高于原生 WCO overlay(32px)：窗口非最大化时系统窗口边框会把 overlay 往下多压 1px，
          与 overlay 等高会把 .app__main 顶边那条分隔线正好盖掉（最大化无边框故正常）。
          pb-0.5 让内部内容盒仍是 32px，图标/按钮继续与原生窗控按钮居中对齐 */}
      <div className="titlebar-drag h-[34px] pb-0.5 bg-ide-sidebar flex items-center px-4 select-none shrink-0">
        <div className="flex items-center shrink-0 -ml-1">
          {(!isWelcome || hasBots) && leftPanelCollapsed && (
            <>
              <button
                className="no-drag w-6 h-6 -ml-1.5 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors shrink-0"
                onClick={handleToggleLeftPanel}
                title={t('Restore Sessions')}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="size-4">
                  <rect x="2.75" y="4.5" width="18.5" height="15" rx="4" />
                  <line x1="9.75" y1="4.5" x2="9.75" y2="19.5" />
                </svg>
              </button>
              <span className="w-px h-3.5 bg-ide-border shrink-0" />
            </>
          )}
          <div className="flex items-center -space-x-0.5 shrink-0">
          {/* 三个图标按 ink 视觉权重归一：16px 盒 + 各自 scale，实测面积 25/36/28、高度 13/13/12（圆的留大） */}
          <button
            className="no-drag w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors shrink-0"
            onClick={() => sessionPanelRef.current?.openAppearance()}
            title={t('Appearance')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <g transform="translate(1.92 1.92) scale(0.84)">
                <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
                <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
                <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
                <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
              </g>
            </svg>
          </button>
          <button
            className="no-drag w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors shrink-0"
            onClick={() => sessionPanelRef.current?.openCliConfig()}
            title={t('CLI Configuration')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <g transform="translate(0.96 0.96) scale(0.92)">
                <path d="M12 8V4H8" />
                <rect width="16" height="12" x="4" y="8" rx="2" />
                <path d="M2 14h2" />
                <path d="M20 14h2" />
                <path d="M15 13v2" />
                <path d="M9 13v2" />
              </g>
            </svg>
          </button>
          <button
            className="no-drag w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors shrink-0"
            onClick={() => sessionPanelRef.current?.openFileFilterRules()}
            title={t('File Filter Rules')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <g transform="translate(1.92 1.92) scale(0.84)">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
              </g>
            </svg>
          </button>
          </div>
        </div>
        <div className="flex-1" />
        {/* 右侧三个同左侧规格：17px 盒 + 各自 scale 归一墨量 */}
        <button
          className={`no-drag w-6 h-6 rounded flex items-center justify-center transition-colors shrink-0 ${showSearchDropdown ? 'text-ide-accent bg-ide-accent/10' : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'}`}
          style={{ marginRight: 16 }}
          onClick={openSearchDropdown}
          title={t('Search')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-[17px]">
            <g transform="translate(1.2 1.2) scale(0.9)">
              <circle cx="11" cy="11" r="8" />
              <line x1="17" y1="17" x2="22" y2="22" />
            </g>
          </svg>
        </button>
        <button
          className={`no-drag w-6 h-6 rounded flex items-center justify-center transition-colors shrink-0 ${browserVisible && (browserDocked || centerView === 'browser') ? 'text-ide-accent bg-ide-accent/10' : 'text-ide-text-muted hover:text-ide-text hover:bg-ide-hover'}`}
          style={{ marginRight: 16 }}
          onClick={handleOpenWebDebug}
          title={t('Web Debug')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-[17px]">
            <g transform="translate(1.8 1.8) scale(0.85)">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </g>
          </svg>
        </button>
        <button
          className="no-drag w-6 h-6 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors shrink-0"
          style={{ marginRight: 132 }}
          onClick={handleToggleRightPanel}
          title={rightPanelCollapsed ? t('Expand Panel') : t('Collapse Panel')}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="size-[17px]">
            <g transform="translate(0.96 0.96) scale(0.92)">
              <rect x="2.75" y="4.5" width="18.5" height="15" rx="4" />
              <line x1="14.25" y1="4.5" x2="14.25" y2="19.5" />
            </g>
          </svg>
        </button>
      </div>

      {/* Main Content - 3 Panels */}
      <div className="app__main flex flex-1 overflow-hidden border-t border-ide-border" style={{ cursor: isDragging ? 'col-resize' : 'default' }}>
        {/* Left Panel: Session + Outline */}
        <div className="shrink-0 flex flex-col relative" data-panel="left" style={{ width: leftPanelWidth, display: (isWelcome && !hasBots) || leftPanelCollapsed ? 'none' : undefined }}>
          {/* SessionPanel: always full height */}
          <div className="flex-1 overflow-hidden">
            <SessionPanel
              ref={sessionPanelRef}
              sessions={projectSessions}
              activeSessionId={activeBotId ? null : activeSessionId}
              onCreateSession={handleCreateSession}
            onCreateSshSession={handleCreateSshSession}
            onCreateSessionAt={handleCreateSessionAt}
            onCloneSession={handleCloneSession}
            onSplitSession={handleSplitSession}
            onSwitchSession={handleSwitchSession}
            onCloseSession={handleCloseSession}
            onRenameSession={handleRenameSession}
            onSetSessionEmoji={handleSetSessionEmoji}
            onReorderGroup={handleReorderGroup}
            onReorderSessionInGroup={handleReorderSessionInGroup}
            onTidyAllSessions={handleTidyAllSessions}
            onTidyOthers={handleTidyOthers}
            commandHistory={commandHistory}
            onRevealUserTurn={handleRevealUserTurn}
            agentStatus={agentStatus}
            idleSinceMap={idleSinceMap}
            programStatus={programStatus}
            sessionWorktreeNav={sessionWorktreeNav}
            onResetCache={handleResetCache}
            wordWrap={wordWrap}
            onToggleWordWrap={setWordWrap}
            cgEnabled={cgEnabled}
            onToggleCgEnabled={setCgEnabled}
            idleSound={idleSoundEnabled}
            onToggleIdleSound={setIdleSoundEnabled}
            lspLangs={lspLangs}
            onToggleLspLang={toggleLspLang}
            lspMultiDef={lspMultiDef}
            onSetLspMultiDef={setLspMultiDef}
            lspIdleKill={lspIdleKill}
            onToggleLspIdleKill={setLspIdleKill}
            forceDomRenderer={forceDomRenderer}
            onToggleForceDomRenderer={setForceDomRenderer}
            inlineDiff={inlineDiff}
            onToggleInlineDiff={setInlineDiff}
            diffSplitRatio={diffSplitRatio}
            onSetDiffSplitRatio={setDiffSplitRatio}
            capsuleTabs={capsuleTabs}
            onToggleCapsuleTabs={setCapsuleTabs}
            showAppInfo={showAppInfo}
            onToggleShowAppInfo={setShowAppInfo}
            terminalFontSize={terminalFontSize}
            editorFontSize={editorFontSize}
            onAdjustTerminalFontSize={(delta: number) => setTerminalFontSize(prev => Math.max(8, Math.min(30, prev + delta)))}
            onAdjustEditorFontSize={(delta: number) => setEditorFontSize(prev => Math.max(8, Math.min(30, prev + delta)))}
            fontFamily={sessionFontFamily}
            onSetFontFamily={setSessionFontFamily}
            uiFontFamily={fontFamily}
            onSetUiFontFamily={setFontFamily}
            termFontFamily={termFontFamily}
            onSetTermFontFamily={setTermFontFamily}
            onResetUiStyle={() => {
              setTerminalFontSize(14)
              setEditorFontSize(14)
              setCapsuleTabs(true)
              setInlineDiff(true)
              setDiffSplitRatio(0.3)
              setSessionFontFamily('Consolas')
              setFontFamily('Consolas')
              setTermFontFamily('Cascadia Code')
            }}
            focusSettingsTrigger={focusSettingsTrigger}
            onExecuteCommand={handleExecuteCommand}
            onInitCommand={handleInitCommand}
            onPipeCommand={handlePipeCommand}
            onPipeToSession={handlePipeToSession}
            pipeRunning={pipeRunning}
            pipeProgress={pipeProgress}
            onCancelPipe={cancelPipe}
            onCloneWithInit={handleCloneWithInit}
            onNewTermCommand={handleNewTermCommand}
            onNewSessionHere={handleNewSessionHere}
            onCloseGroupSessions={handleCloseGroupSessions}
            botsSection={(
              <BotsSection
                bots={bots}
                activeBotId={activeBotId}
                onSelectBot={handleOpenBot}
                onRequestNew={() => setBotModal({ bot: null })}
                onRequestEdit={(bot) => setBotModal({ bot })}
                onDelete={handleDeleteBot}
              />
            )}
            onOpenRecentFile={handleOpenRecentFile}
          />
          </div>
        </div>

        {/* Left Panel Resize Handle */}
        {(!isWelcome || hasBots) && !leftPanelCollapsed && (
        <div
          className="group relative z-30 w-1 hover:bg-ide-accent cursor-col-resize shrink-0 transition-colors"
          onMouseDown={handleLeftResizeStart}
        >
          <div className="absolute inset-y-0 -left-2 -right-2" />
          <button
            className="no-drag absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 w-[18px] h-8 rounded-full bg-ide-accent hover:bg-ide-accent-hover text-white flex items-center justify-center cursor-pointer opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity"
            onMouseDown={e => e.stopPropagation()}
            onClick={handleToggleLeftPanel}
            title={t('Collapse Sessions')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
        </div>
        )}

        {/* Center Panel: Terminal or Diff — all three blocks always mounted, toggled via display */}
        <div className={`center-panel${leftPanelShown ? ' center-panel--flush-left' : ''}${centerFirst ? ' center-panel--first' : ''}${rightPanelShown ? '' : ' center-panel--last'} flex-1 flex flex-col overflow-hidden focus-frame relative${panelWide && rightPanelShown ? ' center-no-border' : ''}`}
          ref={centerPanelRef}
          data-focused={focusedPanel === 'term' ? 'true' : undefined}
          onFocus={handleCenterFocus}
          onBlur={handleCenterBlur}>
          {/* File Tabs (diff / edit / markdown / image) */}
          {centerView === 'files' && tabs.length > 0 && !overlayOnRight && (
            <div className={centerCardCls}>
              {fileTabsNode}
            </div>
          )}
          {/* Browser */}
          {centerView === 'browser' && !browserDocked && (
            <div className={centerCardCls} style={browserVisible ? undefined : { display: 'none' }}>
              <BrowserView
                ref={browserViewRef}
                onBack={handleCloseBrowser}
                onAnnotate={(line) => { (window as any).__vibeAppendInput?.(line) }}
                onToggleDock={activeSessionCwd ? handleToggleBrowserDock : undefined}
                workspacePath={activeSessionCwd}
              />
            </div>
          )}
          {activeBot && (
            <div className={centerCardCls} style={{ display: centerView === 'bots' ? 'flex' : 'none' }}>
              <BotChat
                key={`${activeBot.id}-${botSessionNonce}`}
                bot={activeBot}
                isActive={centerView === 'bots'}
                preferredCwd={activeSessionCwd}
                onOpenFile={handleOpenFileFromAiTab}
                onRestoreSession={handleBackgroundRestoreSession}
                aiTabRef={(node) => { if (node) aiTabRefs.current[activeBot.id] = node }}
                onAgentStatusChange={handleAiAgentStatusChange}
                onRestart={() => restartBotChat(activeBot.id)}
              />
            </div>
          )}
          {/* Welcome screen — 仅当无任何 cwd（无 session 且无空组）时显示 */}
          {(centerView === 'terminal' || centerBrowserHidden) && isWelcome && (
            <WelcomeScreen
              isOpening={isOpening}
              onOpenFolder={() => handleCreateSession()}
              onOpenPath={(path) => handleNewSessionHere(path, getLastNewMode())}
            />
          )}
          {/* Terminal sessions / AI GUI mode — overlayOnRight 时回落 base 视图(terminal/bots)而非恒显示 terminal */}
          <div className={centerCardCls} style={{ display: (centerView === 'terminal' || centerBrowserHidden || (overlayOnRight && overlaySnapRef.current.base === 'terminal')) && sessions.length > 0 ? 'flex' : 'none' }}>
            <Suspense fallback={<div className="flex-1 flex items-center justify-center text-ide-text-muted">Loading...</div>}>
              {sessions.map(session => {
                const isGui = session.kind === 'gui'
                const isDeferred = !session.loaded
                if (isDeferred && session.id !== activeSessionId) return null
                const isActive = session.id === activeSessionId
                const twinId = session.kind === 'terminal' ? splitTwins[session.id] : undefined
                return (
                  <div
                    key={session.id}
                    className="flex-1 flex flex-col overflow-hidden"
                    style={{ display: isActive ? 'flex' : 'none' }}
                  >
                    {isDeferred ? (
                      <div
                        className="flex-1 flex items-center justify-center text-ide-text-muted text-sm cursor-pointer"
                        onClick={() => void ensureSessionLoaded(session.id)}
                      >
                        {t('Session not loaded — click the session to load')}
                      </div>
                    ) : isGui ? (
                      <AiTab
                        ref={(node) => { if (node) aiTabRefs.current[session.id] = node }}
                        activeSessionId={session.id}
                        workspacePath={session.cwd}
                        sessionName={session.name}
                        isActive={isActive}
                        autoApprove={false}
                        permissionMode={aiPermissionModes[session.id] ?? 'bypassPermissions'}
                        onPermissionModeChange={(mode: AiPermissionMode) => {
                          setAiPermissionModes(prev => ({ ...prev, [session.id]: mode }))
                          // Push to subprocess so the actual --permission-mode reflects UI state.
                          // Without this, subprocess keeps the spawn-time mode and UI lies.
                          window.api.ai.setPermissionMode(session.id, mode)
                        }}
                        onViewAi={() => {
                          setSessions(prev => prev.map(s => s.id === session.id ? { ...s, kind: 'gui' } : s))
                        }}
                        onOpenFile={handleOpenFileFromAiTab}
                        onRenameSession={async (name: string, force?: boolean) => {
                          if (!force && manuallyRenamedRef.current.has(session.id)) return
                          await applyRename(session.id, name)
                        }}
                        resumeSessionId={session.resumeSessionId}
                        backend={session.aiBackend ?? 'claude'}
                        onForkSession={(target, occurrence) => {
                          handleForkSession(session.id, target, occurrence)
                        }}
                        onGraphForkSend={(node: AiGraphNode, text: string) => handleGraphForkSend(session.id, node, text)}
                        onGraphSendToBranch={(claudeSessionId: string, cwd: string, text: string) => handleGraphSendToBranch(session.id, claudeSessionId, cwd, text)}
                        onGraphOpenBranch={(claudeSessionId: string, cwd: string) => handleGraphOpenBranch(session.id, claudeSessionId, cwd)}
                        onGraphForkWorktree={(node: AiGraphNode) => handleGraphForkWorktree(session.id, node)}
                        onAgentStatusChange={handleAiAgentStatusChange}
                        brushActive={brushActive}
                        branchRevision={branchRevision}
                        graphOpen={graphOpenFor === session.id}
                        graphDockedRight={graphOnRight}
                        onGraphOpenChange={(open) => setGraphOpenFor(open ? session.id : null)}
                        initialWorktreeEnabled={session.enableWorktree}
                        worktreePath={session.worktreePath}
                        worktreeBranch={session.worktreeBranch}
                        worktreeOriginalPath={session.worktreeOriginalPath}
                        onWorktreeChange={(next) => {
                          setSessions(prev => prev.map(s => (s.id === session.id ? { ...s, ...next } : s)))
                        }}
                        worktreeNav={sessionWorktreeNav[session.id] ?? null}
                        onWorktreeNavChange={setWorktreeBrowseNav}
                      />
                    ) : twinId ? (
                      <>
                        <div className="flex-1 min-h-0 flex flex-col overflow-hidden" style={{ flexGrow: splitRatios[session.id] ?? 0.5, flexBasis: 0 }}>
                          <TerminalView ref={(node) => { if (node) terminalRefs.current[session.id] = node }} sessionId={session.id} sessionName={session.name} sessionCwd={session.cwd} onOpenFile={handleOpenFileFromTerminal} onCommand={onCommandForSession(session.id)} showHeader={false} fontSize={terminalFontSize} fontFamily={termFontFamily} isActive={isActive} newlineShortcut={getShortcuts()['terminal.newline']} pageDownShortcut={getShortcuts()['terminal.pageDown']} pageUpShortcut={getShortcuts()['terminal.pageUp']} onAgentStatusChange={handleAgentStatusChange} onProgramStatus={handleProgramStatusChange} onOscTitle={handleOscTitleChange} />
                        </div>
                        <div
                          className="shrink-0 h-1 cursor-ns-resize bg-ide-border hover:bg-ide-accent/60 transition-colors"
                          onMouseDown={(e) => startSplitDrag(e, session.id)}
                        />
                        <div className="flex-1 min-h-0 flex flex-col overflow-hidden" style={{ flexGrow: 1 - (splitRatios[session.id] ?? 0.5), flexBasis: 0 }}>
                          <TerminalView ref={(node) => { if (node) terminalRefs.current[twinId] = node }} sessionId={twinId} sessionCwd={session.cwd} onOpenFile={handleOpenFileFromTerminal} showHeader={false} fontSize={terminalFontSize} fontFamily={termFontFamily} isActive={isActive} newlineShortcut={getShortcuts()['terminal.newline']} pageDownShortcut={getShortcuts()['terminal.pageDown']} pageUpShortcut={getShortcuts()['terminal.pageUp']} />
                        </div>
                      </>
                    ) : (
                      <TerminalView ref={(node) => { if (node) terminalRefs.current[session.id] = node }} sessionId={session.id} sessionName={session.name} sessionCwd={session.cwd} onOpenFile={handleOpenFileFromTerminal} onCommand={onCommandForSession(session.id)} showHeader={false} fontSize={terminalFontSize} fontFamily={termFontFamily} isActive={isActive} newlineShortcut={getShortcuts()['terminal.newline']} pageDownShortcut={getShortcuts()['terminal.pageDown']} pageUpShortcut={getShortcuts()['terminal.pageUp']} onAgentStatusChange={handleAgentStatusChange} onProgramStatus={handleProgramStatusChange} onOscTitle={handleOscTitleChange} />
                    )}
                  </div>
                )
              })}
            </Suspense>
          </div>
          {callGraphDock}
          {/* Drag-over overlay for file compare */}
          {isDragOverEdit && (
            <div className="absolute inset-0 z-50 bg-ide-accent/20 border-2 border-dashed border-ide-accent rounded-lg flex items-center justify-center pointer-events-none">
              <div className="bg-ide-sidebar border border-ide-border rounded-xl px-6 py-4 shadow-2xl">
                <span className="text-sm text-ide-text font-medium">Drop file to compare</span>
              </div>
            </div>
          )}
        </div>

        {/* Right Panel Resize Handle */}
        {!rightPanelCollapsed && (!isWelcome || !!activeBot) && (
          <div
            className={`group relative z-30 ${rightPanelWidth >= PANEL_TAB_RAIL_MIN_W ? 'w-px' : 'w-1 hover:bg-ide-accent'} cursor-col-resize shrink-0 transition-colors`}
            onMouseDown={handleRightResizeStart}
          >
            <div className={`absolute inset-y-0 -left-2 -right-2 ${rightPanelWidth >= PANEL_TAB_RAIL_MIN_W ? 'hover:bg-ide-accent/25' : ''}`} />
            <button
              className="no-drag absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 w-[18px] h-8 rounded-full bg-ide-accent hover:bg-ide-accent-hover text-white flex items-center justify-center cursor-pointer opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-opacity"
              onMouseDown={e => e.stopPropagation()}
              onClick={handleToggleRightWidth}
              title={rightPanelWidth >= PANEL_TAB_RAIL_MIN_W ? t('Narrow Panel') : t('Widen Panel')}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                {rightPanelWidth >= PANEL_TAB_RAIL_MIN_W
                  ? <polyline points="9 18 15 12 9 6" />
                  : <polyline points="15 18 9 12 15 6" />}
              </svg>
            </button>
          </div>
        )}

        {/* Right Panel */}
        {rightPanelCollapsed || (isWelcome && !activeBot) ? null : (
        <div ref={rightPanelRef}
          className="shrink-0 flex flex-col overflow-hidden focus-frame relative"
          style={{ width: rightPanelWidth }}
          data-panel="right"
          data-focused={focusedPanel === 'right' ? 'true' : undefined}
          onFocus={handleRightFocus}
          onBlur={handleRightBlur}>
          {activeBot ? (
            <BotPanel
              bot={activeBot}
              sessions={stableSessions}
              agentStatus={agentStatus}
              fallbackCwd={activeSessionCwd}
              onOpenSession={(sessionId) => { void handleOpenBotSession(activeBot.id, sessionId) }}
              onOpenFile={handleOpenFileFromAiTab}
              onEdit={() => setBotModal({ bot: activeBot })}
              onRestart={() => restartBotChat(activeBot.id)}
            />
          ) : (
          <RightPanel
            workspacePath={activeSessionCwd}
            onEnsureSession={ensureSshSession}
            activeSessionId={activeSessionId}
            onFileSelect={handleFileSelect}
            refreshKey={gitRefreshKey}
            onOpenFileFromRightTerminal={handleOpenFileFromRightTerminal}
            onOpenFileFromSearch={handleOpenSearchResult}
            onOpenFileFromExplorer={handleOpenFileFromExplorer}
            onFileDeleted={handleFileDeleted}
            onCompareWithCurrent={handleCompareWithCurrent}
            currentEditFilePath={currentEditFilePath}
            onPreviewMarkdown={handlePreviewMarkdown}
            onPreviewImage={handlePreviewImage}
            onOpenFileInBrowser={handleOpenFileInBrowser}
            rightTerminalSessions={rightTerminalSessions}
            activeAuxIndex={activeAuxIndex}
            onCreateRightTerminal={handleCreateRightTerminal}
            onCloseRightTerminal={handleCloseRightTerminal}
            onCloseAuxTerminal={handleCloseAuxTerminal}
            onSelectAuxTab={handleSelectAuxTab}
            onSplitAuxTerminal={handleSplitAuxTerminal}
            onResizeAuxSplit={handleResizeAuxSplit}
            clearAuxBufferTrigger={clearAuxBufferTrigger}
            navigateToFilePayload={navigateToFilePayload}
            onNavigateToFile={handleNavigateToFile}
            onExploreNode={(node: any) => setCallGraphFocalNode({ node, source: 'codegraph' })}
            lineHistoryPayload={lineHistoryPayload}
            sessionWorktreeNav={sessionWorktreeNav}
            sessionSubmoduleNav={sessionSubmoduleNav}
            onSubmoduleNavChange={setSessionSubmoduleNav}
            onWorktreeNavChange={setWorktreeBrowseNav}
            onDiffScroll={handleDiffScroll}
            onHunkNav={handleHunkNav}
            capsuleTabs={capsuleTabs}
            onToggleCapsuleTabs={() => setCapsuleTabs(v => !v)}
            panelWide={rightPanelWidth >= PANEL_TAB_RAIL_MIN_W}
            panelWidth={rightPanelWidth}
            contentOverlay={rightOverlay}
            contentOverlayKind={overlayKind}
            brushActive={brushActive}
            browserDocked={browserDocked}
            browserVisible={browserVisible}
            browserDockNonce={browserDockNonce}
            browserViewRef={browserViewRef}
            onBrowserBack={handleCloseBrowser}
            onBrowserAnnotate={(line) => { (window as any).__vibeAppendInput?.(line) }}
            onBrowserToggleDock={handleToggleBrowserDock}
            onOpenBrowser={handleOpenBrowserRight}
            onOpenSessionHistory={handleOpenHistoryTab}
            recentFiles={recentFiles}
            onOpenRecent={handleOpenRecentFile}
          />
          )}
          {activeBot && browserDocked && (
            <div className="absolute inset-0 z-30 flex flex-col px-1 pt-0.5 pb-2" style={browserVisible ? undefined : { display: 'none' }}>
              <div className="flex-1 min-h-0 flex flex-col bg-ide-sidebar border border-ide-border rounded-lg overflow-hidden right-panel__content">
                <BrowserView
                  ref={browserViewRef}
                  docked
                  onBack={handleCloseBrowser}
                  onAnnotate={(line) => { (window as any).__vibeAppendInput?.(line) }}
                  onToggleDock={handleToggleBrowserDock}
                  workspacePath={activeBot.cwd || activeSessionCwd}
                />
              </div>
            </div>
          )}
        </div>
        )}
      </div>

      {/* File tab close confirm — unsaved changes */}
      {closeAsk && (() => {
        const tab = tabs.find(t => t.id === closeAsk.tabId)
        return (
          <div
            className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center"
            onMouseDown={() => setCloseAsk(null)}
          >
            <div
              className="bg-ide-sidebar border border-ide-border rounded-xl p-4 w-[400px] mx-4 shadow-2xl space-y-3"
              onMouseDown={e => e.stopPropagation()}
            >
              <div className="text-sm text-ide-text font-medium truncate">
                {t('File has unsaved changes')} · {tab?.fileName ?? ''}
              </div>
              <div className="text-xs text-ide-text-muted leading-relaxed">
                {t('Closing will discard unsaved changes. Save first?')}
              </div>
              <div className="flex gap-2 justify-end pt-1">
                <button
                  onClick={() => setCloseAsk(null)}
                  className="px-3 py-1.5 rounded-md text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
                >
                  {t('Cancel')}
                </button>
                <button
                  onClick={() => void confirmCloseTab('discard')}
                  className="px-3 py-1.5 rounded-md text-xs text-ide-danger bg-ide-danger/15 border border-ide-danger/40 hover:bg-ide-danger/25 transition-colors"
                >
                  {t("Don't Save")}
                </button>
                <button
                  onClick={() => void confirmCloseTab('save')}
                  className="px-3 py-1.5 rounded-md text-xs bg-ide-accent text-white hover:brightness-110 transition-colors"
                >
                  {t('Save')}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Session switch confirm — dirty file tabs will be closed */}
      {sessionSwitchAsk && (
        <div
          className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center"
          onMouseDown={() => setSessionSwitchAsk(null)}
        >
          <div
            className="bg-ide-sidebar border border-ide-border rounded-xl p-4 w-[400px] mx-4 shadow-2xl space-y-3"
            onMouseDown={e => e.stopPropagation()}
          >
            <div className="text-sm text-ide-text font-medium truncate">
              {t('Files have unsaved changes')} · {sessionSwitchAsk.count}
            </div>
            <div className="text-xs text-ide-text-muted leading-relaxed">
              {t('Switching session closes open tabs. Unsaved changes will be lost.')}
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button
                onClick={() => setSessionSwitchAsk(null)}
                className="px-3 py-1.5 rounded-md text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
              >
                {t('Cancel')}
              </button>
              <button
                onClick={() => void confirmSessionSwitch('discard')}
                className="px-3 py-1.5 rounded-md text-xs text-ide-danger bg-ide-danger/15 border border-ide-danger/40 hover:bg-ide-danger/25 transition-colors"
              >
                {t("Don't Save")}
              </button>
              <button
                onClick={() => void confirmSessionSwitch('save')}
                className="px-3 py-1.5 rounded-md text-xs bg-ide-accent text-white hover:brightness-110 transition-colors"
              >
                {t('Save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Busy / scheduled session close confirm */}
      {busyCloseAsk && (() => {
        const name = sessions.find(s => s.id === busyCloseAsk.id)?.name || busyCloseAsk.id
        return (
          <div
            className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center"
            onMouseDown={() => setBusyCloseAsk(null)}
          >
            <div
              className="bg-ide-sidebar border border-ide-border rounded-xl p-4 w-[400px] mx-4 shadow-2xl space-y-3"
              onMouseDown={e => e.stopPropagation()}
            >
              <div className="text-sm text-ide-text font-medium truncate">
                {busyCloseAsk.busy ? t('Close running session?') : t('Close session with scheduled task?')} · {name}
              </div>
              <div className="text-xs text-ide-text-muted leading-relaxed">
                {busyCloseAsk.busy
                  ? t('The session is still running. Closing will terminate its process and in-flight task.')
                  : t('This session has a scheduled task. Closing will remove it.')}
              </div>
              <div className="flex gap-2 justify-end pt-1">
                <button
                  onClick={() => setBusyCloseAsk(null)}
                  className="px-3 py-1.5 rounded-md text-xs text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
                >
                  {t('Cancel')}
                </button>
                <button
                  onClick={() => void confirmBusyClose()}
                  className="px-3 py-1.5 rounded-md text-xs text-ide-danger bg-ide-danger/15 border border-ide-danger/40 hover:bg-ide-danger/25 transition-colors"
                >
                  {t('Close anyway')}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* History Popup Overlay */}
      {showHistory && activeSessionId && (() => {
        const cmds = commandHistory[activeSessionId] || []
        const sessionName = sessions.find(s => s.id === activeSessionId)?.name || activeSessionId
        return (
          <ModalOverlay onClose={() => setShowHistory(false)}>
            <div className="bg-ide-bg border border-ide-border rounded-lg shadow-2xl w-[600px] max-h-[500px] flex flex-col" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-center px-4 py-2.5 border-b border-ide-border shrink-0 bg-ide-sidebar">
                <span className="text-sm font-semibold text-ide-text truncate">{sessionName}</span>
              </div>
              <div className="flex-1 overflow-y-auto" ref={historyListRef}>
                {cmds.length === 0 ? (
                  <div className="px-4 py-8 text-sm text-ide-text-muted text-center">No commands yet</div>
                ) : (
                  cmds.map((cmd, i) => (
                    <div
                      key={`hist-${i}`}
                      data-history-index={i === historySelectedIndex ? i : undefined}
                      className={`px-4 py-1.5 text-sm font-mono cursor-pointer flex items-center gap-3 ${
                        i === historySelectedIndex ? 'bg-ide-accent/20 text-ide-text' : 'text-ide-text-muted hover:bg-ide-hover hover:text-ide-text'
                      }`}
                      onClick={() => {
                        window.api.terminal.write(activeSessionId, cmd)
                        setShowHistory(false)
                      }}
                      onMouseEnter={() => setHistorySelectedIndex(i)}
                    >
                      <span className="text-ide-text-muted shrink-0 w-8 text-right text-xs">{i + 1}</span>
                      <span className="truncate flex-1" title={cmd}>{cmd}</span>
                      <HistoryCopyButton cmd={cmd} />
                    </div>
                  ))
                )}
              </div>
            </div>
          </ModalOverlay>
        )
      })()}

      {botModal && (
        <BotCreateModal
          bot={botModal.bot}
          onClose={() => setBotModal(null)}
          onSubmit={(draft) => { handleSaveBot(draft); setBotModal(null) }}
        />
      )}

      {/* Quick Open — Ctrl+E fuzzy file search across active session cwd */}
      <QuickOpen
        open={quickOpenOpen}
        cwd={activeSessionCwd}
        onSelect={handleQuickOpenSelect}
        onClose={closeQuickOpen}
      />

      <KeypadConfigModal open={keypadConfigOpen} onClose={() => setKeypadConfigOpen(false)} />

      {/* Session History — center floating panel */}
      {showSessionHistory && (
        <ModalOverlay
          onClose={() => setShowSessionHistory(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 animate-fade-in"
        >
          <div
            className="bg-ide-bg border border-ide-border rounded-lg shadow-2xl flex flex-col overflow-hidden w-[80vw] max-w-[960px] h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <HistoryView
              workspacePath={activeSessionCwd}
              onResumeClaudeHistory={handleResumeClaudeHistory}
              onResumePiHistory={handleResumePiHistory}
            />
          </div>
        </ModalOverlay>
      )}

      {/* Search Dropdown — titlebar 搜索图标浮窗 */}
      <ModalOverlay
        onClose={() => { if (!searchPinned) setShowSearchDropdown(false) }}
        className={`fixed inset-0 z-50 ${searchPinned ? 'pointer-events-none' : ''}`}
        style={{ display: showSearchDropdown ? 'block' : 'none' }}
      >
        <div
          ref={searchPanelRef}
          className="search-flyout absolute pointer-events-auto bg-ide-sidebar border border-ide-border rounded-lg shadow-2xl flex flex-col overflow-hidden animate-fade-in"
          style={searchPos
            ? { left: searchPos.x, top: searchPos.y, width: 480, maxHeight: 'calc(100vh - 56px)' }
            : { top: 40, right: 16, width: 480, maxHeight: 'calc(100vh - 56px)' }}
          onClick={(e) => e.stopPropagation()}
        >
          <SearchPanel
            cwd={activeSessionCwd}
            onOpenFile={(fullPath, lineNumber) => {
              handleOpenSearchResult(fullPath, lineNumber)
            }}
            focusTrigger={searchFocusTrigger}
            onExploreNode={(node: any) => setCallGraphFocalNode({ node, source: 'codegraph' })}
            pinned={searchPinned}
            onTogglePin={() => setSearchPinned(p => !p)}
            onDragHandlePointerDown={startSearchDrag}
          />
        </div>
      </ModalOverlay>

      {/* CodeGraph Search — Alt-triggered center overlay */}
      {showCodeSearch && (
        <CodeGraphSearch
          workspacePath={activeSessionCwd}
          onClose={closeCodeSearch}
          onSelectNode={(node) => setCallGraphFocalNode({ node, source: 'codegraph' })}
          onJumpTo={(node) => {
            handleOpenFileFromSearch(resolveAbsPath(node.filePath, activeSessionCwd ?? undefined), node.line)
          }}
          onExploreResult={(result) => { setExploreResult(result); closeCodeSearch() }}
          focusTrigger={codeSearchFocusTrigger}
        />
      )}
      {/* CodeGraph Explore Result — MD-rendered popup */}
      {exploreResult && (
        <CodeGraphExploreResult
          query={exploreResult.query}
          content={exploreResult.content}
          onClose={() => setExploreResult(null)}
        />
      )}

      {/* Directory Picker — 自建目录浏览弹窗（新建 session 选目录 + 类型） */}
      {dirPicker && (
        <DirectoryPicker
          initialDir={dirPicker.initialDir}
          initialTab={dirPicker.tab}
          onConfirm={handleDirPickerConfirm}
          onCancel={() => setDirPicker(null)}
        />
      )}

      <VoiceInputOverlay />
    </div>
  )

  }