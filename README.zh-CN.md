# Vibe IDE

[English](README.md) | **中文**

> 一款面向"氛围编码"（Vibe Coding）的桌面 IDE —— 三栏布局：左侧会话管理、中间原生终端、右侧 Git/Aux/Dir/搜索工具，并内置 Claude Code 与 pi Agent 后端、实验性 Bots、LSP 跳转、SSH 远程工作区、实时代码图、嵌入式浏览器与桌面宠物，让开发流保持顺畅不中断。

---

## 快速上手：四种基本用法

Vibe IDE 的中间栏有三种核心使用方式 —— **终端（Terminal）**、**Claude GUI** 和 **pi**，此外还有实验性的 **Bots** 模式来统筹它们。两种 AI 模式共用同一套聊天界面，也都共用左侧会话列表和右侧工具面板；Claude Code 和 pi 的历史会话都可以在“会话历史”中恢复。

### 1. Terminal —— 原生终端

- 默认中间视图，日常 Shell 命令、Git 操作、脚本调试都从这里开始，相当于 PowerShell / bash 的增强版。
- 支持多终端会话、命令历史、右键粘贴、点击文件路径跳转，以及 `Ctrl+=` / `Ctrl+-` 实时调节字号。
- SSH 远程会话在目标主机上运行真实 Shell，并自动 `cd` 到远程工作目录。

### 2. Claude GUI —— Claude Code 桌面 GUI

- 新建会话时选择 **Claude**，即可打开内置的 Claude Code 桌面图形界面。
- 本质是 Claude Code CLI 的桌面 GUI 前端：在聊天框里直接提需求，实时流式查看回答、思维块、工具调用和权限提示。
- 支持会话历史、模型切换、Plan→Execute、回退/Fork（基于 CLI 文件 checkpoint）、Worktree 导航等，适合把编码任务交给 Claude 去执行。

### 3. pi —— 另一种 AI 后端

- 新建会话时选择 **Pi**（或在空会话中把 Claude 会话的后端切换为 pi），即可用 `pi` CLI 驱动同一套聊天界面，而不再走 Claude Code。
- pi 以 RPC 子进程方式运行，会话历史独立存放在 `~/.pi/agent/sessions`，可在“会话历史”中浏览与恢复。
- 支持模型选择、思考强度、权限提示，以及与 Claude 后端一致的流式输出 / 工具调用渲染。

### 4. Bots —— 自主智能体（实验性）

- Bot 是位于会话之上的全局角色，各自拥有 soul、工具集和右栏工作台；每个 Bot 背后是一条隐藏的 AI 会话，复用同一套流式聊天界面。
- 内置类型：**Dispatcher**（调度会话）、**Appearance**（用 CSS 片段重塑界面）、**Code Graph**（画调用图）、**Browser Control**（驱动内置浏览器），以及 **Custom** 自定义 Bot。
- 支持定时 / 一次性 / 会话事件 / 外部触发，并可持久化长期记忆与浏览器 Playbook。

---

## 截图

| 终端 | Git 管理 |
|------|----------|
| ![终端](build/term.png) | ![Git](build/git.png) |

![Diff](build/diff.png)

## 功能详解

### 🔵 左侧面板 — 会话与导航
- **多终端 & AI 会话** — 自由创建（本地或 SSH）、克隆、重命名、切换、关闭，按工作区分组
- **Bots 分区** — 固定在会话列表顶部，Bot 子会话挂在其下
- **最近文件与目录** — 快速重开，跨启动持久化
- **Claude 状态指示** — 简单字符检测 Claude Code 运行状态，提供导航仪表
- **命令历史** — 每条会话保留 500 条历史，支持查看和复制

