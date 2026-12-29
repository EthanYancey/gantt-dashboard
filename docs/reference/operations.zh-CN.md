# 安装与运维

## 安装路径

| 我想… | 安装方式 |
|---|---|
| 在每个项目使用 Gantt Dashboard | `npx gantt-dashboard@latest install --global` |
| 只在当前项目试用 | `npx gantt-dashboard@latest install --project` |
| 从源码检出安装 | 克隆仓库并运行 `./install.sh` |
| 增加主动追踪提醒 | 添加 `--with-adapters` |
| 恢复上一个受管版本 | `npx gantt-dashboard@latest install --rollback` |

受管安装器把版本保存在平台应用数据目录：

- macOS：`Library/Application Support/Gantt Dashboard/installer/`
- Linux：`${XDG_DATA_HOME:-~/.local/share}/gantt-dashboard/`
- Windows：`%LOCALAPPDATA%\Gantt Dashboard\installer/`

它把支持的宿主链接到稳定的 `current` 指针。回滚不能和 `--with-adapters` 同时使用。
失败安装会恢复之前的链接和状态。

源码安装只把自包含的 `skills/gantt-dashboard/` 链接到
`~/.agents/skills`、`~/.codex/skills` 和 `~/.claude/skills`。

## 更新

后台准备默认关闭。只有用户明确同意后，才会最多每 24 小时查询一次
`registry.npmjs.org`，下载并验证包，但未经确认不会安装。不驻留更新进程。

```bash
GD="node /absolute/path/to/current/scripts/gantt-dashboard.mjs"
$GD version policy enable
$GD version status --json
$GD version check --json
$GD version install --confirm --json
```

用 `version policy disable` 保持关闭。Git 检出安装通过 `git pull` 更新。

## 适配器与 Harness

适配器必须主动启用，只提供简短的“要不要追踪这项任务”提醒：

```bash
npx gantt-dashboard@latest install --global --with-adapters
npx gantt-dashboard@latest install --project --with-adapters
node "/absolute/path/to/gantt-dashboard/scripts/gantt-dashboard.mjs" adapter context --fail-open
```

| Harness | Skill 发现 | 主动适配器 | 证据路径 |
|---|---|---|---|
| **Codex** | `~/.codex/skills` 和 `~/.agents/skills` | 可选 `SessionStart` hook | Codex JSONL、`--log`、共享 CLI |
| **Claude Code** | `~/.claude/skills` 和 `~/.agents/skills` | 可选 `SessionStart` hook | Claude 发现、`--log`、共享 CLI |
| **`.agents/skills` 宿主** | 支持时使用共享目录 | 通用 hook 或指令块 | 同一 CLI 与证据契约 |
| **DeepSeek harness** | 加载 `SKILL.md` 或调用 CLI；不宣称原生自动发现 | `adapter context --fail-open` | 通用 JSONL 与 CLI |
| **WorkBuddy 风格宿主** | 同一 CLI 路径；不假定原生插件发现 | 通用 hook 或项目指令 | 通用 JSONL 与 CLI |
| **其他 Agent** | 手动 `SKILL.md` 或 `npx` CLI | 可选上下文命令 | 本地文件、`--log` 或 CLI |

供应商中立契约位于 `skills/gantt-dashboard/adapters/README.md`。不需要 MCP。

## 隐私边界

- 自动会话发现只读取前 30 行用于匹配 cwd；只有匹配或显式提供的日志才会完整解析。
- 常见密钥模式和 `KEY=value` 赋值会脱敏，摘要长度有上限。本地项目状态不作完整脱敏。
- 受管安装器把版本存入平台应用数据版本库。卸载只删除自有链接、版本、更新状态和
  带标记的适配器条目；项目追踪数据保留到明确删除。
- 损坏 JSON 会被保留。含糊证据留在 `suggestions.json`。失败安装恢复先前状态，
  `install --rollback` 恢复上一个受管版本。

## 健康检查

`doctor` 为只读检查，覆盖 Runtime、Install、Adapters、Project、Server 和 Exports。
退出码：

