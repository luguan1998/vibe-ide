import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC_CHANNELS } from '../shared/types'

const api = {
  // Terminal operations
  terminal: {
    create: (options?: any) => ipcRenderer.invoke(IPC_CHANNELS.PTY_CREATE, options),
    write: (id: string, data: string) => ipcRenderer.send(IPC_CHANNELS.PTY_WRITE, { id, data }),
    resize: (id: string, cols: number, rows: number) => ipcRenderer.send(IPC_CHANNELS.PTY_RESIZE, { id, cols, rows }),
    close: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.PTY_CLOSE, id),
    rename: (id: string, newName: string) => ipcRenderer.invoke(IPC_CHANNELS.PTY_RENAME, id, newName),
    getShells: () => ipcRenderer.invoke(IPC_CHANNELS.PTY_GET_SHELLS),
    refreshEnv: () => ipcRenderer.invoke(IPC_CHANNELS.PTY_REFRESH_ENV),
    onData: (callback: (data: { id: string; data: string }) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.PTY_DATA, handler)
      return handler
    },
    onExit: (callback: (data: { id: string; exitCode: number }) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.PTY_EXIT, handler)
      return handler
    },
    removeDataListener: (handler?: any) => {
      if (handler) {
        ipcRenderer.removeListener(IPC_CHANNELS.PTY_DATA, handler)
      } else {
        ipcRenderer.removeAllListeners(IPC_CHANNELS.PTY_DATA)
      }
    },
    removeExitListener: (handler?: any) => {
      if (handler) {
        ipcRenderer.removeListener(IPC_CHANNELS.PTY_EXIT, handler)
      } else {
        ipcRenderer.removeAllListeners(IPC_CHANNELS.PTY_EXIT)
      }
    }
  },

  // Git operations
  git: {
    setWorkspace: (path: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_SET_WORKSPACE, path),
    status: (paths?: string[]) => ipcRenderer.invoke(IPC_CHANNELS.GIT_STATUS, paths),
    log: (opts?: { count?: number; skip?: number }) => ipcRenderer.invoke(IPC_CHANNELS.GIT_LOG, opts),
    add: (files: string | string[]) => ipcRenderer.invoke(IPC_CHANNELS.GIT_ADD, files),
    reset: (files: string | string[]) => ipcRenderer.invoke(IPC_CHANNELS.GIT_RESET, files),
    commit: (options: any) => ipcRenderer.invoke(IPC_CHANNELS.GIT_COMMIT, options),
    amend: (options: any) => ipcRenderer.invoke(IPC_CHANNELS.GIT_AMEND, options),
    branches: () => ipcRenderer.invoke(IPC_CHANNELS.GIT_BRANCHES),
    checkout: (branch: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_CHECKOUT, branch),
    applyBranch: (branch: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_APPLY_BRANCH, branch),
    discard: (filePath: string, fromHead?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.GIT_DISCARD, filePath, fromHead),
    stashList: () => ipcRenderer.invoke(IPC_CHANNELS.GIT_STASH_LIST),
    stashPush: (message?: string, filePath?: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_STASH_PUSH, message, filePath),
    stashPop: () => ipcRenderer.invoke(IPC_CHANNELS.GIT_STASH_POP),
    stashDrop: () => ipcRenderer.invoke(IPC_CHANNELS.GIT_STASH_DROP),
    push: (remote?: string, branch?: string, force?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.GIT_PUSH, remote, branch, force),
    remoteBranches: () => ipcRenderer.invoke(IPC_CHANNELS.GIT_REMOTE_BRANCHES),
    init: () => ipcRenderer.invoke(IPC_CHANNELS.GIT_INIT),
    show: (hash: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_SHOW, hash),
    showFile: (ref: string, filePath: string, gitRoot?: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_SHOW_FILE, ref, filePath, gitRoot),
    summaryBatch: (paths: string[]) => ipcRenderer.invoke(IPC_CHANNELS.GIT_SUMMARY_BATCH, paths) as Promise<import('../shared/types').GitWorkspaceSummary[]>,
    getWorktreePath: (branch: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_WORKTREE_PATH, branch),
    worktreeInfo: (cwd: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_WORKTREE_INFO, cwd),
    applyBranchRetry: (branch: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_APPLY_BRANCH_RETRY, branch),
    deleteWorktree: (branch: string, force?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.GIT_DELETE_WORKTREE, branch, force),
    deleteBranch: (branch: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_DELETE_BRANCH, branch),
    setFilterRules: (rules: string[]) => ipcRenderer.invoke(IPC_CHANNELS.GIT_SET_FILTER_RULES, rules),
    lineLog: (filePath: string, lineNumber: number, opts?: { rev?: string; staged?: boolean }) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_LINE_LOG, filePath, lineNumber, opts) as Promise<import('../shared/types').GitLineLogEntry[] | { error: string }>,
    graph: (opts?: { count?: number; skip?: number; prune?: boolean }) => ipcRenderer.invoke(IPC_CHANNELS.GIT_GRAPH, opts),
    submodules: (repoPath: string) => ipcRenderer.invoke(IPC_CHANNELS.GIT_SUBMODULES, repoPath) as Promise<import('../shared/types').GitSubmodule[]>,
    prProviders: () => ipcRenderer.invoke(IPC_CHANNELS.GIT_PR_PROVIDERS) as Promise<import('../shared/types').PrProviderView[]>,
    prProviderSave: (input: import('../shared/types').PrProviderInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_PR_PROVIDER_SAVE, input) as Promise<import('../shared/types').PrProviderView[]>,
    prProviderDelete: (id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_PR_PROVIDER_DELETE, id) as Promise<import('../shared/types').PrProviderView[]>,
    prRemoteInfo: () => ipcRenderer.invoke(IPC_CHANNELS.GIT_PR_REMOTE_INFO) as Promise<import('../shared/types').PrRemoteInfo>,
    createPr: (payload: import('../shared/types').CreatePrPayload) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_PR_CREATE, payload) as Promise<import('../shared/types').PrResult>,
    prTest: (input: import('../shared/types').PrTestInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_PR_TEST, input) as Promise<import('../shared/types').PrTestResult>,
    prList: () => ipcRenderer.invoke(IPC_CHANNELS.GIT_PR_LIST) as Promise<import('../shared/types').PrListResult>,
    prTemplate: (base?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_PR_TEMPLATE, base) as Promise<{ content: string }>,
    prCheckConflict: (base: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GIT_PR_CHECK_CONFLICT, base) as Promise<import('../shared/types').PrConflictResult>,
    onMetaChanged: (callback: (data?: { commonDir?: string; kind?: 'status' | 'full' }) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.GIT_META_CHANGED, handler)
      return handler
    },
    removeMetaChangedListener: (handler?: any) => {
      if (handler) {
        ipcRenderer.removeListener(IPC_CHANNELS.GIT_META_CHANGED, handler)
      } else {
        ipcRenderer.removeAllListeners(IPC_CHANNELS.GIT_META_CHANGED)
      }
    }
  },

  // File operations
  file: {
    read: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_READ, filePath),
    write: (filePath: string, content: string | Uint8Array) => ipcRenderer.invoke(IPC_CHANNELS.FILE_WRITE, filePath, content),
    readWithEncoding: (filePath: string, encoding?: string, forceOpen?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.FILE_READ_ENCODING, filePath, encoding, forceOpen),
    readBinary: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_READ_BINARY, filePath),
    writeWithEncoding: (filePath: string, content: string, encoding?: string, bom?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.FILE_WRITE_ENCODING, filePath, content, encoding, bom),
    list: (dirPath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_LIST, dirPath),
    exists: (paths: string[]) => ipcRenderer.invoke(IPC_CHANNELS.FILE_EXISTS, paths),
    getDrives: () => ipcRenderer.invoke(IPC_CHANNELS.FILE_GET_DRIVES),
    getSpecialDirs: () => ipcRenderer.invoke(IPC_CHANNELS.FILE_GET_SPECIAL_DIRS),
    getPathForFile: (file: File) => webUtils.getPathForFile(file),
    tree: (dirPath: string, depth?: number, skipPatterns?: string[]) => ipcRenderer.invoke(IPC_CHANNELS.FILE_TREE, dirPath, depth, skipPatterns),
    delete: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_DELETE, filePath),
    rename: (oldPath: string, newPath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_RENAME, oldPath, newPath),
    createDir: (dirPath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_CREATE_DIR, dirPath),
    openExplorer: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_OPEN_EXPLORER, filePath),
    openTerminal: (dirPath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_OPEN_TERMINAL, dirPath),
    copy: (srcPath: string, destPath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_COPY, srcPath, destPath),
    move: (srcPath: string, destPath: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_MOVE, srcPath, destPath),
    startDrag: (filePath: string) => ipcRenderer.send(IPC_CHANNELS.FILE_START_DRAG, filePath),
    find: (cwd: string, filename: string, skipPatterns?: string[]) => ipcRenderer.invoke(IPC_CHANNELS.FILE_FIND, cwd, filename, skipPatterns),
    searchByName: (cwd: string, query: string, skipPatterns?: string[], nameOnly?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.FILE_SEARCH_BY_NAME, cwd, query, skipPatterns, nameOnly),
    pickFiles: (defaultPath?: string) => ipcRenderer.invoke(IPC_CHANNELS.FILE_PICK_FILES, defaultPath) as Promise<{ paths: string[] }>,
        onChanged: (callback: () => void) => {
      const handler = () => callback()
      ipcRenderer.on(IPC_CHANNELS.FS_CHANGED, handler)
      return handler
    },
    removeChangedListener: (handler?: any) => {
      if (handler) {
        ipcRenderer.removeListener(IPC_CHANNELS.FS_CHANGED, handler)
      } else {
        ipcRenderer.removeAllListeners(IPC_CHANNELS.FS_CHANGED)
      }
    }
  },

  clipboard: {
    describe: () => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_DESCRIBE),
    write: (paths: string[], operation: 'copy' | 'cut') => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_WRITE, paths, operation),
    consume: () => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_CONSUME),
  },

  // Workspace operations
  claudeConfig: {
    dir: (configDir?: string) => ipcRenderer.invoke(IPC_CHANNELS.CLAUDE_CONFIG_DIR, configDir),
  },

  piConfig: {
    modelsPath: () => ipcRenderer.invoke(IPC_CHANNELS.PI_MODELS_PATH) as Promise<string>,
    applyModelConfig: (payload: import('../shared/types').PiModelConfigPayload) =>
      ipcRenderer.invoke(IPC_CHANNELS.PI_APPLY_MODEL_CONFIG, payload),
  },

  workspace: {
    open: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_OPEN),
    current: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_CURRENT),
    pickDir: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_PICK_DIR)
  },

  // Search operations
  search: {
    grep: (options: { query: string; cwd: string; regex?: boolean; caseSensitive?: boolean; wholeWord?: boolean; include?: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.SEARCH_GREP, options),
    replace: (options: { query: string; replacement: string; cwd: string; regex?: boolean; caseSensitive?: boolean; wholeWord?: boolean; include?: string; excludeFiles?: string[] }) =>
      ipcRenderer.invoke(IPC_CHANNELS.SEARCH_REPLACE, options)
  },

  // Font size adjustment (pushed from main process for Ctrl+-/= that Chromium eats)
  onFontAdjust: (callback: (delta: number) => void) => {
    const handler = (_event: any, delta: number) => callback(delta)
    ipcRenderer.on(IPC_CHANNELS.FONT_ADJUST, handler)
    return handler
  },
  removeFontAdjustListener: (handler?: any) => {
    if (handler) {
      ipcRenderer.removeListener(IPC_CHANNELS.FONT_ADJUST, handler)
    } else {
      ipcRenderer.removeAllListeners(IPC_CHANNELS.FONT_ADJUST)
    }
  },

  // Focus events (from menu)
  onFocusSettings: (callback: () => void) => {
    const handler = () => callback()
    ipcRenderer.on(IPC_CHANNELS.FOCUS_SETTINGS, handler)
    return handler
  },
  removeFocusSettingsListener: (handler?: any) => {
    if (handler) {
      ipcRenderer.removeListener(IPC_CHANNELS.FOCUS_SETTINGS, handler)
    } else {
      ipcRenderer.removeAllListeners(IPC_CHANNELS.FOCUS_SETTINGS)
    }
  },

  // Startup path (from command line argument or second instance)
  onStartupOpenPath: (callback: (data: { type: 'directory' | 'file'; path: string }) => void) => {
    const handler = (_event: any, data: any) => callback(data)
    ipcRenderer.on(IPC_CHANNELS.STARTUP_OPEN_PATH, handler)
    return handler
  },
  removeStartupOpenPathListener: (handler?: any) => {
    if (handler) {
      ipcRenderer.removeListener(IPC_CHANNELS.STARTUP_OPEN_PATH, handler)
    } else {
      ipcRenderer.removeAllListeners(IPC_CHANNELS.STARTUP_OPEN_PATH)
    }
  },

  onBrowserOpen: (callback: (data: { url?: string } | undefined) => void) => {
    const handler = (_event: any, data: any) => callback(data)
    ipcRenderer.on(IPC_CHANNELS.BROWSER_OPEN, handler)
    return handler
  },
  removeBrowserOpenListener: (handler?: any) => {
    if (handler) {
      ipcRenderer.removeListener(IPC_CHANNELS.BROWSER_OPEN, handler)
    } else {
      ipcRenderer.removeAllListeners(IPC_CHANNELS.BROWSER_OPEN)
    }
  },

  // Theme operations
  theme: {
    setTitleBar: (options: { color: string; symbolColor: string; backgroundColor: string }) =>
      ipcRenderer.send(IPC_CHANNELS.TITLE_BAR_UPDATE, options)
  },

  voice: {
    info: (refresh?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_INFO, refresh) as Promise<import('../shared/types').VoiceInfo>,
    ensureServer: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_ENSURE_SERVER) as Promise<import('../shared/types').VoiceServerResult>,
    transcribe: (samples: Float32Array) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_TRANSCRIBE, samples) as Promise<import('../shared/types').VoiceTranscribeResult>,
    toggleServer: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_TOGGLE_SERVER) as Promise<import('../shared/types').VoiceInfo>,
    openModelDir: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_OPEN_MODEL_DIR) as Promise<{ ok: boolean; dir: string; error?: string }>,
    setModel: (name: string) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_SET_MODEL, name) as Promise<import('../shared/types').VoiceInfo>,
    chooseModelRoot: () => ipcRenderer.invoke(IPC_CHANNELS.VOICE_CHOOSE_MODEL_ROOT) as Promise<import('../shared/types').VoiceRootResult>,
    setModelRoot: (root: string) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_SET_MODEL_ROOT, root) as Promise<import('../shared/types').VoiceRootResult>,
    setShortcut: (binding: string) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_SET_SHORTCUT, binding) as Promise<{ accelerator: string | null; registered: boolean }>,
    setGlobalEnabled: (enabled: boolean) => ipcRenderer.invoke(IPC_CHANNELS.VOICE_SET_GLOBAL_ENABLED, enabled) as Promise<boolean>,
    onToggle: (callback: () => void) => {
      const handler = () => callback()
      ipcRenderer.on(IPC_CHANNELS.VOICE_TOGGLE, handler)
      return handler
    },
    removeToggleListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.VOICE_TOGGLE, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.VOICE_TOGGLE)
    },
  },

  // App
  appVersion: () => ipcRenderer.invoke(IPC_CHANNELS.APP_VERSION) as Promise<string>,
  appHome: (cwd?: string) => ipcRenderer.invoke(IPC_CHANNELS.APP_HOME, cwd) as Promise<string>,

  // CSS snippets（exe 同目录 snippets/ 文件夹，snippets.json 控制启用/禁用）
  snippets: {
    load: () => ipcRenderer.invoke(IPC_CHANNELS.SNIPPETS_LOAD) as Promise<import('../shared/types').SnippetsLoadResult>,
    toggle: (filename: string, enabled: boolean) => ipcRenderer.invoke(IPC_CHANNELS.SNIPPETS_TOGGLE, filename, enabled) as Promise<import('../shared/types').SnippetsLoadResult>,
    onChanged: (callback: () => void) => {
      const handler = () => callback()
      ipcRenderer.on(IPC_CHANNELS.SNIPPETS_CHANGED, handler)
      return handler
    },
    removeChangedListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.SNIPPETS_CHANGED, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.SNIPPETS_CHANGED)
    }
  },

  // 独立宠物窗口桥（app 窗口 ⇄ main ⇄ pet 窗口）
  petWin: {
    ready: () => ipcRenderer.send(IPC_CHANNELS.PETWIN_READY),
    pushState: (state: import('../shared/types').PetWinState) => ipcRenderer.send(IPC_CHANNELS.PETWIN_PUSH, state),
    pushEvent: (evt: import('../shared/types').PetWinEvent) => ipcRenderer.send(IPC_CHANNELS.PETWIN_EVENT, evt),
    onState: (callback: (state: import('../shared/types').PetWinState) => void) => {
      const handler = (_e: any, state: any) => callback(state)
      ipcRenderer.on(IPC_CHANNELS.PETWIN_STATE, handler)
      return handler
    },
    removeStateListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.PETWIN_STATE, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.PETWIN_STATE)
    },
    onEvent: (callback: (evt: import('../shared/types').PetWinEvent) => void) => {
      const handler = (_e: any, evt: any) => callback(evt)
      ipcRenderer.on(IPC_CHANNELS.PETWIN_EVENT, handler)
      return handler
    },
    removeEventListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.PETWIN_EVENT, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.PETWIN_EVENT)
    },
    sendIntent: (intent: import('../shared/types').PetWinIntent) => ipcRenderer.send(IPC_CHANNELS.PETWIN_INTENT, intent),
    onIntent: (callback: (intent: import('../shared/types').PetWinIntent) => void) => {
      const handler = (_e: any, intent: any) => callback(intent)
      ipcRenderer.on(IPC_CHANNELS.PETWIN_INTENT, handler)
      return handler
    },
    removeIntentListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.PETWIN_INTENT, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.PETWIN_INTENT)
    },
    replyIntent: (id: number, result: string) => ipcRenderer.send(IPC_CHANNELS.PETWIN_REPLY, { id, result }),
    onIntentReply: (callback: (payload: { id: number; result: string }) => void) => {
      const handler = (_e: any, payload: any) => callback(payload)
      ipcRenderer.on(IPC_CHANNELS.PETWIN_REPLY, handler)
      return handler
    },
    removeIntentReplyListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.PETWIN_REPLY, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.PETWIN_REPLY)
    },
    reportLayout: (layout: import('../shared/types').PetWinLayout) => ipcRenderer.send(IPC_CHANNELS.PETWIN_HITS, layout),
    onSpritePos: (callback: (p: import('../shared/types').PetWinPoint) => void) => {
      const handler = (_e: any, p: any) => callback(p)
      ipcRenderer.on(IPC_CHANNELS.PETWIN_SPRITE_POS, handler)
      return handler
    },
    removeSpritePosListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.PETWIN_SPRITE_POS, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.PETWIN_SPRITE_POS)
    },
    drag: (action: 'start' | 'end', rect?: import('../shared/types').PetWinPoint) =>
      ipcRenderer.invoke(IPC_CHANNELS.PETWIN_DRAG, { action, rect }) as Promise<import('../shared/types').PetWinDragResult | null>,
    onDragState: (callback: (state: { moved: boolean; dir: 'left' | 'right' | null }) => void) => {
      const handler = (_e: any, state: any) => callback(state)
      ipcRenderer.on(IPC_CHANNELS.PETWIN_DRAG_STATE, handler)
      return handler
    },
    removeDragStateListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.PETWIN_DRAG_STATE, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.PETWIN_DRAG_STATE)
    },
    onResetPos: (callback: () => void) => {
      const handler = () => callback()
      ipcRenderer.on(IPC_CHANNELS.PETWIN_RESET_POS, handler)
      return handler
    },
    removeResetPosListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.PETWIN_RESET_POS, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.PETWIN_RESET_POS)
    },
    onFocus: (callback: (focused: boolean) => void) => {
      const handler = (_e: any, focused: boolean) => callback(focused)
      ipcRenderer.on(IPC_CHANNELS.PETWIN_FOCUS, handler)
      return handler
    },
    removeFocusListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.PETWIN_FOCUS, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.PETWIN_FOCUS)
    },
    resetPosition: () => ipcRenderer.send(IPC_CHANNELS.PETWIN_RESET_POS)
  },

  // Pet（codex-style webp sprite sheet；exe 同目录 pets/<slug>/）
  pet: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PET_LIST) as Promise<import('../shared/types').PetListResult>,
    setActive: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.PET_SET_ACTIVE, id) as Promise<import('../shared/types').PetListResult>,
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.PET_DELETE, id) as Promise<import('../shared/types').PetListResult>,
    onChanged: (callback: () => void) => {
      const handler = () => callback()
      ipcRenderer.on(IPC_CHANNELS.PET_CHANGED, handler)
      return handler
    },
    removeChangedListener: (handler?: any) => {
      if (handler) {
        ipcRenderer.removeListener(IPC_CHANNELS.PET_CHANGED, handler)
      } else {
        ipcRenderer.removeAllListeners(IPC_CHANNELS.PET_CHANGED)
      }
    }
  },

  // Perf
  perf: {
    snapshot: () => ipcRenderer.invoke(IPC_CHANNELS.PERF_SNAPSHOT)
  },

  // System info
  system: {
    listFonts: () => ipcRenderer.invoke(IPC_CHANNELS.FONT_LIST) as Promise<string[]>
  },

  // CodeGraph operations
  code: {
    setWorkspace: (root: string) => ipcRenderer.invoke(IPC_CHANNELS.CODE_SET_WORKSPACE, root),
    isInitialized: (root: string) => ipcRenderer.invoke(IPC_CHANNELS.CODE_IS_INITIALIZED, root),
    init: (root: string) => ipcRenderer.invoke(IPC_CHANNELS.CODE_INIT, root),
    searchNodes: (query: string, opts?: any) => ipcRenderer.invoke(IPC_CHANNELS.CODE_SEARCH_NODES, query, opts),
    getCallers: (id: string, maxDepth?: number) => ipcRenderer.invoke(IPC_CHANNELS.CODE_GET_CALLERS, id, maxDepth),
    getCallees: (id: string, maxDepth?: number) => ipcRenderer.invoke(IPC_CHANNELS.CODE_GET_CALLEES, id, maxDepth),
    isIndexing: () => ipcRenderer.invoke(IPC_CHANNELS.CODE_IS_INDEXING),
    cancelInit: () => ipcRenderer.invoke(IPC_CHANNELS.CODE_CANCEL_INIT),
    getStats: () => ipcRenderer.invoke(IPC_CHANNELS.CODE_GET_STATS),
    installMcp: (targets: string[], workspacePath: string) => ipcRenderer.invoke(IPC_CHANNELS.CODE_INSTALL_MCP, targets, workspacePath),
    findRelevantContext: (query: string, opts?: any) => ipcRenderer.invoke(IPC_CHANNELS.CODE_FIND_RELEVANT_CONTEXT, query, opts),
    explore: (query: string, opts?: any) => ipcRenderer.invoke(IPC_CHANNELS.CODE_EXPLORE, query, opts),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke(IPC_CHANNELS.CODE_SET_ENABLED, enabled),
    checkAvailable: () => ipcRenderer.invoke(IPC_CHANNELS.CODE_CHECK_AVAILABLE),
    onProgress: (callback: (progress: any) => void) => {
      const handler = (_event: any, progress: any) => callback(progress)
      ipcRenderer.on(IPC_CHANNELS.CODE_PROGRESS, handler)
      return handler
    },
    removeProgressListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.CODE_PROGRESS, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.CODE_PROGRESS)
    },
  },

  // LSP (按需拉起的语言服务器，提供函数跳转与引用查找)
  lsp: {
    setEnabled: (serverId: string, enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LSP_SET_ENABLED, serverId, enabled),
    setIdleKill: (enabled: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LSP_SET_IDLE_KILL, enabled),
    definition: (args: import('../shared/types').LspDefinitionArgs) =>
      ipcRenderer.invoke(IPC_CHANNELS.LSP_DEFINITION, args) as Promise<import('../shared/types').LspDefinitionResult>,
    references: (args: import('../shared/types').LspDefinitionArgs) =>
      ipcRenderer.invoke(IPC_CHANNELS.LSP_REFERENCES, args) as Promise<import('../shared/types').LspReferencesResult>,
    callPrepare: (args: import('../shared/types').LspDefinitionArgs) =>
      ipcRenderer.invoke(IPC_CHANNELS.LSP_CALL_PREPARE, args) as Promise<import('../shared/types').LspCallResult>,
    callIncoming: (args: import('../shared/types').LspCallRelationArgs) =>
      ipcRenderer.invoke(IPC_CHANNELS.LSP_CALL_INCOMING, args) as Promise<import('../shared/types').LspCallResult>,
    callOutgoing: (args: import('../shared/types').LspCallRelationArgs) =>
      ipcRenderer.invoke(IPC_CHANNELS.LSP_CALL_OUTGOING, args) as Promise<import('../shared/types').LspCallResult>,
    status: () =>
      ipcRenderer.invoke(IPC_CHANNELS.LSP_STATUS) as Promise<import('../shared/types').LspStatus>,
    stop: (serverId?: string) => ipcRenderer.invoke(IPC_CHANNELS.LSP_STOP, serverId),
    setScopes: (cwds: string[]) => ipcRenderer.invoke(IPC_CHANNELS.LSP_SET_SCOPES, cwds),
    createCompileDb: (args: import('../shared/types').LspCreateDbArgs) =>
      ipcRenderer.invoke(IPC_CHANNELS.LSP_CREATE_COMPILE_DB, args) as Promise<import('../shared/types').LspCreateDbResult>,
  },

  // AI (OpenClaude) operations
  ai: {
    checkAvailable: (cliCommand?: string, backend?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_CHECK_AVAILABLE, cliCommand, backend),
    listSessions: (cwd?: string, configDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_LIST_SESSIONS, cwd, configDir),
    deleteSession: (sessionId: string, cwd: string, configDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_DELETE_SESSION, sessionId, cwd, configDir),
    loadSessionMessages: (resumeSessionId: string, cwd: string, configDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_LOAD_SESSION_MESSAGES, resumeSessionId, cwd, configDir),
    listAllSessions: (configDir?: string, currentCwd?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_LIST_ALL_SESSIONS, configDir, currentCwd),
    searchSessions: (query: string, opts?: any) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SEARCH_SESSIONS, query, opts),
    loadSessionMessagesByDir: (resumeSessionId: string, projectDir: string, configDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_LOAD_SESSION_MESSAGES_BY_DIR, resumeSessionId, projectDir, configDir),
    deleteSessionByDir: (sessionId: string, projectDir: string, configDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_DELETE_SESSION_BY_DIR, sessionId, projectDir, configDir),
    create: (options: any) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_CREATE, options),
    send: (sessionId: string, message: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SEND, { sessionId, message }),
    cancel: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_CANCEL, sessionId),
    forceStop: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_FORCE_STOP, sessionId),
    destroy: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_DESTROY, sessionId),
    respondPermission: (sessionId: string, requestId: string, approved: boolean, tool?: string, toolInput?: Record<string, any>, feedback?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_PERMISSION_RESPONSE, { sessionId, requestId, approved, tool, toolInput, feedback }),
    clearAndExecutePlan: (sessionId: string, planFilePath: string, model?: string, resume?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_PLAN_EXECUTE, { sessionId, planFilePath, model, resume }),
    setPermissionMode: (sessionId: string, mode: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SET_PERMISSION_MODE, { sessionId, mode }),
    resolveConfigDir: (configDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_RESOLVE_CONFIG_DIR, configDir),
    resolveProjectDir: (cwd: string, configDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_RESOLVE_PROJECT_DIR, cwd, configDir),
    sessionFilePath: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SESSION_FILE_PATH, sessionId),
    renameSession: (sessionId: string, name: string, opts?: { claudeSessionId?: string; cwd?: string; configDir?: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_RENAME_SESSION, { sessionId, name, ...(opts || {}) }),
    setModel: (sessionId: string, model: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SET_MODEL, { sessionId, model }),
    resolveModels: (sessionId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_RESOLVE_MODELS, sessionId),
    resolvePiModels: () =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_RESOLVE_PI_MODELS),
    listPiSessions: (currentCwd?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_LIST_PI_SESSIONS, currentCwd),
    searchPiSessions: (query: string, opts?: any) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SEARCH_PI_SESSIONS, query, opts),
    loadPiSessionMessages: (sessionId: string, projectDir: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_LOAD_PI_SESSION_MESSAGES, sessionId, projectDir),
    deletePiSession: (sessionId: string, projectDir: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_DELETE_PI_SESSION, sessionId, projectDir),
    piThinkingLevels: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_PI_THINKING_LEVELS, sessionId),
    setPiThinkingLevel: (sessionId: string, level: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_PI_SET_THINKING_LEVEL, sessionId, level),
    resolveSkills: (sessionId?: string, cwd?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_RESOLVE_SKILLS, sessionId, cwd),
    sideQuestion: (sessionId: string, question: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SIDE_QUESTION, { sessionId, question }),
    savePastedImage: (data: { buffer: Uint8Array; ext: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SAVE_PASTED_IMAGE, data),
    setContextWindow: (sessionId: string, contextWindow: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SET_CONTEXT_WINDOW, { sessionId, contextWindow }),
    getContextInfo: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_GET_CONTEXT_INFO, sessionId),
    setVisible: (visible: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SET_VISIBLE, visible),
    setBusy: (busy: boolean) =>
      ipcRenderer.send(IPC_CHANNELS.AI_SET_BUSY, busy),
    revert: (payload: { sessionId: string; scope: 'conversation' | 'both'; cwd: string; lineIdx?: number; content?: string; userMessageIndex?: number; occurrence?: number }) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_REVERT, payload),
    fork: (payload: { sessionId: string; cwd: string; lineIdx?: number; content?: string; userMessageIndex?: number; occurrence?: number }) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_FORK, payload),
    listUserTurns: (sessionId: string, cwd: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_LIST_USER_TURNS, { sessionId, cwd }),
    sessionGraph: (sessionId: string, cwd?: string, configDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_SESSION_GRAPH, { sessionId, cwd, configDir }),
    forkTurn: (payload: { sessionId: string; sourceClaudeSessionId: string; cwd: string; content: string; occurrence: number; sourceCwd?: string; targetCwd?: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_FORK_TURN, payload),
    createBranchWorktree: (payload: { sessionId: string; cwd?: string; configDir?: string; name?: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_CREATE_BRANCH_WORKTREE, payload),
    onMessage: (callback: (data: any) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.AI_MESSAGE, handler)
      return handler
    },
    removeMessageListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.AI_MESSAGE, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.AI_MESSAGE)
    },
    onStreamToken: (callback: (data: { sessionId: string; token: string }) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.AI_STREAM_TOKEN, handler)
      return handler
    },
    removeStreamTokenListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.AI_STREAM_TOKEN, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.AI_STREAM_TOKEN)
    },
    onPermission: (callback: (data: any) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.AI_PERMISSION, handler)
      return handler
    },
    removePermissionListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.AI_PERMISSION, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.AI_PERMISSION)
    },
    onReady: (callback: (data: { sessionId: string }) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.AI_READY, handler)
      return handler
    },
    removeReadyListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.AI_READY, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.AI_READY)
    },
    onModelChanged: (callback: (data: { sessionId: string; model: string }) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.AI_MODEL_CHANGED, handler)
      return handler
    },
    removeModelChangedListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.AI_MODEL_CHANGED, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.AI_MODEL_CHANGED)
    },
    onProgress: (callback: (data: any) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.AI_PROGRESS, handler)
      return handler
    },
    removeProgressListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.AI_PROGRESS, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.AI_PROGRESS)
    },
    onError: (callback: (data: { sessionId: string; error: string }) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.AI_ERROR, handler)
      return handler
    },
    removeErrorListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.AI_ERROR, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.AI_ERROR)
    },
    initReplyCursor: (sessionId: string, cwd: string, configDir?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_REPLY_INIT, sessionId, cwd, configDir),
    stopReplyCursor: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_REPLY_STOP, sessionId),
    readReply: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AI_REPLY_READ, sessionId),
    onReply: (callback: (data: { sessionId: string; messageId: string; text: string; timestamp: number }) => void) => {
      const handler = (_event: any, data: any) => callback(data)
      ipcRenderer.on(IPC_CHANNELS.AI_REPLY, handler)
      return handler
    },
    removeReplyListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.AI_REPLY, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.AI_REPLY)
    },
  },

  bot: {
    onControl: (callback: (req: import('../shared/types').BotControlRequest) => void) => {
      const handler = (_event: any, req: any) => callback(req)
      ipcRenderer.on(IPC_CHANNELS.BOT_CONTROL, handler)
      return handler
    },
    removeControlListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.BOT_CONTROL, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.BOT_CONTROL)
    },
    controlReply: (reply: import('../shared/types').BotControlReply) => {
      ipcRenderer.send(IPC_CHANNELS.BOT_CONTROL_REPLY, reply)
    },
    listEvents: (since?: number) => ipcRenderer.invoke(IPC_CHANNELS.BOT_EVENTS, since) as Promise<import('../shared/types').BotActivityEvent[]>,
    onEvent: (callback: (event: import('../shared/types').BotActivityEvent) => void) => {
      const handler = (_event: any, ev: any) => callback(ev)
      ipcRenderer.on(IPC_CHANNELS.BOT_EVENT, handler)
      return handler
    },
    removeEventListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.BOT_EVENT, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.BOT_EVENT)
    },
    mailboxInfo: () => ipcRenderer.invoke(IPC_CHANNELS.BOT_MAILBOX_INFO) as Promise<import('../shared/types').BotMailboxInfo | null>,
    latestReply: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_LATEST_REPLY, sessionId) as Promise<import('../shared/types').BotLatestReply>,
    onExternalEvent: (callback: (event: import('../shared/types').BotExternalEvent) => void) => {
      const handler = (_event: any, ev: any) => callback(ev)
      ipcRenderer.on(IPC_CHANNELS.BOT_EXTERNAL_EVENT, handler)
      return handler
    },
    removeExternalEventListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.BOT_EXTERNAL_EVENT, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.BOT_EXTERNAL_EVENT)
    },
    avatars: () => ipcRenderer.invoke(IPC_CHANNELS.BOT_AVATARS) as Promise<import('../shared/types').BotAvatarImage[]>,
    memoryFile: (botId: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_MEMORY_FILE, botId) as Promise<string>,
    historyFile: (botId: string, date?: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_HISTORY_FILE, botId, date) as Promise<string>,
    historyDays: (botId: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_HISTORY_DAYS, botId) as Promise<string[]>,
    historyDay: (botId: string, date: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_HISTORY_DAY, botId, date) as Promise<import('../shared/types').BotHistoryEntry[]>,
    historySearch: (botId: string, query: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_HISTORY_SEARCH, botId, query) as Promise<import('../shared/types').BotHistoryHit[]>,
    historyPrune: (botId: string, days: number) => ipcRenderer.invoke(IPC_CHANNELS.BOT_HISTORY_PRUNE, botId, days) as Promise<number>,
    trpgState: (botId: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_TRPG_STATE, botId) as Promise<import('../shared/types').TrpgSnapshot>,
    onTrpgChanged: (callback: (botId: string) => void) => {
      const handler = (_event: any, botId: string) => callback(botId)
      ipcRenderer.on(IPC_CHANNELS.BOT_TRPG_CHANGED, handler)
      return handler
    },
    removeTrpgChangedListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.BOT_TRPG_CHANGED, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.BOT_TRPG_CHANGED)
    },
    alchemyState: (botId: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_ALCHEMY_STATE, botId) as Promise<import('../shared/types').AlchemySnapshot>,
    onAlchemyChanged: (callback: (botId: string) => void) => {
      const handler = (_event: any, botId: string) => callback(botId)
      ipcRenderer.on(IPC_CHANNELS.BOT_ALCHEMY_CHANGED, handler)
      return handler
    },
    removeAlchemyChangedListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.BOT_ALCHEMY_CHANGED, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.BOT_ALCHEMY_CHANGED)
    },
    playbooks: (botId: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_PLAYBOOKS_LIST, botId) as Promise<import('../shared/types').BrowserPlaybook[]>,
    savePlaybook: (botId: string, input: import('../shared/types').BrowserPlaybookInput) => ipcRenderer.invoke(IPC_CHANNELS.BOT_PLAYBOOKS_SAVE, botId, input) as Promise<import('../shared/types').BrowserPlaybook[]>,
    deletePlaybook: (botId: string, id: string) => ipcRenderer.invoke(IPC_CHANNELS.BOT_PLAYBOOKS_DELETE, botId, id) as Promise<import('../shared/types').BrowserPlaybook[]>,
    onPlaybooksChanged: (callback: (botId: string) => void) => {
      const handler = (_event: any, botId: string) => callback(botId)
      ipcRenderer.on(IPC_CHANNELS.BOT_PLAYBOOKS_CHANGED, handler)
      return handler
    },
    removePlaybooksChangedListener: (handler?: any) => {
      if (handler) ipcRenderer.removeListener(IPC_CHANNELS.BOT_PLAYBOOKS_CHANGED, handler)
      else ipcRenderer.removeAllListeners(IPC_CHANNELS.BOT_PLAYBOOKS_CHANGED)
    },
  },

  // SSH
  ssh: {
    hosts: () => ipcRenderer.invoke(IPC_CHANNELS.SSH_HOSTS_LIST) as Promise<import('../shared/types').SshHost[]>,
    saveHost: (host: import('../shared/types').SshHostInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.SSH_HOST_SAVE, host) as Promise<import('../shared/types').SshHost>,
    deleteHost: (id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SSH_HOST_DELETE, id) as Promise<{ success: boolean }>,
    connect: (options: import('../shared/types').SshConnectOptions) =>
      ipcRenderer.invoke(IPC_CHANNELS.SSH_CONNECT, options) as Promise<import('../shared/types').SshConnectResult>,
    disconnect: (id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SSH_DISCONNECT, id) as Promise<boolean>,
    home: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SSH_HOME, id) as Promise<string>,
    listDir: (id: string, path: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SSH_LIST_DIR, id, path) as Promise<{ name: string; path: string; type: string }[]>,
  },

}

contextBridge.exposeInMainWorld('api', api)