### 🟢 中间 — 终端 / 编辑器 / 预览 / 浏览器
- **原生终端** — xterm.js + node-pty（PowerShell / pwsh），WebGL 渲染器，含剪贴板、链接、unicode-graphemes 插件
- **程序状态协议** — 终端可通过 OSC 7501 回报 busy/idle 状态给 IDE
- **链接跳转** — 终端输出中的文件路径（`./src/file.ts:10`）点击即开
- **右键黏贴** — 右键直接粘贴剪贴板内容，支持 bracketed paste mode
- **Shift+Enter** — 换行不发送，方便输入多行命令
- **字号调节** — `Ctrl+=` / `Ctrl+-` 随时调整
- **终端背景图** — 通过 `--terminal-bg-image` CSS 变量设置，兼容 WebGL 透明
- **Monaco 编辑器** — 直接编辑文件，30+ 语言语法高亮，编码自动识别（jschardet + iconv-lite）
- **LSP 跳转** — TypeScript/JavaScript（typescript-language-server）、Python（Pyright）、C/C++（内置 clangd）：跳转定义、查找引用、调用关系查询，自动识别工程根并辅助生成编译数据库
- **文件标签页** — 多文件在中栏保活，`Esc` 收起回终端
- **Git Diff** — 并排 Diff 对比，逐区块查看变更，`空格` 跳下一处，支持文件回放
- **Markdown 预览** — GFM + mermaid 图表，frontmatter、大纲、搜索、内联编辑、粘贴图片，内置 LXGW 字体
- **PDF 预览** — 内嵌查看 `.pdf` 文件
- **图片预览** — `file://` 查看器
- **表格预览** — CSV / Excel（`.xlsx`）表格化展示
- **嵌入式浏览器** — Chromium webview（可在中栏或停靠右栏），含地址栏、前进/后退，以及元素拾取器（生成 CSS 选择器作为 AI 输入）；浏览器 MCP 工具（snapshot / click / fill / eval / console / 弹窗 / 截图）和可选的桌面 computer-use MCP（截屏、鼠标键盘）让 Agent 直接操作

### 🟡 右侧面板 — 多功能侧栏
- **Git** — 图形化暂存/取消暂存、提交 (Ctrl+Enter)、分支切换、Stash 操作（支持单文件 stash）、推送、Worktree、行日志、可视化提交图（支持剪枝）、文件变更自动刷新，以及创建 PR（GitHub / GHES、GitLab、CodeHub）
- **Aux** — 辅助子终端 + DocTree（提取 CLAUDE.md 中的 `## Commands` 章节）
- **Dir** — 文件树导航器，最近文件、按名搜索、过滤规则、文件剪贴板、与 Windows 资源管理器拖入拖出
- **搜索** — 基于 ripgrep 的全文搜索/替换，支持正则、大小写、文件类型过滤，CodeGraph 符号结果
- **Nga** — 工具箱与游戏启动器：会话历史、Skills / Memory 管理、网页调试、Beads、Balatro、Sandspiel、2048、Vampire Survivors
- **外观** — 主题选择、会话 emoji、面板布局、宠物配置、字体/透明度/Snippets 开关
- **设置** — 完整快捷键编辑器（录制 / 自定义 / 重置）

### 🤖 AI Tab — Claude Code Desktop GUI（内置 Claude 助手）
- 本质就是 Claude Code 的桌面 GUI 版：以 CLI 子进程为后端，流式渲染 token，实时 Markdown 显示
- **思维块（Thinking blocks）** 含耗时，流式期间保持展开
- **工具调用可视化** — 文件编辑（含 Diff）、命令、搜索、网络、计划、技能、Agent、提问、任务
- **权限提示** — plan / acceptEdits / bypassPermissions 模式
- **速度与标题** — 实时 tok/s 显示，AI 生成会话标题
- **已编辑文件面板** — 展示当前对话修改过的文件
- **插话** — 回合进行中直接插入下一条消息，无需等待结束
- 斜杠命令、会话列表/加载、模型切换、基于 CLI checkpoint 的回退/Fork、Worktree 导航、示例提示
- Plan→Execute 流水线；AskUserQuestion 恢复
- 每会话可选开启 **browser-use** 与 **computer-use** MCP 工具
- 完成提示音开关

