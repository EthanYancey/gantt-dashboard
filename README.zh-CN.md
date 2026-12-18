<p align="center">
  <strong>简体中文</strong> &nbsp;·&nbsp; <a href="https://github.com/EthanYancey/gantt-dashboard/blob/main/README.md">English</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="skills/gantt-dashboard/assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="skills/gantt-dashboard/assets/logo-light.svg">
    <img src="skills/gantt-dashboard/assets/logo-light.svg" alt="Gantt Dashboard" width="430">
  </picture>
</p>

<h1 align="center">AI Agent 正在拼命干活，<br>但你真的知道进展到哪了吗？</h1>

<p align="center"><strong>你让 AI Agent 写代码、做项目、完成某个任务目标。现在你面对的是聊天记录、日志和文件，却仍然不知道：当前在哪个阶段？还剩什么？卡在哪里？什么时候能完成？</strong></p>

<p align="center">Gantt Dashboard 把零散的 Agent 工作流整理成一张清晰、可视、有证据支撑的实时进度看板——当前阶段、剩余工作、彩色任务进度、计时、风险、预计完成日期，一眼看清。</p>

<p align="center">
  <a href="assets/dashboard-preview.webp"><img src="assets/dashboard-preview.webp" width="860" alt="Gantt Dashboard 完整看板预览：目标总览、阶段进度、任务泳道、计时与预计完成时间"></a>
</p>

> **默认隐私本地化。需要分享时，端到端加密。**
> 本地目标追踪只在你的电脑上运行，绑定 `127.0.0.1`，无账号、无 CDN、无遥测、不上传。只有你明确选择分享给他人时，快照才会先经过 AES-256-GCM 端到端加密再上传；解密密钥只保留在访客链接的 URL 片段中，永远不会到达服务器。

<p align="center"><strong>让目标不跑偏，让进展看得懂，让完成日期有依据。</strong></p>

- **保持目标对齐。** 开始追踪前，先确认目标、范围和验收标准。
- **看到真实进展。** 一个实时视图统一展示任务、阶段、证据、审查和五步工作流。
- **知道何时完成。** 基于真实已完成工作给出可解释的完成区间，而不是拍脑袋猜日期。

<p align="center"><strong>工作方式：</strong> 五步工作流 · 本地实时看板 · HTML / PNG / PDF / PPTX · Codex / Claude Code / DeepSeek / WorkBuddy · 零依赖本地 CLI。</p>

<p align="center"><strong>支持：</strong> Codex · Claude Code · DeepSeek harness · WorkBuddy 风格 harness · 任意本地 shell/Node.js Agent</p>

### 什么时候用 Gantt Dashboard

| 你的情况 | Gantt Dashboard 提供什么 |
|---|---|
| **用 AI Agent 写代码或执行复杂目标，但看不清当前进展。** | 经确认的目标、范围、实时进展、剩余工作，以及有证据支撑的下一步行动。 |
| **需要一张直观的看板，再决定下一步计划。** | 当前阶段、彩色任务进度条、计时、风险、预计完成日期的实时看板。 |
| **项目已经开始了，还能从中途接入追踪吗？** | 只读盘点当前状态，再分阶段确认目标、范围和验收标准，不重置已有进展。 |
| **目标、范围或计划发生了变化。** | 支持目标修订、扩充、计划合并/重构，并保留范围变更原因。 |
| **一个项目里需要同时追踪多个目标。** | 同一目录下隔离的多个看板、一个本地服务、一个切换器，每个目标最多 5 个并行任务。 |
| **本地追踪要保护隐私，同时需要分享给他人。** | 本地追踪只绑定 `127.0.0.1`；可选只读分享使用 AES-256-GCM 端到端加密。 |

也支持以下中文自然语言：“项目进展到哪了？” “是不是延期了？” “还有多久完成？” “帮我追踪这个目标。” “目标变了，重整计划。” “一个项目有多个目标。”

**不适合：** 团队权限管理、工时/计费、容量规划或静态 Gantt 画图工具。Gantt Dashboard 适合这样的场景：AI Agent 需要让目标保持一致，并用证据跟踪进展。

### 60 秒试用

