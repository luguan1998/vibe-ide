# Bots 设计与实施方案

> 状态：P0–P4 已实现（2026-12-11）
> 日期：2026-12-11
> 目标读者：本项目开发者
>
> 实现备注：
> - 看板已整体删除，包括 BoardView / board.ts / board IPC / worktree 合并。
> - Bot 左栏、聊天、右栏三块已落地；聊天复用 AiTab `variant="bot"`。
> - 调度 Bot 与外观 Bot 走 Bot MCP（`resources/bot-mcp.js`）；Code Graph Bot 不注入专属工具。
> - Code Graph Bot 的 JSON 在聊天里收成卡片，右栏用 dagre 静态渲染，节点可点击打开文件。

## 0. 结论

Bot 不是“又一种会话”，而是一个全局的「角色 + 灵魂 + 工具集 + 右侧工作台」。

每个 Bot 底下挂一条隐藏的 Claude AI 会话，复用现有 AiTab；左栏 Bots 区是入口，中栏是聊天，右栏按 Bot 类型渲染专属面板。

已确认的四个产品决策：

1. 外观设置 Bot 以 **CSS snippets 为主，窗口截图辅助**。
2. Bots 是 **全局实体**；代码图谱 Bot 默认绑定创建时的活动工作区，可在设置里改 cwd。
3. 删除任务看板时，**看板及其 worktree 合并能力一起删除**。
4. 中栏助手回复与 AiTab 保持一致；回合摘要行把 `✻` 换成 Bot 头像，动词与 `for N tools` 文案保留。用户气泡与底部输入框保持现状。

---

## 1. 总体架构

```
BotsStore (localStorage)
   │  bot = { id, name, kind, soul, cwd, avatar, resumeSessionId }
   │
   ├─ 左栏 BotsSection ── 全量 sessions + agentStatus
   │      └─ Bot 子任务 = SessionTab.botId === bot.id
   │
   ├─ 中栏 BotChat ── AiTab variant="bot"
   │      ├─ 用户气泡、底部输入框：原样复用
   │      ├─ 助手回复：复用 AiTab MessageList；摘要行用 Bot 头像
   │      └─ Claude CLI 子进程（bot 自己的会话）
   │             └─ --mcp-config → bot MCP 管道 → 主进程 bot-tools
   │
   └─ 右栏 BotPanel ── 按 kind 注册
          dispatch   → 会话总览 / 进度
          appearance → snippets 管理 / 实时预览
          codegraph  → JSON 调用图
          custom     → soul / 对话信息
```

关键点：

- Bot 的会话 id 直接使用 `bot-<uuid>`，与真实会话隔离，aiStore / 主进程 `aiSessions` 不需要特殊分支。
- Bot 的 soul 不进命令行。Windows 下 `cmd.exe` 会把换行当命令分隔符，所以 soul 由主进程写成临时文件，用 `--append-system-prompt-file` 传入。
- Bot 会话加 `--system-prompt-snapshot off`。否则 CLI 默认把首次系统提示快照进对话，之后改 soul 再 resume 不生效。
- 调度 Bot 的工具、事件与控制桥，参考现有分支 `feat/session-supervisor` 和 `feat/ai-dispatch-sessions` 移植，不 merge 三个分支。

---

## 2. 删除任务看板（P0，独立提交）

看板由左栏入口、中栏 `centerView === 'board'`、主进程 worktree 记录三部分组成。

| 文件 | 处理 |
|---|---|
| `src/renderer/src/components/BoardView.tsx` | 删除 |
| `src/main/board.ts` | 删除 |
| `src/main/index.ts` | 删 `registerBoardHandlers` import 与调用 |
| `src/preload/index.ts` | 删 `board` namespace |
| `src/shared/types.ts` | 删 `BOARD_*` 频道、`WorktreeRecord*`、`Board*` 类型 |
| `src/renderer/src/App.tsx` | 删 BoardView import、`window.api.board` 类型、`boardActive/boardCenterShown`、`centerView 'board'`、`BOARD_FOCUS` 监听、`handleBoard*`、`boardCloseAsk` 弹窗及 UI、SessionPanel 的 `boardActive` |
| `src/renderer/src/components/SessionPanel.tsx` | 删 BoardView import、`boardActive` prop、Task Board 按钮/todo 徽标、`KanbanSquare/NotebookPen` |
| `src/renderer/src/styles/globals.css` | 删 `.board-reply-*` 规则 |
| `src/renderer/src/i18n.ts` | 删 Task Board 相关文案，更新“侧栏三个按钮”描述为两个 |
| `src/renderer/src/schedStore.ts`、`sessionIcon.tsx` | 只改注释 |
| `CLAUDE.md` | 删 `board.ts` / `BoardView` / board IPC 的架构描述 |
| `docs/planning/task-kanban-design.md` | 作为历史文档保留，不动代码 |