### 🧠 pi 后端 —— 另一种 AI Agent
- 与 Claude Code 并列的第二种 AI 后端，可在新建会话时选择（或在空对话中切换后端）
- 以 RPC 子进程运行 `pi` CLI（`@earendil-works/pi-ai`），复用同一套 AiTab 渲染流式回答、思维、工具调用与权限提示
- 独立会话历史 `~/.pi/agent/sessions`：可在会话历史中列出、搜索、预览、恢复、删除
- 模型选择器 + 按模型可选的思考强度与自定义模型配置；桌面宠物可监听最新 pi 回复并以气泡展示

### 🤖 Bots —— 自主智能体（实验性）
- 位于会话列表顶部的全局角色；每个 Bot 拥有隐藏 AI 会话、soul、工具集和按类型注册的右栏工作台
- **Dispatcher** — 通过 Bot MCP 工具（`list_sessions`、`read_session`、`create_session`、`send_to_session` 等）观察、调度、续聊、打断和汇报会话，并行任务可用 worktree 隔离
- **Appearance** — 写入/切换 CSS 片段，并可截屏确认效果
- **Code Graph** — 自由探索代码，把 `vibegraph` JSON 产物渲染为交互式调用图
- **Browser Control** — 通过浏览器 MCP 工具驱动内置浏览器，支持可复用的**浏览器 Playbook**（总结并保存操作流程）
- **Custom** — 用户自定义 soul 与规则
- **触发与自动化** — 定时 / 一次性 / 会话事件（回合结束、等待权限、等待回答、进程退出）/ 外部触发，会话监听，以及每个 Bot 的自动化面板
- **记忆** — 按 Bot 归档每日对话日志并支持 BM25 检索，记忆文件可编辑
- soul 通过临时文件配合 `--system-prompt-snapshot off` 传入，修改后 resume 即可生效

### 🌐 SSH 远程工作区
- 新建会话提供 **本地 / SSH** 两个页签；主机配置来自 `~/.ssh/config` 以及保存的连接信息（密码 / 私钥 / agent，支持 ProxyJump，首次连接 TOFU 记录 host key）
- 自动向远端部署轻量 Node relay（`~/.vibe-ide/relay/`），远程工作区支持：
  - 真正的远程 PTY 终端（自动 `cd` 到远程目录）
  - 远程文件浏览、读写编辑、新建/重命名/删除/复制/移动、搜索
  - 远程 Git 面板：状态、暂存、提交、分支、diff/show、stash、push
- 远程会话恢复时按需连接，并根据远程目录刷新 busy/idle 状态

### 🐾 桌面宠物
- 基于 webp 精灵图的动画宠物，运行在独立的透明置顶窗口中
- 内置 7 个角色：Clawd、Guga、Maodie、Sky Striker Raye、deepseek、anon-nailong、月薪猫 —— 也可以把你的精灵图丢进 `pets/`
- 可拖动，可配置缩放 / 位置 / 帧率，9 种逻辑状态（空闲 / 奔跑 / 挥手 / 跳跃 / 失败 / 等待 / 审查 + 瞬态事件）
- 气泡菜单含小键盘速发快捷键 + 可扩展分区
- **AI 插话** — 在气泡里向当前会话发送插话并保留插话历史；AI 回复气泡可展示最新 pi 回复