- `0 (success)`：没有失败项。
- `1 (fail)`：至少一项失败。
- `2 (invalid usage)`：CLI 参数无效。

## 项目文件

```text
skills/gantt-dashboard/     自包含 Skill 与运行时
  SKILL.md                  完整 Agent 行为契约
  scripts/                  本地 CLI 与领域逻辑
  assets/dashboard/         本地 UI 与随包 PptxGenJS
examples/demo-project/       合成示例项目
recipes/                    六个场景与截图
relay/                      可选分享与额度服务
SPEC.md                     产品与工程规格
```

```text
<home>/Gantt Dashboard/
  .gitignore                本地自忽略（`*`）
  gantt-dashboard.manifest.json  归属身份与文件哈希
  organization-report.json  一次性历史候选复核报告
  GOAL.md                   已确认权威目标
  project.json              看板配置
  state.json                任务、进度、计时、预测
  events.jsonl              证据事件
  suggestions.json          等待确认的含糊证据
  goal-history.jsonl        目标与范围轨迹
```

新项目只在 `Gantt Dashboard/` 下写入追踪文件。目录内的本地 `.gitignore`
让 `git status` 保持干净，不改项目文件。首次安装后或升级后的首次使用只检查
当前项目一次：严格验证通过的 `.gantt-dashboard/` 会自动整理；归属不确定的
历史候选保持原位，并在 Agent/CLI 与本地看板中等待明确复核。`doctor` 与
`adapter context` 始终只读。

用 `gantt-dashboard organize status --home DIR --json` 查看报告。用户决定后运行
`organize decide --accept ID --reject ID --confirm`。显式导出和 `--project`
安装链接/适配器不属于自动整理范围。

## 开发

```bash
npm test
npm run test:relay
npm ci
npx playwright install chromium
npm run test:browser
```

`npm test` 在 Node.js 20+ 运行。Relay 使用 `node:sqlite`，需要 Node.js 24+。
Playwright 只是开发依赖，不进入 npm 包。DOM、事件、SSE、响应式或离线交互改动
还必须运行 `npm run test:browser`；UI 变化需要重新生成配方，Demo 内容变化需要
重新生成 Demo。

## 自动 npm 发布

发布匹配 `vX.Y.Z` 的稳定 GitHub Release 会触发
`.github/workflows/publish.yml`。只读验证任务检查 tag、包、Skill、本地、
Relay 和浏览器门禁；依赖它的发布任务使用 npm Trusted Publishing（OIDC）
与 provenance。只有发布任务拥有 `id-token: write`。

GitHub 中不保存 `NPM_TOKEN`、`NODE_AUTH_TOKEN`、OTP 或长期 npm 凭据。
发布产物生成文件不进入 npm 压缩包。

### 一次性 npm 包设置

在 GitHub Actions 添加 Trusted Publisher：

- Organization or user：`EthanYancey`
- Repository：`gantt-dashboard`
- Workflow filename：`publish.yml`

在 Allowed actions 中勾选 **Allow npm publish**，不要勾选 **Allow npm dist-tag**。

## Relay 生产交付

稳定 GitHub Release 也会进入 `.github/workflows/deploy-relay.yml` 的受保护
production 部署任务。Environment 批准后，GitHub OIDC 换取阿里云短期 STS，
上传不可变制品到私有 OSS，并只调用目标 ECS 的固定 Cloud Assistant 命令。
ECS 实例角色从内网 OSS endpoint 取件，root 所有的固定主机入口执行加锁、
事务切换、健康门禁与自动补偿。

人工回滚使用 `workflow_dispatch`，指定 environment、rollback operation 与记录中的
精确 release ID。回滚只允许 schema 兼容的应用 Release，绝不恢复或覆盖 Relay
SQLite。常规交付流程见 [Relay 部署手册](../../relay/deploy/README.md) 与
[ADR-0002](../adr/0002-oidc-addressed-relay-delivery.md)。人工应急 SSH 使用独立于
仓库与 CI 的密钥；正常发布不使用 SSH。
