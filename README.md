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

<p align="center">Gantt Dashboard turns scattered agent work into one clear, visual, evidence-backed progress board—so you can see the current stage, remaining work, colored task progress, live timers, risks, and an explainable finish date at a glance.</p>

<p align="center">
  <a href="assets/dashboard-preview.webp"><img src="assets/dashboard-preview.webp" width="860" alt="Gantt Dashboard full preview showing the goal overview, stage progress, task lanes, timers, and ETA"></a>
</p>

> **Private by default. Encrypted when shared.**
> Local goal tracking runs on your computer at `127.0.0.1`—no account, CDN, telemetry, or upload. When you explicitly share progress with another person, the snapshot is end-to-end encrypted with AES-256-GCM before upload; the decryption key stays in the viewer URL fragment and never reaches the server.

<p align="center"><strong>Keep the goal aligned. See real progress. Know when it will finish.</strong></p>

- **Stay aligned.** Confirm the goal, scope, and acceptance criteria before tracking starts.
- **See real progress.** One live view for tasks, stages, evidence, review, and the five-step workflow.
- **Know when it will finish.** Explainable completion ranges based on real progress, not guesses.

<p align="center"><strong>How it works:</strong> Five-step workflow · Live local dashboard · HTML / PNG / PDF / PPTX · Codex / Claude Code / DeepSeek / WorkBuddy · Zero-dependency local CLI.</p>

<p align="center"><strong>Works with:</strong> Codex · Claude Code · DeepSeek harness · WorkBuddy-style harnesses · any local shell/Node.js agent</p>

### When to use Gantt Dashboard

| Situation | What Gantt Dashboard gives you |
|---|---|
| **You use an AI Agent for coding or a complex goal, but cannot tell how far it has progressed.** | Confirmed goal, scope, live progress, remaining work, and evidence-backed next actions. |
| **You need a clear visual answer before planning the next step.** | A live board with current stage, colored task bars, timers, risks, and expected completion date. |
| **Work is already underway and you want tracking mid-project.** | Read-only inspection plus staged goal, scope, and acceptance confirmation—without resetting progress. |
| **The goal, scope, or plan changed.** | Goal revision, expansion, plan merge/rebase, and traceable reasons for removed scope. |
| **Several goals must run in one project.** | Isolated boards in one folder, one server, one selector, and up to five active tasks per goal. |
| **You want local tracking privacy when sharing with others.** | Local-only tracking on `127.0.0.1`; optional read-only sharing uses end-to-end AES-256-GCM encryption. |

The Skill also supports equivalent Chinese prompts; the [Chinese README](README.zh-CN.md) lists them with full instructions.

**Not a fit:** team permission management, timesheets/billing, capacity planning, or a static Gantt drawing tool. Use Gantt Dashboard when an AI agent must keep an outcome aligned and evidence-backed.

### Try it in 60 seconds