### 🎙️ 语音输入
- 本地语音转文字，进程内使用 `sherpa-onnx-node`（N-API 绑定，无云端、无端口、无子进程）；主窗口和桌宠窗口都可用
- **长按 `Ctrl+Space` 说话，松开结束**（会多录 400ms 尾音），`Esc` 取消；识别出的文本插入当前光标位置，支持普通文本框、Monaco 编辑器、终端、AI 输入框和桌宠输入框；快捷键可在 **设置 → 快捷键** 中修改
- **模型安装** — 模型不打进安装包。**每个模型独占模型根目录下的一个子文件夹，`tokens.txt` 和 `*.onnx` 必须直接放在这个子文件夹里（只有这一层）**：
  ```
  models/                     ← 模型根目录（设置里填的就是它）
  ├─ x-asr-zh-en/             ← 每个模型一个文件夹，名字随意
  │  ├─ tokens.txt
  │  ├─ encoder-*.onnx
  │  ├─ decoder-*.onnx
  │  └─ joiner-*.onnx
  └─ sense-voice/
     ├─ tokens.txt
     └─ model*.onnx
  ```
  - 默认根目录：开发环境 `<仓库>/models/`；打包版 `Vibe IDE.exe` 同级的 `models/` 目录
  - 也可以在 **外观 → 语音输入** 里手动输入/粘贴任意目录路径并点击保存，或使用文件夹选择器；路径会先校验（目录必须存在，且其下**直接子文件夹**里有受支持的模型），通过后写入 userData 下的 `voice-config.json`
  - **三个常见错误**：
    - 根目录选成了模型文件夹本身（如选了 `models/x-asr-zh-en/`）→ 应选它的上一级 `models/`
    - 解压后多套了一层目录（`models/x-asr-zh-en/x-asr-zh-en/tokens.txt`）→ 把内层文件挪到 `models/x-asr-zh-en/` 下
    - 把 `*.onnx`、`tokens.txt` 直接散放在 `models/` 根目录 → 必须放进一个子文件夹
- **推荐模型**：**X-ASR zh-en** —— 离线/流式统一的 zipformer transducer，海量中英语料训练，中英混排和标点效果好；离线 int8 包解压约 170 MB，常驻内存约 350 MB。下载 [sherpa-onnx releases](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-x-asr-zipformer-transducer-zh-en-punct-int8-2026-06-03.tar.bz2) 的 `sherpa-onnx-x-asr-zipformer-transducer-zh-en-punct-int8-2026-06-03.tar.bz2`，确认 `tokens.txt`、`encoder*.onnx`、`decoder*.onnx`、`joiner*.onnx` 直接位于某个文件夹内，再把该文件夹放到 `models/` 下（改名为 `x-asr-zh-en` 或保持原名均可）
- **支持的模型格式**（按目录内文件自动识别，存在 `.int8.` 文件时优先使用）：
  - **Transducer（如 X-ASR zh-en）**：`tokens.txt` + `encoder*.onnx` + `decoder*.onnx` + `joiner*.onnx`
  - **SenseVoice**：`tokens.txt` + `model*.onnx`，且目录名或模型文件名包含 `sense`
- 根目录下可以同时放多个模型，在 **外观 → 语音输入** 的模型下拉框中切换
- **引擎管理** — 引擎在首次语音输入时自动加载并常驻；可在 **外观 → 语音输入** 点击 **加载引擎 / 卸载引擎** 手动预热模型或释放内存。首次加载模型可能较慢（悬浮条会提示）；程序生命周期内首次语音输入还会扫描一次模型目录并缓存在内存中
- 引擎由依赖 `sherpa-onnx-node`（sherpa-onnx v2.0.4）提供，随 `npm install` 安装，位于 `node_modules/sherpa-onnx-win-x64/`（打包版在 `app.asar.unpacked` 内）

### 🗺️ 代码图（CodeGraph）
- 符号索引 + 调用图（DAGRE 可视化）
- 符号搜索，含类型过滤、探索模式、相关上下文查找
- 一键发送上下文至 Claude / Cursor / Codex / opencode / Hermes / Gemini / Kiro

