# Bot 长期记忆与上下文方案

## 背景

Bot 需要长期保持对用户偏好、约定和关键事实的记忆，同时能回答更早对话的细节。方案尽量简单，参考 ChatGPT 网页端的做法：

- 一份小型长期记忆 `MEMORY.md`，由 bot 自己维护，每次启动/恢复注入 system prompt；
- 上下文交给 Claude CLI 原生自动压缩（auto-compact），不做固定轮数轮换；
- 完整历史对话本来就有 JSONL，不另存副本、不拼进 prompt，只把路径告诉 bot，需要时用 Grep/Read 翻阅；
- 额外由主进程自动维护一份按天归档的问答卷宗，供 BM25 检索和 `memory_recent`。

## 核心设计

每个 bot 在 `app.getPath('userData')/bot-memory/<botId>/` 下有独立目录：

```
userData/bot-memory/<botId>/
├── MEMORY.md              # 长期记忆：偏好、约定、关键事实，由 bot 自己维护
├── history.txt            # 该 bot 所有原始 transcript JSONL 的路径，每行一个
├── offsets.json           # 每个原始 transcript 已入库到的字节偏移
├── staging/
│   └── YYYY-MM-DD.jsonl   # 当天问答记录，主进程 turn_end 自动追加
└── archive/
    └── YYYY-MM-DD.jsonl   # 跨天后从 staging 封存过来的旧日期问答记录
```

Bot 进程启动时通过 `--add-dir` 挂载该目录，所以内置 Read/Edit/Write/Grep 可以直接读写这些文件。

### 各文件放了什么

| 文件 | 内容 | 谁写 | 谁读 |
|---|---|---|---|
| `MEMORY.md` | Bot 长期记忆正文（每条一行、带日期），不超过 8000 字符注入 system prompt | Bot 自己按 soul 指令用 Read/Edit/Write 维护；不存在时主进程创建空文件 | 主进程 spawn/resume 时注入；用户在右侧面板「记忆」按钮用 Monaco 编辑 |
| `history.txt` | 该 Bot 所有原始 Claude transcript 的 `.jsonl` 绝对路径，每行一个，去重只追加 | 主进程：新会话首次上报 session id、`--resume` 恢复旧会话时记录 | Bot 用 Read 查看路径，再 Grep/Read 原始 JSONL |
| `offsets.json` | `{ [jsonlPath]: 已读取字节数 }`，增量入库用 | 主进程 `ingestOnce` | 主进程 `ingestOnce` |
| `staging/YYYY-MM-DD.jsonl` | 当天问答记录，每行一条 `{ ts, role, text, session? }`（`role` 为 `user` / `assistant`） | 主进程在 `turn_end` 时从原始 JSONL 增量抽取并追加 | 历史搜索、`memory_search` / `memory_recent`、用户点「打开对话记录」 |
| `archive/YYYY-MM-DD.jsonl` | 跨天后从 staging 封存过来的同日问答记录，格式与 staging 完全相同 | 主进程 `rollupOldStagingOnce` | 同上 |

问答卷宗只保留**用户发的话和助手最终回复**：

- 用户消息：只取字符串 content，跳过 `isMeta`、`promptSource === 'system'`、空文本和 `[session-events]` 开头的事件注入；
- 助手消息：同一 `message.id` 的流式片段合并成一条；**任何包含 `tool_use` 的助手消息整条跳过**（中间过程不记录），只保留纯文本回复；
- 不记录工具名、工具参数和工具输出；完整工具调用细节在 `history.txt` 指向的原始 JSONL 里。

### 1. 上下文窗口：交给 CLI 原生压缩

`spawnClaude` 不再对 bot 设置 `DISABLE_AUTO_COMPACT` / `DISABLE_COMPACT`，bot 会话与普通会话一样由 Claude CLI 自动压缩上下文。完整历史始终保留在 Claude 配置目录的 JSONL 里（`<configDir>/projects/<normalized-cwd>/<claudeSessionId>.jsonl`）。

### 2. 原始历史记录：只给 JSONL 地址

主进程维护 `history.txt`：

