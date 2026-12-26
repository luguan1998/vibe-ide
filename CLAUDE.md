# CLAUDE.md

Vibe IDE — Electron 桌面 IDE：终端、git、文件编辑/diff、内容搜索、会话管理、AI 对话与 Bot。electron-vite + React + TypeScript + Tailwind CSS。
- 不要加注释，除非是反复修改的问题。
- ui 交互相关的修改只需要人类验证，ai 只负责检查基本语法。
- 初期开发阶段，不考虑存量场景（无需迁移/兼容），优先简洁方案保证代码易拓展。

## UI Coding Rules

1. **禁用同步弹窗** — 严禁 `confirm()` / `prompt()` / `alert()`。确认/输入统一用异步 Modal（参考 `confirmAction` 状态 + fixed 弹窗，或内联 `<input>` 编辑）
2. **主题适配优先减法** — 颜色修改优先，几何修改要讨论
3. **hover 才现的控件不占位** — 用 `display: none` ↔ `display: flex`（手写 CSS，如 `.file-tab__header .header-action`），不要 `opacity: 0` / `visibility`（仍占宽高，会提前截断同行标题）
4. **自明性** — 不要加多余的文字说明。 
5. **骨架对齐** — 同个画板上各个组件也要一致风格对齐。

## Commands

```bash
npm run dev           # electron-vite dev，热更新
npm run build         # electron-vite build → ./out/
npm run typecheck     # tsc -b（易 OOM；小验证用 esbuild 单文件转译）
npm run build:win:7z  # build + 打包 win 7z
npm run release       # 发版：更新日志 → tag → push，CI 发布
npm test              # node --test test/**/*.test.mjs
npm run test:perf     # 性能测试（自动 build/启动/采样/关闭）
npm version patch     # 修 bug
npm version minor     # 新功能
```

## Architecture

```
src/
├── main/           # 主进程：pty/git/file/search/watcher/codegraph/ai/bot/snippets/voice/lsp/ssh…（文件名即功能）
├── preload/        # contextBridge 桥接，命名空间与 IPC 频道见下
├── renderer/src/
│   ├── App.tsx     # 三栏布局、会话管理、全局快捷键、文件 tab 入口
│   ├── themes/     # 主题 + Monaco 主题 + ThemeProvider
│   └── components/ # TerminalView/DiffViewer/RightPanel 各 tab/AiTab/Bots/预览/桌宠…（文件名即功能）
└── shared/         # IPC 通道常量 + 跨层类型（types.ts）、编码探测（encodings.ts）
```

- **IPC**：频道与类型在 `src/shared/types.ts`，桥接在 `src/preload/index.ts`，新增方法两处同步 + `App.tsx` 的 `window.api` declare
- **路径别名**：`@renderer/*` → `src/renderer/src/*`、`@shared/*` → `src/shared/*`
- **依赖要点**：`node-pty`（Rollup external）、`@xterm/xterm`、`@monaco-editor/react`、`simple-git`、`iconv-lite`/`jschardet`、`sherpa-onnx-node`（语音，进程内识别无端口，模型放 exe 同级 `models/`）。搜索用系统 `rg`（无则 Node 回落）；pi 后端走全局 `pi` CLI
- **xterm 自绘滚动条**：6.x 的 DOM 滚动条 `.xterm-slider` 不受 `::-webkit-scrollbar-*` 影响，snippets 改其 `background` 需 `!important`；原生 `.xterm-viewport` 滚动条应 `display: none`

## 会话转录读取（主进程内存陷阱）

**禁止"每次要用就整读整本 jsonl"** — 运行期高频事件（每回合末、每次 `Edit`/`Write`）会反复取派生量，3MB 级转录整读可把主进程堆冲到 GB（分析见 `docs/memory-analysis.md §13`）。
已有可复用件，不要各写一份：`readUserTurnsCached`（按 size/mtime 缓存 turns）、`readSessionHeadLines`（列表 meta 只读前 40 行）、`toolResultText`（图片块换占位）；stdout 切行用 `session.lineBuffer: Buffer` 按字节找 `\n` 再逐行 decode。
内存问题只认打包版 + private bytes。

## Session Independence

Each terminal session owns its RightPanel/GitTab state independently — **no global singletons in renderer state.**

- RightPanel/GitTab 的会话状态按 `activeSessionId` keyed（`Record<string, ...>`），不存单值
- 主进程 `git.ts` 全局 `gitInstance`，渲染层在 `useEffect` 里按 per-session 路径调 `git.setWorkspace()` 补偿
- 不要只靠 `workspacePath` prop 变化判断切会话（两会话可能同 cwd）
- **`pendingPathRef` 防 stale**：异步加载路径相关数据（git status、CLAUDE.md commands）时，`await` 后对比 `pendingPathRef.current !== targetPath`，变了就丢弃。参考 `AuxTab.tsx`
- **例外：文件 Tab（FileTabsView / useFileTabs）全局共享一份**。收起走 `returnToBaseView()`（tab 保活）；切会话由 `applySessionTabPolicy()` 清理（中栏 diff → 全关回终端，有未保存先确认；右栏 overlay 且 cwd 未变 → 保留）。入口统一在 `App.tsx`，不要在 tab 内散写 session 判断

## Bots

Bot = 全局「角色 + soul + 工具集 + 右栏面板」，底下是**一条隐藏 AI 会话**（session id 即 bot.id，前缀 `bot-`），复用 AiTab。

- **左栏**：`BotsSection` 在 SessionPanel 顶部，`projectSessions` 过滤 `botId` 避免重复；**中栏**：`centerView === 'bots'` → `BotChat` 包 AiTab `variant="bot"`（差异只在回合摘要行图标）；**右栏**：`activeBot` 存在时 `BotPanel` 替换 RightPanel，按 kind 分发。查看 Bot 子会话时仍保留 Bot 面板
- **soul**：主进程写临时文件，经 `--append-system-prompt-file` 传入（Windows 不能直接拼 `--append-system-prompt`，换行会被 cmd 当命令分隔）
- **工具**：`bot-tools.ts` 起命名管道，`resources/bot-mcp.js` 按 `VIBE_BOT_KIND` 选工具集；渲染层状态经 `bot-control.ts` 请求应答
- **事件**：`bot-events.ts` 监听 turn_end/permission/ask_user/process_exit，以 `[session-events]` 前缀注入 Bot stdin（AiUserMessage 过滤不渲染）
- **Code Graph Bot 不注入专属 MCP 工具**：LLM 自由探索，最终只输出 ```vibegraph JSON，`BotGraphView` 渲染

## Navigation & Focus

| 快捷键 | 行为 |
|--------|------|
| `Ctrl+ArrowLeft/Right` | 切换右侧 panel tab 并聚焦（Git/Aux→容器，Search→input） |
| `Ctrl+ArrowUp/Down` | blur 右侧 panel → 切换 session → 聚焦新终端 |

1. 切 tab 聚焦用 `focus({ preventScroll: true })`
2. 各 tab 键盘导航 idx 独立，切 tab / 切 session 时复位为 `null`
3. tab 内全局 `keydown` 监听器必须检查 `isActiveRef.current` 和修饰键，非活动或有修饰键直接 return

## CSS Snippets

`{exeDir}/snippets/*.css`（启用状态自动写入 `snippets.json`，重启生效）

- 覆盖主题色变量必须 `!important`（`ThemeProvider` 用内联 `setProperty`，优先级 1000）：`:root { --ide-accent: 255 179 0 !important; }`；BEM 语义类名无需
- 颜色写 `R G B` 空格分隔，不要 `#hex` / `rgb()`，否则 Tailwind `/50` 透明度失效