### 🎨 主题与自定义 CSS
- **15 套主题** — Vibe Dark、One Dark、Dracula、Nord、Solarized Dark/Light、Rtm Retro Violet、Monokai Pro、VS Code Dark、GitHub Light、Monkey King、Hatsune Miku、Lemon Light、Retro Chinese、Claude Cream
- **自定义 CSS 导入（Snippets）** — 把任意 `.css` 丢进 `snippets/` 即自动识别，在 设置 → Snippets 一键启用/禁用，**无需改源码即可重塑整个界面**：
  - 覆盖主题色变量（`--ide-accent` 等，需 `!important`）
  - 终端背景图 / 动画 / 字号 / 滚动条样式
  - 内置 15 款主题片段（starry-night、dont-starve、macos、nes-8bit、nyan-cat、diablo、silksong 等）以及工具类 `z-*` 片段（手写字体、大字号、果冻弹跳、会话标签等）

### 🎮 更多
- **会话历史（Session History）** — 统一浏览/搜索 Claude Code（TUI/GUI）与 pi 历史会话，支持恢复和删除
- **Skills / Memory** — 在 Nga 工具箱中管理 Claude 技能与项目记忆（`memory/MEMORY.md`）
- **Beads** — 把任意照片转成拼豆像素画，支持编辑色块与导出 PNG
- 小游戏：2048、Sandspiel（落沙模拟）、Balatro（扑克 Roguelike）、Vampire Survivors
- **i18n** — 中文 / 英文
- **文件系统监听** — cwd 变更实时刷新
- **崩溃日志** — 记录生命周期/崩溃信息用于诊断

---

## 技术栈

| 层 | 技术 |
|-------|----------|
| **框架** | Electron + electron-vite |
| **UI** | React 18 + TypeScript + Tailwind CSS |
| **终端** | xterm.js（WebGL / 剪贴板 / 链接 / unicode-graphemes）+ node-pty |
| **编辑器** | Monaco Editor (`@monaco-editor/react`) |
| **LSP** | typescript-language-server、pyright、内置 clangd |
| **AI** | Claude Code CLI 子进程（stream-json） |
| **pi Agent** | `@earendil-works/pi-ai` CLI 子进程（RPC） |
| **SSH** | ssh2 + 远端 Node relay |
| **Git** | simple-git |
| **搜索** | ripgrep (rg) + Node.js 回退 |
| **代码图** | `@colbymchenry/codegraph` CLI（符号索引/调用分析）+ dagre（图布局） |
| **Markdown** | react-markdown + remark-gfm + mermaid |
| **表格** | papaparse + read-excel-file |
| **文件剪贴板** | clipboard-files（原生模块） |
| **编码** | jschardet + iconv-lite |
| **图标** | lucide-react |
| **打包** | electron-builder |

---

## 快速开始

### 前置要求

- Node.js >= 18
- npm
- Windows 系统（目前主要支持）

### 安装 & 运行（新电脑完整流程）

**前置环境：** Node.js >= 18、Git、Windows、Visual Studio Build Tools（勾选"使用 C++ 的桌面开发"工作负载，node-pty 与 clipboard-files 是原生模块）。

**1. 克隆**
```bash
git clone https://github.com/luguan/vibe-ide.git
cd vibe-ide
```

**2. 新建 `.npmrc`**（国内必需——否则 electron 二进制下载失败，`npm run dev` 报 `Electron uninstall`）
```
registry=https://registry.npmmirror.com/
electron_mirror=https://npmmirror.com/mirrors/electron/
electron_builder_binaries_mirror=https://npmmirror.com/mirrors/electron-builder-binaries/
```
海外环境删掉 `registry` 行（保留两条 `electron_*` 镜像）。

**3. 安装依赖——用 `npm ci`，永远别 `npm install`**
```bash
npm ci
```
`npm ci` 严格按 lock 装依赖、不重新解析 `^` 范围——`npm install` 会重解析并把依赖树/lock 搞漂。

**4. 验证 dev**
```bash
npm run dev
```
应用里打开一个 Claude 或 pi 会话并发送一条消息，验证 AI 后端可用。

**5. 打包**
```bash
npm run build:win
```
产物在 `dist/`：`Vibe IDE-x64.exe`（NSIS 安装包）+ `Vibe IDE-x64.7z`。装上后打开会话验证。

