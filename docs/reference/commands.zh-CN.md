# 命令参考

`$GD` 表示 `node /absolute/path/to/current/scripts/gantt-dashboard.mjs`。
所有命令也可通过 `npx gantt-dashboard@latest` 执行。

## 启动、检查与导出

| 命令 | 作用 |
|---|---|
| `$GD init --home "$PWD"` | 检查上下文并开始目标确认 |
| `$GD init --home "$PWD" --plan plan.json` | 从已检查的计划创建初始任务树 |
| `$GD goal inspect --home "$PWD" --json` | 只读检查目标确认状态 |
| `$GD goal confirm --home "$PWD" --confirm` | 保存已确认的 `GOAL.md` |
| `$GD sync --home "$PWD"` | 重新扫描已配置证据并执行门禁更新 |
| `$GD ensure --home "$PWD" --json` | 打开或复用单项目详情看板 |
| `$GD doctor --home "$PWD" --json` | 只读检查环境 |
| `$GD export html --home "$PWD" --out status.html` | 写出可交互离线报告 |
| `$GD export png --home "$PWD" --out status.png` | 写出 PNG 报告 |
| `$GD export pdf --home "$PWD" --out status.pdf` | 写出 PDF 报告 |
| `$GD export pptx --home "$PWD" --out status.pptx` | 写出可编辑幻灯片 |
| `$GD stop --home "$PWD"` | 停止项目看板服务 |
| `$GD wall` | 优先打开进展墙总览（自动登记当前目录下的已追踪项目） |
| `$GD wall ensure [--no-open]` | 启动或复用后台墙服务 |
| `$GD wall status [--json]` | 查看后台墙进程状态 |
| `$GD wall stop` | 停止受管墙进程并清理运行注册表 |
| `$GD wall import [ROOT ...]` | 从显式、有界的目录发现旧项目（默认 Documents 与 Desktop） |
| `$GD wall list [--json]` | 查看活跃本地目标、真实两绳五件布局和旧数据收纳区 |
| `$GD wall register --home "$PWD"` | 把已有追踪项目登记到进展墙 |
| `$GD wall unregister --home "$PWD"` | 从进展墙移除项目登记，不删除项目数据 |

## 计划与任务追踪

| 命令 | 作用 |
|---|---|
| `$GD plan inspect --file plan.json --home "$PWD"` | 预览任务树变化，不写入 |
| `$GD plan merge --file plan.json --home "$PWD"` | 合并已确认计划并保留进度 |
| `$GD add stage --title "Release" --home "$PWD"` | 新增阶段 |
| `$GD add task --title "Write tests" --stage release --home "$PWD"` | 新增任务 |
| `$GD update --task ID --status in_progress --progress 40 --home "$PWD"` | 基于证据更新任务 |
| `$GD event --type activity --task ID --summary "Evidence" --home "$PWD"` | 记录明确证据 |
| `$GD remove task ID --confirm --home "$PWD"` | 删除已确认的空任务 |

本地追踪在已登记项目中最多支持 10 个活跃目标和每目标最多 50 个任务。付费方案最多 10 个活跃分享目标，每条链接只包含 1 个目标。旧版本中已超过限制的目标与任务保持可读、可编辑；回落到限制内之前，只阻止新增目标或额外任务。追踪开始、计划确认、版本更新和用户查看进展时，默认先打开进展墙总览；`ensure` 用于单项目详情看板。

## 五步工作流

| 命令 | 作用 |
|---|---|
| `$GD workflow inspect --home "$PWD" --json` | 建议工作流配置 |
| `$GD workflow set profile --profile coding --confirm --home "$PWD"` | 启用已确认配置 |
| `$GD workflow set gates --mode advisory --confirm --home "$PWD"` | 设置建议或硬门禁 |
| `$GD workflow review --task ID --standards pass --spec pass --risk two-way --home "$PWD"` | 记录双轴复核 |
| `$GD workflow retro --scope project --summary "Retro" --home "$PWD"` | 记录 Retro 与回写建议 |

## 加密分享

| 命令 | 作用 |
|---|---|
| `$GD share prepare --home "$PWD" --goal ID --expires-days 14 --password --json` | 生成本地披露预览 |
| `$GD share create --home "$PWD" --request ID --confirm --json` | 本地确认后发布 |
| `$GD share sync --home "$PWD" --share-id ID --request ID --confirm --json` | 同步所选目标 |
| `$GD share renew --home "$PWD" --share-id ID --expires-days 14 --confirm` | 续期已有分享 |
| `$GD share password regenerate --home "$PWD" --share-id ID --confirm` | 轮换四字符口令 |
| `$GD share revoke --home "$PWD" --share-id ID --confirm` | 撤销并清除密文 |

分享必须手动触发。Prepare 不上传。Create 和每次同步都需要新的本地确认。
给 Agent 的输出不含分享密钥、口令或完整秘密链接。

## 版本与更新

| 命令 | 作用 |
|---|---|
| `$GD version status --json` | 查看本地更新策略与暂存状态 |
| `$GD version check --json` | 查询 npm，不下载 |
| `$GD version install --confirm --json` | 安装已验证的暂存更新 |
| `$GD version decide later` | 七天不再提示 |
| `$GD version policy enable|disable` | 修改明确同意的后台准备策略 |

安装路径、更新、适配器、Harness 支持、测试、发布和回滚见[安装与运维](operations.zh-CN.md)。
