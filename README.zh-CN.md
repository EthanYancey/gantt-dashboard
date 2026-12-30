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

<h1 align="center">你的 AI Agent 正在努力工作。<br>但你真的知道完成了什么吗？</h1>

<p align="center"><strong>你让 AI Agent 开发功能、完成任务或推进一个目标。现在你在翻聊天、日志和文件，却仍在问：做到哪了？还剩什么？哪里卡住了？何时能完成？</strong></p>

<p align="center">Gantt Dashboard 把散落在本机 Agent 工作里的执行证据，整理成一张进度看板：已确认目标、当前阶段、剩余工作、活跃计时、风险和可解释的完成日期。</p>

<p align="center">
  <a href="assets/progress-wall-preview.webp"><img src="assets/progress-wall-preview.webp" width="860" alt="Gantt Dashboard 进展墙把活跃目标像衣物一样挂在两条晾衣绳上"></a>
</p>

<p align="center">
  <a href="assets/dashboard-preview.webp"><img src="assets/dashboard-preview.webp" width="860" alt="Gantt Dashboard 展示目标总览、阶段进度、任务泳道、计时和预计完成日期"></a>
</p>

> **默认私有，明确分享时才加密上传。**
> 本地追踪只绑定 `127.0.0.1`，无需账号、CDN、遥测或上传。只有你明确确认分享后，快照才会在本机用 AES-256-GCM 加密再上传；密钥留在 URL fragment 中，不会发送给 Relay。

<p align="center"><strong>让目标不跑偏，让进展看得懂，让完成日期有依据。</strong></p>

<p align="center"><strong>工作方式：</strong>五步工作流 · 进展墙总览 · 本地实时看板 · HTML / PNG / PDF / PPTX · Codex / Claude Code / DeepSeek / WorkBuddy · 零依赖本地 CLI</p>

### 什么时候使用 Gantt Dashboard

- 你用 AI Agent 做开发或推进长期目标，但看不清“项目进展到哪了”“还有多久完成”。
- 项目已经开始，需要在不重写计划、不丢历史的前提下建立进度视图。
- 目标变了，范围或任务树也发生变化，需要保留原因和轨迹。
- 多个目标共用一个项目目录，需要彼此隔离的看板。
- 你想展示进展，但不暴露源码、日志、提示词或未分享的目标。

**不适合：**团队权限管理、工时表、容量规划或静态甘特图工具。

### 60 秒试用