> **踩坑提醒（每条都是真实根因）：**
> - electron **二进制**必须走镜像（第 2 步），否则 dev 报 `Electron uninstall`。
> - `node-pty` 需要 VS C++ 工作负载，否则编译失败。
> - pi 后端需要 `pi` CLI 在 `PATH` 中（或能从其安装目录解析到）。
> - `clipboard-files` 是原生模块。npm 重装依赖后若 `npm run dev` 启动即报
>   `Could not locate the bindings file`，需要重新编译它（见下节）。

### clipboard-files 原生模块重编译（npm 重装后 dev 启动崩）

`clipboard-files`（文件剪贴板）没有预编译产物，`npm ci` 后必须本地编译出
`node_modules/clipboard-files/build/Release/binding.node`，缺失时主进程启动即崩。

本机环境坑：VS 2026（v18）需要 node-gyp 12.1.0 以上才能识别；而本机装了
BuildTools + Community 两份，自动探测会挑中 BuildTools，其 VCTargets 缺
`Microsoft.Cpp.Default.props` → `MSB4019 找不到导入的项目`。用 `VCINSTALLDIR`
直接指定 Community，跳过探测：

```bash
cd node_modules/clipboard-files
VCINSTALLDIR="C:\\Program Files\\Microsoft Visual Studio\\18\\Community\\VC\\" \
  npx node-gyp rebuild
node -e "require('.')"                    # 验证加载 OK（输出 readFiles/writeFiles/path）
```

要点：
- `node-gyp@13.1.0` 已写进仓库 devDependency（12.1.0 起才认识 VS 2026），npm 生命周期脚本会从 `node_modules/.bin` 取到它。
- `VCINSTALLDIR` 结尾必须带 `VC\`（node-gyp 靠它的上级目录定位安装根）。
- 编译产物在 `build/Release/binding.node`（139KB），再次 `npm ci` 会被清掉，需重新执行上述步骤。

### 构建 & 打包

```bash
# 编译项目
npm run build

# 打包 Windows 安装包（NSIS + 7z）
npm run build:win