删除后验收：

- `rg "BOARD_|BoardView|window\.api\.board" src` 为 0。
- 应用能启动。
- worktree 会话仍由 AiTab / GitTab 原有能力创建。

---

## 3. 左侧 Bots 分栏

参考产品截图，左栏结构改为：

```
[应用信息头]
[New Session] [Session History]        ← 现有快捷操作，Task Board 移除
────────────────────────
▾ Bots      [搜索] [筛选] [+]
  [头像] Dispatcher          ● 2
     🏠 Home Chat             2m
     ◐ safari-pay-click       6m
     ✓ webkit-repro-test      2m41s
  [头像] Appearance          5h
  [头像] Code Graph          1d
────────────────────────
▾ Projects   [筛选] [+]
  [现有 cwd 分组卡片...]
```

### 3.1 交互规则

- **Bot 行**：头像 + 名称 + 右侧状态。状态优先级：
  1. needs you 徽标（有权限等待 / 待输入）
  2. running 旋转图标
  3. 相对时间
- **展开态**：选中 Bot 后展开子项；第一项固定 `Home Chat`，其余为 `SessionTab.botId === bot.id` 的会话。
- **子项状态**：running 显示旋转图标，完成显示绿色 ✓ + 相对时间，等待用户显示橙色徽标。
- **点击 Home Chat**：中栏进入 Bot 聊天，`centerView = 'bots'`。
- **点击子任务**：打开该真实会话，中栏切回终端 / AiTab，但 `activeBotId` 保持，右栏仍是 Bot 面板。
- **点击 Projects 会话**：清空 `activeBotId`，回到普通工作区。
- **Bot 子任务不重复出现在 Projects**：左栏只给 SessionPanel 过滤后的 `projectSessions`；全量 sessions 仍保留给中栏渲染和 BotsSection。
- **新建 / 编辑 Bot**：`+` 打开异步 Modal（禁止 `confirm/prompt/alert`），字段：头像 emoji、名称、类型、soul、cwd、模型。
- **删除 Bot**：异步确认；只删 Bot 定义和 AI 进程，不删它创建过的会话；会话的 `botId` 清空后回到 Projects。
- **搜索 / 筛选**：P0 先留图标入口，搜索按名称 / soul 过滤；筛选“只看需要我处理的 Bot”可放 P1。

### 3.2 头部与折叠

- `Bots` 与 `Projects` 各用一个可折叠 section header；折叠状态存 localStorage。
- Bots 区放在现有 quick actions 下方、会话列表上方。
- `SessionPanel` 不直接依赖 bot 逻辑，只接收一个 `botsSection?: ReactNode`，由 App 注入 `<BotsSection />`。

---

## 4. 中栏 BotChat

### 4.1 实现方式

给 AiTab 增加一个 `variant?: 'session' | 'bot'`（默认 `session`，不影响现有会话）：

- **用户气泡**：原样复用 `AiUserMessage`。
- **底部输入框**：原样复用 AiTab 内现有 textarea、附件、@ 引用、slash、模型选择、上下文条、停止按钮。
- **隐藏**：worktree 按钮、会话历史、分支图、会话重命名、权限模式选择等与 Bot 无关的头部操作。
- **新增 Bot 头部**：左栏返回按钮、Bot 头像 / 名称 / 类型、右侧模型与上下文信息。

### 4.2 助手消息

助手消息完全复用 AiTab 的 `MessageList` 回合视图，不再做单独气泡：

- thinking、工具调用与正文都按 AiTab 原逻辑渲染；回合结束后过程内容收进用户气泡下的摘要行。
- 摘要行唯一差异：普通会话是 `✻ Kneaded for N tools`，Bot 是 `🧭 Kneaded for N tools`（只把 ✻ 换成 Bot 头像，动词保留）。
- Code Graph Bot 的 `vibegraph` JSON 在正文位置收成“调用图已生成”卡片；右栏仍负责真正的图渲染。
- 注入的 `[session-events]` 用户消息不渲染成用户气泡。

这样用户气泡、输入框、助手回复三块与 AiTab 完全一致，只有摘要标签按 Bot 语义替换。