无需安装即可打开[合成演示](https://www.aiyancey.com/gantt-dashboard/demo/)。本地示例位于 `examples/demo-project/`。

安装 Skill 后，把下面这段发给 Agent：

```text
Use @gantt-dashboard to track this goal: <describe the outcome>.
First confirm the goal, scope, and acceptance criteria with me, then prepare the task plan and open the local dashboard.
```

**你应该看到**

1. Agent 先围绕目标问一个简短问题。
2. 目标确认后，写入 `Gantt Dashboard/GOAL.md`，并单独提出任务计划。
3. 计划确认后，先打开进展墙总览；从任意目标的预览抽屉即可进入完整看板或执行快捷操作。确认前不会创建追踪文件或启动服务。

## 它能提供什么

- **结果导向追踪。** 权威目标是用户确认的结果，不是 README 里的随机段落或猜测摘要。
- **证据门禁。** 清晰证据才能推进任务；含糊活动只进入建议，不会静默改动状态。
- **中途加入与持续调整。** 可从任意阶段开始，重排任务树、修改范围，并归档移出项而不丢历史。
- **一个看板，多个目标。** 每个确认目标各自保留任务、ETA、工作流、目标轨迹和导出。
- **两绳进度墙。** 本地最多 10 个活跃目标，以混合晾晒衣物挂在两条晾衣绳上，每绳 5 件；每个目标最多 50 个任务，旧版超限数据继续可读。
- 可见目标不超过 5 个时隐藏空的第二条晾衣绳；第一条晾衣绳即使没有目标也始终显示。
- 预览抽屉区分项目上下文和确认目标；长目标采用易读正文排版，不再使用超大粗体标题。
- 衣物采用漫画描边、织物渐变、褶皱、高光、缝线和材质细节；晾衣绳按每件衣物重量局部下坠，衣夹跟随绳线高度。
- **一屏总览多个目标。** 进展墙为每个活跃目标提供一张“衣物”卡片，显示进度、当前阶段，并在预览抽屉里直接完成打开看板、结束追踪或撤销操作，不必逐个打开项目。付费会员可将墙面同步到端到端加密的云墙实现多设备查看；免费版只在本机。墙顶部与具体看板保持一致，提供实时状态、EN/中文语言切换和「分享」入口（不包含导出）。点击「分享」→「云链接」会进入 `seekskills.online/quota` 通过邮箱登录；已登录浏览器会回传一次性本机连接码并同步加密云墙。
- **实时视图与离线导出。** 本地看板自动刷新，并可导出 HTML、PNG、PDF 和可编辑 PPTX。
- **明确确认的加密分享。** 查看者打开只读页面，无需账号，并在浏览器中使用 URL 密钥解密。

运行 `npx gantt-dashboard@latest wall` 确保后台本地进展墙就绪并打开，也可用 `wall stop` 停止、`wall import` 显式导入旧项目、`wall list` 查看容量。免费追踪仅限本机。月付、年付和 7 天体验包共享同一会员权益，最多 10 个活跃分享目标，每条链接只包含 1 个目标。

MCP Apps、VS Code/Cursor、Chromium 侧栏、用户脚本、macOS 原生悬浮伴随窗和本地 HTML 预览卡片适配器位于 `skills/gantt-dashboard/integrations/`。

### 无侵入设计

追踪文件只存放在项目主目录下的 `Gantt Dashboard/`。目录内本地 `.gitignore` 让 Git 忽略整个目录，因此正常追踪后 `git status` 保持干净。首次安装后或升级后的首次使用会自动整理已验证的旧 `.gantt-dashboard/` 数据；归属不确定的历史文件只在 Agent/CLI 与看板中生成一次复核列表。

## 和相近 Skill 的差异

这一组覆盖受关注度较高、且工作流与规划、项目管理或任务执行相近的 Agent Skill。链接用于直接核查；列入不代表质量排名。

| Skill | 主要长处 | 最佳适用场景 | 主要局限或取舍 |
|---|---|---|---|
| [Superpowers](https://github.com/obra/superpowers) | 把想法推进为设计、测试先行的实施计划、子 Agent 执行、复核与验证；自动 Skill 选择覆盖多种编程 Harness。 | 编程 Agent 需要跨设计、TDD、并行工作、复核和完工，端到端规划和执行实现。 | 优化实现执行，不是带离线报告的多目标持久状态与 ETA 台账。 |
| [Addy Osmani Agent Skills](https://github.com/addyosmani/agent-skills) | 出色的纵向切片规划、依赖图、验收标准、风险优先检查点，以及广泛的生产工程指导。 | 团队需要细分任务，并需要横跨架构、安全、测试、CI/CD 和复核的生产工程手册。 | 提供工程指导，不维护由证据驱动的实时进展、ETA 或范围轨迹。 |
| [Alireza Rezvani Project Management Skills](https://github.com/alirezarezvani/claude-skills) | 高级项目经理与 Scrum 能力、Jira/Confluence MCP 操作、冲刺速率、组合风险、预算、干系人汇报和团队模板。 | 使用 Jira/Confluence 的团队需要敏捷交付、项目组合、预算、风险或干系人汇报。 | 完整价值依赖 Atlassian 集成；不是本地优先的私有或非代码进展追踪器。 |
| [PM Skills Marketplace](https://github.com/phuryn/pm-skills) | 大型产品管理知识库，通过链式工作流覆盖发现、战略、PRD、路线图、冲刺、Retro、发布、增长和指标。 | 产品团队需要有人引导完成发现、战略、PRD、路线图、冲刺、发布、增长或指标工作。 | 提供框架和文档建议；不根据日志、Git 和文档维护交付状态，也不从完成证据推导预测。 |
| [CCPM](https://github.com/automazeio/ccpm) | 持久上下文、PRD → Epic → 任务 → GitHub Issues、并行 Agent 与 worktree、确定性的状态/站会脚本，以及完整团队交接轨迹。 | 团队需要由 GitHub Issue 驱动的并行编码 Agent、worktree 执行、站会和人工交接。 | GitHub Issues 是事实源，重点是代码交付；完整流程依赖 GitHub，也不提供本地加密进展分享。 |
| **[Gantt Dashboard](https://github.com/EthanYancey/gantt-dashboard)** | 确认结果、用证据约束任务变化、记录范围轨迹、推导加权进度和 ETA，并把本地实时看板、离线导出和明确确认的加密只读分享连在一起。 | 长期编码或非代码目标，尤其是多目录、多目标或私有工作；需要持续看见当前状态、阻塞和可解释完成日期时最合适。 | Skill 生态较小；没有团队角色、外部追踪器同步、容量或预算规划，也不负责代码执行调度。 |

**Gantt Dashboard 的明确短板**

- Skill 生态和 Harness 覆盖小于最大的工程 Skill 合集。
- 不是团队 Issue 追踪器：没有负责人、角色、容量规划、评论或 Jira/Linear/GitHub Issues 同步。
- 不实现代码，也不是 TDD/复核调度引擎；五步工作流负责追踪与门禁，不负责执行实现。
- ETA 取决于记录下来的完成历史；样本稀疏时仍会保持低置信度或显示数据不足。

**按任务选择：**深入工程执行选 Superpowers 或 Addy Osmani；团队与产品管理框架选 Alireza Rezvani 或 PM Skills；GitHub Issue 驱动的并行 Agent 选 CCPM。长期目标需要保持对齐，并让基于证据的进展、阻塞、范围变化和可解释完成日期在单个或多个本地目标中持续可见时，选 Gantt Dashboard。

### 场景配方

六份合成演练展示提示词、Agent 预期行为和结果。完整目录见 [recipes/README.md](recipes/README.md)，包括[代码项目](recipes/coding-project.md)、[非代码目标](recipes/non-code-goal.md)、[多目录项目](recipes/multi-folder-project.md)、[中途加入](recipes/mid-project-adoption.md)、[目标变更](recipes/goal-change.md)和[50 个并行任务](recipes/fifty-parallel-tasks.md)。

## 安装

### 一条 npm 命令安装（推荐）

```bash
npx gantt-dashboard@latest install --global
npx gantt-dashboard@latest install --project
npx gantt-dashboard@latest install --rollback
npx gantt-dashboard@latest uninstall --global
```

需要 Node.js 20 或更新版本，没有运行时 npm 依赖。安装后重启 Agent 会话，让它重新加载 Skill。

让 Agent 安装：

```text
Run npx gantt-dashboard@latest install --global, then run
npx gantt-dashboard@latest doctor --home "$PWD" --json, and tell me when ready.
Do not change update settings unless I explicitly agree.
```

`doctor` 为只读检查。退出码 `0` 表示没有失败项，`1` 表示存在失败项，`2` 表示 CLI 输入无效。

### Harness 支持矩阵

| Harness | Skill 发现 | 证据路径 |
|---|---|---|
| **Codex** | `~/.codex/skills` 和 `~/.agents/skills` | 本地 JSONL、`--log`、共享 CLI |
| **Claude Code** | `~/.claude/skills` 和 `~/.agents/skills` | 本地会话发现、`--log`、共享 CLI |
| **`.agents/skills` 宿主** | 宿主支持时发现共享目录 | 同一 CLI 与证据契约 |
| **DeepSeek harness** | 加载 `SKILL.md` 或调用 CLI；不宣称原生自动发现 | 通用 JSONL 与 CLI |
| **WorkBuddy 风格宿主** | 同一 CLI 路径；不假定原生插件发现 | 通用 JSONL 与 CLI |
| **其他可执行 Shell 的 Agent** | 手动加载 `SKILL.md` 或使用 `npx` CLI | 本地文件、`--log` 或 CLI |

可选主动提醒使用 `--with-adapters`，不需要 MCP。完整矩阵与回滚规则见[安装、更新、适配器和 Harness](docs/reference/operations.zh-CN.md)。

## 如何使用

从结果出发。Agent 每轮只确认一个阶段：目标、范围、验收标准，然后保存 `GOAL.md`。任何合并前都会解释**为什么会出现这棵任务树**，并运行只读的 `plan inspect`。

已有项目可从中途开始，只扫描明确配置的来源。经过检查的初始任务树可用 `init --plan` 创建。开始追踪后，证据推动加权进度、计时和预测；含糊内容留在 `suggestions.json` 等待确认。

### 加密分享

在本地看板打开 **Share**，查看究竟哪些内容会离开电脑，用邮箱登录，并选择一个已确认目标。每条链接只包含一个目标；该目标可以包含多个任务。

`share prepare` 只在本地生成预览。`share create` 必须持有本地确认令牌。每次同步都需要重新预览和确认。Relay 只保存密文与路由元数据；可选口令在本机派生，不以明文存储。

分享、续期、口令轮换、撤销和导出命令见[命令参考](docs/reference/commands.zh-CN.md)。

## 价格

| 方案 | 价格 | 期限 | 活跃分享目标 | 新建链接 |
|---|---|---|---|---|
| **免费** | **0 元** | 永久 | 无 | 本地追踪、看板和导出 |
| **月付** | **19 元** | 30 天 | 最多 10 个 | 30 次额度 |
| **年付** | **128 元** | 365 天 | 最多 10 个 | 365 次额度 |
| **体验票** | **0.99 元** | 7 天 | 最多 10 个 | 每周期 1 次额度 |

所有套餐并入同一个会员权益：时长累加，新建额度累加，整个权益作为一个周期到期。重复购买体验包只延长体验天数，不新增额度或分享目标数。查看链接免费。续期、同步、轮换口令和撤销不会消耗新建额度。支付宝已支持，微信支付延期。付费收据提供限定范围的退款链接和资格规则。

账号、方案、本地目标、账单、付款、退款和付款时披露信息位于 [seekskills.online/quota](https://seekskills.online/quota/)。

## 看板会展示什么

| 区域 | 展示内容 |
|---|---|
| **目标** | 已确认结果、范围、排除项、验收标准、开始时间、ETA、置信度和变化轨迹 |
| **进展** | 加权完成度、当前阶段、彩色任务泳道、筛选、实时任务详情和甘特视图 |
| **信号** | 需求、检查、测试、阻塞、决策、建议和最近证据 |
| **工作流** | 配置、门禁、下一步、双轴复核、风险批准、豁免和 Retro |
| **导出** | 具有同一目标层级的离线 HTML、PNG、PDF 和可编辑 PPTX |

## 隐私与权限

| 问题 | 行为 |
|---|---|
| **读取什么？** | 明确配置的来源、项目文档、Git 历史、`Gantt Dashboard/` 状态、显式提供或 cwd 匹配的 Agent 日志，以及一次性整理检查中发现的旧 `.gantt-dashboard/` 数据。 |
| **写入什么？** | `Gantt Dashboard/` 下的追踪文件（本机自忽略）、请求的导出，以及仅在用户要求时写入的受管安装或分享状态。已验证的旧数据会自动整理；归属不确定的历史文件只生成复核报告。 |
| **是否访问网络？** | 普通本地追踪和导出不联网。分享只在确认后上传密文；可选更新准备最多每 24 小时查询 npm 一次。 |
| **日志如何处理？** | 专用适配器脱敏常见密钥模式并保存有界摘要；本地项目状态不是通用密钥保险箱。 |
| **如何卸载？** | 使用安装器命令的 `--global` 或 `--project`。卸载只删除自有链接和安装状态；项目追踪数据会保留到明确删除。 |
| **失败或回滚时会怎样？** | 保留损坏 JSON，含糊证据留在建议中，失败安装恢复先前状态，`doctor` 始终只读。 |

## 已验证证据

已在 **v4.1.5** 上验证：macOS arm64 + Node.js 26，以及 GitHub Actions 的 Node.js 20、22、24。

| 区域 | 已验证证据 | 范围 |
|---|---|---|
| 自动测试 | `npm test`：273 项本地测试，272 通过，1 项受保护验收跳过；`npm run test:relay`：108 通过 | Node.js 20/22/24 CI |
| 浏览器回归 | `npm run test:browser`：干净 CI 环境 41/41 通过；覆盖看板、自适应双绳进展墙与窄面板、顶部按钮一致性、分享弹窗、云链接登录/同步、分享、额度、账单、退款、反馈、查看页、响应式和离线 Demo | Playwright Chromium |
| 性能 | 空闲服务：**80.9 MB RSS**；真实项目 `workflow inspect`：中位 **94.6 ms** | 本机 macOS 观察 |
| 包体 | npm 压缩包 **0.69 MB**，解压约 **2.12 MB**，101 个文件 | `npm pack` |
| 响应式 | 看板、分享、额度、退款、工作流和查看页在 375 / 390 / 768 / 1120 / 1440 px 无整页横向溢出 | 浏览器回归 |
| 导出 | 交互 HTML、PNG、PDF 和可编辑 PPTX；PNG 超过 40 项任务会扩展并明确报告溢出 | 自动 + 浏览器 |

性能数字是本机观察，不是普遍保证。

## 文档

- [命令参考](docs/reference/commands.zh-CN.md)：启动、计划、工作流、分享、更新和导出。
- [安装与运维](docs/reference/operations.zh-CN.md)：安装路径、更新、适配器、Harness 契约、开发和发布流程。
- [规格](SPEC.md)：完整产品、架构、安全、失败和验收契约。
- [Skill 契约](skills/gantt-dashboard/SKILL.md)：Agent 行为、自然语言入口和安全边界。
- [适配器契约](skills/gantt-dashboard/adapters/README.md)：通用 hook 与宿主集成边界。
- [场景配方](recipes/README.md)：六个合成使用场景。
- [演示项目](examples/demo-project/)：本地起始工作区。

## 第三方声明

- PptxGenJS 4.0.1 — MIT — 随许可证一并置于 `skills/gantt-dashboard/assets/dashboard/vendor/pptxgenjs/`。
- Playwright Test 1.66.0 — Apache-2.0 — 仅用于开发和 CI；不进入 npm 包。

## 许可证

MIT — 见 [LICENSE](LICENSE)。