**Try without installing:** [Open the live interactive demo](https://www.aiyancey.com/gantt-dashboard/demo/) — two synthetic goals with goal switching, a Git-style goal trajectory, Quick actions, archived scope, workflow, and ETA.

After installing the Skill, paste this to your Agent:

```text
Use @gantt-dashboard to track this goal: <describe the outcome>.
First confirm the goal, scope, and acceptance criteria with me, then prepare the task plan and open the local dashboard.
```

Your Agent replies in your language. New here? [Install Gantt Dashboard](#install).

**What you should see**

1. The Agent asks one short question about the goal first.
2. After you confirm the goal, scope, and acceptance criteria, it writes `GOAL.md` and proposes the task plan separately.
3. After you confirm that plan, it opens the live local dashboard. No tracking files are created and no server starts before confirmation.

<p align="center">
  <a href="assets/dashboard-overview.webp"><img src="assets/dashboard-overview.webp" width="260" alt="Unified overview with the project goal, collapsed scope summary, integrated timing, vertical stage progress, KPI band, workflow summary, and Quick actions"></a>
  <a href="assets/dashboard-goal-scope.webp"><img src="assets/dashboard-goal-scope.webp" width="260" alt="Expanded confirmed goal scope showing in-scope work, acceptance criteria, out-of-scope boundaries, and tracked sources"></a>
  <a href="assets/dashboard-progress.webp"><img src="assets/dashboard-progress.webp" width="260" alt="Progress view with colored task lanes and status filters"></a>
  <a href="assets/dashboard-details.webp"><img src="assets/dashboard-details.webp" width="260" alt="Task details with its confirmed worktree, two-axis review, one-way risk approval, waivers, and linked requirements"></a>
</p>

<p align="center"><sub>Overview · goal scope · task progress · task workflow details — <a href="assets/dashboard-preview.webp">open the full dashboard</a></sub></p>

---

## What it gives you

- **Proactive tracking offer.** With an opt-in host adapter, a new multi-step
  goal gets one short question asking whether to track it and mentions the
  five-task parallel limit. No state or server is created before confirmation;
  tracked projects reuse the existing board without asking tracking permission
  again, while goal confirmation is checked separately through `goal inspect`.
- **Goal-first onboarding.** Give an agent a natural-language goal. It inspects
  the conversation, documents, and logs for candidates, asks you when context is
  missing, and immediately starts a short guided confirmation: goal first, then
  scope and exclusions, then acceptance criteria. Progress metrics and task-plan
  changes wait until the goal is confirmed and never appear as one combined
  confirmation dump. Confirmed
  information is stored in `.gantt-dashboard/GOAL.md`; `project.json` and
  `state.json` are synchronized projections. Later candidate changes are
  presented for confirmation and never overwrite `GOAL.md` automatically.
  Completing, deleting, or archiving tracking removes `GOAL.md` only after user
  confirmation.
- **Outcome-scoped projects.** A project can span multiple folders,
  repositories, documents, agent sessions, and manual tasks.
- **Incremental scope updates.** Add stages, tasks, or a full JSON plan later.
  Before showing a task tree, the agent explains why the change appeared, what
  confirming will merge and continue tracking, and asks an explicit question
  naming the destination stage/scope. Matching tasks keep their status,
  progress, evidence, and timestamps.
- **Multiple goals in one project.** Keep several outcome-scoped boards under
  one `.gantt-dashboard/` folder. Each goal has isolated tasks, goal authority,
  workflow, history, and exports; the Agent confirms before switching or
  changing the default, while one-off work can name `--goal-id`.
- **Explicit encrypted sharing.** Optionally connect a hosted account, select
  confirmed or completed goals from the current dashboard, approve exact
  included/excluded fields, and publish a read-only link. Snapshots are
  AES-256-GCM encrypted before upload; links, passcodes, and keys stay masked
  in the local Owner panel; viewers decrypt in-browser, support English and Chinese, and
  refresh only when clicked.
- **Plan rebase without losing history.** Rename stages or groups, move tasks,
  and move superseded tasks or stages out of active scope with a reason. The
  archive remains traceable but is excluded from progress, ETA, concurrency,
  gates, and current-work PNG/PDF/PPTX exports.
- **Quiet, discoverable shortcuts.** A collapsed six-row Quick actions panel
  stays in the dashboard for L0 discovery. The Agent shows the same table only
  on first use, goal change, a seven-day gap, an explicit shortcut request, or an
  unfamiliar workflow—never on ordinary progress updates.
- **Traceable goal evolution.** Goal confirmation, revisions, expansion, plan
  merges/rebases, out-of-scope reasons, and closing are recorded per goal.
  A horizontal Git-style graph in the goal overview shows the mainline and
  side branches; ordinary progress updates remain in the Feed.
- **Evidence-gated tracking.** Explicit updates are applied. Ambiguous or
  unmatched agent activity stays in `suggestions.json` for review.
- **Read-only health check.** `gantt-dashboard doctor` checks runtime, Skill
  links, host adapters, project state, local server health, and export
  availability without changing files or starting services.
- **Safe one-command install.** `npx gantt-dashboard` installs the bundled
  Skill, upgrades with rollback protection, and uninstalls only the links and
  adapter entries owned by the managed installation.
- **Opt-in update preparation.** The first managed install or upgrade asks
  once whether background preparation is allowed; it stays off by default.
  When enabled, an idle local dashboard server can verify and stage a package
  without installing it. Installation still requires explicit confirmation,
  and no update process runs when the dashboard server is inactive.
- **Optional five-step workflow.** Inspect a conservative `generic` or `coding`
  profile suggestion, then confirm it before creating `WORKFLOW.md`. Align,
  Plan/Spec, Parallel Tracks/Worktrees, Review, and Retro are always derived
  from evidence. Structured task reviews, one-way risk approval, explicit test
  results, waivers, local worktree bindings, and Retro writeback proposals stay
  traceable. Advisory gates inform by default; hard gates can block task start,
  completion, plan import, log sync, and goal close.
- **Safe concurrency.** At most five tasks can be `in_progress` in each active
  goal. Independent per-goal short locks prevent lost writes without making
  different goals block each other. Empty tasks are reported for confirmation
  and are never deleted automatically.
- **Single lightweight dashboard.** `ensure` starts or reuses one detached
  localhost server per project, returns its URL for the agent's built-in
  browser (or `--open system`), and relies on the existing 60-minute idle
  shutdown. The read-only page updates through Server-Sent Events with polling
  fallback; the overview and lower panels adapt to the project's data and
  width. Manual stage open/closed choices survive live updates in the current
  page session, and an open task detail refreshes in place.
- **Offline exports.** Save an interactive single-file HTML snapshot, PNG, PDF,
  or editable PPTX using the same visual hierarchy.
- **No lock-in.** The confirmed goal is plain Markdown; state is plain
  JSON/JSONL inside `<project>/.gantt-dashboard/`.
- **Regression-guarded interactions.** A committed Chromium browser suite
  checks stage disclosure, live task details, responsive layout, and offline
  HTML in CI and before every npm release; Playwright stays development-only
  and never enters the runtime package.
- **Copyable scenario recipes.** Six synthetic walkthroughs cover coding,
  non-code, multi-folder, mid-project, goal-change, and five-parallel-task
  setups, each with a prompt, expected Agent behavior, and screenshot.

## Scenario recipes

Browse [recipes/README.md](recipes/README.md) for six copyable setups:

| Scenario | What it demonstrates |
|---|---|
| [Coding project](recipes/coding-project.md) | Repository tracking with tests and the coding workflow profile |
| [Non-code goal](recipes/non-code-goal.md) | Research, writing, or operations without forcing code artifacts |
| [Multi-folder project](recipes/multi-folder-project.md) | One outcome across several tracked source folders |
| [Mid-project adoption](recipes/mid-project-adoption.md) | Start tracking an already-running project without resetting progress |
| [Goal change](recipes/goal-change.md) | Confirm a scope change, then merge new work separately |
| [Five parallel tasks](recipes/five-parallel-tasks.md) | Run five active tracks while refusing a silent sixth |

Recipe docs and images live under `recipes/` and are excluded from the
published npm package.

## Verified evidence

Verified in **v2.0.3** on macOS arm64 + Node.js 26, with GitHub Actions on
Node.js 20, 22, and 24.

| Area | Verified evidence | Scope |
|---|---|---|
| Automated tests | `npm test`: 228 local tests, 227 passed, 1 guarded local acceptance test skipped; `npm run test:relay`: 50 passed; guarded private local acceptance passes 1/1 when explicitly enabled | Node.js 20/22/24 local CI + Node.js 24 Relay CI + local |
| Browser regressions | `npm run test:browser`: 18 passed; dashboard, public home/pricing pages, Owner Share panel, hosted connect code, encrypted Viewer, ICP filing footer, passcode gate, responsive layouts, exports, and offline demo | Playwright Chromium + CI |
| Performance | Idle dashboard server: **60.7 MB RSS** (budget ≤80 MB); real-project `workflow inspect`: **122.6 ms** median | macOS arm64 + Node.js 26, local observation |
| Package size | npm tarball: **0.78 MB**, **~1.98 MB** unpacked; **61.5% smaller** than `v0.12.1`; README previews total **337 KB** as local WebP | `npm pack` on macOS arm64 + Node.js 26 |
| Responsive layout | 1440 / 1120 / 390 px: `scrollWidth == innerWidth`; Owner Share dialog, Viewer goal switcher, workflow, Quick actions, trajectory rail, and archived scope stay overflow-free | Playwright Chromium + CI |
| Offline exports | Interactive HTML, full-task PNG within the 8M-pixel budget with explicit overflow, PDF, and editable PPTX; multi-goal shell, Quick actions, compact trajectory metadata, and workflow/goal/task content stay aligned | Automated + browser tests |
| Agent harnesses | Codex, Claude Code, DeepSeek harness, WorkBuddy-style harness, and arbitrary JSONL share the same workflow and gate contract; support levels are stated explicitly | Contract tests + support matrix |
| Managed npm installer | Global/project install, upgrade, rollback, uninstall, lock recovery, ownership checks, update consent/staging, safe extraction, and failure rollback | Automated tests |
| Encrypted sharing & Relay | Local confirmation, AES-256-GCM snapshots, masked Owner secrets, passcode unlock/rotation, expiry/revoke/purge, Alipay/email/reconciliation, public home/pricing/billing pages, and no-payload application logging; WeChat Pay is deferred to a later version | Automated Relay/browser tests; ECS deployment verified; production write test remains approval-gated |
| Real-project acceptance | Private local multi-stage project passed read-only inspection plus temporary-copy gates, reviews, Retro, and exports; original tracking hashes stayed unchanged | Local macOS, guarded env test, 1/1 passed |

Performance and responsive numbers are single-machine observations, not
universal guarantees. Functional claims are enforced by automated tests and CI.

```bash
npm test
npm run test:relay
npm run test:browser
node skills/gantt-dashboard/scripts/gantt-dashboard.mjs doctor --home "$PWD"
```

## Install

### Choose an installation path

| I want to… | Install method | Details |
|---|---|---|
| Use the Skill in all my projects | `npx gantt-dashboard@latest install --global` | Recommended; links Codex, Claude Code, and `.agents/skills` |
| Try it in only one project | `npx gantt-dashboard@latest install --project` | Keeps links and installer state inside that project |
| Ask my Agent to install it | Paste the [agent install prompt](#let-your-agent-install-it) | Agent installs, runs `doctor`, and asks about update policy |
| Install from source or offline checkout | `git clone … && ./install.sh` | Links directly from the checkout; uninstall removes owned links |
| Enable proactive tracking reminders | Add `--with-adapters` | Opt-in Codex/Claude hooks or marked project instruction blocks |

### One-command npm install (recommended)

Published package: [gantt-dashboard on npm](https://www.npmjs.com/package/gantt-dashboard).

Install the Skill for all local hosts:

```bash
npx gantt-dashboard@latest install --global
```

Project-local installation:

```bash
npx gantt-dashboard@latest install --project
```

The npm installer copies the bundled Skill into a versioned managed store and
links all supported hosts to its stable `current` pointer:

- macOS: `~/Library/Application Support/Gantt Dashboard/installer/`
- Linux: `${XDG_DATA_HOME:-~/.local/share}/gantt-dashboard/`
- Windows: `%LOCALAPPDATA%\Gantt Dashboard\installer\`
- Project mode: `<project>/.gantt-dashboard/installer/`

`current` points to `versions/<version>/gantt-dashboard`. The installer writes
an ownership manifest, uses an install lock, switches `current` through one
atomic symlink replacement on POSIX (staged replacement with rollback on
Windows), and keeps the previous version for rollback. Re-running a newer
package version upgrades without touching unrelated links or config.

Manage the npm installation:

```bash
npx gantt-dashboard@latest install --rollback
npx gantt-dashboard@latest uninstall --global
npx gantt-dashboard@latest uninstall --project
```

Rollback switches `current` back to the retained previous version and cannot
be combined with `--with-adapters`; adapters already use the stable `current`
path. Uninstall removes only links, versions, and adapter entries recorded in
`install.json`. Pass `--with-adapters` to uninstall to also clean managed
adapter entries when the manifest did not record them. Existing unowned links
are never overwritten; uninstall the old checkout installation first if you
are migrating.

The installer does not use an automatic npm `postinstall`. Installation is
always an explicit user command.

### Update Gantt Dashboard

When no policy exists, the first managed install or upgrade creates a disabled
update policy and returns one policy question. The Agent may ask once whether
background update preparation is allowed. Use the installed Skill CLI (`$GD`
in `SKILL.md`; it resolves to
`<install-root>/current/scripts/gantt-dashboard.mjs`). Keep the default off
with:

```bash
GD="node /absolute/path/to/current/scripts/gantt-dashboard.mjs"
$GD version policy disable
```

Allow background preparation only after explicit consent:

```bash
$GD version policy enable
```

With background preparation enabled, an already-running dashboard server may
check npm at most once per day while no browser client is connected. It
downloads and verifies a newer package into the managed installation root but
never extracts, executes, or installs it. No separate updater daemon or
background process is started. A server that was already running uses the new
policy after its next restart; enabling the policy does not start a server.

Inspect local state, explicitly check npm, or install a verified staged update:

```bash
$GD version status --json
$GD version check --json
$GD version prompt --claim --json
$GD version decide later|skip --json
$GD version install --confirm --json
```

`version status` is local-only. `version check` is the only synchronous
network check and does not download anything. `version prompt` returns an
offer only after a verified update exists, persisted goal/workflow gates are
safe, recent project activity has settled, and the seven-day cooldown has
elapsed; the Agent must not call it during an interactive goal, plan,
task-tree, workflow, gate, close, or export confirmation.
`version install` refuses without `--confirm`, preserves the previous version
for rollback, stops the current project's stale dashboard server, and reports
that a new Agent session is required. Git-checkout installs use `git pull` and
never use npm background preparation.

### Let your agent install it

Paste this into a local coding agent:

```text
Run npx gantt-dashboard@latest install --global, then run
npx gantt-dashboard@latest doctor --home "$PWD" --json, and tell me when ready.
If the install output contains updatePolicyPrompt, ask me once whether to allow
background update preparation. Keep it off unless I explicitly agree, then run
the matching `version policy enable` or `version policy disable` command.
Do not install extra packages beyond this npm command.
```

Then restart the agent session so it reloads its skills.

### From a git checkout

```bash
git clone https://github.com/EthanYancey/gantt-dashboard.git
cd gantt-dashboard
./install.sh
```

The checkout installer links the self-contained Skill directly to:

- `~/.agents/skills/gantt-dashboard`
- `~/.codex/skills/gantt-dashboard`
- `~/.claude/skills/gantt-dashboard`

Project-local installation:

```bash
./install.sh --project
```

### Optional host adapters

Host adapter installation is explicit and opt-in for both install modes:

```bash
npx gantt-dashboard@latest install --global --with-adapters
npx gantt-dashboard@latest install --project --with-adapters
./install.sh --global --with-adapters
./install.sh --project --with-adapters
```

- Global mode merges one managed `SessionStart` hook into existing
  `~/.codex/hooks.json` and `~/.claude/settings.json` host configs.
- Project mode adds a marked reminder block to existing `AGENTS.md` and
  `CLAUDE.md` files. It does not create files that are absent.
- Any other harness can install the same shared behavior with one command:

```bash
node "/absolute/path/to/gantt-dashboard/scripts/gantt-dashboard.mjs" \
  adapter context --fail-open
```

Adapters are fail-open, read only tracking existence, and never inspect prompts
or agent logs. Codex may ask you to trust the hook with `/hooks` before it runs.
See [adapters/README.md](skills/gantt-dashboard/adapters/README.md) for
the generic hook contract.

### Harness support matrix

| Harness | Skill discovery | Proactive adapter | Evidence / workflow path |
|---|---|---|---|
| **Codex** | Managed links under `~/.codex/skills` and `~/.agents/skills` | Opt-in `SessionStart` hook | Codex JSONL discovery, explicit `--log`, shared CLI state |
| **Claude Code** | Managed links under `~/.claude/skills` and `~/.agents/skills` | Opt-in `SessionStart` hook | Claude session discovery, explicit `--log`, shared CLI state |
| **Harnesses using `.agents/skills`** | Shared directory discovery when the harness implements that convention | Generic hook/instruction integration | Same CLI and evidence contract |
| **DeepSeek harness** | Not claimed as native automatic discovery; load `SKILL.md` or call the CLI from the harness | `adapter context --fail-open` in a shell hook or instruction file | Generic JSONL with `--log`, plus all CLI updates |
| **WorkBuddy-style harnesses** | Same CLI-compatible path; native plugin discovery is not assumed | Generic hook or project instruction block | Generic JSONL and shared contract tests |
| **Other shell-capable agents** | Manual `SKILL.md` loading or `npx gantt-dashboard@latest ...` | Optional `adapter context` command | `--log` JSONL, CLI, and file-based local state |

**MCP:** not required. Codex, Claude Code, and the generic harness path execute the same local CLI, state schema, five-step workflow, and evidence gates.

Clean removal (only links owned by this checkout):

```bash
./install.sh --uninstall
./install.sh --project --uninstall   # if installed locally
./install.sh --uninstall --with-adapters
./install.sh --project --uninstall --with-adapters
```

**Requires:** Node.js 20 or newer. No npm packages are needed at runtime.

## Command cheat sheet

Use the collapsible tabs below for the most common commands. `$GD` is shorthand
for `node /absolute/path/to/current/scripts/gantt-dashboard.mjs`; every command
also works with `npx gantt-dashboard@latest`.

<details open>
<summary><strong>Tab 1 · Start, inspect, and export</strong></summary>

| Command | What it does |
|---|---|
| `$GD init --home "$PWD"` | Inspect context and start guided goal/scope confirmation |
| `$GD goal inspect --home "$PWD" --json` | Read-only check for goal confirmation needs |
| `$GD goal confirm --home "$PWD" --confirm` | Write the user-confirmed `GOAL.md` |
| `$GD sync --home "$PWD"` | Rescan evidence and apply evidence-gated updates |
| `$GD status --home "$PWD" --json` | Print progress, remaining work, timers, and ETA |
| `$GD ensure --home "$PWD" --json` | Start or reuse the live local dashboard |
| `$GD doctor --home "$PWD" --json` | Read-only setup and health check |
| `$GD export png --out progress.png --home "$PWD"` | Export HTML, PNG, PDF, or PPTX |

</details>

<details>
<summary><strong>Tab 2 · Plan and task tracking</strong></summary>

| Command | What it does |
|---|---|
| `$GD plan inspect --file plan.json --home "$PWD"` | Preview task-tree changes without writing state |
| `$GD plan merge --file plan.json --home "$PWD"` | Merge a confirmed plan while preserving matching progress |
| `$GD add stage --title "Release" --home "$PWD"` | Add a stage |
| `$GD add task --title "Write tests" --stage release --home "$PWD"` | Add a task |
| `$GD update --task ID --status in_progress --progress 40 --home "$PWD"` | Update a task with an evidence-backed status |
| `$GD event --type activity --task ID --summary "Evidence" --home "$PWD"` | Record agent evidence explicitly |
| `$GD remove task ID --confirm --home "$PWD"` | Remove a confirmed empty task |

</details>

<details>
<summary><strong>Tab 3 · Five-step workflow</strong></summary>

| Command | What it does |
|---|---|
| `$GD workflow inspect --home "$PWD" --json` | Suggest a conservative generic or coding workflow profile |
| `$GD workflow set profile --profile coding --confirm --home "$PWD"` | Activate the confirmed workflow profile |
| `$GD workflow set gates --mode advisory --confirm --home "$PWD"` | Set advisory or hard gates |
| `$GD workflow review --task ID --standards pass --spec pass --risk two-way --home "$PWD"` | Record a two-axis review |
| `$GD workflow retro --scope project --summary "Retro" --home "$PWD"` | Record retrospective lessons and writeback proposals |

</details>

<details>
<summary><strong>Tab 4 · Encrypted sharing and maintenance</strong></summary>

| Command | What it does |
|---|---|
| `$GD share prepare --home "$PWD" --goals ID --expires-days 14 --password --json` | Build a local disclosure preview; no upload |
| `$GD share create --home "$PWD" --request ID --confirm --json` | Publish after local confirmation |
| `$GD share sync --home "$PWD" --share-id ID --request ID --confirm --json` | Sync selected confirmed/completed goals |
| `$GD share renew --home "$PWD" --share-id ID --expires-days 14 --confirm` | Renew a hosted link |
| `$GD share password regenerate --home "$PWD" --share-id ID --confirm` | Rotate the 4-character passcode |
| `$GD share revoke --home "$PWD" --share-id ID --confirm` | Revoke access and clear ciphertext |
| `$GD version status --json` | Check the local installed version without network |
| `$GD version check --json` | Explicitly check npm for a newer version |
| `$GD version install --confirm --json` | Install a verified staged update |

</details>

## Pricing

| Plan | Price | Term | Active hosted links | New hosted-link creations |
|---|---|---|---|---|
| **Free** | **CNY 0** | Forever | None | Local tracking, live dashboard, HTML/PNG/PDF/PPTX export, local share preview, and third-party viewing are free |
| **Monthly** | **CNY 19** | 30 days | Up to 5 | 30 credits |
| **Annual** | **CNY 128** | 365 days | Up to 5 | 360 credits |

- Hosted read-only links require an active Owner subscription. The third party
  viewing a link never pays and never needs an account.
- V2.0.0 has no free hosted-share trial. WeChat Pay is deferred.
- Purchases are manual one-time terms. Automatic renewal and automatic
  provider debit are not supported.
- Renewal extends from the later of payment time or current expiry. Monthly
  and annual credits accumulate while the subscription is active.
- A full self-service refund is available for 7 days after payment only when
  no new-link credit has been used and no hosted link is active. The rule is
  shown for confirmation before payment.
- Receipts, quota statements, expiry reminders, and security notices go to
  the verified email. Automated tax invoicing is not offered.

Full pricing, quotas, refund rules, and Alipay checkout are published at
[seekskills.online/pricing](https://seekskills.online/pricing/). Prices and
limits come from one canonical source in `relay/lib/billing-plans.mjs`.

## Use it

With an opt-in host adapter active, a multi-step goal triggers one reminder in
the agent session, for example:

```text
Want me to track this goal with Gantt Dashboard? You can track up to 5 active tasks in parallel.
```

No tracking files or server start before confirmation. If you decline, the
same goal is not prompted again in that session. If the project is already
tracked, the agent reuses the board and opens it without asking about tracking
again. It still runs `goal inspect`; an unconfirmed, manually edited, or
context-changed goal immediately starts staged confirmation: goal first, then
scope/exclusions, then acceptance criteria, with task-plan changes confirmed
separately.

Open a local agent in the project folder and invoke the skill with an outcome:

```text
@gantt-dashboard Track this outcome: ship the first working release
and make the remaining validation work visible.
```

The agent should:

1. Search the conversation, project documents, logs, and existing state for
   goal, scope, and acceptance candidates without writing changes.
2. If the goal is unconfirmed, begin the guided confirmation immediately rather
   than reporting progress or asking whether you want to start confirming.
3. Confirm one stage per turn: goal first, then in-scope work, PRD coverage
   (only when PRD context exists), and exclusions, then acceptance criteria.
4. After you confirm those stages, write `.gantt-dashboard/GOAL.md`.
5. Evaluate progress afterwards. Before any task-tree preview, explain why it
   appeared, what confirming will merge into which destination stage/scope, and
   what cancellation preserves. For tracked projects, use read-only
   `plan inspect`; wait for a separate confirmation before merging the plan.
6. Create or merge the confirmed plan and run `gantt-dashboard ensure --home
   "$PWD" --json`, open the returned URL in
   the agent's built-in browser when available, or use `--open system` as the
   fallback.
7. List any empty tasks separately and ask whether to stop tracking them.

Later, ask the same skill to add more scope:

```text
@gantt-dashboard Add security review and release validation to the
tracked scope. Show me the new tasks before merging.
```

The agent runs read-only `plan inspect` and does not show a bare tree. It first
explains why the change appeared, then what confirmation will merge, and asks
one explicit question:

```text
Why this task tree appears
The current board only covers V0.25, while the code and logs show work has
progressed to V0.30. The current task tree is missing the new stage, tasks,
and progress corrections.

What confirmation will do
Confirming merges those changes into the relevant V0.30 stage and continues
tracking from the merged tree. Existing status, progress, evidence, and
timestamps stay unchanged; new tasks start as not started.

What happens if you decline
.gantt-dashboard/state.json is not changed, and the current dashboard stays
as-is.

Please confirm: should these changes be merged into the V0.30 stage and
tracked from that task tree?
```

The agent then uses `plan merge` (or `add stage/task`) only after confirmation.
Existing progress is preserved. If you explicitly say “merge directly”, the
agent may skip the preview.

### Plan format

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

### Check your setup with doctor

Run a read-only health check before or after tracking starts:

```bash
$GD doctor --home "$PWD"
$GD doctor --home "$PWD" --json
```

`doctor` groups checks into Runtime, Install, Adapters, Project, Server, and
Exports. Every status displays its English identifier with a localized Chinese
label beside it. An untracked project or a stopped optional server is `info`,
not a failure.

Exit codes are also self-describing:

- `0 (success)`: no `fail` checks; warnings and info are allowed.
- `1 (fail)`: one or more checks failed.
- `2 (invalid usage)`: invalid CLI arguments.

The JSON form contains `summary`, `exitCode`, `exitDisplay`, and one entry per
check with `status`, `statusDisplay`, `detail`, and optional `next`.

For a new project, `init --plan` writes the confirmed tree atomically without
creating the `define-goal` placeholder:

```bash
$GD init \
  --home "$PWD" \
  --goal "Ship the agreed outcome" \
  --scope "Core workflow" \
  --out-of-scope "Cloud sync" \
  --acceptance "Acceptance tests pass" \
  --plan plan.json
```

For an existing project:

```bash
$GD plan inspect --home "$PWD" --file more-work.json  # preview only; writes nothing
$GD plan merge --home "$PWD" --file more-work.json
$GD plan merge --home "$PWD" --file -   # read JSON from stdin
```

### Multiple goals in one project

```bash
$GD goal list --home "$PWD" --json
$GD init --home "$PWD" --goal-id website --goal "Ship the website" --plan plan.json
$GD status --home "$PWD" --goal-id website --json
$GD goal use website --home "$PWD"     # explicit default change only
```

The registry at `.gantt-dashboard/goals.json` stores only indexes. Additional
boards live under `.gantt-dashboard/boards/<goal-id>/`. Existing single-goal
projects continue as the implicit `main` goal without migration. One local
server serves every board; the dashboard's goal selector changes `?goal=<id>`
without opening another port.

### Share a read-only progress link (V2.0.0)

V2.0.0 adds explicit, encrypted, read-only sharing for confirmed or completed
goals in the current dashboard. Preparation and Owner confirmation stay local:

```bash
$GD share prepare --home "$PWD" --goals main,website \
  --preset standard --expires-days 14 [--password] --json
# Open the returned local confirmation page and approve the exact disclosure.
$GD share create --home "$PWD" --request sr_... --confirm --json
$GD share prepare --home "$PWD" --share-id sh_... --json
# Approve the refreshed sync preview locally, then use its new request id.
$GD share sync --home "$PWD" --share-id sh_... --request sr_... --confirm --json
$GD share renew --home "$PWD" --share-id sh_... --expires-days 30 --confirm --json
$GD share password regenerate --home "$PWD" --share-id sh_... --confirm --json
$GD share revoke --home "$PWD" --share-id sh_... --confirm --json
```

`share prepare` makes no network request. It shows the exact included and
excluded fields, destination, expiry, passcode choice, preview hash, and
revocation behavior. Upload requires the short-lived consent created by the
Owner clicking confirm on the local page. Local progress never auto-uploads;
each `sync` is manual and requires a fresh local confirmation bound to the
current snapshot. Sync removes goals that are no longer shareable. Agent output
never contains the passcode, encryption key, management token, or complete
`#k=` viewer link. Those secrets remain only in the local Owner dashboard.
Third-party viewing is free; creating or renewing a hosted link may require an
active Owner subscription.

In the live local dashboard, **Share** opens the Owner panel. Connect the
hosted account with the one-time code from `seekskills.online/billing/`,
select confirmed or completed goals, choose Standard or Minimal, 7/14/30-day
expiry, and optional passcode, then approve the exact disclosure preview.
The public site at `seekskills.online/` explains the product, and
`seekskills.online/pricing/` documents plans, quotas, Alipay-only checkout, and
refund rules before the Owner opens billing.
Owner cards keep the secure link and passcode masked by default with reveal
and copy controls, show pending-sync state, and support manual sync, renew,
passcode rotation, and revocation. The viewer has no edit controls, shows
last-updated and last-refreshed times, supports English and Chinese, and refreshes only
when the visitor clicks Refresh.

### Rename, move, and archive scope

`plan inspect` previews and `plan merge` applies a `rebase` object:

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

`obsoleteStages[].moveTasksTo` is either an explicit destination or `null` to
archive the stage and its tasks together. Archived items keep their original
location, reason, timestamp, and last progress in the collapsed “Moved out of
scope” section, but never count toward active totals or ETA.

### Quick actions

```bash
$GD help prompt --home "$PWD" --goal-id main --claim --json
$GD help prompt --home "$PWD" --goal-id main --trigger explicit --claim --json
```

The six rows are progress, switch, plan, goal, board, and export. The
dashboard always exposes them in a default-collapsed panel with copyable
natural-language prompts. The Agent shows the same table only when the CLI
returns `kind: "table"`; routine progress updates stay silent, and a due update
prompt takes precedence.

### Track progress

```bash
$GD update --home "$PWD" --task T01 --status in_progress --progress 60 \
  --note "Core flow implemented"
$GD update --home "$PWD" --task T01 --status done \
  --note "Merged core flow"

$GD add stage --home "$PWD" --title "Validation"
$GD add task --home "$PWD" --title "Run device checks" \
  --stage Validation --effort 2 --due 2026-12-18

$GD event --home "$PWD" --type activity --task T01 \
  --source deepseek-harness --summary "Inspected parser"
$GD event --home "$PWD" --type test.result --name "unit tests" \
  --command "npm test" --status passed --passed-count 18 --failed-count 0
```

Other harnesses can pass events through `--log FILE` or append generic JSONL
to `.gantt-dashboard/events.jsonl`.

Remove an empty task only after confirming with the user:

```bash
$GD remove task define-goal --home "$PWD" --confirm
```

Non-empty tasks require `--force` in addition to `--confirm`.

### Open and export

```bash
$GD ensure --home "$PWD" --json
$GD ensure --home "$PWD" --open system --json   # no built-in browser tool
$GD stop --home "$PWD"
$GD serve --home "$PWD"                        # manual foreground server

$GD export html --home "$PWD" --out reports/status.html --lang zh
$GD export png  --home "$PWD" --out reports/status.png
$GD export pdf  --home "$PWD" --out reports/status.pdf
$GD export pptx --home "$PWD" --out reports/status.pptx --lang zh
```

The server binds only `127.0.0.1`. The exported HTML embeds CSS, JavaScript,
the snapshot, and inert PptxGenJS source, and works offline from `file://`.
`ensure` returns `{ ok, home, url, port, reused, pid, opened }` and never starts
a second server when the project's existing server is healthy. The dashboard
refreshes automatically; manual browser refresh is unnecessary.

For a multi-goal project, `ensure` can be called with `--goal-id <id>` and
returns a URL carrying `?goal=<id>`. Reuse that server; do not start one per
goal.

### Adopt the workflow mid-project

An already-running project can add the five-step workflow without rewriting its
task history:

1. Run read-only `workflow inspect --json`. It suggests `generic` or `coding`
   from bounded local signals and can list existing Git worktrees. Nothing is
   written until the user confirms.
2. Confirm the profile, then confirm advisory or hard gates:
   `workflow set profile --confirm`,
   `workflow set gates --mode hard --require review,retro --confirm`.
3. Bind confirmed tracks/worktrees with `workflow set track --confirm`.
4. Record structured task reviews and explicit test evidence with
   `workflow review`. One-way risk approval requires `--confirm` and
   `--approved-by`; exceptions use `workflow set waiver --confirm`.
5. Record stage, milestone, or project retros with `workflow retro`. Writeback
   proposals remain inert until `workflow set writeback --confirm`.

Five step states are always derived from `GOAL.md`, tasks, tests, reviews,
tracks, waivers, and retros; there is no manual step-complete command. Existing
status, progress, evidence, and timestamps stay intact when the workflow is
added or switched between profiles.

### More commands

```bash
$GD sync --home "$PWD"              # rescan Git and matching agent logs
$GD sync --home "$PWD" --docs       # refresh requirements, tests, decisions only
$GD goal inspect --home "$PWD" --json
$GD plan inspect --home "$PWD" --file plan.json --json  # read-only diff + notice
$GD goal confirm --home "$PWD" --goal "User-confirmed goal" \
  --scope "Core workflow" --acceptance "Tests pass" \
  --key-decision "Keep runtime local" \
  --preserved-behavior "Existing boards remain readable" --confirm
$GD workflow inspect --home "$PWD" --json  # read-only profile suggestion + derived steps
$GD workflow set profile --profile coding --home "$PWD" --confirm
$GD workflow set gates --mode hard --require review,retro --home "$PWD" --confirm
$GD workflow set track --task T01 --kind track --label "Core track" --home "$PWD" --confirm
$GD workflow review --task T01 --standards pass --spec pass --risk two-way --home "$PWD"
$GD workflow retro --scope stage --ref delivery --summary "Stage retro" --home "$PWD"
$GD workflow set waiver --scope review --task T01 --reason "Approved exception" \
  --approved-by "Project owner" --home "$PWD" --confirm
$GD goal close --home "$PWD" --reason completed --confirm
$GD add requirement --home "$PWD" --text "Export must work offline"
$GD set requirement R01 --home "$PWD" --status done
$GD adapter context --fail-open                    # host hook reminder text
$GD goal list --home "$PWD" --json                 # lightweight goal index
$GD goal use website --home "$PWD"                 # explicit default change
$GD help prompt --home "$PWD" --claim --json       # L2 shortcut trigger
$GD doctor --home "$PWD" --json                    # read-only setup and health report
```

Run `$GD --help` for every flag. `SPEC.md` and
`skills/gantt-dashboard/SKILL.md` document the full state and workflow.

## What the dashboard shows

| Block | What it shows |
|---|---|
| **Overview shell** | One bounded block: blue confirmed-goal summary with collapsed in-scope, acceptance, out-of-scope, and source counts, plus current-stage summary, integrated timing, weighted completion, and vertical stage progress |
| **Goal trajectory** | Inside the expanded goal-scope block: collapsed revision/change/latest metadata and a horizontally scrollable Git-style graph with mainline and plan-change branches |
| **Workflow summary** | A default-collapsed row inside the overview shell when `WORKFLOW.md` is configured: profile, advisory/hard gate mode, required gates, next action, five derived step cards, and any gate blockers. Task details add track/worktree, latest Review, risk/approval, and waivers |
| **Goal selector** | Appears when one project tracks multiple goals; switches boards through `?goal=<id>` on the same local server |
| **Quick actions** | Default-collapsed six-row catalog with copyable prompts for progress, switch, plan, goal, board, and export |
| **Moved out of scope** | Default-collapsed traceability archive shown only when obsolete tasks or stages exist; excluded from active totals, ETA, concurrency, gates, and current-work exports |
| **KPI band** | Tasks and working time always show; requirements and tests appear when present, reflowing the white band from two to four columns |
| **Progress / Gantt** | Colored task lanes, status filters, collapsible stages, timeline axis, and live task details; manual stage state survives refresh and filters open matching stages |
| **Requirements / Checks** | Documented requirements, task links, test health, evidence coverage, and forecast reliability |
| **Attention / Decisions / Feed** | Blockers, unresolved suggestions, recorded decisions, and recent agent activity |
| **Exports** | PNG, PDF, and editable PPTX with the same goal/scope, timing, progress, and task hierarchy; PNG grows beyond 40 tasks and states any overflow instead of truncating silently |

Empty secondary panels are hidden, and remaining panels flow into one adaptive
two/three-column grid instead of fixed left and right stacks. Timers tick once
per second in the live page; the static HTML snapshot freezes timers but keeps
filters, Progress/Gantt switching, task details, and language switching
interactive.

## How it works

Gantt Dashboard is a portable Agent Skill and local CLI that turns an outcome
into an evidence-backed progress dashboard. It reads project documents, Git
history, and local AI-agent logs, then shows the goal and its confirmed scope
boundaries, the current stage, weighted progress, remaining work, timers, an
adaptive completion forecast, requirements, tests, decisions, checks, and an
interactive Gantt timeline.

**Gantt Dashboard** is the user-facing name. The portable Skill slug is
`gantt-dashboard`: use `$gantt-dashboard` in Codex or `@gantt-dashboard` in
natural-language agent instructions.

It works with Codex, Claude Code, DeepSeek harness, WorkBuddy-style harnesses,
and any local agent that can read `SKILL.md` and run Node.js 20+. There is no
MCP server, remote service, CDN, telemetry, or upload.

Optional host adapters let an installed agent proactively offer tracking when
a multi-step goal starts, reuse one lightweight localhost server, open the
board in the agent's browser, and keep it updated automatically.

1. **Inspect.** Search conversation context, configured sources, Git history,
   and matching Codex/Claude sessions for candidate goal, scope, acceptance,
   and work. Other agents can contribute through generic JSONL or `event`.
2. **Confirm.** Ask the user when context is missing and run a staged goal
   confirmation: goal, then scope/exclusions, then acceptance criteria. Confirmed
   information is written to `GOAL.md`; task-tree changes are confirmed
   separately after that.
3. **Track.** Weighted rollups recalculate after accepted evidence. Forecasts
   use recent active days and widen with blocked or unestimated work.
4. **Review.** Ambiguous evidence becomes a suggestion. Unknown tests remain
   `not_run`. Empty tasks wait for user confirmation.
5. **Visualize.** Serve the local dashboard or export a portable artifact.

At most five tasks can be `in_progress`. A sixth start through the CLI or plan
import returns exit code 2 without changing state. Existing over-limit state
loads with a warning and is never fixed automatically.

## Supported agents

| Agent | Integration |
|---|---|
| Codex | Install the skill; optional `--global --with-adapters` SessionStart hook; local CLI |
| Claude Code | Install the skill; optional `--global --with-adapters` SessionStart hook; local CLI |
| DeepSeek harness | Install the skill; use `adapter context` or a project instruction block; local CLI and generic events |
| WorkBuddy-style harnesses | Install the skill; use the shared `adapter context` command or a project instruction block; import generic JSONL events |
| Any local shell/Node agent | Read `SKILL.md`; add the one-line `adapter context` hook where supported |

`skills/gantt-dashboard/` is self-contained and portable. Tracking, previews,
and exports stay local-first with no MCP or remote API. The only content
upload path is the explicitly confirmed encrypted sharing flow; update checks
still require explicit opt-in or manual execution.
All harnesses share the same CLI, `GOAL.md`, `WORKFLOW.md`, evidence gates,
suggestions, dashboard URL, and export contract; host integration only changes
how the short reminder is delivered.

## Privacy & permissions

| Question | Behavior |
|---|---|
| **What does it read?** | Configured source folders/files and Git history; project docs such as README, SPEC/PRD, AGENTS/CLAUDE, tickets, plans, and TODO/BACKLOG files; `.gantt-dashboard/` state; and explicitly supplied logs. For automatic session discovery it lists local Codex/Claude JSONL files and reads up to the first 30 lines to match cwd; only cwd-matched or explicitly supplied sessions are fully parsed as evidence. Unrelated folders are not scanned. |
| **What does it write?** | Normal tracking writes only under `<home>/.gantt-dashboard/`. Requested exports write only to the chosen output path. Explicit `install` commands also write the platform app-data version store, manifest/runtime hash files, `current` pointer, owned host Skill links, and a disabled update policy. Explicit sharing may store encrypted-link metadata, local encryption keys, masked passcodes, confirmation requests, and a local Relay session under platform app data with owner-only permissions. `--with-adapters` is explicit opt-in and edits only marked hook entries or instruction blocks. Source documents and Git history are never overwritten. |
| **Does it access the network?** | Local tracking, previews, and offline exports make no network request; the local server binds `127.0.0.1` with no CDN, telemetry, or MCP service. Only an explicitly connected hosted-share action uploads ciphertext to `seekskills.online`; Agent/CLI output never contains the content key, passcode, or complete fragment link. `npx`/npm installation and GitHub Release/npm publication use the network when you invoke them. Opt-in update preparation may request allowlisted metadata and a SHA-512-verified tarball from `registry.npmjs.org` at most once per 24 hours; `version check` is manual and downloads nothing. |
| **How are logs handled?** | Fully parsed sessions are reduced to summaries, task titles/statuses, test counts, and timestamps; raw transcripts are not rendered in the dashboard. Common secret patterns and `KEY=value` assignments are redacted in normalized workspace events and test commands, and summaries are capped at 500 characters. Locally authored or imported task titles, notes, and `.gantt-dashboard/` state remain plaintext and are not fully redacted—do not put secrets there and protect local file access. |
| **How do I uninstall?** | Managed install: `npx gantt-dashboard@latest uninstall --global` or `--project`; checkout install: `./install.sh --uninstall`. Add `--with-adapters` to clean managed hooks/blocks. Uninstall removes only owned links, versions, update policy/state/staging data, and marked adapter entries; project tracking data remains until you remove it. |
| **What happens on failure or rollback?** | Corrupt JSON is preserved as `*.corrupt-<timestamp>`, ambiguous evidence stays in `suggestions.json`, and failed/missing logs do not crash the run. Update-check failures back off and leave tracking untouched; unsafe or corrupt staged packages are refused before installation. Managed upgrades can use `install --rollback`; failed installs restore prior links/adapters, update data, and first-install roots. `doctor` is read-only. |

The progress browser UI is read-only; mutation happens through the local CLI,
Agent, or local files. The Owner Share panel is local-only for link creation
and management; third-party viewers have no edit controls. Public examples
remain synthetic, and Gantt Dashboard is not a replacement for Jira, Linear,
or GitHub Projects.

## Project files

```text
skills/gantt-dashboard/
  SKILL.md                 portable agent instructions
  agents/openai.yaml       Codex/UI display name and default prompt
  adapters/README.md       generic host hook contract
  scripts/gantt-dashboard.mjs
  scripts/install-adapters.mjs
  scripts/lib/             scanner, planner, evidence, forecast, server, export
  assets/dashboard/        local UI and pinned PptxGenJS bundle
  assets/logo-*.svg        Skill-local light/dark brand icons
assets/*.webp              local README dashboard previews
examples/demo-project/     synthetic demo
demo/index.html            zero-install two-goal GitHub Pages demo (not packaged)
recipes/                   six scenario recipes + synthetic screenshots (not packaged)
relay/                     optional MIT hosted-share, billing, mail, and viewer service
SPEC.md                    product and engineering spec
docs/tickets/              implementation tickets
.github/workflows/         test and release-triggered npm publishing
scripts/                   release and Skill validation
playwright.config.mjs      development-only browser test configuration
browser-tests/             Chromium regression suite (not packaged)
```

Project state:

```text
<home>/.gantt-dashboard/
  GOAL.md                  # only user-confirmed authoritative goal
  project.json
  state.json
  events.jsonl
  activity.jsonl
  history.jsonl
  goal-history.jsonl       # append-only goal/scope/plan trajectory
  suggestions.json
  server.json             # runtime only; removed on graceful close
```

## Development

```bash
npm test
```

Tests cover weighted progress, plan merge, concurrency limits, empty-task
protection, document/Git/log scanning, CLI, live SSE server, bilingual
dashboard, confirmed `GOAL.md` synchronization, detached `ensure`/`stop`, host
adapters, offline
HTML/PNG/PDF/PPTX exports, installer, and packaging.

`npm test` is dependency-free and runs the 228 local Skill tests in `test/` on
Node.js 20+. Relay tests use `node:sqlite`, so they run separately with
`npm run test:relay` on Node.js 24+. Browser regressions are another
development/CI gate:

```bash
npm ci
npx playwright install chromium
npm run test:browser
# Optional on macOS/Linux: reuse an installed Chrome instead of Chromium
PLAYWRIGHT_CHANNEL=chrome npm run test:browser
# Regenerate the six recipe screenshots from synthetic projects
npm run generate:recipes
# Regenerate the zero-install two-goal public demo
npm run generate:demo
```

The browser suite starts a synthetic project on `127.0.0.1` and verifies the
live DOM/SSE interaction contracts plus the exported static HTML from
`file://`. Playwright is a devDependency; it is excluded from the npm tarball
and from the installed Skill/CLI runtime.

CLI PNG/PDF requires Playwright and can fall back to an installed Chrome/Edge
channel. The browser export buttons need no extra package.

### Automated npm releases

Publishing a stable GitHub Release tagged `vX.Y.Z` triggers
`.github/workflows/publish.yml`. The workflow uses two jobs:

1. A read-only `browser` job checks out the release tag, verifies that the tag,
   `package.json`, and `skills/gantt-dashboard/version.json` match, validates
   the portable Skill, installs locked dev dependencies, runs `npm test`,
   `npm run test:relay`, and `npm run test:browser`, and verifies package
   contents.
2. A `publish` job with `needs: browser` rechecks version, Skill, and package
   contents, then publishes `gantt-dashboard@X.Y.Z` with npm Trusted Publishing
   (OIDC) and provenance. Only this job has `id-token: write`.

No `NPM_TOKEN` or long-lived npm credential is stored in GitHub. Pre-releases
are skipped so they cannot move the `latest` dist-tag accidentally.

One-time npm package setup:

1. Open the package's **Settings → Trusted Publisher** page on npm.
2. Add a **GitHub Actions** connection with:
   - Organization or user: `EthanYancey`
   - Repository: `gantt-dashboard`
   - Workflow filename: `publish.yml`
   - Environment name: leave empty
3. Under **Allowed actions**, check **Allow npm publish** and leave
   **Allow npm dist-tag** unchecked.

The workflow filename is exact and case-sensitive. No npm token is needed for
future stable GitHub Releases.

## Third-party notices

- PptxGenJS 4.0.1 — MIT — vendored under
  `skills/gantt-dashboard/assets/dashboard/vendor/pptxgenjs/`.
  Its license is included beside the bundle.
- Playwright Test 1.66.0 — Apache-2.0 — development/CI only; not bundled in the
  published npm package.

## License

MIT — see [LICENSE](LICENSE).