- `AI_CREATE` 恢复已有会话（`resumeSessionId`）时把对应 JSONL 路径写入索引；
- 新会话在 CLI 首次 `system init` 上报 `claude_session_id` 时写入索引；
- 写入去重，只追加不删，所以清空对话/新建会话后旧记录仍可翻。

System prompt 里说明：完整原始记录（含工具调用和结果）以 JSONL 保存在 `history.txt` 列出的文件里；需要工具调用细节时用 Grep/Bash 搜索再用 Read 翻阅。没有专门检索原始 JSONL 的 MCP 工具，Bot 走内置文件工具。

### 3. 长期记忆：MEMORY.md

- `AI_CREATE` 每次 spawn（包括 `--resume` 恢复）都会读取最新 `MEMORY.md`，拼进临时 soul 文件（`--append-system-prompt-file`），配合 `--system-prompt-snapshot off` 保证改过记忆后重启/恢复生效；
- `MEMORY.md` 注入上限 `BOT_MEMORY_MAX_CHARS = 8000` 字符；
- Soul 指令要求 bot 在用户表达偏好、习惯、约定、重要事实、长期项目背景或说「记住…」时，立即用 Read/Edit/Write 更新 `MEMORY.md`；每条一行、带日期，重复合并、过时修正、保持简短；定时提醒类需求走触发器，不写进 `MEMORY.md`；
- 新建/清空 bot 对话只重置 `resumeSessionId`，保留 `MEMORY.md`。

### 4. 每日问答卷宗与检索

- **入库**：每次 `turn_end`，主进程按 `offsets.json` 记录的字节偏移增量读取该 bot 的原始 JSONL，用 `createStagingBuilder` 抽取问答，按消息本地日期追加到 `staging/YYYY-MM-DD.jsonl`；同一文件不会重复入库；
- **封存（rollup）**：跨天后首次入库 / 检索 / 打开记录时，`rollupOldStagingOnce` 过滤掉异常行，把旧日期 staging 原样写成 `archive/YYYY-MM-DD.jsonl` 并删除 staging 文件；归档与 staging 同为 JSONL，一天一条流水；
- **回填**：bot spawn 时异步遍历 `history.txt` 中的历史 transcript 增量入库；
- **检索工具**（所有 bot 的 MCP 工具集都附加，声明在 `resources/bot-mcp.js`，实现在 `src/main/bot-memory.ts` / `src/main/bot-tools.ts`）：
  - `memory_search(query, k)`：主进程纯 TS BM25（中英文分词）检索全部 archive + 当天 staging，只对问答正文分词，返回日期、时间、角色、会话、分数、片段（约 320 字符窗口）和文件路径，Bot 可再 Read 原文；
  - `memory_recent(days)`：返回最近 N 天（默认 3，最大 14）的问答消息，按时间升序取最后 80 条，单条截断 1000 字符；
- 不做 LLM 摘要，不记录工具调用。

## 右侧面板（Bot 自动化面板）

- **历史记录搜索框**（触发器和等待列表底部）：聚焦展开，按日期分 tab 列出当天问答，或在输入关键词后走 `historySearch` 全文检索；展开区最高 `50vh` 内部滚动；
- **清理旧记忆**（搜索框右上角扫帚菜单）：
  - 「打开对话记录」：打开当前选中日期对应的问答卷宗文件（`staging/<date>.jsonl` 或 `archive/<date>.jsonl`），走 `BOT_HISTORY_FILE` → `getBotHistoryRecordFile(botId, date)`；
  - 「清理 N 天前」：删除 `archive/` 中日期早于 N 天前的归档文件，`MEMORY.md` 和较新记录保留；
- **记忆**按钮：用 Monaco 打开 `MEMORY.md` 直接编辑；
- **重启 Bot**：重启会话进程（保留对话）让最新记忆重新注入 system prompt；
- **每日梦境（Daily dream）**：默认给新建的 Bot 配一个每天 02:00（按 Bot 数量错开 10 分钟）的 `daily-dream` 触发器，prompt 要求 Bot 回顾最近对话、合并更新 `MEMORY.md`；地下城主（trpg）不默认带，也不显示「创建每日梦境」按钮，它默认只带每天 21:00 的离线世界推进触发器。

