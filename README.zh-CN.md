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

<p align="center"><strong>你让 AI Agent 写功能、完成任务或推进一个目标。现在只能翻聊天、日志和文件，仍然在问：项目进展到哪了？还剩什么？卡在哪里？还有多久完成？</strong></p>

<p align="center">Gantt Dashboard 把零散的 Agent 工作汇总成一张清晰、实时、有证据支撑的进度看板：当前阶段、剩余工作、彩色任务条、计时、风险，以及可解释的预计完成日期。</p>

<p align="center">
  <a href="assets/dashboard-preview.webp"><img src="assets/dashboard-preview.webp" width="860" alt="Gantt Dashboard 完整预览：目标总览、纵向阶段进度、任务泳道、计时和预计完成日期"></a>
</p>

> **默认本地私有，分享时端到端加密。**
> 本地追踪只在电脑的 `127.0.0.1` 上运行，无需注册邮箱、无 CDN、无遥测、无上传。只有你明确分享时，快照才会先用 AES-256-GCM 端到端加密后上传；密钥只保留在 URL fragment 中，永远不会发送到服务器。

<p align="center"><strong>让目标不跑偏，让进展看得懂，让完成日期有依据。</strong></p>

- **目标对齐。** 追踪开始前先确认目标、范围和验收条件。
- **看见真实进展。** 一张实时看板串起任务、阶段、证据、审查和风险。
- **知道何时完成。** 预计日期来自真实进展，不靠猜。

<p align="center"><strong>工作方式：</strong> 五步工作流 · 本地实时看板 · HTML / PNG / PDF / PPTX · Codex / Claude Code / DeepSeek / WorkBuddy · 零依赖本地 CLI。</p>

<p align="center"><strong>支持：</strong> Codex · Claude Code · DeepSeek harness · WorkBuddy 类 harness · 任意本地 shell/Node.js Agent</p>

### 什么时候用 Gantt Dashboard

| 场景 | 你能得到什么 |
|---|---|
| 用 AI Agent 写代码或执复杂目标，却不知道进展到哪了。 | 已确认的目标、实时进度、剩余工作和有证据的下一步。 |
| 需要规划下一步，或向别人说明项目进展。 | 当前阶段、彩色任务条、计时、风险和预计完成日期。 |
| 项目已经做到一半，想中途接入追踪。 | 只读盘点加分阶段确认，不重置已有进度。 |
| 目标变了，或范围、计划发生调整。 | 可追溯的目标修订、计划合并、移出范围原因和 Git 风格时间线。 |
| 一个项目里有多个目标。 | 一个文件夹、一个服务、一个切换器中的独立看板；每个目标最多 50 个进行中任务。 |
| 想把进展分享给别人，又不想泄露项目。 | 只读链接端到端加密；查看者不需要邮箱，也不需要安装 Skill。 |

**不适用：** 团队权限管理、工时表、资源排期，或静态甘特图画图工具。

### 60 秒试用