---

## 5. 右栏 BotPanel

右栏在 `activeBotId` 存在时替换为 Bot 专属面板，复用现有右栏宽度 / 拖拽 / 折叠外壳，不嵌进 RightPanel 的 tab 体系。

```
src/renderer/src/components/Bots/BotPanel.tsx   ← 按 kind 分发
  ├─ DispatchBotPanel.tsx
  ├─ AppearanceBotPanel.tsx
  ├─ CodeGraphBotPanel.tsx
  └─ CustomBotPanel.tsx
```

| kind | 右栏内容 |
|---|---|
| `dispatch` | 所有会话的实时总览：Needs you / Running / Idle；每行可跳转、打断；可切换“只看 Bot 创建的任务” |
| `appearance` | snippets 列表（启用开关、打开 CSS、重载）、当前主题、最近修改；与 AppearancePanel 共享主进程 snippets 实现与 `snippets:changed` 广播 |
| `codegraph` | 最新一条消息里的 `vibegraph` JSON 渲染成静态调用图；节点可点击打开代码；支持 Fit / 导出 JSON |
| `custom` | soul 预览、编辑入口、模型 / 上下文 / 消息数、清空对话 |

右侧面板不要求 Bot 处于 Home Chat：查看 Bot 子任务时仍保留 Bot 面板，这样调度 Bot 的进度始终可见。

---

## 6. 数据模型

```ts
// src/renderer/src/bots/types.ts
export type BotKind = 'dispatch' | 'appearance' | 'codegraph' | 'custom'

export interface Bot {
  id: string                 // bot-<uuid>，同时作为 AI sessionId
  name: string
  kind: BotKind
  avatar?: string            // emoji
  soul: string
  cwd: string
  model?: string
  resumeSessionId?: string   // Claude JSONL id，用于重启恢复
  createdAt: number
  builtin?: boolean
}
```

- 存储：`localStorage['vibe-ide-bots-v1']`，`useSyncExternalStore` 订阅，和 aiStore 同风格。
- 首次启动种入三个默认 Bot：Dispatcher / Appearance / Code Graph；只是定义，**不启动进程**。
- `SessionTab` 增加 `botId?: string`，随 `vibe-ide-open-sessions` 持久化。
- Bot 的 AI 会话 id = `bot.id`；打开 Bot 时才 `ensureCreated`，应用重启后按 `resumeSessionId` 恢复。
- 默认 cwd：调度 / 外观用 `window.api.appHome()`；代码图谱用创建时的 `activeSessionCwd`，也可在设置里改。
- 已有对话后再改 cwd 会破坏 `--resume` 查找，设置里直接提示“将开始新对话”并清空 `resumeSessionId`。

---

## 7. Bot 运行时

### 7.1 创建会话参数

`AiCreateOptions` / `EnsureCreatedOpts` 增加：

```ts
bot?: {
  id: string
  kind: BotKind
  soul: string
}
```

主进程在 `AI_CREATE` 时：

1. 把平台说明 + soul 写进 `%TEMP%/vibe-bot-soul-<sessionId>.txt`。
2. 传 `--append-system-prompt-file <path>`，同时传 `--system-prompt-snapshot off`。
3. 写 Bot MCP config `%TEMP%/vibe-bot-mcp-<sessionId>.json`，加一个 `--mcp-config`。
4. 记录到 `ManagedAiSession { botId, botKind, soulPath, botMcpConfigPath }`。
5. `forceStop` / resume / plan-execute 的所有重 spawn 路径都必须把这些字段带回去，否则 Bot 重启后工具和 soul 丢失。

### 7.2 Bot MCP

新增：

```
src/main/bot-tools.ts       ← 全局命名管道 + token + 工具分发
src/main/bot-control.ts     ← main → renderer 请求/应答桥
src/main/bot-events.ts      ← 会话事件缓冲与注入
resources/bot-mcp.js        ← stdio JSON-RPC ↔ 命名管道
```

复用 `computer-use.ts` / `browser-use.ts` 的成熟形态；工具分发按 `VIBE_BOT_KIND` 只返回对应工具，主进程仍二次校验。

### 7.3 渲染层控制桥

类似 `feat/session-supervisor` 的 `SESSION_CONTROL / SESSION_CONTROL_REPLY`：

```ts
BOT_CONTROL: 'bot:control'
BOT_CONTROL_REPLY: 'bot:controlReply'
```

渲染层暴露的操作：

