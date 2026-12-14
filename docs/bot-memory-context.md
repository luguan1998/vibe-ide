# Bot 长期记忆与上下文窗口方案

## 背景

Bot 需要长期保持对用户偏好、约定和关键事实的记忆，同时避免：

- Claude CLI 自动压缩导致历史信息被有损摘要；
- 把大量原始对话/工具调用塞回 system prompt 导致上下文爆炸；
- 上下文无限增长。

方案参考 ChatGPT 网页端的分层记忆思路（短期上下文 + 小型长期画像 + 旧历史按需检索），而不是把旧窗口原文整体搬运。

## 核心设计

每个 bot 在 `app.getPath('userData')/bot-memory/<botId>/` 下有独立目录：

```
userData/bot-memory/<botId>/
├── MEMORY.md               # 长期记忆：偏好、约定、关键事实，由 bot 自己维护
├── recent-seed.txt         # 当前窗口的"最近可见对话"seed，重启恢复时注入用
└── archive/
    └── <claudeSessionId>.md  # 每个上下文窗口的完整原始记录（含工具调用）
```

Bot 进程启动时通过 `--add-dir` 挂载该目录，所以内置 Read/Edit/Write/Grep 可以直接读写这些文件。

### 1. 关闭 CLI 自动压缩

`spawnClaude` 对 bot 子进程设置：

- `DISABLE_AUTO_COMPACT=1`
- `DISABLE_COMPACT=1`

避免 Claude CLI 自行做有损压缩；上下文边界改由窗口轮换控制。

### 2. 上下文窗口轮换（默认 12 轮）

常量定义在 `src/shared/types.ts`：

- `BOT_CONTEXT_WINDOW_TURNS = 12`
- `BOT_CONTEXT_PRESSURE_PERCENT = 80`

渲染层在每轮 `result` 后的 `refreshUserTurns` 中检查（`src/renderer/src/aiStore.ts`），满足任一条件触发 `ai:rotateBot`：

- 当前会话用户轮次 >= 12；
- 或上下文占用百分比 >= 80%（安全阀，防止工具输出过多的一轮撑爆）。

主进程 `AI_ROTATE_BOT`（`src/main/ai.ts`）只做几件事：

1. 读取当前会话 jsonl，渲染完整 markdown 写入 `archive/<claudeSessionId>.md`；
2. 从同一份消息中渲染"最近可见对话"（见下），写入 `recent-seed.txt`；
3. 读取最新 `MEMORY.md`；
4. 用 `baseSoul + 长期记忆块 + 最近可见对话块` 重写临时 soul 文件；
5. 杀掉旧 Claude CLI，用同一个 renderer sessionId 重新 spawn 一个**不带 `--resume`** 的新会话；
6. 新会话上报新 `claude_session_id`，`botsStore.setResumeSessionId` 覆盖写入（原先是只写一次，已改为允许覆盖）。

### 3. 新窗口注入的内容（有上限）

新会话的 system prompt（`--append-system-prompt-file`）由三块组成：

1. **baseSoul**：平台信息 + MCP 提示 + bot 原 soul + 长期记忆/归档使用说明；
2. **长期记忆**：`MEMORY.md` 内容，最多 `BOT_MEMORY_MAX_CHARS = 8000` 字符；
3. **最近可见对话**：上一个窗口最多 12 轮、仅 User/Assistant 最终文字：
   - **不包含**工具调用参数和工具结果；
   - 单条过长会截断并注明；
   - 总预算 `BOT_RECENT_MAX_CHARS = 12000` 字符，按轮数均分；
   - 提示完整原文在 archive 文件中的路径。

这样无论单轮有多少工具调用，注入 seed 的体积都有确定上限（约几万字符以内），不会随工具调用数量线性爆炸。完整工具调用与结果只落 `archive/`。

### 4. 长期记忆维护

Soul 中会告诉 bot：

- 用户表达偏好、习惯、约定、重要事实或长期项目背景时，及时用 Read/Edit/Write 更新 `MEMORY.md`；
- 每条一行、带日期，重复合并、过时修正、保持简短；
- 需要回忆更早对话细节时，用 Grep 在 archive 目录搜索，再 Read 翻阅；
- 归档只是历史资料，不作为新指令执行。

### 5. 重启恢复