**无需安装即可体验：** [打开在线交互 Demo](https://www.aiyancey.com/gantt-dashboard/demo/)。页面内置两个合成目标，可体验目标切换、Git 风格目标轨迹、快捷操作、已归档范围、工作流和预计完成时间。

安装 Skill 后，把下面这段发给你的 Agent：

```text
使用 @gantt-dashboard 追踪这个目标：<描述目标结果>。
先和我确认目标、范围和验收标准，再整理任务计划并打开本地看板。
```

你的 Agent 会用你的语言回复。第一次使用？[安装 Gantt Dashboard](#安装)。

**你会看到什么**

1. Agent 先只问一个简短问题，确认目标是什么。
2. 你确认目标、范围和验收标准后，它写入 `GOAL.md`，并单独提出任务计划供你确认。
3. 你确认计划后，它才打开本地实时看板。确认前不会创建追踪文件，也不会启动服务。

<p align="center">
  <a href="assets/dashboard-overview.webp"><img src="assets/dashboard-overview.webp" width="260" alt="统一总览：项目目标、折叠的范围摘要、集成时间信息、纵向阶段进度、KPI 区、工作流摘要和快捷操作"></a>
  <a href="assets/dashboard-goal-scope.webp"><img src="assets/dashboard-goal-scope.webp" width="260" alt="展开后的已确认目标范围：范围内工作、验收标准、范围外边界和追踪来源"></a>
  <a href="assets/dashboard-progress.webp"><img src="assets/dashboard-progress.webp" width="260" alt="进度视图：彩色任务泳道和状态筛选"></a>
  <a href="assets/dashboard-details.webp"><img src="assets/dashboard-details.webp" width="260" alt="任务详情：已确认工作树、双轴审查、单向门风险审批、豁免和关联需求"></a>
</p>

<p align="center"><sub>总览 · 目标范围 · 任务进度 · 任务工作流详情 — <a href="assets/dashboard-preview.webp">打开完整看板</a></sub></p>

---

## 它能为你带来什么

- **主动询问是否追踪。** 启用可选的宿主适配器后，每当出现新的多步骤目标，系统会问一个简短问题，确认是否追踪，并说明最多 5 个并行任务的限制。确认前不会创建状态文件或启动服务；已经追踪的项目会复用现有看板，不会再次询问是否追踪，并通过 `goal inspect` 单独检查目标确认状态。
- **目标优先的接入流程。** 你可以直接用自然语言告诉 Agent 目标。它会从对话、文档和日志中寻找候选信息，上下文不足时会主动询问，然后立即进入简短的分阶段确认：先目标，再范围和排除项，最后验收标准。进度指标和任务树修改必须等目标确认后再处理，不会把一堆内容混在一次确认里。确认后的信息保存在 `.gantt-dashboard/GOAL.md`；`project.json` 和 `state.json` 是同步投影。后续发现的候选变更会先展示给你确认，绝不自动覆盖 `GOAL.md`。完成、删除或归档追踪时，也只有在用户确认后才会删除 `GOAL.md`。
- **按目标结果确定项目范围。** 一个项目可以跨越多个文件夹、代码仓库、文档、Agent 会话和手工任务。
- **增量更新范围。** 后续可新增阶段、任务或完整 JSON 计划。展示任务树前，Agent 会解释为什么出现这项变更、确认后会合并哪些内容、后续从哪里继续追踪，并明确询问目标阶段或范围。匹配到的已有任务会保留状态、进度、证据和时间戳。
- **同一项目支持多目标。** 一个 `.gantt-dashboard/` 目录下可管理多个按结果划分的看板。每个目标有独立任务、目标权威文件、工作流、历史和导出；Agent 在切换目标或修改默认目标前会先确认，单次操作可以用 `--goal-id` 指定目标。
- **显式加密分享。** 可选连接托管账号，从当前看板选择已确认或已完成目标，确认精确的包含/排除字段后发布只读链接。快照上传前使用 AES-256-GCM 加密；完整链接、访问密码和密钥在本地 Owner 面板中默认隐藏；查看器在浏览器内解密，支持中英文，并且只在访客点击刷新时读取。
- **重构计划时不丢历史。** 可以重命名阶段或分组、移动任务，并把已废弃的任务或阶段连同原因移出当前范围。移出项仍可在归档中追溯，但不再计入进度、ETA、并发限制、门禁和当前工作导出。
- **安静且可发现的快捷操作。** 看板中保留一个默认折叠的六行快捷操作面板，方便用户随时发现操作入口。Agent 只在首次使用、目标切换、间隔 7 天、用户明确说“快捷”或遇到不熟悉的工作流时展示同一张表，普通进度更新时不打扰。
- **可追踪的目标演进。** 目标确认、目标修订、目标扩充、计划合并/重构、移出范围原因和目标关闭都会按目标记录。目标总览中用横向 Git 风格图展示主线和分支；普通进度更新仍留在活动流中。
- **证据门禁。** 明确的信息才会直接更新跟踪状态。含糊或无法匹配的 Agent 活动进入 `suggestions.json` 等待确认。
- **只读健康检查。** `gantt-dashboard doctor` 检查运行环境、Skill 链接、宿主适配器、项目状态、本地服务健康度和导出可用性，不修改文件，也不启动服务。
- **安全的一键安装。** `npx gantt-dashboard` 安装内置 Skill，升级时带回滚保护；卸载只删除受管安装拥有的链接和适配器条目。
- **显式选择的后台更新准备。** 首次受管安装或升级会询问一次是否允许后台准备更新，默认关闭。开启后，空闲的本地看板服务可以验证并暂存新版本包，但不会安装。安装仍必须显式确认；看板服务未运行时不会运行更新进程。
- **可选五步工作流。** 可以查看保守的 `generic` 或 `coding` 建议，确认后才创建 `WORKFLOW.md`。对齐（Align）、规划/规格（Plan/Spec）、并行轨道/工作树（Parallel Tracks/Worktrees）、审查（Review）和复盘（Retro）五个状态始终由证据推导。结构化任务审查、单向门风险审批、明确测试结果、豁免、本地工作树绑定和复盘回写建议都保持可追踪。门禁默认是建议模式；硬门禁可以阻止任务开始、完成、计划导入、日志同步和目标关闭。
- **安全的并发限制。** 每个活跃目标最多只能有 5 个 `in_progress` 任务。独立的每目标短锁防止写入丢失，同时避免不同目标相互阻塞。空任务会列出并等待确认，绝不自动删除。
- **单个轻量看板服务。** `ensure` 启动或复用一个脱离终端的本地服务，返回 URL 供 Agent 内置浏览器打开（也可用 `--open system`），并沿用现有的 60 分钟空闲关闭机制。只读页面通过 Server-Sent Events 实时更新，并带轮询降级；总览和下方模块根据项目数据与窗口宽度自适应。当前页面会话中手动展开/折叠阶段的选择会在实时刷新后保留，打开的任务详情也会原位更新。
- **离线导出。** 可保存交互式单文件 HTML 快照、PNG、PDF 或可编辑 PPTX，并保持相同的视觉层级。
- **不锁定数据格式。** 确认后的目标是纯 Markdown；状态是 `<project>/.gantt-dashboard/` 下的纯 JSON/JSONL。
- **有浏览器回归保护的交互。** 仓库内置 Chromium 浏览器测试集，在 CI 和每次 npm 发布前验证阶段展开、实时任务详情、响应式布局和离线 HTML；Playwright 仅用于开发，不会进入运行时包。
- **可复制的场景配方。** 六组合成演练覆盖编码项目、非代码目标、多文件夹、中途接入、目标变更和五任务并行；每份都包含提示词、预期 Agent 行为和截图。

## 场景配方

浏览 [recipes/README.md](recipes/README.md) 查看六种可直接套用的场景：

| 场景 | 展示内容 |
|---|---|
| [编码项目](recipes/coding-project.md) | 面向代码仓库的追踪，包含测试和 coding 工作流配置 |
| [非代码目标](recipes/non-code-goal.md) | 研究、写作或运营类目标，不强制要求代码产物 |
| [多文件夹项目](recipes/multi-folder-project.md) | 一个目标跨越多个被追踪的来源目录 |
| [中途接入](recipes/mid-project-adoption.md) | 从已经进行中的项目开始追踪，不重置已有进展 |
| [目标变更](recipes/goal-change.md) | 先确认范围变更，再单独合并新增工作 |
| [五个并行任务](recipes/five-parallel-tasks.md) | 同时运行五条活跃轨道，并拒绝悄悄加入第六个 |

配方文档和图片位于 `recipes/`，不会进入发布的 npm 包。

## 已验证证据

已在 **v2.0.3** 上验证（macOS arm64 + Node.js 26），并通过 GitHub Actions 在 Node.js 20、22 和 24 上验证。

| 领域 | 已验证证据 | 验证范围 |
|---|---|---|
| 自动化测试 | `npm test`：228 项本地测试，227 项通过，1 项受保护本地验收测试默认跳过；`npm run test:relay`：50 项通过；显式启用后私有本地受保护验收 1/1 通过 | Node.js 20/22/24 本地 CI + Node.js 24 Relay CI + 本地 |
| 浏览器回归 | `npm run test:browser`：18 项通过；覆盖主看板、公开首页/套餐页、Owner 分享面板、托管连接码、加密 Viewer、ICP 备案页脚、访问密码、响应式布局、导出和离线 Demo | Playwright Chromium + CI |
| 性能 | 空闲看板服务：**60.7 MB RSS**（预算 ≤80 MB）；真实项目 `workflow inspect`：中位数 **122.6 ms** | macOS arm64 + Node.js 26，本地观测 |
| 包体积 | npm 压缩包：**0.78 MB**，解压约 **1.98 MB**；比 `v0.12.1` 小 **61.5%**；README 预览图共 **337 KB**，全部为本地 WebP | macOS arm64 + Node.js 26 上执行 `npm pack` |
| 响应式布局 | 1440 / 1120 / 390 px：`scrollWidth == innerWidth`；Owner 分享面板、Viewer 目标切换、工作流、快捷操作、目标轨迹和归档范围均无横向溢出 | Playwright Chromium + CI |
| 离线导出 | 交互式 HTML、在 8,000,000 像素预算内可扩展的完整任务 PNG、PDF 和可编辑 PPTX；多目标外壳、快捷操作、紧凑轨迹元数据以及工作流/目标/任务内容保持一致 | 自动化 + 浏览器测试 |
| Agent Harness | Codex、Claude Code、DeepSeek harness、WorkBuddy 风格 harness 和任意 JSONL 共用同一套工作流和门禁契约；支持级别明确说明 | 契约测试 + 支持矩阵 |
| 受管 npm 安装器 | 全局/项目安装、升级、回滚、卸载、锁恢复、所有权检查、更新同意与暂存、安全解压和失败回滚 | 自动化测试 |
| 加密分享与 Relay | 本地确认、AES-256-GCM 快照、Owner 秘密隐藏、访问密码解锁/轮换、过期/撤销/清理、支付宝/邮件/对账、公开首页/套餐页/账单页和启动期无载荷日志；微信支付延后到后续版本 | Relay/浏览器自动化测试；ECS 部署已验证；生产写入测试仍需单独审批 |
| 真实项目验收 | 本地私有多阶段项目通过只读盘点，并在临时副本中完成门禁、审查、复盘和导出；原始追踪哈希保持不变 | macOS 本地受保护环境测试，1/1 通过 |

性能与响应式数据是单机观测结果，不是所有环境的通用保证。功能声明由自动化测试和 CI 强制执行。

```bash
npm test
npm run test:relay
npm run test:browser
node skills/gantt-dashboard/scripts/gantt-dashboard.mjs doctor --home "$PWD"
```

## 安装

### 选择安装方式

| 我想要… | 安装方式 | 说明 |
|---|---|---|
| 在所有项目中使用 | `npx gantt-dashboard@latest install --global` | 推荐；链接到 Codex、Claude Code 和 `.agents/skills` |
| 只在一个项目中试用 | `npx gantt-dashboard@latest install --project` | 链接和安装状态只留在该项目内 |
| 让 Agent 帮我安装 | 粘贴[让 Agent 安装提示词](#让-agent-帮你安装) | Agent 安装、执行 `doctor`，并询问更新策略 |
| 源码或离线目录安装 | `git clone … && ./install.sh` | 直接从代码检出目录链接；卸载只删除自有链接 |
| 启用主动追踪提醒 | 添加 `--with-adapters` | 可选 Codex/Claude hooks 或带标记的项目指令块 |

### 一键 npm 安装（推荐）

已发布包：[npm 上的 gantt-dashboard](https://www.npmjs.com/package/gantt-dashboard)。

为所有本地宿主安装 Skill：

```bash
npx gantt-dashboard@latest install --global
```

项目局部安装：

```bash
npx gantt-dashboard@latest install --project
```

npm 安装器会把内置 Skill 复制到带版本号的受管目录，并把所有受支持的宿主链接到稳定的 `current` 指针：

- macOS：`~/Library/Application Support/Gantt Dashboard/installer/`
- Linux：`${XDG_DATA_HOME:-~/.local/share}/gantt-dashboard/`
- Windows：`%LOCALAPPDATA%\Gantt Dashboard\installer\`
- 项目模式：`<project>/.gantt-dashboard/installer/`

`current` 指向 `versions/<version>/gantt-dashboard`。安装器写入所有权清单，使用安装锁，在 POSIX 上用一次原子符号链接替换切换 `current`（Windows 使用带回滚的分阶段替换），并保留上一个版本用于回滚。运行更新的包版本即可升级，不会改动无关链接或配置。

管理 npm 安装：

```bash
npx gantt-dashboard@latest install --rollback
npx gantt-dashboard@latest uninstall --global
npx gantt-dashboard@latest uninstall --project
```

回滚会把 `current` 切回保留的上一个版本，不能和 `--with-adapters` 同时使用；适配器已经通过稳定的 `current` 路径运行。卸载只删除 `install.json` 中记录的链接、版本和适配器条目。加上 `--with-adapters` 可在清单未记录时也清理受管适配器条目。已有且不属于本安装的链接永远不会被覆盖；如果是迁移旧版 checkout 安装，请先卸载旧安装。

安装器不会使用自动 npm `postinstall`。安装永远是显式用户命令。

### 更新 Gantt Dashboard

当还没有更新策略时，首次受管安装或升级会创建默认关闭的更新策略，并返回一个策略问题。Agent 可以问一次是否允许后台准备更新。使用已安装的 Skill CLI（`SKILL.md` 中简写为 `$GD`，它会解析到 `<install-root>/current/scripts/gantt-dashboard.mjs`）。保持默认关闭：

```bash
GD="node /absolute/path/to/current/scripts/gantt-dashboard.mjs"
$GD version policy disable
```

只有用户明确同意后才开启后台准备：

```bash
$GD version policy enable
```

开启后台准备后，已经在运行的看板服务在空闲期间最多每 24 小时检查一次 npm，且不会阻塞状态、事件流或服务启动。它会把经过 SHA-512 校验的新版本下载到受管安装目录暂存，但绝不自动解压、执行或安装。不会启动独立更新守护进程；已经运行的服务在下次重启后使用新策略，开启策略本身不会启动服务。

查看本地状态、显式检查 npm，或安装已验证的暂存更新：

```bash
$GD version status --json
$GD version check --json
$GD version prompt --claim --json
$GD version decide later|skip --json
$GD version install --confirm --json
```

`version status` 只读本地状态。`version check` 是唯一的同步网络检查，不会下载内容。`version prompt` 只有在存在已验证更新、目标/工作流门禁状态安全、项目近期活动已经平静且 7 天冷却期已结束时才会返回提示；Agent 在交互式确认目标、计划、任务树、工作流、门禁、关闭追踪或导出期间不得调用它。
`version install` 缺少 `--confirm` 时会拒绝执行，保留旧版本用于回滚，停止当前项目过期的看板服务，并提示需要开启新的 Agent 会话。Git checkout 安装使用 `git pull`，不使用 npm 后台准备。

### 让 Agent 帮你安装

将下面内容粘贴给本地编程 Agent：

```text
运行 npx gantt-dashboard@latest install --global，然后运行
npx gantt-dashboard@latest doctor --home "$PWD" --json，准备好后告诉我。
如果安装输出包含 updatePolicyPrompt，请询问我一次是否允许后台准备更新。
只有我明确同意后才开启，然后运行对应的 `version policy enable` 或
`version policy disable` 命令。
不要安装此 npm 命令以外的额外包。
```

完成后重启 Agent 会话，让它重新加载 Skill。

### 从 Git 仓库安装

```bash
git clone https://github.com/EthanYancey/gantt-dashboard.git
cd gantt-dashboard
./install.sh
```

checkout 安装器会把自包含 Skill 直接链接到：

- `~/.agents/skills/gantt-dashboard`
- `~/.codex/skills/gantt-dashboard`
- `~/.claude/skills/gantt-dashboard`

项目局部安装：

```bash
./install.sh --project
```

### 可选宿主适配器

两种安装方式下，宿主适配器都必须显式选择启用：

```bash
npx gantt-dashboard@latest install --global --with-adapters
npx gantt-dashboard@latest install --project --with-adapters
./install.sh --global --with-adapters
./install.sh --project --with-adapters
```

- 全局模式会向已有的 `~/.codex/hooks.json` 和 `~/.claude/settings.json` 合并一条受管 `SessionStart` hook。
- 项目模式会向已有的 `AGENTS.md` 和 `CLAUDE.md` 添加带标记的提醒块，不会创建原本不存在的文件。
- 其他任意 harness 可以用一条命令接入同样的共享行为：

```bash
node "/absolute/path/to/gantt-dashboard/scripts/gantt-dashboard.mjs" \
  adapter context --fail-open
```

适配器采用 fail-open，只读取是否存在追踪，不检查提示词或 Agent 日志。Codex 可能会要求你通过 `/hooks` 信任该 hook。通用 hook 契约见 [adapters/README.md](skills/gantt-dashboard/adapters/README.md)。

### Harness 支持矩阵

| Harness | Skill 发现方式 | 主动提醒适配器 | 证据 / 工作流路径 |
|---|---|---|---|
| **Codex** | 受管链接到 `~/.codex/skills` 和 `~/.agents/skills` | 可选的 `SessionStart` hook | Codex JSONL 发现、显式 `--log`、共享 CLI 状态 |
| **Claude Code** | 受管链接到 `~/.claude/skills` 和 `~/.agents/skills` | 可选的 `SessionStart` hook | Claude 会话发现、显式 `--log`、共享 CLI 状态 |
| **采用 `.agents/skills` 的 Harness** | 该 harness 实现此约定时通过共享目录发现 | 通用 hook/指令集成 | 同一 CLI 和证据契约 |
| **DeepSeek Harness** | 不声明为原生自动发现；从 harness 加载 `SKILL.md` 或调用 CLI | 在 shell hook 或指令文件中使用 `adapter context --fail-open` | 使用 `--log` 的通用 JSONL，以及全部 CLI 更新 |
| **WorkBuddy 风格 Harness** | 使用相同的 CLI 兼容路径；不假设存在原生插件发现 | 通用 hook 或项目指令块 | 通用 JSONL 和共享契约测试 |
| **其他具备 shell 的 Agent** | 手动加载 `SKILL.md` 或运行 `npx gantt-dashboard@latest ...` | 可选 `adapter context` 命令 | `--log` JSONL、CLI 和文件型本地状态 |

**MCP：** 不需要。Codex、Claude Code 和通用 harness 路径执行同一套本地 CLI、状态结构、五步工作流和证据门禁。

干净卸载（只删除由本 checkout 拥有的链接）：

```bash
./install.sh --uninstall
./install.sh --project --uninstall   # 如果是项目局部安装
./install.sh --uninstall --with-adapters
./install.sh --project --uninstall --with-adapters
```

**要求：** Node.js 20 或更高版本。运行时不需要安装任何 npm 包。

## 指令速查

下面用可折叠的 tab 分组列出常用指令。`$GD` 表示
`node /absolute/path/to/current/scripts/gantt-dashboard.mjs`；所有指令也可用
`npx gantt-dashboard@latest`。

<details open>
<summary><strong>Tab 1 · 开始、查看与导出</strong></summary>

| 指令 | 作用 |
|---|---|
| `$GD init --home "$PWD"` | 检索上下文并开始分阶段确认目标/范围 |
| `$GD goal inspect --home "$PWD" --json` | 只读检查目标是否需要确认 |
| `$GD goal confirm --home "$PWD" --confirm` | 写入用户确认的 `GOAL.md` |
| `$GD sync --home "$PWD"` | 重新扫描证据并应用证据门禁更新 |
| `$GD status --home "$PWD" --json` | 输出进度、剩余工作、计时和预计完成时间 |
| `$GD ensure --home "$PWD" --json` | 启动或复用实时本地看板 |
| `$GD doctor --home "$PWD" --json` | 只读环境与健康检查 |
| `$GD export png --out progress.png --home "$PWD"` | 导出 HTML、PNG、PDF 或 PPTX |

</details>

<details>
<summary><strong>Tab 2 · 计划与任务追踪</strong></summary>

| 指令 | 作用 |
|---|---|
| `$GD plan inspect --file plan.json --home "$PWD"` | 预览任务树变化，不写入状态 |
| `$GD plan merge --file plan.json --home "$PWD"` | 合并已确认计划并保留匹配进展 |
| `$GD add stage --title "发布" --home "$PWD"` | 新增阶段 |
| `$GD add task --title "编写测试" --stage release --home "$PWD"` | 新增任务 |
| `$GD update --task ID --status in_progress --progress 40 --home "$PWD"` | 用有证据的状态更新任务 |
| `$GD event --type activity --task ID --summary "证据" --home "$PWD"` | 显式记录 Agent 证据 |
| `$GD remove task ID --confirm --home "$PWD"` | 移除已确认的空任务 |

</details>

<details>
<summary><strong>Tab 3 · 五步工作流</strong></summary>

| 指令 | 作用 |
|---|---|
| `$GD workflow inspect --home "$PWD" --json` | 建议保守的 generic 或 coding 工作流配置 |
| `$GD workflow set profile --profile coding --confirm --home "$PWD"` | 启用已确认的工作流配置 |
| `$GD workflow set gates --mode advisory --confirm --home "$PWD"` | 设置建议模式或硬门禁 |
| `$GD workflow review --task ID --standards pass --spec pass --risk two-way --home "$PWD"` | 记录双轴审查 |
| `$GD workflow retro --scope project --summary "复盘" --home "$PWD"` | 记录复盘结论与回写建议 |

</details>

<details>
<summary><strong>Tab 4 · 加密分享与维护</strong></summary>

| 指令 | 作用 |
|---|---|
| `$GD share prepare --home "$PWD" --goals ID --expires-days 14 --password --json` | 生成本地披露预览；不上传 |
| `$GD share create --home "$PWD" --request ID --confirm --json` | 本地确认后发布加密链接 |
| `$GD share sync --home "$PWD" --share-id ID --request ID --confirm --json` | 同步选中的已确认/已完成目标 |
| `$GD share renew --home "$PWD" --share-id ID --expires-days 14 --confirm` | 续期托管链接 |
| `$GD share password regenerate --home "$PWD" --share-id ID --confirm` | 轮换 4 位访问密码 |
| `$GD share revoke --home "$PWD" --share-id ID --confirm` | 撤销访问并清理密文 |
| `$GD version status --json` | 不联网查看本地已安装版本 |
| `$GD version check --json` | 显式检查 npm 新版本 |
| `$GD version install --confirm --json` | 安装已验证的暂存更新 |

</details>

## 免费与收费

| 套餐 | 价格 | 期限 | 活跃托管链接 | 新建托管链接额度 |
|---|---|---|---|---|
| **免费** | **CNY 0** | 永久 | 无 | 本地追踪、实时看板、HTML/PNG/PDF/PPTX 导出、本地分享预览和第三方查看均免费 |
| **月付** | **CNY 19** | 30 天 | 最多 5 个 | 30 次 |
| **年付** | **CNY 128** | 365 天 | 最多 5 个 | 360 次 |

- 托管只读链接需要有效的 Owner 订阅。第三方查看链接免费，且不需要账号。
- V2.0.0 不提供免费托管分享试用。微信支付延后。
- 购买为手动一次性期限，不支持自动续费或自动扣款。
- 续期从付款时间或当前到期时间中较晚者开始累加；订阅有效期内月付/年付额度可累积。
- 支付后 7 天内，仅在未使用任何新建额度且没有活跃托管链接时支持自助全额退款；支付前必须确认该规则。
- 收据、额度说明、到期提醒和安全通知发送到已验证邮箱；不提供自动税务发票。

完整套餐、额度、退款规则和支付宝付款入口见
[seekskills.online/pricing](https://seekskills.online/pricing/)。价格与额度统一由
`relay/lib/billing-plans.mjs` 管理。

## 如何使用

启用可选的宿主适配器后，多步骤目标会在 Agent 会话中触发一次提醒，例如：

```text
要我用 Gantt Dashboard 追踪这个目标吗？最多可并行追踪 5 个任务。
```

确认前不会创建追踪文件，也不会启动服务。如果你拒绝，该会话中不会再为同一目标重复提醒。如果项目已经被追踪，Agent 会复用看板并直接打开，不会再次询问是否追踪；但仍会执行 `goal inspect`。如果目标尚未确认、被手动修改或上下文发生变化，会立即进入分阶段确认：先目标，再范围/排除项，最后验收标准；任务树变更另行确认。

在项目目录中打开本地 Agent，然后通过目标结果调用 Skill：

```text
@gantt-dashboard 追踪这个结果：发布第一个可用版本，
并让剩余的验证工作可见。
```

Agent 应该：

1. 从对话、项目文档、日志和已有状态中只读查找目标、范围和验收候选，不写入任何变更。
2. 如果目标尚未确认，立即开始分阶段确认，而不是只汇报进度或询问是否要开始确认。
3. 每轮只确认一个阶段：先目标，再范围内工作、PRD 覆盖范围（仅在存在 PRD 上下文时询问）和排除项，最后确认验收标准。
4. 这些阶段都确认后，写入 `.gantt-dashboard/GOAL.md`。
5. 之后再盘点进度。展示任务树之前，先解释为什么出现变更、确认后会合并到哪个目标阶段/范围、取消会保留什么。已追踪项目使用只读 `plan inspect`，并等待你单独确认后再合并计划。
6. 创建或合并已确认计划，运行 `gantt-dashboard ensure --home "$PWD" --json`，把返回的 URL 在 Agent 内置浏览器中打开；不可用时用 `--open system` 作为降级方案。
7. 单独列出空任务，询问是否停止追踪。

后续可以继续向同一 Skill 添加范围：

```text
@gantt-dashboard 把安全审查和发布验证加入当前追踪范围。
合并前先展示新增任务。
```

Agent 会运行只读 `plan inspect`，不会直接甩出一棵树。它会先解释为什么出现这项变更、确认后会合并什么，然后只问一个明确问题：

```text
为什么现在出现任务树
现有看板只覆盖到 V0.25，但代码和日志显示工作已推进到 V0.30；现有任务树缺少
新增阶段、任务和进度修正。

确认后会怎样
确认后，将上述变更并入 V0.30 相关阶段，并从合并后的任务树继续追踪。已有
状态、进度、证据和时间保留；新增任务默认未开始。

如果不确认
不修改 .gantt-dashboard/state.json，当前看板保持不变。

请确认：是否将这些变更统一并入 V0.30 阶段，并按该任务树继续追踪？
```

确认后，Agent 才会使用 `plan merge`（或 `add stage/task`）。已有进度会保留。如果你明确说“直接合并”，它可以跳过预览。

### 计划格式

```json
{
  "stages": [
    {
      "id": "build",
      "title": "Build",
      "tasks": [
        {
          "id": "T01",
          "title": "Implement the core flow",
          "effort": 3,
          "startDate": "2026-12-15",
          "dueDate": "2026-12-18"
        }
      ]
    }
  ]
}
```

```bash
GD="node skills/gantt-dashboard/scripts/gantt-dashboard.mjs"
```

### 用 doctor 检查环境

开始追踪前或追踪后，都可以运行只读健康检查：

```bash
$GD doctor --home "$PWD"
$GD doctor --home "$PWD" --json
```

`doctor` 把检查分为 Runtime、Install、Adapters、Project、Server 和 Exports 六组。每个状态同时显示英文标识和中文含义：`pass (通过)`、`warn (警告)`、`fail (失败)` 和 `info (提示)`。未追踪项目或未启动的可选服务属于 `info`，不是失败。

退出码也会自我说明：

- `0 (success / 成功)`：没有 `fail`；允许有 warning 和 info。
- `1 (fail / 失败)`：至少一项检查失败。
- `2 (invalid usage / 参数错误)`：CLI 参数无效。

JSON 输出包含 `summary`、`exitCode`、`exitDisplay`，以及每项检查的 `status`、`statusDisplay`、`detail` 和可选的 `next`。

对于新项目，`init --plan` 会原子写入已确认任务树，不再生成空占位任务：

```bash
$GD init \
  --home "$PWD" \
  --goal "交付已确认的目标" \
  --scope "核心工作流" \
  --out-of-scope "云同步" \
  --acceptance "验收测试通过" \
  --plan plan.json
```

对于已有项目：

```bash
$GD plan inspect --home "$PWD" --file more-work.json  # 仅预览，不写入
$GD plan merge --home "$PWD" --file more-work.json
$GD plan merge --home "$PWD" --file -   # 从标准输入读取 JSON
```

### 一个项目多个目标

```bash
$GD goal list --home "$PWD" --json
$GD init --home "$PWD" --goal-id website --goal "交付网站" --plan plan.json
$GD status --home "$PWD" --goal-id website --json
$GD goal use website --home "$PWD"     # 只有显式执行才切换默认目标
```

`.gantt-dashboard/goals.json` 只保存索引。其他看板位于 `.gantt-dashboard/boards/<goal-id>/`。已有单目标项目无需迁移，继续作为隐式 `main` 目标运行。一个本地服务即可服务所有看板；看板里的目标切换器只改变 `?goal=<id>`，不会打开新端口。

### 分享只读进度链接（V2.0.0）

V2.0.0 增加面向当前看板中已确认或已完成目标的显式、加密、只读分享。预览和 Owner 确认都留在本地：

```bash
$GD share prepare --home "$PWD" --goals main,website \
  --preset standard --expires-days 14 [--password] --json
# 打开返回的本地确认页，确认精确披露内容。
$GD share create --home "$PWD" --request sr_... --confirm --json
$GD share prepare --home "$PWD" --share-id sh_... --json
# 在本地确认最新的同步预览，并使用新的 request id。
$GD share sync --home "$PWD" --share-id sh_... --request sr_... --confirm --json
$GD share renew --home "$PWD" --share-id sh_... --expires-days 30 --confirm --json
$GD share password regenerate --home "$PWD" --share-id sh_... --confirm --json
$GD share revoke --home "$PWD" --share-id sh_... --confirm --json
```

`share prepare` 不会发起网络请求。它会展示精确的包含字段、排除字段、目标地址、过期时间、密码选择、预览哈希和撤销行为。上传必须依赖 Owner 在本地确认页点击确认后生成的短期 consent。本地进展不会自动上传；每次 `sync` 都必须手动执行，并需要绑定当前快照的新本地确认。同步会移除已不可分享的目标。Agent 输出绝不包含访问密码、加密密钥、管理 token 或完整的 `#k=` 查看链接；这些秘密只保留在本地 Owner 看板。第三方查看免费；创建或续期托管链接可能需要有效的 Owner 订阅。

在本地实时看板中，**分享**按钮会打开 Owner 面板。用 `seekskills.online/billing/` 生成的一次性连接码连接托管账号后，可选择已确认或已完成目标、标准或精简范围、7/14/30 天有效期和可选访问密码，并确认精确披露预览。链接卡片默认隐藏完整链接和密码，支持显示/复制、待同步提示、手动同步、续期、重新生成密码和撤销。只读查看器没有编辑控件，会展示更新时间和刷新时间，支持中英文，并且只会在访客点击“刷新进展”时重新读取。

公开站点 `seekskills.online/` 提供产品说明，`seekskills.online/pricing/` 提供套餐、额度、支付宝电脑网站支付和退款规则；Owner 需要管理订阅时再进入账单页。

### 重命名、移动与归档范围

`plan inspect` 预览变更，`plan merge` 应用 `rebase` 对象：

```json
{
  "rebase": {
    "renameStages": [{ "id": "build", "title": "Build and verify" }],
    "moveTasks": [{ "taskId": "T01", "stageId": "ship", "groupId": "release" }],
    "obsoleteTasks": [{ "taskId": "T02", "reason": "Dropped from agreed scope" }],
    "obsoleteStages": [{
      "stageId": "legacy",
      "reason": "Superseded deliverable",
      "moveTasksTo": null
    }]
  }
}
```

`obsoleteStages[].moveTasksTo` 可以是明确的目标，也可以是 `null`，表示把阶段及其任务一起归档。归档项会保留原位置、原因、时间戳和最后进度，并显示在默认折叠的“已移出范围”区域中，但不会计入活跃总数或 ETA。

### 快捷操作

```bash
$GD help prompt --home "$PWD" --goal-id main --claim --json
$GD help prompt --home "$PWD" --goal-id main --trigger explicit --claim --json
```

六行分别是：进度、切换、改计划、改目标、看板、导出。看板始终提供默认折叠的快捷操作面板，里面的自然语言提示可以直接复制。只有当 CLI 返回 `kind: "table"` 时，Agent 才展示同一张表；普通进度更新保持安静，有待处理的更新提示时优先显示更新提示。

### 跟踪进度

```bash
$GD update --home "$PWD" --task T01 --status in_progress --progress 60 \
  --note "核心流程已实现"
$GD update --home "$PWD" --task T01 --status done \
  --note "已合并核心流程"

$GD add stage --home "$PWD" --title "验证"
$GD add task --home "$PWD" --title "运行设备检查" \
  --stage 验证 --effort 2 --due 2026-12-18

$GD event --home "$PWD" --type activity --task T01 \
  --source deepseek-harness --summary "检查了解析器"
$GD event --home "$PWD" --type test.result --name "unit tests" \
  --command "npm test" --status passed --passed-count 18 --failed-count 0
```

其他 harness 可以通过 `--log FILE` 传入事件，或者把通用 JSONL 追加到 `.gantt-dashboard/events.jsonl`。

只有在和用户确认后才能删除空任务：

```bash
$GD remove task define-goal --home "$PWD" --confirm
```

非空任务除了 `--confirm` 还要求 `--force`。

### 打开与导出

```bash
$GD ensure --home "$PWD" --json
$GD ensure --home "$PWD" --open system --json   # 没有内置浏览器工具时
$GD stop --home "$PWD"
$GD serve --home "$PWD"                        # 前台手动启动服务

$GD export html --home "$PWD" --out reports/status.html --lang zh
$GD export png  --home "$PWD" --out reports/status.png
$GD export pdf  --home "$PWD" --out reports/status.pdf
$GD export pptx --home "$PWD" --out reports/status.pptx --lang zh
```

服务只绑定 `127.0.0.1`。导出的 HTML 内嵌 CSS、JavaScript、快照和惰性加载的 PptxGenJS 源码，可通过 `file://` 离线使用。`ensure` 返回 `{ ok, home, url, port, reused, pid, opened }`；如果项目已有健康服务，不会启动第二个。看板会自动刷新，不需要手动刷新浏览器。

多目标项目可以给 `ensure` 传入 `--goal-id <id>`，返回带 `?goal=<id>` 的 URL。应复用该服务，不要为每个目标各启动一个服务。

### 在项目中途接入工作流

已经进行中的项目可以加入五步工作流，而不重写任务历史：

1. 运行只读 `workflow inspect --json`。它会基于有限的本地信号建议 `generic` 或 `coding`，并可列出已有 Git worktree。用户确认前不会写入任何内容。
2. 确认配置后，再确认建议或硬门禁：`workflow set profile --confirm`、`workflow set gates --mode hard --require review,retro --confirm`。
3. 用 `workflow set track --confirm` 绑定已确认的轨道/工作树。
4. 用 `workflow review` 记录结构化任务审查和明确测试证据。单向门风险审批需要 `--confirm` 和 `--approved-by`；例外情况使用 `workflow set waiver --confirm`。
5. 用 `workflow retro` 记录阶段、里程碑或项目复盘。回写建议默认保持惰性，必须用 `workflow set writeback --confirm` 确认。

五个步骤状态始终由 `GOAL.md`、任务、测试、审查、轨道、豁免和复盘结果推导，没有“手动完成步骤”命令。添加工作流或在配置间切换时，已有状态、进度、证据和时间戳保持不变。

### 更多命令

```bash
$GD sync --home "$PWD"              # 重新扫描 Git 和匹配的 Agent 日志
$GD sync --home "$PWD" --docs       # 只刷新需求、测试和决策
$GD goal inspect --home "$PWD" --json
$GD plan inspect --home "$PWD" --file plan.json --json  # 只读差异与说明
$GD goal confirm --home "$PWD" --goal "用户确认的目标" \
  --scope "核心工作流" --acceptance "测试通过" \
  --key-decision "运行环境保持本地" \
  --preserved-behavior "已有看板仍可读取" --confirm
$GD workflow inspect --home "$PWD" --json  # 只读配置建议 + 推导步骤
$GD workflow set profile --profile coding --home "$PWD" --confirm
$GD workflow set gates --mode hard --require review,retro --home "$PWD" --confirm
$GD workflow set track --task T01 --kind track --label "核心轨道" --home "$PWD" --confirm
$GD workflow review --task T01 --standards pass --spec pass --risk two-way --home "$PWD"
$GD workflow retro --scope stage --ref delivery --summary "阶段复盘" --home "$PWD"
$GD workflow set waiver --scope review --task T01 --reason "已批准例外" \
  --approved-by "项目负责人" --home "$PWD" --confirm
$GD goal close --home "$PWD" --reason completed --confirm
$GD add requirement --home "$PWD" --text "导出必须能离线使用"
$GD set requirement R01 --home "$PWD" --status done
$GD adapter context --fail-open                    # 宿主 hook 提醒文本
$GD goal list --home "$PWD" --json                 # 轻量目标索引
$GD goal use website --home "$PWD"                 # 显式切换默认目标
$GD help prompt --home "$PWD" --claim --json       # L2 快捷提示触发
$GD doctor --home "$PWD" --json                    # 只读环境与健康报告
```

运行 `$GD --help` 可查看全部参数。完整状态和工作流说明见 `SPEC.md` 和 `skills/gantt-dashboard/SKILL.md`。

## 看板展示什么

| 模块 | 展示内容 |
|---|---|
| **总览外壳** | 一个有边界的整体模块：蓝色已确认目标摘要，包含折叠的范围、验收、范围外和来源计数；下方是当前阶段摘要、集成时间信息、加权完成度和纵向阶段进度 |
| **目标轨迹** | 位于展开的目标范围块内：折叠时显示修订/变更/最近日期元数据；展开后是横向滚动 Git 风格图，包含主线和计划变更分支 |
| **工作流摘要** | 配置 `WORKFLOW.md` 后，在总览外壳内显示默认折叠的行：配置、建议/硬门禁模式、必需门禁、下一步、五个推导步骤卡片及门禁阻塞项。任务详情还会展示轨道/工作树、最近审查、风险和审批、豁免 |
| **目标切换器** | 一个项目追踪多个目标时出现；在同一本地服务上通过 `?goal=<id>` 切换看板 |
| **快捷操作** | 默认折叠的六行目录，可复制进度、切换、改计划、改目标、看板、导出提示 |
| **已移出范围** | 仅在存在废弃任务或阶段时显示的默认折叠追溯归档；不计入活跃总数、ETA、并发限制、门禁和当前工作导出 |
| **KPI 区** | 任务和工时始终显示；存在需求和测试时才显示对应 KPI，并根据数量在白色区域内从两列自适应到四列 |
| **进度 / Gantt** | 彩色任务泳道、状态筛选、可折叠阶段、时间轴和实时任务详情；手动展开/折叠状态在刷新后保留，筛选会自动展开匹配阶段 |
| **需求 / 检查** | 文档化需求、任务关联、测试健康度、证据覆盖和预测可靠度 |
| **关注 / 决策 / 动态** | 阻塞项、未解决建议、已记录决策和近期 Agent 活动 |
| **导出** | PNG、PDF 和可编辑 PPTX，保持同样的目标/范围、时间、进度和任务层级；PNG 会扩展超过 40 个任务，并在超出限制时明确说明，不会静默截断 |

空的次要模块会隐藏，剩余模块会流入自适应的两列/三列网格，而不是固定左右堆叠。实时页面中的计时器每秒跳动；静态 HTML 快照冻结计时器，但保留筛选、进度/Gantt 切换、任务详情和语言切换交互。

## 工作原理

Gantt Dashboard 是一个可移植的 Agent Skill 和本地 CLI，它把目标结果转化为有证据支撑的进度看板。它读取项目文档、Git 历史和本地 AI Agent 日志，然后展示目标及其确认的范围边界、当前阶段、加权进度、剩余工作、计时器、自适应完成预测、需求、测试、决策、检查项和交互式 Gantt 时间轴。

**Gantt Dashboard** 是对用户展示的产品名称。可移植 Skill slug 是 `gantt-dashboard`：在 Codex 中使用 `$gantt-dashboard`，在自然语言 Agent 指令中使用 `@gantt-dashboard`。

它适用于 Codex、Claude Code、DeepSeek harness、WorkBuddy 风格 harness，以及任何能读取 `SKILL.md` 并运行 Node.js 20+ 的本地 Agent。不需要 MCP 服务器、远程服务、CDN、遥测或上传。

可选的宿主适配器可以让已安装的 Agent 在多步骤目标开始时主动提议追踪、复用同一个轻量本地服务、在内置浏览器中打开看板，并自动刷新。

1. **盘点。** 搜索对话上下文、已配置来源、Git 历史和匹配的 Codex/Claude 会话，寻找候选目标、范围、验收标准和工作。其他 Agent 可通过通用 JSONL 或 `event` 提供信息。
2. **确认。** 上下文不足时主动询问，并分阶段确认目标：先目标，再范围/排除项，最后验收标准。确认后的信息写入 `GOAL.md`；任务树变更在此之后单独确认。
3. **追踪。** 接受证据后重新计算加权汇总。预测使用近期活跃日，并会因阻塞或未估算工作而扩大区间。
4. **审查。** 含糊证据变成建议；未知测试保持 `not_run`；空任务等待用户确认。
5. **可视化。** 提供本地实时看板，或导出可移植产物。

每个活跃目标最多只能有 5 个 `in_progress` 任务。通过 CLI 或计划导入启动第六个任务会返回退出码 2，且不修改状态。已有的超限状态会带警告加载，但不会自动修复。

## 支持的 Agent

| Agent | 集成方式 |
|---|---|
| Codex | 安装 Skill；可选 `--global --with-adapters` SessionStart hook；本地 CLI |
| Claude Code | 安装 Skill；可选 `--global --with-adapters` SessionStart hook；本地 CLI |
| DeepSeek harness | 安装 Skill；使用 `adapter context` 或项目指令块；本地 CLI 和通用事件 |
| WorkBuddy 风格 harness | 安装 Skill；使用共享 `adapter context` 命令或项目指令块；导入通用 JSONL 事件 |
| 任意本地 shell/Node Agent | 读取 `SKILL.md`；在支持的宿主中添加一行 `adapter context` hook |

`skills/gantt-dashboard/` 是自包含且可移植的。追踪、预览和导出仍以本地优先，不使用 MCP 或远程 API。唯一的内容上传路径是经过显式确认的加密分享流程；更新检查仍必须由用户主动开启或手动执行。
所有 harness 共用同一套 CLI、`GOAL.md`、`WORKFLOW.md`、证据门禁、建议、看板 URL 和导出契约；宿主集成只改变短提醒的投递方式。

## 隐私与权限

| 问题 | 行为 |
|---|---|
| **读取什么？** | 已配置的来源目录/文件和 Git 历史；README、SPEC/PRD、AGENTS/CLAUDE、ticket、计划、TODO/BACKLOG 等项目文档；`.gantt-dashboard/` 状态；以及显式提供的日志。自动发现会话时，会列出本地 Codex/Claude JSONL 文件，并读取前 30 行用于匹配 cwd；只有 cwd 匹配或显式提供的会话才会完整解析为证据。不会扫描无关目录。 |
| **写入什么？** | 正常追踪只写入 `<home>/.gantt-dashboard/`。请求导出时只写入指定输出路径。显式 `install` 命令还会写入各平台应用数据版本目录、清单/运行时哈希文件、`current` 指针、受管宿主 Skill 链接和默认关闭的更新策略。显式分享可能在平台应用数据中保存加密链接元数据、本地加密密钥、隐藏的访问密码、确认请求和本地 Relay 会话，并使用仅 Owner 可读权限。`--with-adapters` 是显式选择，只修改带标记的 hook 条目或指令块。源文档和 Git 历史绝不会被覆盖。 |
| **访问网络吗？** | 本地追踪、预览和离线导出不发起网络请求；本地服务只绑定 `127.0.0.1`，没有 CDN、遥测或 MCP 服务。只有显式连接托管账号并执行分享操作时，才会把密文上传到 `seekskills.online`；Agent/CLI 输出不包含内容密钥、访问密码或完整片段链接。用户主动运行 `npx`/npm 安装、GitHub Release 或 npm 发布时才会使用相应网络。显式开启更新准备后，最多每 24 小时从 `registry.npmjs.org` 请求一次白名单元数据和经过 SHA-512 校验的压缩包；`version check` 只由用户手动触发且不下载。 |
| **日志如何处理？** | 完整解析的会话会压缩为摘要、任务标题/状态、测试计数和时间戳；原始对话不会渲染到看板。常见密钥模式和 `KEY=value` 赋值会在规范化工作区事件和测试命令中脱敏，摘要上限为 500 个字符。本地编写或导入的任务标题、备注和 `.gantt-dashboard/` 状态以明文保存，不会完整脱敏——不要把秘密放进去，并保护本地文件访问权限。 |
| **如何卸载？** | 受管安装：`npx gantt-dashboard@latest uninstall --global` 或 `--project`；checkout 安装：`./install.sh --uninstall`。加 `--with-adapters` 可清理受管 hook/块。卸载只删除自己拥有的链接、版本、更新策略/状态/暂存数据和带标记适配器条目；项目追踪数据会保留，直到你主动删除。 |
| **失败或回滚时会发生什么？** | 损坏的 JSON 会保留为 `*.corrupt-<timestamp>`，含糊证据留在 `suggestions.json`，缺失或失败日志不会让流程崩溃。更新检查失败会退避，不影响追踪；不安全或损坏的暂存包会在安装前被拒绝。受管升级可使用 `install --rollback`；失败的安装会恢复之前的链接/适配器、更新数据和首次安装根目录。`doctor` 是只读的。 |

进度浏览器 UI 是只读的；修改都通过本地 CLI、Agent 或本地文件发生。Owner Share 面板仅在本机创建和管理链接；第三方查看器没有编辑控件。公开示例均为合成数据，Gantt Dashboard 不替代 Jira、Linear 或 GitHub Projects。

## 项目文件

```text
skills/gantt-dashboard/
  SKILL.md                 可移植的 Agent 指令
  agents/openai.yaml       Codex/UI 展示名称和默认提示
  adapters/README.md       通用宿主 hook 契约
  scripts/gantt-dashboard.mjs
  scripts/install-adapters.mjs
  scripts/lib/             scanner、planner、evidence、forecast、server、export
  assets/dashboard/        本地 UI 和固定版本 PptxGenJS bundle
  assets/logo-*.svg        Skill 内浅色/深色品牌图标
assets/*.webp              本地 README 看板预览图
examples/demo-project/     合成 Demo 项目
demo/index.html            零安装双目标 GitHub Pages Demo（不进入 npm 包）
recipes/                   六组场景配方 + 合成截图（不进入 npm 包）
relay/                     可选的 MIT 托管分享、账单、邮件和 Viewer 服务
SPEC.md                    产品和工程规格
docs/tickets/              实现 ticket
.github/workflows/         测试和由 Release 触发的 npm 发布
scripts/                   发布和 Skill 校验脚本
playwright.config.mjs      仅开发用的浏览器测试配置
browser-tests/             Chromium 回归测试集（不进入 npm 包）
```

项目状态：

```text
<home>/.gantt-dashboard/
  GOAL.md                  # 唯一由用户确认的权威目标
  project.json
  state.json
  events.jsonl
  activity.jsonl
  history.jsonl
  goal-history.jsonl       # 追加式目标/范围/计划轨迹
  suggestions.json
  server.json             # 仅运行时使用；正常关闭后删除
```

## 开发

```bash
npm test
```

测试覆盖加权进度、计划合并、并发限制、空任务保护、文档/Git/日志扫描、CLI、实时 SSE 服务、双语看板、已确认 `GOAL.md` 同步、脱离终端的 `ensure`/`stop`、宿主适配器、离线 HTML/PNG/PDF/PPTX 导出、安装器和打包。

`npm test` 不依赖额外包，在 Node.js 20+ 上运行 `test/` 下的 228 项本地 Skill 测试。Relay 测试使用 `node:sqlite`，因此在 Node.js 24+ 上通过 `npm run test:relay` 单独运行。浏览器回归是另一个开发/CI 门禁：

```bash
npm ci
npx playwright install chromium
npm run test:browser
# macOS/Linux 可选：复用已安装的 Chrome，而不是 Chromium
PLAYWRIGHT_CHANNEL=chrome npm run test:browser
# 从合成项目重新生成六张场景配方截图
npm run generate:recipes
# 重新生成零安装双目标公开 Demo
npm run generate:demo
```

浏览器测试集会在 `127.0.0.1` 上启动合成项目，验证实时 DOM/SSE 交互契约，以及通过 `file://` 打开的离线静态 HTML。Playwright 是开发依赖，不会进入 npm 压缩包，也不会进入安装后的 Skill/CLI 运行时。

CLI PNG/PDF 导出需要 Playwright，并可回退到已安装的 Chrome/Edge；浏览器内的导出按钮不需要额外包。

### npm 自动发布

发布以 `vX.Y.Z` 命名的稳定 GitHub Release 会触发 `.github/workflows/publish.yml`。工作流包含两个 job：

1. 只读的 `browser` job 检出 Release 标签，检查 tag、`package.json` 和 `skills/gantt-dashboard/version.json` 一致，校验可移植 Skill，安装锁定开发依赖，运行 `npm test`、`npm run test:relay` 和 `npm run test:browser`，并检查包内容。
2. 依赖 `browser` 的 `publish` job 再次检查版本、Skill 和包内容，然后通过 npm Trusted Publishing（OIDC）和 provenance 发布 `gantt-dashboard@X.Y.Z`。只有这个 job 拥有 `id-token: write`。

GitHub 中不保存 `NPM_TOKEN` 或长期 npm 凭据。预发布版本会跳过，避免意外改动 `latest` dist-tag。

一次性 npm 包配置：

1. 打开 npm 上该包的 **Settings → Trusted Publisher** 页面。
2. 添加 **GitHub Actions** 连接：
   - Organization or user：`EthanYancey`
   - Repository：`gantt-dashboard`
   - Workflow filename：`publish.yml`
   - Environment name：留空
3. 在 **Allowed actions** 中勾选 **Allow npm publish**，不要勾选 **Allow npm dist-tag**。

工作流文件名必须完全一致且区分大小写。以后发布稳定 GitHub Release 不需要 npm token。

## 第三方声明

- PptxGenJS 4.0.1 — MIT — 内置在 `skills/gantt-dashboard/assets/dashboard/vendor/pptxgenjs/`，许可证随 bundle 一并提供。
- Playwright Test 1.66.0 — Apache-2.0 — 仅用于开发/CI；不进入发布的 npm 包。

## 许可证

MIT — 见 [LICENSE](LICENSE)。