- `snapshot`：全量会话 + name/cwd/kind/busy/waiting/needsInput/botId
- `createSession`：复用 `createTermSession` / `makeAiSessionTab`，创建时打 `botId`
- `resumeHistory`：复用 `handleResumeClaudeHistory / handleResumePiHistory`
- `closeSession`、`switchSession`、`openFile`
- `reloadSnippets`（外观 Bot 用）

### 7.4 事件与进度

在 `src/main/ai.ts` 的 `result`、`permission_request`、`request_user_input`、`exit` 以及 PTY 退出处发出：

```
turn_end / permission_waiting / ask_user / process_exit / stalled
```

- `watch_sessions` 把会话登记到当前 Bot。
- `send_message` / `create_session` 自动登记被操作会话。
- 事件按 1.5s 合批，以 `[session-events]` 前缀作为用户消息写进 Bot 的 stdin，触发 Bot 回复进度。
- 同时提供 `wait_for_events(timeoutMs)` 阻塞工具，最长 60s，给 Bot 主动轮询的退路。
- Bot 未打开但仍在运行时，事件照常注入；左栏状态徽标同步更新。
- 应用重启后不自动恢复监听，P1 可持久化 watch 列表。

### 7.5 权限

- Bot 会话统一 `permissionMode: 'bypassPermissions'`，否则每个工具都弹权限卡，体验不成立。
- Bot 自带的 Read / Grep / Bash 仍可用；soul 负责约束行为。
- dangerous 操作（关闭会话、删 Bot）在 soul 里要求先向用户说明；工具本身不静默删除。

---

## 8. 三个默认 Bot

### 8.1 Dispatcher（调度）

**Soul 重点**

- 你是调度者，不亲自改代码；只观察、派活、续聊、打断、汇报。
- 行动前先 `list_sessions`，优先复用 cwd 下已有空闲会话。
- 新建任务时写完整、自包含的 brief，不能假设新会话能看到当前对话。
- 收到 `[session-events]` 时用 1–3 行汇报：谁完成了什么、谁卡住了、下一步。
- 关闭 / 打断前说明原因。

**工具**

`list_sessions`、`get_session_digest`、`get_terminal_tail`、`create_session`、`send_to_session`、`interrupt_session`、`close_session`、`resume_history`、`list_history`、`watch_sessions`、`get_events`、`wait_for_events`、`switch_session`。

**右栏**

会话总览 Dashboard；Bot 创建的子会话在左栏嵌套显示，按 running / waiting / done 分组。

**验收流程**

1. 用户说“在 `E:/ai/testgit` 起两个会话分别修 X/Y，完成告诉我”。
2. Bot 调 `list_sessions` → `create_session` ×2（带完整 brief）→ `watch_sessions`。
3. 左栏 Dispatcher 下出现两个子任务，状态实时变化。
4. 任一任务 `turn_end`，Bot 收到事件并在聊天里汇报进度。
5. 用户说“打断第二个”，Bot 调 `interrupt_session`，第二个会话停止。
6. 用户说“续上第一个”，Bot 调 `send_to_session` 继续原会话。

### 8.2 Appearance（外观）

**Soul 重点**

- 你的作用面是 `snippets/` CSS 片段，不改应用源码。
- 优先改颜色变量；覆盖 `--ide-*` 必须 `!important`；颜色值用 `R G B`。
- 先读 `snippet_context` 看现有片段、启用状态、主题变量，再写新片段。
- 写完调用 `snippet_write` 并启用，然后 `snippet_reload`，再用 `app_capture` 截图确认。
- 同时回答本项目功能 / 快捷键问题，依据随包的 IDE guide；不确定就查 guide，不编。

**工具**

`snippet_context`、`snippet_list`、`snippet_write`、`snippet_toggle`、`snippet_delete`、`snippet_reload`、`app_capture`、`app_guide`。

**主进程改造**

- 把 `src/main/index.ts` 里 snippets 的目录 / 加载 / 开关逻辑抽到 `src/main/snippets.ts`，供 IPC 和 Bot 工具共用。
- 新增广播 `SNIPPETS_CHANGED`；主窗口收到后重新 `snippets.load()` 并更新 `#custom-css`，宠物窗口同步 `refreshCss`。
- 渲染层抽 `applySnippetsResult()` 到 `snippetsApply.ts`，AppearancePanel 与 Bot 面板共用。

**右栏**

