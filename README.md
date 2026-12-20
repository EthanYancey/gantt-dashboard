<p align="center">
  <strong>English</strong> &nbsp;·&nbsp; <a href="https://github.com/EthanYancey/gantt-dashboard/blob/main/README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="skills/gantt-dashboard/assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="skills/gantt-dashboard/assets/logo-light.svg">
    <img src="skills/gantt-dashboard/assets/logo-light.svg" alt="Gantt Dashboard" width="430">
  </picture>
</p>

<h1 align="center">Your AI Agent is working hard.<br>Do you know what is actually done?</h1>

<p align="center"><strong>You asked an AI Agent to code a feature, finish a task, or execute a goal. Now you are staring at chats, logs, and files—and still asking: What stage are we in? What remains? What is blocked? When will this finish?</strong></p>

<p align="center">Gantt Dashboard turns scattered agent work into one clear, visual, evidence-backed progress board—with the current stage, remaining work, colored task lanes, live timers, risks, and an explainable finish date.</p>

<p align="center">
  <a href="assets/dashboard-preview.webp"><img src="assets/dashboard-preview.webp" width="860" alt="Gantt Dashboard full preview showing the goal overview, vertical stage progress, task lanes, timers, and ETA"></a>
</p>

> **Private by default. Encrypted when shared.**
> Local tracking runs on your computer at `127.0.0.1`—no email registration, CDN, telemetry, or upload. When you explicitly share progress, the snapshot is end-to-end encrypted with AES-256-GCM before upload; the key stays in the URL fragment and never reaches the server.

<p align="center"><strong>Keep the goal aligned. See real progress. Know when it will finish.</strong></p>

- **Stay aligned.** Confirm the goal, scope, and acceptance criteria before tracking starts.
- **See real progress.** Follow evidence-backed tasks, stages, review, and risks in one live board.
- **Know when it will finish.** Get completion ranges based on real progress, not guesses.

<p align="center"><strong>How it works:</strong> Five-step workflow · Live local dashboard · HTML / PNG / PDF / PPTX · Codex / Claude Code / DeepSeek / WorkBuddy · Zero-dependency local CLI.</p>

<p align="center"><strong>Works with:</strong> Codex · Claude Code · DeepSeek harness · WorkBuddy-style harnesses · any local shell/Node.js agent</p>

### When to use Gantt Dashboard

| Situation | What you get |
|---|---|
| You use an AI Agent for coding or a complex goal, but cannot tell how far it has progressed. | A confirmed goal, live progress, remaining work, and evidence-backed next actions. |
| You need to plan your next step or explain progress to someone else. | Current stage, colored task bars, timers, risks, and expected completion date. |
| Work is already underway and you want to add tracking midway. | Read-only inspection and staged confirmation without resetting existing progress. |
| The goal, scope, or plan changed. | Traceable goal revisions, plan merges, out-of-scope reasons, and a Git-style timeline. |
| Several goals run in one project. | Isolated boards in one folder, one server, one selector, and up to 50 active tasks per goal. |
| You want to share progress without exposing your project. | A read-only link encrypted end to end; viewers never need an email or the Skill. |

**Not a fit:** team permission management, timesheets, capacity planning, or a static Gantt drawing tool.

### Try it in 60 seconds