**免安装试用：** [打开在线 Demo](https://www.aiyancey.com/gantt-dashboard/demo/) — 包含两个合成目标、Git 风格目标轨迹、快捷操作、归档范围、工作流和预计完成日期。

本地合成示例位于 `examples/demo-project/`。

安装 Skill 后，把你的目标发给 Agent：

```text
使用 @gantt-dashboard 追踪这个目标：<自然语言描述目标结果>。
请先和我确认目标、范围和验收条件，再准备任务计划并打开本地看板。
```

**你应该看到**

1. Agent 先只问一个关于目标的问题。
2. 你确认后，它写入 `.gantt-dashboard/GOAL.md`，再单独提出任务计划。
3. 你确认计划后，它打开实时看板。确认之前不会创建追踪文件，也不会启动服务。

## 它能为你带来什么

- **目标优先。** 权威目标来自你的确认，不来自 README 某一段更新摘要或猜测的项目总结。
- **证据驱动。** 明确证据才更新任务；模糊信息进入待确认建议，不静默改状态。
- **中途接入与目标变更。** 随时开始、合并新计划、修订范围或归档移出内容，同时保留历史。
- **一个看板，多个目标。** 多个结果目标共用一个 `.gantt-dashboard/` 目录，各自保留任务、ETA、工作流和导出。
- **实时可视化与离线导出。** 轻量本地看板自动刷新，并可导出 HTML、PNG、PDF 和可编辑 PPTX。
- **本地隐私与明确分享。** 追踪完全在本地；只有用户批准的摘要才会以端到端加密密文上传。

### 场景配方

[recipes/README.md](recipes/README.md) 提供六套可复制示例，每套包含输入、提示词、Agent 行为和截图：

- [编码项目](recipes/coding-project.md)
- [非代码目标](recipes/non-code-goal.md)
- [多文件夹项目](recipes/multi-folder-project.md)
- [中途接入追踪](recipes/mid-project-adoption.md)
- [目标变更](recipes/goal-change.md)
- [50 个并行任务](recipes/fifty-parallel-tasks.md)

### 已验证证据

已在 **v2.7.4** 上验证：macOS arm64 + Node.js 26，以及 GitHub Actions 的 Node.js 20、22、24。

| 领域 | 已验证证据 | 范围 |
|---|---|---|
| 自动化测试 | `npm test`：本地 236 项，235 项通过，1 项受保护的本地验收测试跳过；`npm run test:relay`：76 项通过 | Node.js 20/22/24 本地 CI + Node.js 24 Relay CI |
| 浏览器回归 | `npm run test:browser`：33 项通过；覆盖看板、本机桥接配对、分享、浏览器登录同步与回退、账号浮窗、订阅额度、账单退款、意见弹窗、查看页、响应式布局、导出和离线 Demo | Playwright Chromium + CI |
| 性能 | 空闲看板服务：**30.1 MB RSS**（预算 ≤80 MB）；真实项目 `workflow inspect`：中位数 **113.0 ms** | macOS arm64 + Node.js 26 本地观测 |
| 包体积 | npm 包：**0.77 MB**，解压 **~2.00 MB**；共 **75 个文件** | macOS arm64 + Node.js 26 运行 `npm pack` |
| 响应式布局 | 1440 / 1120 / 390 px：看板、分享、订阅额度、公开退款页、工作流和查看页均无横向溢出 | Playwright Chromium + CI |
| 离线导出 | 交互式 HTML、PNG、PDF 和可编辑 PPTX；PNG 超过 40 个任务时扩展并明确报告溢出 | 自动化 + 浏览器测试 |
| Agent harness | Codex、Claude Code、DeepSeek harness、WorkBuddy 类 harness 和任意 JSONL 共用工作流与门禁契约 | 契约测试 + 支持矩阵 |
| npm 安装器 | 全局/项目安装、升级、回滚、卸载、锁恢复、归属校验和更新暂存 | 自动化测试 |
| 加密分享与 Relay | 首页、订阅额度、账单和退款页统一产品壳；**订阅额度**页先登录邮箱，登录后通过已配对本机桥接自动纳入并显示最多 5 个进行中且已确认目标；多个已打开看板复用共享 `4277` 桥接；本地 Share 弹窗保留披露、右对齐的**云链接**入口、邮箱登录、链接创建和一个精简的最近链接结果，移除旧的订阅额度卡片与分享者管理列表；付费邮箱账单与需登录的单订单退款确认；统一意见弹窗；短生命周期 Relay 弹窗复用浏览器登录；一条链接只含一个目标、同一目标仅保留最新链接，以及不透明项目-目标哈希；AES-256-GCM 快照；分享者密钥遮蔽；密码解锁/轮换、过期/撤销/清除、支付宝、GBK 原始响应验签和邮箱验证 | Relay 与浏览器测试；微信支付延后 |
| 真实项目验收 | 本地多阶段项目保持只读；受保护的临时副本通过工作流门禁、HTML/PPTX 导出与清理检查 | 本地 macOS 受保护测试 |

性能数字是单机观测，不是通用保证。

## 安装

### 选择安装方式

| 我想要… | 安装方式 |
|---|---|
| 在所有项目中使用 Gantt Dashboard | `npx gantt-dashboard@latest install --global` |
| 只在一个项目中试用 | `npx gantt-dashboard@latest install --project` |
| 让 Agent 帮我安装 | 复制下面的 [Agent 安装提示词](#让-agent-帮你安装) |
| 从源码或离线仓库安装 | 克隆仓库后运行 `./install.sh` |
| 启用主动追踪提醒 | 在全局或项目安装命令后加 `--with-adapters` |

### 一键 npm 安装（推荐）

```bash
npx gantt-dashboard@latest install --global
npx gantt-dashboard@latest install --project
npx gantt-dashboard@latest install --rollback
npx gantt-dashboard@latest uninstall --global
```

安装器把版本存到平台应用数据目录：macOS `Library/Application Support/Gantt Dashboard/installer/`，Linux `${XDG_DATA_HOME:-~/.local/share}/gantt-dashboard/`，Windows `%LOCALAPPDATA%\Gantt Dashboard\installer/`，再把支持的宿主链接到稳定的 `current` 指针。

回滚不能和 `--with-adapters` 同时使用。

### 更新 Gantt Dashboard

后台准备更新默认关闭。只有你明确同意后，才会在最多每 24 小时一次检查 `registry.npmjs.org`、下载并校验新包，但不会自动安装。没有常驻更新进程。

```bash
GD="node /absolute/path/to/current/scripts/gantt-dashboard.mjs"
$GD version policy enable
$GD version status --json
$GD version check --json
$GD version install --confirm --json
```

使用 `version policy disable` 可保持自动准备关闭。Git 仓库安装使用 `git pull` 更新。

### 让 Agent 帮你安装

把下面内容粘贴给本地编码 Agent：

```text
运行 npx gantt-dashboard@latest install --global，然后运行
npx gantt-dashboard@latest doctor --home "$PWD" --json，就绪后告诉我。
如果安装输出包含 updatePolicyPrompt，只问我一次是否允许后台准备更新。
我没有明确同意时保持关闭。
除了这条 npm 命令，不要额外安装其他包。
```

安装后重启 Agent 会话，让它重新加载 Skill。

### 从 Git 仓库安装

```bash
git clone https://github.com/EthanYancey/gantt-dashboard.git
cd gantt-dashboard
./install.sh
./install.sh --project
./install.sh --uninstall
```

源码安装器只把自包含的 `skills/gantt-dashboard/` 链接到 `~/.agents/skills`、`~/.codex/skills` 和 `~/.claude/skills`。需要 Node.js 20 或更高版本，运行时无 npm 依赖。

### 可选宿主适配器

适配器需主动启用，只负责“是否要追踪这个目标？”的简短提醒：

```bash
npx gantt-dashboard@latest install --global --with-adapters
npx gantt-dashboard@latest install --project --with-adapters
node "/absolute/path/to/gantt-dashboard/scripts/gantt-dashboard.mjs" adapter context --fail-open
```

通用 hook 契约见 [adapters/README.md](skills/gantt-dashboard/adapters/README.md)。不需要 MCP。

### Harness 支持矩阵

| Harness | Skill 发现方式 | 主动适配器 | 证据路径 |
|---|---|---|---|
| **Codex** | `~/.codex/skills` 和 `~/.agents/skills` 符号链接 | 可选 `SessionStart` hook | Codex JSONL、`--log`、共享 CLI |
| **Claude Code** | `~/.claude/skills` 和 `~/.agents/skills` 符号链接 | 可选 `SessionStart` hook | Claude 会话、`--log`、共享 CLI |
| **使用 `.agents/skills` 的 harness** | 支持该约定时自动发现 | 通用 hook 或指令块 | 同一 CLI 和证据契约 |
| **DeepSeek harness** | 不宣称原生自动发现；加载 `SKILL.md` 或调用 CLI | `adapter context --fail-open` | 通用 JSONL `--log` + CLI 更新 |
| **WorkBuddy 类 harness** | 走 CLI 兼容路径；不假设原生插件发现 | 通用 hook 或项目指令 | 通用 JSONL 和共享契约 |
| **其他可执行 shell 的 Agent** | 手动加载 `SKILL.md` 或 `npx` CLI | 可选 `adapter context` | `--log` JSONL、CLI 和本地文件 |

## 指令速查

使用下面的折叠 Tab。`$GD` 表示 `node /absolute/path/to/current/scripts/gantt-dashboard.mjs`；所有命令也可通过 `npx gantt-dashboard@latest` 执行。

<details open>
<summary><strong>Tab 1 · 启动、检查与导出</strong></summary>

| 命令 | 作用 |
|---|---|
| `$GD init --home "$PWD"` | 盘点上下文并开始目标确认 |
| `$GD goal inspect --home "$PWD" --json` | 只读检查目标确认状态 |
| `$GD goal confirm --home "$PWD" --confirm` | 保存已确认的 `GOAL.md` |
| `$GD sync --home "$PWD"` | 重扫证据并应用受门禁控制的更新 |
| `$GD ensure --home "$PWD" --json` | 启动或复用本地看板 |
| `$GD doctor --home "$PWD" --json` | 只读检查安装与运行环境 |
| `$GD export png --home "$PWD" --out progress.png` | 导出 HTML、PNG、PDF 或 PPTX |

</details>

<details>
<summary><strong>Tab 2 · 计划与任务追踪</strong></summary>

| 命令 | 作用 |
|---|---|
| `$GD plan inspect --file plan.json --home "$PWD"` | 只读预览任务树变更 |
| `$GD plan merge --file plan.json --home "$PWD"` | 合并已确认计划并保留进度 |
| `$GD add stage --title "Release" --home "$PWD"` | 新增阶段 |
| `$GD add task --title "Write tests" --stage release --home "$PWD"` | 新增任务 |
| `$GD update --task ID --status in_progress --progress 40 --home "$PWD"` | 用证据更新任务 |
| `$GD event --type activity --task ID --summary "Evidence" --home "$PWD"` | 记录明确的 Agent 证据 |
| `$GD remove task ID --confirm --home "$PWD"` | 删除已确认的空任务 |

</details>

<details>
<summary><strong>Tab 3 · 五步工作流</strong></summary>

| 命令 | 作用 |
|---|---|
| `$GD workflow inspect --home "$PWD" --json` | 建议工作流配置 |
| `$GD workflow set profile --profile coding --confirm --home "$PWD"` | 启用已确认配置 |
| `$GD workflow set gates --mode advisory --confirm --home "$PWD"` | 设置建议或硬门禁 |
| `$GD workflow review --task ID --standards pass --spec pass --risk two-way --home "$PWD"` | 记录双轴审查 |
| `$GD workflow retro --scope project --summary "Retro" --home "$PWD"` | 记录 Retro 和写回建议 |

</details>

<details>
<summary><strong>Tab 4 · 加密分享与更新</strong></summary>

| 命令 | 作用 |
|---|---|
| `$GD share prepare --home "$PWD" --goal ID --expires-days 14 --password --json` | 生成本地披露预览 |
| `$GD share create --home "$PWD" --request ID --confirm --json` | 本地确认后发布 |
| `$GD share sync --home "$PWD" --share-id ID --request ID --confirm --json` | 同步所选可分享目标 |
| `$GD share password regenerate --home "$PWD" --share-id ID --confirm` | 轮换 4 位访问密码 |
| `$GD share revoke --home "$PWD" --share-id ID --confirm` | 撤销访问并清除密文 |
| `$GD version check --json` | 检查 npm，不下载 |
| `$GD version install --confirm --json` | 安装已验证的暂存更新 |

</details>

## 免费与收费

| 套餐 | 价格 | 周期 | 活跃分享目标 | 新建分享链接额度 |
|---|---|---|---|---|
| **免费** | **CNY 0** | 永久 | 无 | 无分享额度（仅支持本地追踪、实时看板、HTML/PNG/PDF/PPTX 导出） |
| **月付** | **CNY 19** | 30 天 | 最多 5 个（每目标 1 条链接） | 30 次 |
| **年付** | **CNY 128** | 365 天 | 最多 5 个（每目标 1 条链接） | 365 次 |
| **体验包** | **CNY 0.99** | 7 天 | 最多 1 个（1 条链接） | 每个连续周期固定 1 次体验额度 |

- 一条分享链接只对应一个目标；一个目标内可以包含多个任务。月付和年付最多允许 5 个活跃分享目标，每个目标保留 1 条链接；体验包最多允许 1 个。同一分享邮箱为已有旧链接的目标创建新链接时，旧链接会自动失效；新建额度仍按创建消耗，不退回。订阅与体验包独立计时，可按任意顺序同时购买。多次购买体验包只累加 7 天，不增加额度或分享目标槽位；体验权益完全过期后重新购买，才开启新周期并重置 1 次额度。已有、活跃且未撤销链接的续期、同步、轮换访问密码和撤销保持免费，绝不触发 `402`。第三方查看始终免费，无需邮箱。
- 支持支付宝，微信支付延后。
- 付费收据内包含专属退款链接，点击后打开无需登录的响应式确认页，展示退款金额、订单日期、资格条件与实时处理状态。只有在支付后 7 天内、未使用任何新建额度且没有活跃分享链接时才可自助全额退款；同一付费邮箱任意滚动 30 天内仅可成功退款一次。若支付宝余额不足，退款会自动排队并冻结付费权益，系统每 15 分钟重试，最多排队 7 天，并邮件提醒运营者当前待退款总额。
- 邮箱登录、本地目标、套餐、额度、结账及付款时“手动续费、不自动续费、不自动扣款”提示统一位于 [seekskills.online/quota](https://seekskills.online/quota/)，页面标题为 **订阅额度**。未登录用户先验证邮箱；已登录用户通过已配对的 `127.0.0.1:4277` 本机桥接，在套餐上方看到最多 5 个进行中且已确认的目标名称。每个目标在额度可用时提供直接创建入口，同时提供一次性连接码入口。右上角账户浮窗提供主入口 **账单**，一次性连接码和已创建链接默认折叠，退出登录保持次要弱操作。`/quota/bills/` 列出已验证邮箱的订单并打开需要登录的单订单退款确认页；邮件收据继续使用免登录退款流程。所有公共页面页脚均提供 **产品意见**，包含 `514614690@qq.com`、`mailto:` 和复制反馈，不发起网络请求。首页、订阅额度页、账单页和退款页共用同一套产品页头、导航、页脚、字体和卡片体系。

## 如何使用

直接用自然语言描述目标结果。Agent 应先检索上下文，再逐轮确认目标、范围和验收条件，最后保存 `GOAL.md`。任何任务树合并前，都要先解释出现原因并运行只读 `plan inspect`。

新项目可以用 `init --plan` 从已审查的 JSON 计划创建初始确认任务树。

```bash
$GD update --task T01 --status in_progress --progress 60 --note "Core flow implemented"
$GD add stage --title "Validation" --home "$PWD"
$GD plan inspect --file more-work.json --home "$PWD"
$GD plan merge --file more-work.json --home "$PWD"
```

多个目标、计划移动和归档范围都隔离在同一个 `.gantt-dashboard/` 目录中。重命名、移动和归档使用带 `rebase` 对象的 `plan merge`；可用 `goal list` 和 `goal use` 管理目标。

### 加密分享

分享必须明确、手动执行。打开本地 **Share** 弹窗时，会先通过短生命周期 Relay 弹窗复用浏览器已有邮箱登录，并用一次性连接码完成本机同步；如果浏览器未登录，弹窗会自动关闭并保留邮箱验证码登录。**创建链接** 页面顶部为默认折叠的 **创建分享链接前先确认** 面板，展开后以四个同级信息卡展示说明。右对齐的**云链接**按钮会携带一次性配对码打开 [seekskills.online/quota](https://seekskills.online/quota/)，作为套餐额度和链接管理的唯一入口；旧的本地订阅额度卡片与分享者管理列表已移除。进行中且已确认的目标默认自动纳入，不需要勾选或确认，缓存只保留最多 5 个最近追踪的目标名称。主路径在需要时直接提供邮箱验证码登录，并说明非本机项目可在登录邮箱后从个人账户获取一次性连接码。一条链接只选择一个目标；该目标下的全部任务保持一致。主路径保留创建操作，分享设置与手动连接码入口默认折叠。创建后只显示最近一条安全链接和可选访问密码，默认遮蔽并提供显示/复制操作，完整密钥仍留在本机。`share prepare` 不上传；分享者在本地确认页核对精确的披露字段。同一分享邮箱为同一目标创建新链接时，该目标的旧活跃链接会自动失效。每次同步都需要新的本地确认；所选目标不再可分享时，链接自动撤销。

```bash
$GD share prepare --home "$PWD" --goal main --expires-days 14 --password --json
$GD share create --home "$PWD" --request sr_... --confirm --json
$GD share renew --home "$PWD" --share-id sh_... --expires-days 14 --confirm
$GD share revoke --home "$PWD" --share-id sh_... --confirm
```

分享者密钥在本地看板中默认遮蔽。第三方看到只读页面，输入可选的 4 位访问密码后在浏览器中解密。

### 打开与导出

```bash
$GD ensure --home "$PWD" --json
$GD export html --home "$PWD" --out reports/status.html --lang zh
$GD export png --home "$PWD" --out reports/status.png
$GD export pdf --home "$PWD" --out reports/status.pdf
$GD export pptx --home "$PWD" --out reports/status.pptx --lang zh
$GD stop --home "$PWD"
```

### 用 doctor 检查环境

`doctor` 只读检查 Runtime、Install、Adapters、Project、Server 和 Exports。退出码自带含义：`0 (success / 成功)`：没有 `fail` 检查项；`1 (fail / 失败)`：存在失败项；`2 (invalid usage / 参数错误)`：CLI 参数无效；每项检查同时显示 `pass (通过)` 或对应状态。

### 可选五步工作流

已开始的项目也能中途接入五步工作流，不重置已有进度：`workflow inspect` 建议 `generic` 或 `coding`，确认后写入 `WORKFLOW.md`；对齐、规格、并行轨道/Worktree、双轴审查和 Retro 都由证据推导。建议门禁只提示，硬门禁可以阻断；`plan inspect` 仍会预览每次任务树变更。

## 看板展示什么

| 模块 | 展示内容 |
|---|---|
| **目标总览** | 已确认目标、范围、移出项、验收条件、计时、加权进度、纵向阶段和目标轨迹 |
| **工作流** | 配置、门禁、下一步、五个推导步骤、阻塞、审查、风险审批、豁免和 Retro |
| **进度 / 甘特图** | 彩色任务泳道、筛选、可折叠阶段、实时任务详情和时间轴 |
| **信号** | 需求、检查、测试、阻塞、待确认建议、决策和最近活动 |
| **导出** | PNG、PDF 和可编辑 PPTX，保持相同目标、计时、进度和任务层级 |

页面通过本地 SSE 更新，并有轮询兜底。手动展开/收起阶段的选择在实时更新后保留；空面板自动隐藏并重排布局。

## 工作原理

Gantt Dashboard 是一个可移植的 Agent Skill 和本地 CLI。支持 Codex、Claude Code、DeepSeek harness、WorkBuddy 类 harness，以及任何能读取 `SKILL.md` 并运行 Node.js 20+ 的本地 Agent。本地追踪无需 MCP 服务、远程 API、CDN、遥测或上传。

1. **盘点。** 检索对话上下文、文档、Git 历史和匹配的本地 Agent 日志。
2. **确认。** 上下文不足就提问；确认目标、范围和验收条件后才开始追踪。
3. **追踪。** 受门禁控制的证据更新加权进度、计时和完成预测。
4. **审查。** 模糊证据进入建议；空任务等待用户确认。
5. **可视化。** 打开本地看板或导出离线文件。

每个目标最多允许 50 个 `in_progress` 任务。第 51 个任务返回退出码 `2 (invalid usage / 参数错误)`，状态不变。

## 隐私与权限

| 问题 | 行为 |
|---|---|
| **读取什么？** | 配置的来源、Git 历史、项目文档、`.gantt-dashboard/` 状态和明确传入的日志。自动会话发现只读前 30 行来匹配 cwd；只有匹配或明确指定的会话会被完整解析。 |
| **写入什么？** | 追踪数据写入 `<home>/.gantt-dashboard/`；导出只写指定路径；只有明确安装或分享时才写平台应用数据版本库、归属链接、适配器条目和加密分享元数据。 |
| **是否访问网络？** | 本地追踪和导出不联网，服务只绑定 `127.0.0.1`。只有明确确认的分享才上传密文。可选更新准备最多每 24 小时访问一次 `registry.npmjs.org`。 |
| **日志如何处理？** | 解析后的日志只保留摘要、任务元数据、计数和时间戳。常见密钥模式和 `KEY=value` 会被脱敏，摘要最多 500 字符；本地状态不会完全脱敏。 |
| **如何卸载？** | 运行 `npx gantt-dashboard@latest uninstall --global` 或 `--project`；加 `--with-adapters` 可清理 hook。卸载只移除自己拥有的链接、版本、更新状态和标记适配器条目，项目追踪数据保留，直到你主动删除。 |
| **失败或回滚怎么办？** | 损坏 JSON 会保留，模糊证据留在 `suggestions.json`，`install --rollback` 可恢复上一版本。失败安装会恢复原状态；`doctor` 只读。 |

浏览器中的看板是只读的，变更只来自 CLI、Agent 或本地文件。它不是 Jira、Linear 或 GitHub Projects 的替代品。

## 项目文件

```text
skills/gantt-dashboard/     自包含 Skill 和运行时
  SKILL.md                  完整的 Agent 行为契约
  scripts/                  本地 CLI 和领域逻辑
  assets/dashboard/         本地 UI 和内置 PptxGenJS
examples/demo-project/       合成示例项目
recipes/                    六套场景配方和截图
relay/                      可选分享与账单服务
SPEC.md                     产品和工程规格
```

```text
<home>/.gantt-dashboard/
  GOAL.md                   用户确认的权威目标
  project.json              看板配置
  state.json                任务、进度、计时、预测
  events.jsonl              证据事件
  suggestions.json          等待确认的模糊证据
  goal-history.jsonl        目标和范围轨迹
```

## 开发

```bash
npm test
npm run test:relay
npm ci
npx playwright install chromium
npm run test:browser
```

`npm test` 在 Node.js 20+ 运行 232 项本地测试；1 项受保护的真实项目验收默认跳过。Relay 使用 Node.js 24+ 的 `node:sqlite`。Playwright 只是开发依赖，不会进入 npm 包。

### npm 自动发布

发布稳定的 GitHub Release 标签 `vX.Y.Z` 会触发 `.github/workflows/publish.yml`。只读 browser job 校验标签、包、Skill、测试、Relay 和浏览器回归；依赖它的 publish job 通过 npm Trusted Publishing（OIDC）带 provenance 发布。只有 publish job 拥有 `id-token: write`。

GitHub 中不保存 `NPM_TOKEN` 或长期 npm 凭据。

**一次性 npm 包配置：** 添加 GitHub Actions Trusted Publisher，Organization or user 填 `EthanYancey`，Repository 填 `gantt-dashboard`，Workflow filename 填 `publish.yml`；Allowed actions 勾选 Allow npm publish，保持 Allow npm dist-tag 未勾选。

## 第三方声明

- PptxGenJS 4.0.1 — MIT — 内置在 `skills/gantt-dashboard/assets/dashboard/vendor/pptxgenjs/`，许可证随包附带。
- Playwright Test 1.66.0 — Apache-2.0 — 仅用于开发和 CI，不包含在 npm 包中。

## 许可证

MIT — 见 [LICENSE](LICENSE)。