## 修改文件

| 文件 | 作用 |
|---|---|
| `src/main/bot-memory.ts` | bot 记忆目录、`MEMORY.md` / `history.txt` helper、transcript 增量入库、每日 rollup、BM25 检索、`memory_recent`、按日期取卷宗路径 |
| `src/main/ai-text.ts` | `cleanText` 公共文本清理（主进程 AI 与 bot 记忆共用） |
| `src/main/ai.ts` | 关闭 bot 压缩禁用 env；`--add-dir`；`AI_CREATE` 注入记忆并登记 resume 转录路径；`system init` 登记新会话转录路径；`turn_end` 触发出库 |
| `src/main/bot-tools.ts` / `resources/bot-mcp.js` | 所有 bot 附加 `memory_search` / `memory_recent` 工具 |
| `src/main/index.ts` | bot 记忆相关 IPC：`BOT_MEMORY_FILE` / `BOT_HISTORY_FILE` / `BOT_HISTORY_DAYS` / `BOT_HISTORY_DAY` / `BOT_HISTORY_SEARCH` / `BOT_HISTORY_PRUNE` |
| `src/renderer/src/botsStore.ts` | `setResumeSessionId` 仅在首次设置；新建 Bot 默认触发器 |
| `src/renderer/src/components/Bots/BotAutomationPanel.tsx` | 「记忆」按钮、每日梦境按钮、嵌入历史搜索 |
| `src/renderer/src/components/Bots/BotHistorySearch.tsx` | 日期列表、搜索、清理旧记忆菜单与「打开对话记录」 |

## 验证方法

1. **长期记忆生效**
   - 打开任意 bot，告诉它一条偏好，例如「记住我喜欢简短回答」。
   - 检查 `userData/bot-memory/<botId>/MEMORY.md` 是否出现对应条目。
   - 重启 bot 会话/应用后问它「我有什么偏好」，确认模型能回答出来。
2. **历史可按需翻阅**
   - 检查 `userData/bot-memory/<botId>/history.txt` 是否有当前会话 JSONL 路径。
   - 新建会话或清空对话后问 bot 之前某轮说过什么，期望它 Grep/Read `history.txt` 里的 JSONL 后回答。
3. **长对话不中断**
   - 连续多轮对话确认不会再发生会话重启/上下文重置；上下文满时由 CLI 自动压缩。
4. **每日卷宗与检索**
   - 与 bot 对话后检查 `staging/YYYY-MM-DD.jsonl` 只出现用户消息和助手最终回复（无 `tools` 字段、无带工具调用的中间消息）；跨天后检查旧日期已改为 `archive/YYYY-MM-DD.jsonl` 且 staging 中旧文件被移除。
   - 在历史面板切换日期 tab，点扫帚 →「打开对话记录」，应打开当前选中日期对应的 `.jsonl`。
   - 问 bot 更早对话里的关键词，期望它调用 `memory_search` 或 `memory_recent` 并依据片段回答。

## 已知边界

- `MEMORY.md` 的更新依赖模型按 soul 指令主动写入；每日梦境触发器只是定时提醒整理，没有该触发器时可在自动化 tab 底部一键创建。
- 压缩由 CLI 自行触发，压缩前没有额外的记忆保存回合。
- 重启后聊天 UI 只加载当前会话的 JSONL；更早会话的 JSONL 仍在 `history.txt` 里可查。
- 问答卷宗不保存工具名、参数和输出；需要工具调用细节只能经 `history.txt` 读原始 JSONL。
- 检索为内存 BM25，每次扫描全部卷宗，适合早期数据量；`listBotHistoryDays` / `getBotHistoryDay` 只返回有正文的日期和消息。
- 仅在读取时过滤；修改前已经写入 staging/archive 的旧记录（含 `tools` 或中间过程）不会自动清理。
- 仅覆盖 Claude CLI 的 bot 会话，Pi 后端暂不走该归档链路。