# 只打包 7z 压缩包
npm run build:win:7z
```

### 测试

```bash
npm test           # node --test test/**/*.test.mjs
npm run test:perf  # 自动构建 + 启动 + 快速文件切换 + 采集 CPU/内存
```

### 发布

```bash
npm run release                # 默认 patch
npm run release -- minor       # major / minor / patch
npm run release -- current     # 不 bump，用当前版本号补发
npm run release -- --dry-run   # 只生成日志打印，不提交不推送
```

一条命令完成：bump 版本 → 用本机 `claude` 按上一版风格生成中文更新日志 → 建 annotated tag（正文即日志）→ push。

CI（`.github/workflows/release.yml`）在 `v*` tag 推送后于 windows runner 上 `npm ci` + 校验原生模块 + 测试 + 构建，产出 `Vibe IDE-x64.7z` 和 `Vibe IDE-x64.exe` 两个资产并自动发布 release，正文取 tag message。要补发/重跑已推送的 tag，用 Actions 页面的 `workflow_dispatch` 填 tag 名，会走 `gh release upload --clobber`。

### 内置 clangd（影响编译）

C/C++ 跳转使用内置 clangd。仓库只存压缩包 `vendor/clangd-23.1.2.7z`（12MB），解压目录 `vendor/clangd/` 不进版本控制。

`npm run dev` / `npm run build` / `npm start` 会自动执行 `scripts/prepare-clangd.mjs` 解压，已存在则直接跳过。若绕过 npm 脚本直接运行 `npx electron-vite build` 或 `npx electron-builder`，必须先手动解压一次：

```bash
node scripts/prepare-clangd.mjs
```

否则安装包里没有 clangd，运行时会回落到用户系统安装的 clangd（没装则 C/C++ 跳转不可用）。

### 预览构建产物

```bash
npm run preview
```

---

## 项目结构

```
src/
├── main/                          # 主进程 (Node.js)
│   ├── index.ts                   # 应用生命周期、窗口、IPC 注册、snippet/pet 加载
│   ├── ai.ts                      # Claude CLI 子进程（stream-json、权限、模型/模式切换）
│   ├── ai-ask-resume.ts           # AskUserQuestion 恢复
│   ├── ai-plan-execute.ts         # Plan→Execute 流水线
│   ├── ai-revert.ts               # 会话回退 + Fork（CLI 文件 checkpoint）
│   ├── ai-worktree.ts             # Git Worktree 会话
│   ├── ai-tree.ts / ai-history.ts # 会话树 / Claude 历史读取
│   ├── pi/                        # pi 后端（RPC 进程、配置、历史、协议）
│   ├── pty.ts                     # node-pty 终端会话管理
│   ├── ssh.ts / remote/           # SSH 远程工作区、relay 客户端、主机存储
│   ├── lsp.ts                     # TypeScript / Python / C-C++ 语言服务
│   ├── git.ts                     # simple-git（status/log/diff/commit/branch/stash/push/worktree/graph）
│   ├── pr.ts                      # PR 创建（GitHub/GHES、GitLab、CodeHub）
│   ├── file.ts                    # 文件系统读/写/树/重命名/复制/移动
│   ├── search.ts                  # ripgrep 内容搜索/替换
│   ├── codegraph.ts               # 符号索引 + 调用图
│   ├── bot-tools.ts               # Bot MCP 服务（会话控制、外观、记忆）
│   ├── bot-control.ts / bot-events.ts / bot-mailbox.ts / bot-memory.ts
│   ├── browser-use.ts             # 内置浏览器 MCP 工具
│   ├── browser-playbooks.ts       # 可复用浏览器自动化 Playbook
│   ├── computer-use.ts            # 桌面控制 MCP（截图、鼠标、键盘）
│   ├── pet-window.ts              # 独立透明置顶宠物窗口
│   ├── snippets.ts                # CSS 片段读写/广播/截图
│   ├── lifecycle-log.ts           # 生命周期 / 崩溃日志
│   └── watcher.ts                 # 文件系统监听
├── relay/                         # 部署到 SSH 远端的 Node relay
├── preload/
│   └── index.ts                   # contextBridge（terminal/git/file/workspace/search/ai/code/lsp/ssh/bot/…）
├── shared/
│   ├── types.ts                   # IPC 通道常量 + 跨层类型定义
│   └── encodings.ts               # iconv-lite 编码分组
└── renderer/
    └── src/
        ├── App.tsx                # 布局、中栏视图切换、全局快捷键
        ├── aiStore.ts             # AI 会话状态 store
        ├── botsStore.ts           # Bot 定义 / soul / 会话（localStorage）
        ├── botAutomation.ts       # Bot 触发 / 队列 / 监听运行时
        ├── fileTabs.ts            # 全局文件标签页系统
        ├── i18n.ts                # 中英文 i18n
        ├── shortcuts.ts           # 快捷键定义 + 持久化
        ├── themes/                # 15 套主题 + Monaco 主题 + ThemeProvider
        ├── bots/                  # Bot 类型、默认值、头像、playbook 提示词、图 schema
        ├── languages/             # Monaco tokenizer 补丁（JSX/Python/Shell）
        ├── utils/                 # 共享工具
        └── components/
            ├── SessionPanel.tsx   # 左侧会话 + 最近文件
            ├── TerminalView.tsx   # xterm.js 终端视图
            ├── DiffViewer.tsx     # Monaco 编辑器/Diff 视图
            ├── FileTabsView.tsx   # 中栏文件标签页
            ├── RightPanel.tsx     # 右侧多 tab 面板（编排器）
            ├── GitTab.tsx         # Git 版本控制 tab
            ├── GitGraph.tsx       # 可视化提交图
            ├── AuxTab.tsx         # Aux 终端 + DocTree
            ├── FileTab.tsx        # 文件浏览器
            ├── SearchPanel.tsx    # ripgrep 搜索
            ├── AiTab/             # Claude / pi 聊天面板（消息、Markdown、工具、权限）
            ├── Bots/              # Bot 聊天 + 各类型右栏面板 + 自动化面板
            ├── HistoryView.tsx    # 会话历史浏览（Claude + pi）
            ├── SkillMemoryView.tsx# Skills / Memory 管理
            ├── MemoryView.tsx     # 项目记忆编辑
            ├── BrowserView.tsx    # 嵌入式浏览器 + 元素拾取
            ├── MarkdownPreview.tsx# Markdown + mermaid 预览
            ├── ImagePreview.tsx   # 图片查看器
            ├── PdfPreview.tsx     # PDF 查看器
            ├── SheetPreview.tsx   # CSV / Excel 预览
            ├── QuickOpen.tsx      # Ctrl+E 模糊打开文件
            ├── OutlinePanel.tsx   # 文档大纲
            ├── SettingsPanel.tsx  # 快捷键编辑器
            ├── AppearancePanel.tsx# 主题 / 宠物 / 布局配置
            ├── CreatePrModal.tsx / PrProvidersModal.tsx # 创建 PR 界面
            ├── DesktopPet/        # 动画宠物（精灵图、状态图、气泡菜单、插话）
            ├── CodeGraph*.tsx     # 调用图 + 符号搜索
            └── Game*.tsx          # 启动器：会话历史、Skills/Memory、网页调试、Beads、Balatro、Sandspiel、2048、Vampire Survivors