SnippetsManager：列表 + 开关 + 打开 CSS + 重载。主进程读写与广播抽到 `src/main/snippets.ts`，AppearancePanel 与 Bot 面板共用同一份实现。

### 8.3 Code Graph（代码图谱）

**定位**

本项目提供的是**图谱呈现能力**（JSON → callgraph 图 → 点击跳代码），不是规定 LLM 必须用 codegraph 索引来探索。LLM 自己决定 Read / Grep / Glob / Bash / 搜索，最后按约定输出 JSON 即可。

**Soul 只写三件事**

1. **任务**：理解用户指定的代码范围，画出调用关系图。
2. **输出契约**：最终回复只包含一个 ` ```vibegraph ` 代码块，里面是约定 JSON；不要额外解释、不要多个图。
3. **约束**：节点 5–40 个、边 0–80 条；能确定文件行号的节点必须带 `file` + `line`；不确定的边不要画。

不写：

- ❌ 先调用 `codegraph_search`
- ❌ 必须先 callers 再 callees
- ❌ 固定探索顺序

**工具**

P0 不给 Code Graph Bot 注入任何专属 MCP 工具。它只使用 Claude 自带工具集（Read / Grep / Glob / Bash 等），完全自主探索。

这样不会出现“工具列表在暗示它该怎么查”的问题。后续如果确实需要更精确的符号检索，再把 `codegraph_*` 作为**可选工具**加进去，soul 里也只写“你可以使用”，不写“你必须先使用”。

**JSON 契约**

```json
{
  "version": 1,
  "title": "Checkout call flow",
  "nodes": [
    {
      "id": "checkout",
      "label": "checkout()",
      "kind": "function",
      "file": "src/pay/checkout.ts",
      "line": 12,
      "group": "pay"
    }
  ],
  "edges": [
    { "from": "checkout", "to": "payButton", "label": "calls" }
  ]
}
```

- `file` 可以是相对于 bot cwd 的路径；渲染时按 bot cwd 解析。
- 没有 `file` / `line` 的节点仍然渲染，但不可点击；有 `file` 的节点必须可点击打开代码。
- 渲染前做校验：节点 / 边数量上限、id 唯一、边端点存在；非法时右栏显示错误和原始 JSON，不白屏。

**中栏与右栏**

- 中栏：Bot 回复里的 ` ```vibegraph ` 代码块不再原样展开，收成一张“调用图已生成 · N 个节点”的卡片；点击卡片可在右栏聚焦。
- 右栏：`BotGraphView` 用 dagre 布局渲染静态调用图，节点点击 `openFileView(file, line)`；支持 Fit、导出 JSON。
- 图谱不在聊天里重复渲染，避免同一份数据出现两次。

**验收**

1. 用户问“画一下 AiTab 发送消息的调用链”。
2. LLM 自行决定怎么读代码，可以是 Grep、Read、搜索，完全自由。
3. 最终回复包含一个合法 `vibegraph` JSON。
4. 右栏出现调用图；点击节点打开对应文件行。

### 8.4 Custom（自定义）

- 只使用用户填写的 soul + Claude 自带工具。
- 右栏显示 soul、模型、上下文、消息数、编辑 / 清空。
- 不注入 Bot MCP，避免无意义的工具干扰。

---

## 9. 文件级改造清单

### 9.1 新增

```
src/renderer/src/bots/types.ts
src/renderer/src/bots/defaults.ts
src/renderer/src/botsStore.ts
src/renderer/src/components/Bots/BotsSection.tsx
src/renderer/src/components/Bots/BotRow.tsx
src/renderer/src/components/Bots/BotCreateModal.tsx
src/renderer/src/components/Bots/BotPanel.tsx
src/renderer/src/components/Bots/DispatchBotPanel.tsx
src/renderer/src/components/Bots/AppearanceBotPanel.tsx
src/renderer/src/components/Bots/CodeGraphBotPanel.tsx
src/renderer/src/components/Bots/CustomBotPanel.tsx
src/renderer/src/components/Bots/BotGraphView.tsx
src/renderer/src/bots/graphSchema.ts
src/renderer/src/bots/applySnippets.ts
src/main/bot-tools.ts
src/main/bot-control.ts
src/main/bot-events.ts
src/main/snippets.ts
resources/bot-mcp.js
```

### 9.2 修改