**Try without installing:** [Open the live demo](https://www.aiyancey.com/gantt-dashboard/demo/) — two synthetic goals, a Git-style goal trajectory, Quick actions, archived scope, workflow, and ETA.

A synthetic local project is included in `examples/demo-project/`.

After installing the Skill, paste this into your Agent:

```text
Use @gantt-dashboard to track this goal: <describe the outcome>.
First confirm the goal, scope, and acceptance criteria with me, then prepare the task plan and open the local dashboard.
```

**What you should see**

1. The Agent asks one short question about the goal first.
2. After confirmation, it writes `.gantt-dashboard/GOAL.md` and proposes the task plan separately.
3. After you confirm the plan, it opens the live board. No tracking files or server exist before confirmation.

## What it gives you

- **Outcome-first tracking.** The authoritative goal comes from your confirmation, not from a random README paragraph or guessed project summary.
- **Evidence-gated progress.** Clear evidence updates tasks. Ambiguous activity becomes a suggestion instead of silently changing state.
- **Mid-project adoption and goal changes.** Start anytime, merge a new plan, revise scope, or archive removed work without losing history.
- **One board, many goals.** Keep several outcome-scoped goals under one `.gantt-dashboard/` home; each goal keeps its own tasks, ETA, workflow, and exports.
- **Live visualization and offline exports.** A lightweight local dashboard updates automatically and exports HTML, PNG, PDF, and editable PPTX.
- **Local privacy with explicit sharing.** Tracking stays local. Only a user-approved snapshot is uploaded, and only as end-to-end encrypted ciphertext.

### Scenario recipes

Six copyable walkthroughs live in [recipes/README.md](recipes/README.md), each with a prompt, expected Agent behavior, and screenshot:

- [Coding project](recipes/coding-project.md)
- [Non-code goal](recipes/non-code-goal.md)
- [Multi-folder project](recipes/multi-folder-project.md)
- [Mid-project adoption](recipes/mid-project-adoption.md)
- [Goal change](recipes/goal-change.md)
- [50 parallel tasks](recipes/fifty-parallel-tasks.md)

### Verified evidence

Verified in **v2.7.3** on macOS arm64 + Node.js 26, with GitHub Actions on Node.js 20, 22, and 24.

| Area | Verified evidence | Scope |
|---|---|---|
| Automated tests | `npm test`: 236 local tests, 235 passed, 1 guarded local acceptance test skipped; `npm run test:relay`: 76 passed | Node.js 20/22/24 local CI + Node.js 24 Relay CI |
| Browser regressions | `npm run test:browser`: 33 passed; dashboard, local bridge pairing, sharing, browser-session sync and fallback, account menu, subscription quota, bills and refund, feedback dialog, viewer, responsive layout, exports, and offline demo | Playwright Chromium + CI |
| Performance | Idle dashboard server: **30.1 MB RSS** (budget ≤80 MB); real-project `workflow inspect`: **113.0 ms** median | macOS arm64 + Node.js 26, local observation |
| Package size | npm tarball: **0.77 MB**, **~2.00 MB** unpacked; **75 files** | `npm pack` on macOS arm64 + Node.js 26 |
| Responsive layout | 1440 / 1120 / 390 px: no horizontal overflow in dashboard, sharing, subscription quota, public refund, workflow, and viewer surfaces | Playwright Chromium + CI |
| Offline exports | Interactive HTML, PNG, PDF, and editable PPTX; PNG grows beyond 40 tasks and reports overflow explicitly | Automated + browser tests |
| Agent harnesses | Codex, Claude Code, DeepSeek harness, WorkBuddy-style harness, and arbitrary JSONL share one workflow and gate contract | Contract tests + support matrix |
| Managed npm installer | Global/project install, upgrade, rollback, uninstall, lock recovery, ownership checks, and update staging | Automated tests |
| Encrypted sharing & Relay | Unified public chrome across home, quota, bills, and refund; login-first **Subscription quota** page with automatically enrolled paired loopback targets above plans; one shared `4277` bridge reused across open dashboards; active-only five-target LRU; the local Share dialog keeps disclosure, a right-aligned **Cloud link** entry, email sign-in, link creation, and one compact latest-link result without the old quota or sharer-management panels; paid-email bills and protected per-order refund confirmation; shared feedback dialog; browser-session reuse through a short-lived Relay popup; one-goal-per-link enforcement, newest-link-per-goal supersession, and opaque project-goal hashes; AES-256-GCM snapshots; masked sharer secrets; passcode unlock/rotation, expiry/revoke/purge, Alipay, raw GBK verification, and email verification | Relay and browser tests; WeChat Pay deferred |
| Real-project acceptance | Private local multi-stage project stayed read-only; the guarded temporary copy passed workflow gates, HTML/PPTX export, and cleanup | Local macOS guarded test |

Performance numbers are single-machine observations, not universal guarantees.

## Install

### Choose an installation path

| I want to… | Install method |
|---|---|
| Use Gantt Dashboard in every project | `npx gantt-dashboard@latest install --global` |
| Try it in one project | `npx gantt-dashboard@latest install --project` |
| Ask my Agent to install it | Paste the [Agent prompt](#let-your-agent-install-it) below |
| Install from source or offline checkout | Clone the repository and run `./install.sh` |
| Enable proactive tracking reminders | Add `--with-adapters` to a global or project install |

### One-command npm install (recommended)

```bash
npx gantt-dashboard@latest install --global
npx gantt-dashboard@latest install --project
npx gantt-dashboard@latest install --rollback
npx gantt-dashboard@latest uninstall --global
```

The installer stores versions under the platform app-data directory—macOS `Library/Application Support/Gantt Dashboard/installer/`, Linux `${XDG_DATA_HOME:-~/.local/share}/gantt-dashboard/`, Windows `%LOCALAPPDATA%\Gantt Dashboard\installer/`—and links supported hosts to a stable `current` pointer.

Rollback cannot be combined with `--with-adapters`.

### Update Gantt Dashboard

Background preparation is off by default. After explicit consent it checks `registry.npmjs.org` at most once per 24 hours, downloads and verifies a package, but never installs it without confirmation. No updater daemon runs.

```bash
GD="node /absolute/path/to/current/scripts/gantt-dashboard.mjs"
$GD version policy enable
$GD version status --json
$GD version check --json
$GD version install --confirm --json
```

Use `version policy disable` to keep automatic preparation off. Git-checkout installs update with `git pull`.

### Let your agent install it

Paste this into a local coding agent:

```text
Run npx gantt-dashboard@latest install --global, then run
npx gantt-dashboard@latest doctor --home "$PWD" --json, and tell me when ready.
If the install output contains updatePolicyPrompt, ask me once whether to allow
background update preparation. Keep it off unless I explicitly agree.
Do not install extra packages beyond this npm command.
```

Restart the agent session after installation so it reloads its skills.

### From a git checkout

```bash
git clone https://github.com/EthanYancey/gantt-dashboard.git
cd gantt-dashboard
./install.sh
./install.sh --project
./install.sh --uninstall
```

The checkout installer links only the self-contained `skills/gantt-dashboard/` folder to `~/.agents/skills`, `~/.codex/skills`, and `~/.claude/skills`. Requires Node.js 20 or newer; no runtime npm dependencies.

### Optional host adapters

Adapters are opt-in and only provide the short "want me to track this?" reminder:

```bash
npx gantt-dashboard@latest install --global --with-adapters
npx gantt-dashboard@latest install --project --with-adapters
node "/absolute/path/to/gantt-dashboard/scripts/gantt-dashboard.mjs" adapter context --fail-open
```

See [adapters/README.md](skills/gantt-dashboard/adapters/README.md) for the generic hook contract. MCP is not required.

### Harness support matrix

| Harness | Skill discovery | Proactive adapter | Evidence path |
|---|---|---|---|
| **Codex** | Managed links under `~/.codex/skills` and `~/.agents/skills` | Opt-in `SessionStart` hook | Codex JSONL discovery, `--log`, shared CLI |
| **Claude Code** | Managed links under `~/.claude/skills` and `~/.agents/skills` | Opt-in `SessionStart` hook | Claude session discovery, `--log`, shared CLI |
| **Harnesses using `.agents/skills`** | Shared directory discovery when supported | Generic hook or instruction block | Same CLI and evidence contract |
| **DeepSeek harness** | Not claimed as native automatic discovery; load `SKILL.md` or call the CLI | `adapter context --fail-open` | Generic JSONL with `--log`, plus CLI updates |
| **WorkBuddy-style harnesses** | Same CLI-compatible path; native plugin discovery is not assumed | Generic hook or project instruction | Generic JSONL and shared contract |
| **Other shell-capable agents** | Manual `SKILL.md` loading or `npx` CLI | Optional `adapter context` | `--log` JSONL, CLI, and local files |

## Command cheat sheet

Use the collapsible tabs below. `$GD` means `node /absolute/path/to/current/scripts/gantt-dashboard.mjs`; every command also works with `npx gantt-dashboard@latest`.

<details open>
<summary><strong>Tab 1 · Start, inspect, and export</strong></summary>

| Command | What it does |
|---|---|
| `$GD init --home "$PWD"` | Inspect context and start goal confirmation |
| `$GD goal inspect --home "$PWD" --json` | Read-only goal confirmation check |
| `$GD goal confirm --home "$PWD" --confirm` | Save the confirmed `GOAL.md` |
| `$GD sync --home "$PWD"` | Rescan evidence and apply gated updates |
| `$GD ensure --home "$PWD" --json` | Start or reuse the local dashboard |
| `$GD doctor --home "$PWD" --json` | Read-only setup health check |
| `$GD export png --home "$PWD" --out progress.png` | Export HTML, PNG, PDF, or PPTX |

</details>

<details>
<summary><strong>Tab 2 · Plan and task tracking</strong></summary>

| Command | What it does |
|---|---|
| `$GD plan inspect --file plan.json --home "$PWD"` | Preview task-tree changes without writing |
| `$GD plan merge --file plan.json --home "$PWD"` | Merge a confirmed plan and preserve progress |
| `$GD add stage --title "Release" --home "$PWD"` | Add a stage |
| `$GD add task --title "Write tests" --stage release --home "$PWD"` | Add a task |
| `$GD update --task ID --status in_progress --progress 40 --home "$PWD"` | Update a task with evidence |
| `$GD event --type activity --task ID --summary "Evidence" --home "$PWD"` | Record explicit agent evidence |
| `$GD remove task ID --confirm --home "$PWD"` | Remove a confirmed empty task |

</details>

<details>
<summary><strong>Tab 3 · Five-step workflow</strong></summary>

| Command | What it does |
|---|---|
| `$GD workflow inspect --home "$PWD" --json` | Suggest a workflow profile |
| `$GD workflow set profile --profile coding --confirm --home "$PWD"` | Activate a confirmed profile |
| `$GD workflow set gates --mode advisory --confirm --home "$PWD"` | Set advisory or hard gates |
| `$GD workflow review --task ID --standards pass --spec pass --risk two-way --home "$PWD"` | Record a two-axis review |
| `$GD workflow retro --scope project --summary "Retro" --home "$PWD"` | Record Retro and writeback proposals |

</details>

<details>
<summary><strong>Tab 4 · Encrypted sharing and updates</strong></summary>

| Command | What it does |
|---|---|
| `$GD share prepare --home "$PWD" --goal ID --expires-days 14 --password --json` | Build a local disclosure preview |
| `$GD share create --home "$PWD" --request ID --confirm --json` | Publish after local confirmation |
| `$GD share sync --home "$PWD" --share-id ID --request ID --confirm --json` | Sync the selected shareable goal |
| `$GD share password regenerate --home "$PWD" --share-id ID --confirm` | Rotate the 4-character passcode |
| `$GD share revoke --home "$PWD" --share-id ID --confirm` | Revoke access and clear ciphertext |
| `$GD version check --json` | Check npm without downloading |
| `$GD version install --confirm --json` | Install a verified staged update |

</details>

## Pricing

| Plan | Price | Term | Active share targets | New share-link creations |
|---|---|---|---|---|
| **Free** | **CNY 0** | Forever | None | No share-link quota (local tracking, live dashboard, and HTML/PNG/PDF/PPTX exports only) |
| **Monthly** | **CNY 19** | 30 days | Up to 5 (one link each) | 30 credits |
| **Annual** | **CNY 128** | 365 days | Up to 5 (one link each) | 365 credits |
| **Experience pass** | **CNY 0.99** | 7 days | Up to 1 (one link) | Fixed 1 experience credit per cycle |

- A share link contains exactly one goal; that goal may contain many tasks. Monthly and annual plans allow up to five active share targets, one active link per target; the experience pass allows one. Creating a new link for a goal with an older active link from the same sharing email disables the older link; creation credits are still consumed and not refunded. Subscription and experience time are independent and can coexist in either purchase order. Repeat experience purchases add 7 days only—no extra credit or share-target slot. A fully expired experience cycle restarts with one credit. Renewing, syncing, rotating the passcode, and revoking an existing active, unrevoked link remain free and never trigger `402`. Viewing a link is always free and needs no email.
- Alipay is supported; WeChat Pay is deferred.
- Paid receipts include a scoped refund link that opens a responsive, no-login confirmation page with the amount, dates, eligibility conditions, and live processing state. A full self-service refund is available within 7 days only when no new-link credit has been used and no share link is active, with one successful refund per purchase email in any rolling 30 days. If Alipay balance is insufficient, the refund queues, paid benefits freeze, retries run every 15 minutes for up to 7 days, and the operator email receives the total pending refund amount.
- Email login, local targets, plans, quota, checkout, and the payment-time manual-renewal disclosure live at [seekskills.online/quota](https://seekskills.online/quota/), titled **Subscription quota**. Signed-out visitors log in first; signed-in visitors load up to five active, confirmed local target names through a paired `127.0.0.1:4277` bridge above the plan/recharge section. Each target has a direct-create action when credits exist and a one-time-code action. The top-right account popover has a primary **Bills** link, keeps one-time connection code and created-link controls collapsed, and offers logout as a quiet footer action. `/quota/bills/` lists the verified email's orders and opens the login-protected per-order refund confirmation; receipt links keep the no-login flow. Every public footer exposes **Product feedback** with `514614690@qq.com`, `mailto:`, and copy feedback without a network request. Home, quota, bills, and refund pages share one product header, navigation, footer, typography, and card system.

## Use it

Start with a natural-language outcome. The Agent should inspect context, confirm one stage per turn—goal, scope, acceptance—then save `GOAL.md`. It explains `Why this task tree appears` and runs read-only `plan inspect` before any merge.

For a new tracked board, `init --plan` can create the initial confirmed tree from a reviewed JSON plan.

```bash
$GD update --task T01 --status in_progress --progress 60 --note "Core flow implemented"
$GD add stage --title "Validation" --home "$PWD"
$GD plan inspect --file more-work.json --home "$PWD"
$GD plan merge --file more-work.json --home "$PWD"
```

Multiple goals, plan moves, and archived scope stay isolated under one `.gantt-dashboard/` home. Use `goal list`, `goal use`, and `plan merge` with a `rebase` object for rename/move/archive operations.

### Encrypted sharing

Sharing is explicit and manual. Opening the local **Share** dialog first reuses an existing browser email login through a short-lived Relay popup and one-time code; a signed-out popup closes quietly and leaves OTP sign-in available. The **Create link** page starts with a collapsed **Before you create a share link** disclosure containing four equal-weight facts. A right-aligned **Cloud link** button opens [seekskills.online/quota](https://seekskills.online/quota/) with a one-time pairing code and is the single quota and link-management entry. The old local quota card and sharer-management list are gone. Active, confirmed goals are enrolled automatically with no checkbox or consent step; only their names appear in the five-item LRU cache. The sign-in module explains that a project on another computer can use a one-time connection code obtained from the signed-in account. Choose exactly one goal for a link; the goal keeps all its tasks. Link creation remains primary, while share settings and the manual connection-code path stay collapsed. After creation, one compact result shows only the latest secure link and optional passcode, masked by default with reveal/copy controls; the full key remains local. `share prepare` makes no upload; the sharer reviews the exact included fields on the local confirmation page. Creating another link for the same goal disables that goal's older active link automatically. Each sync needs a fresh confirmation, and if the selected goal is no longer shareable the link is revoked.

```bash
$GD share prepare --home "$PWD" --goal main --expires-days 14 --password --json
$GD share create --home "$PWD" --request sr_... --confirm --json
$GD share renew --home "$PWD" --share-id sh_... --expires-days 14 --confirm
$GD share revoke --home "$PWD" --share-id sh_... --confirm
```

Sharer secrets stay masked in the local dashboard. Viewers see a read-only page, enter the optional 4-character passcode, and decrypt in the browser.

### Open and export

```bash
$GD ensure --home "$PWD" --json
$GD export html --home "$PWD" --out reports/status.html --lang zh
$GD export png --home "$PWD" --out reports/status.png
$GD export pdf --home "$PWD" --out reports/status.pdf
$GD export pptx --home "$PWD" --out reports/status.pptx --lang zh
$GD stop --home "$PWD"
```

### Check your setup with doctor

`doctor` is read-only and covers Runtime, Install, Adapters, Project, Server, and Exports. Exit codes are self-describing: `0 (success)`: no `fail` checks; `1 (fail)`: one or more checks failed; `2 (invalid usage)`: invalid CLI arguments.

### Optional five-step workflow

Adopt the workflow mid-project without resetting progress: `workflow inspect` suggests `generic` or `coding`, confirmation writes `WORKFLOW.md`, and the five steps—align, spec, parallel tracks/worktrees, two-axis review, Retro—are derived from evidence. Advisory gates inform; hard gates can block. `plan inspect` still previews every task-tree change.

## What the dashboard shows

| Block | What it shows |
|---|---|
| **Goal overview** | Confirmed goal, scope, exclusions, acceptance criteria, timing, weighted progress, vertical stages, and goal trajectory |
| **Workflow** | Profile, gates, next action, five derived steps, blockers, reviews, risk approval, waivers, and Retro |
| **Progress / Gantt** | Colored task lanes, filters, collapsible stages, live task details, and timeline |
| **Signals** | Requirements, checks, tests, blockers, suggestions, decisions, and recent activity |
| **Exports** | PNG, PDF, and editable PPTX with the same goal, timing, progress, and task hierarchy |

The page updates through local SSE with a polling fallback. Manual stage open/closed choices survive live updates, and empty panels disappear so the layout reflows.

## How it works

Gantt Dashboard is a portable Agent Skill and local CLI. It works with Codex, Claude Code, DeepSeek harness, WorkBuddy-style harnesses, and any local agent that can read `SKILL.md` and run Node.js 20+. No MCP server, remote API, CDN, telemetry, or upload is required for local tracking.

1. **Inspect.** Search conversation context, documents, Git history, and matching local agent logs.
2. **Confirm.** Ask when context is missing; confirm goal, scope, and acceptance before tracking.
3. **Track.** Gated evidence updates weighted progress, timers, and completion forecasts.
4. **Review.** Ambiguous evidence becomes a suggestion; empty tasks wait for confirmation.
5. **Visualize.** Open the local board or export an offline artifact.

At most 50 tasks can be `in_progress` per goal. A 51st returns exit code `2 (invalid usage)` without changing state.

## Privacy & permissions

| Question | Behavior |
|---|---|
| **What does it read?** | Configured sources, Git history, project documents, `.gantt-dashboard/` state, and explicitly supplied logs. Automatic session discovery reads the first 30 lines to match cwd; only matching or explicit sessions are fully parsed. |
| **What does it write?** | Tracking data under `<home>/.gantt-dashboard/`; requested exports; and—only after explicit install or sharing—the platform app-data version store, owned links, adapter entries, and encrypted-share metadata. |
| **Does it access the network?** | Local tracking and exports use no network; the server binds `127.0.0.1`. Only an explicitly confirmed share uploads ciphertext. Opt-in update preparation may use `registry.npmjs.org` at most once per 24 hours. |
| **How are logs handled?** | Parsed logs are reduced to summaries, task metadata, counts, and timestamps. Common secret patterns and `KEY=value` assignments are redacted; summaries are capped at 500 characters. Local state is not fully redacted. |
| **How do I uninstall?** | Run `npx gantt-dashboard@latest uninstall --global` or `--project`; add `--with-adapters` to remove hooks. Uninstall removes only owned links, versions, update state, and marked adapter entries. Project tracking data stays until you remove it. |
| **What happens on failure or rollback?** | Corrupt JSON is preserved, ambiguous evidence stays in `suggestions.json`, and `install --rollback` restores the previous version. Failed installs restore prior state; `doctor` is read-only. |

The dashboard is read-only in the browser. Mutations come from the CLI, Agent, or local files. This is not a Jira, Linear, or GitHub Projects replacement.

## Project files

```text
skills/gantt-dashboard/     self-contained Skill and runtime
  SKILL.md                  full Agent behavior contract
  scripts/                  local CLI and domain logic
  assets/dashboard/         local UI and vendored PptxGenJS
examples/demo-project/       synthetic project
recipes/                    six scenario recipes and screenshots
relay/                      optional sharing and quota service
SPEC.md                     product and engineering specification
```

```text
<home>/.gantt-dashboard/
  GOAL.md                   user-confirmed authoritative goal
  project.json              board configuration
  state.json                tasks, progress, timers, forecast
  events.jsonl              evidence events
  suggestions.json          ambiguous evidence awaiting review
  goal-history.jsonl        goal and scope trajectory
```

## Development

```bash
npm test
npm run test:relay
npm ci
npx playwright install chromium
npm run test:browser
```

`npm test` runs 232 local tests on Node.js 20+; one guarded local-project acceptance remains skipped unless enabled. Relay uses `node:sqlite` on Node.js 24+. Playwright is a devDependency; it is excluded from the npm tarball.

### Automated npm releases

Publishing a stable GitHub Release tagged `vX.Y.Z` triggers `.github/workflows/publish.yml`. A read-only browser job verifies tag, package, Skill, tests, Relay, and browser regressions; a dependent publish job uses npm Trusted Publishing (OIDC) with provenance. Only the publish job has `id-token: write`.

No `NPM_TOKEN` or long-lived npm credential is stored in GitHub.

**One-time npm package setup:** add a GitHub Actions Trusted Publisher with Organization or user: `EthanYancey`, Repository: `gantt-dashboard`, Workflow filename: `publish.yml`; under Allowed actions check Allow npm publish and leave Allow npm dist-tag unchecked.

## Third-party notices

- PptxGenJS 4.0.1 — MIT — vendored under `skills/gantt-dashboard/assets/dashboard/vendor/pptxgenjs/`; its license is included.
- Playwright Test 1.66.0 — Apache-2.0 — development/CI only; not included in the npm package.

## License

MIT — see [LICENSE](LICENSE).