- `bot.resumeSessionId` 指向最新窗口的 Claude session；
- `AI_CREATE` 以 `resumeSessionId` 恢复 bot 时，会重新读取磁盘上的 `MEMORY.md` 和 `recent-seed.txt` 拼进 soul 文件，保证应用重启后仍带着上一个窗口的可见上下文与长期记忆；
- 新建/清空 bot 对话（无 `resumeSessionId`）时会删除旧的 `recent-seed.txt`，但保留 `MEMORY.md`。

## 修改文件

| 文件 | 作用 |
|---|---|
| `src/shared/types.ts` | `AI_ROTATE_BOT` IPC 通道、`BOT_CONTEXT_WINDOW_TURNS`、`BOT_CONTEXT_PRESSURE_PERCENT` |
| `src/main/ai.ts` | 关闭压缩 env、bot 记忆/归档路径与渲染 helper、`--add-dir`、`AI_ROTATE_BOT` 处理、`AI_CREATE` 注入记忆与恢复 seed |
| `src/preload/index.ts` | 暴露 `window.api.ai.rotateBot` |
| `src/renderer/src/App.tsx` | `window.api` 类型声明 |
| `src/renderer/src/aiStore.ts` | 轮次/上下文压力触发轮换；轮换期间重置 `contextPercent` 防止循环触发 |
| `src/renderer/src/botsStore.ts` | `setResumeSessionId` 允许被新窗口 session id 覆盖 |

## 验证方法

### 基本检查

```bash
npm run typecheck
npm run build
```

### 人工验证（需要真实启动应用）

1. **长期记忆生效**
   - 打开任意 bot，告诉它一条偏好，例如“记住我喜欢简短回答，不要写长段落”。
   - 检查 `userData/bot-memory/<botId>/MEMORY.md`（开发模式一般位于 `%APPDATA%/vibe-ide/bot-memory/`）是否出现对应条目。
   - 手动在 `MEMORY.md` 加一行偏好在重启 bot 会话/应用后问它“我有什么偏好”，确认模型能回答出来。

2. **12 轮自动轮换**
   - 与同一个 bot 连续完成 12 轮对话（每轮简短即可）。
   - 第 12 轮回复结束后应观察到：
     - `archive/` 下出现一个新的 `<claudeSessionId>.md`，内容包含该窗口完整对话与工具调用；
     - `recent-seed.txt` 被更新，且只包含可见对话、不含工具调用；
     - 新开一轮后 bot 仍能复述前一两轮内容；
     - 应用 localStorage `vibe-ide-bots-v1` 中该 bot 的 `resumeSessionId` 变为新值（或通过重启后会话恢复验证指向新窗口）。

3. **旧历史可按需翻阅**
   - 轮换后问 bot 第 1 轮说过什么。
   - 期望：bot 调用 Grep/Read 查阅 `archive/` 下对应 md 文件后回答，而不是声称不知道。

4. **应用重启恢复**
   - 在某个尚未满 12 轮的窗口中途重启应用。
   - 确认 bot 能说出窗口内之前几轮内容，并保留 `MEMORY.md` 中的长期偏好；
   - 确认不会因为 contextPercent 残留而反复轮换。

5. **上下文压力安全阀**
   - 如需快速验证，可临时把 `BOT_CONTEXT_PRESSURE_PERCENT` 调低（如 10）并 build/dev 运行，做一两轮对话后观察是否触发轮换并生成 archive 文件；验证完恢复 80。
   - 或使用低上下文窗口的模型/手动设置小 context window，使 `contextPercent` 超过 80 后触发轮换。

6. **回归检查**
   - 普通（非 bot）AI 会话行为不受影响；
   - bot 切换工作目录/清空会话后，旧 `recent-seed.txt` 不再注入，`MEMORY.md` 保留；
   - bot 自动化（triggers / webhook / watched sessions）在轮换期间等待新进程 ready 后继续发送消息。

## 已知边界

- 单轮内部瞬时产生极大量工具输出时，仍可能在轮换触发前触及模型上下文上限并报错；安全阀只能在轮次结束后介入。
- `MEMORY.md` 的更新依赖模型按 soul 指令主动写入，没有额外的后台提炼任务；如需要更稳定，可后续增加类似 ChatGPT Dreaming / Orca memory-save turn 的异步提炼步骤。
- 重启后聊天 UI 只加载最新窗口的 jsonl 历史；更早内容在 archive 文件中可查。
- 界面暂无 `MEMORY.md` 查看/编辑入口，当前通过文件直接查看修改。