```
src/shared/types.ts          BotKind / Bot 相关类型、BOT_CONTROL*、SNIPPETS_CHANGED、AiCreateOptions.bot
src/preload/index.ts         bot namespace、snippets.onChanged
src/renderer/src/App.tsx     activeBotId / centerView 'bots' / 右栏 BotPanel / 控制桥 / 会话过滤 / ESC 基础视图
src/renderer/src/sessionRestore.ts  SessionTab.botId + 持久化
src/renderer/src/aiStore.ts  EnsureCreatedOpts.bot
src/renderer/src/components/AiTab/index.tsx  variant="bot"、bot 参数透传、隐藏无关头部
src/renderer/src/components/AiTab/messages.tsx  AiUserMessage 过滤 session-events；MessageList 支持 Bot 摘要标签
src/renderer/src/components/SessionPanel.tsx  botsSection / projects header、删看板
src/renderer/src/components/AppearancePanel.tsx  复用 snippets 应用逻辑
src/renderer/src/styles/globals.css  Bot 气泡样式、删 board 样式
src/renderer/src/i18n.ts             新文案、删看板文案
src/main/ai.ts                       bot 参数、soul 文件、MCP config、事件、所有 respawn 路径
src/main/index.ts                    registerBot*、删 board
src/main/pty.ts                      readTerminalTail / writeTerminalSession（调度 Bot 用）
src/main/ai-plan-execute.ts / ai-revert.ts  重 spawn 时保留 bot 字段
CLAUDE.md                            架构与 IPC 列表更新
```

---

## 10. 实施阶段

| 阶段 | 内容 | 产出 / 验收 |
|---|---|---|
| **P0 看板清理** | 按第 2 节全删 | `rg` 无残留，应用启动正常 |
| **P1 Bot 骨架** | botsStore、默认三 Bot、左栏 Bots 区、新建 / 编辑 soul、AiTab variant、右侧 Custom 面板 | 可创建自定义 Bot，聊天正常，重启后恢复对话 |
| **P2 Dispatcher** | Bot MCP 管道、控制桥、事件总线、调度工具、子会话 `botId` 过滤、会话 Dashboard | 创建 / 续聊 / 打断 / 监听完成并汇报的完整闭环 |
| **P3 Appearance** | snippets 主进程抽取、Bot 工具、实时 CSS 广播、SnippetsManager、截图工具 | Bot 写 CSS 后界面即时变化，可开关 / 回滚 |
| **P4 Code Graph** | vibegraph schema、JSON 解析、静态图渲染、点击跳代码 | 对话产出图，节点可打开文件 |
| **P5 收尾** | i18n、焦点 / 快捷键、内存生命周期、文档、typecheck、test | 全量验收通过 |

工作量大致：

- P1：2–3 人日
- P2：3–4 人日
- P3：2 人日
- P4：2–3 人日
- P5：1–2 人日

P2 是风险最大的一段，主要成本在 MCP 控制桥和事件注入。

---

## 11. 风险与边界

1. **AiTab 回归**：所有 Bot 改动走 `variant` 分支，默认路径不动；完成后重点回归现有会话。
2. **Windows 命令行**：soul 必须走文件，不能直接拼进 `--append-system-prompt`；已实测 `--append-system-prompt-file` 存在。
3. **soul 修改不生效**：加 `--system-prompt-snapshot off`，并提供“保存并重启当前对话”。
4. **事件消息污染历史**：注入前缀 `[session-events]`，Bot 消息列表过滤；普通会话不受影响。
5. **Bot 进程内存**：三个默认 Bot 只在首次打开时启动；不预启动。调度 Bot 在 watch 期间保持存活，其余可后续加空闲销毁。
6. **重启后监听丢失**：P0 明确不恢复 watch；P1 再持久化。
7. **codegraph 全局单例**：Code Graph Bot P0 不接 codegraph 工具，因此不涉及该竞争；后续作为可选工具接入时再处理按 root 缓存。
8. **安全边界**：Bot 工具只接受已存在的 cwd、限制 snippet 文件名、禁止通过工具执行任意 shell；Bot 自带的 Bash 仍受 Claude CLI 权限模式控制（Bot 默认 bypass，需在 soul 中约束）。

---

## 12. 不做的事

- 不做 Bot 市场、跨设备同步、向量记忆。
- 不做多 Bot 协作 / 班组编排。
- 不做自定义工具 DSL；工具集由 `kind` 决定。
- 不预置权限配置 UI；Bot 默认 bypass，靠 soul 约束。
- 不保留看板数据迁移；项目处于早期，直接删。
- Code Graph Bot P0 不要求、也不注入 codegraph 工具；LLM 自主选择探索方式。