pets/                              # 宠物精灵图（7 个角色）
snippets/                          # CSS 片段（在 设置 → Snippets 中切换）
resources/                         # MCP 辅助脚本（bot / browser / computer-use、pi MCP bridge）
```

---

## 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Ctrl+左键` | 点击文件 / Markdown 区块，加入对话（`@` 引用） |
| `Ctrl+F` | 聚焦搜索面板 |
| `Ctrl+H` | 命令历史（终端 / AI） |
| `Ctrl+S` | 保存文件编辑 |
| `Ctrl+Enter` | 提交 Git 提交 |
| `Ctrl+E` | 快速打开文件 |
| `Ctrl+N` | 克隆当前会话 |
| `Ctrl+L` | 切换预览 / 编辑（Diff ↔ Markdown） |
| `空格` | Git 下一处修改 |
| `Ctrl+↑` / `Ctrl+↓` | 切换终端会话 |
| `Ctrl+←` / `Ctrl+→` | 切换右侧面板标签页 |
| `Ctrl+1` … `Ctrl+5` | 跳到右侧对应标签页 |
| `Ctrl+=` / `Ctrl+-` | 增大 / 减小终端字号 |
| `Shift+Enter` | 终端内换行（不发送执行） |
| `Alt+K` | 打开 CodeGraph 搜索 |
| `Alt+F` | 搜索终端 |
| `Ctrl+Space`（长按） | 语音输入 —— 长按说话，松开结束 |
| `Alt+←` / `Alt+→` | 后退 / 前进 |
| `右键点击` | 终端复制 / 粘贴 |
| `Esc` | 关闭 Diff / 预览 / 返回 |

> 所有快捷键均可在 **设置 → 快捷键** 中自定义。

---

## 相关项目

- [electron-vite](https://github.com/alex8088/electron-vite)
- [xterm.js](https://github.com/xtermjs/xterm.js)
- [Monaco Editor](https://github.com/microsoft/monaco-editor)
- [Claude Code](https://github.com/anthropics/claude-code)
- [dagre](https://github.com/dagrejs/dagre)
- [mermaid](https://github.com/mermaid-js/mermaid)
- [ssh2](https://github.com/mscdex/ssh2)

---

## 许可

[MIT](LICENSE)
