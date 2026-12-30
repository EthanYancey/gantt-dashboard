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

<p align="center"><strong>You asked an AI Agent to build a feature, finish a task, or execute a goal. Now you are reading chats, logs, and files—and still asking what remains, what is blocked, and when it will finish.</strong></p>

<p align="center">Gantt Dashboard turns local agent work into one evidence-backed progress board: confirmed goal, current stage, remaining work, active timers, risks, and an explainable finish date.</p>

<p align="center">
  <a href="assets/progress-wall-preview.webp"><img src="assets/progress-wall-preview.webp" width="860" alt="Gantt Dashboard progress wall hanging active goals as clothes on two clotheslines"></a>
</p>

<p align="center">
  <a href="assets/dashboard-preview.webp"><img src="assets/dashboard-preview.webp" width="860" alt="Gantt Dashboard showing the goal overview, stage progress, task lanes, timers, and expected finish date"></a>
</p>

> **Private by default. Encrypted when shared.**
> Local tracking binds `127.0.0.1` and needs no account, CDN, telemetry, or upload. An explicit share is encrypted locally with AES-256-GCM before upload; the key stays in the URL fragment and never reaches Relay.

<p align="center"><strong>Keep the goal aligned. See real progress. Know when it will finish.</strong></p>

<p align="center"><strong>How it works:</strong> Five-step workflow · Progress wall overview · Live local dashboard · HTML / PNG / PDF / PPTX · Codex / Claude Code / DeepSeek / WorkBuddy · Zero-dependency local CLI</p>

### When to use Gantt Dashboard

- You use an AI Agent for coding or another long-running goal, but cannot tell what is actually complete.
- Work already started and needs a progress view without rewriting the plan or losing history.
- The goal, scope, or task tree changed and the reason must stay traceable.
- Several goals share one project folder and need isolated boards.
- You want to show progress without exposing source files, logs, prompts, or unshared goals.

**Not a fit:** team permission management, timesheets, capacity planning, or a static Gantt drawing tool.

### Try it in 60 seconds

Open the [live synthetic demo](https://www.aiyancey.com/gantt-dashboard/demo/) without installing. A local example also lives in `examples/demo-project/`.

After installing the Skill, paste this into your Agent:

```text
Use @gantt-dashboard to track this goal: <describe the outcome>.
First confirm the goal, scope, and acceptance criteria with me, then prepare the task plan and open the local dashboard.
```

**What you should see**

1. The Agent asks one short question about the goal first.
2. After confirmation, it writes `Gantt Dashboard/GOAL.md` and proposes the task plan separately.
3. After you confirm the plan, it opens the progress wall overview first; open any goal's preview drawer to reach its full dashboard or quick actions. No tracking files or server exist before confirmation.

## What it gives you

- **Outcome-first tracking.** The confirmed goal—not a random README paragraph or guessed summary—is authoritative.
- **Evidence-gated progress.** Clear evidence updates tasks. Ambiguous activity becomes a suggestion instead of silently changing state.
- **Mid-project adoption and change.** Start at any stage, rebase the task tree, revise scope, and archive removed work without losing history.
- **One board, many goals.** Each confirmed goal keeps separate tasks, ETA, workflow, goal trajectory, and exports.
- **Two-line progress wall.** Up to 10 active local goals hang as mixed laundry on two lines of five. Each goal supports up to 50 tasks; older over-limit data stays readable.
- An unused second clothesline hides when five or fewer goals are visible; the first clothesline stays visible even when the wall is empty.
- Preview drawer typography separates project context from the confirmed outcome; long goals use readable body copy instead of oversized bold headings.
- Garments use comic-style ink outlines, woven colour gradients, folds, highlights, stitching and recognisable material details. Ropes sag under per-garment weight, and pegs follow the local rope curve.
- **At-a-glance multi-goal overview.** The progress wall gives every active goal one hanging card with progress, current stage, and a preview drawer for quick actions—open the board, close tracking, or undo—without opening each project. Paid members can sync the wall to an end-to-end encrypted cloud wall across devices; free tracking stays local. The wall top bar mirrors the Gantt Dashboard with live status, an EN/ZH language switch, and **Share** (export controls are omitted). Click **Share**, then **Cloud link**, to open `seekskills.online/quota` and sign in with email; a signed-in browser transfers a one-time local connection code and syncs the encrypted wall.
- **Live view and offline exports.** The local dashboard refreshes automatically and exports HTML, PNG, PDF, and editable PPTX.
- **Explicit encrypted sharing.** Viewers open a read-only page, need no account, and decrypt in their browser with the URL key.

Run `npx gantt-dashboard@latest wall` to ensure and open the detached local progress wall; use `wall stop` to stop it, `wall import` for bounded legacy discovery, or `wall list` to inspect capacity. Free tracking is local-only. Monthly, annual, and 7-day experience plans share one membership with up to 10 active share targets; each link contains one goal.

Host adapters for MCP Apps, VS Code/Cursor, Chromium Side Panel, userscripts, a native macOS floating companion, and local HTML preview cards live under `skills/gantt-dashboard/integrations/`.

### Clean by design

Tracking lives only in `Gantt Dashboard/` at the project home. Its local `.gitignore` hides the folder from Git, so normal tracking leaves `git status` clean. First use after install or upgrade automatically migrates a verified legacy `.gantt-dashboard/` store; ambiguous historical files become a one-time review list in Agent/CLI and the dashboard.

## How Gantt Dashboard compares

This set covers high-attention Agent Skill projects with adjacent planning, project-management, or execution workflows. Links are provided for direct inspection; inclusion is not a quality ranking.

| Skill | Primary strength | Best-fit scenario | Main limitation or tradeoff |
|---|---|---|---|
| [Superpowers](https://github.com/obra/superpowers) | Turns an idea into a design, test-first implementation plan, subagent-driven execution, review, and verification; automatic skill selection works across many coding harnesses. | Coding agents must plan and execute implementation end-to-end across design, TDD, parallel work, review, and completion. | Optimizes implementation execution; it is not a persistent multi-goal status and ETA ledger with offline reporting. |
| [Addy Osmani Agent Skills](https://github.com/addyosmani/agent-skills) | Excellent vertical-slice planning, dependency mapping, acceptance criteria, risk-first checkpoints, and broad production-engineering guidance. | A team needs detailed task decomposition and production-engineering playbooks across architecture, security, testing, CI/CD, and review. | Offers engineering guidance rather than live evidence-driven progress, ETA, or scope trajectory. |
| [Alireza Rezvani Project Management Skills](https://github.com/alirezarezvani/claude-skills) | Senior-PM and Scrum expertise, Jira/Confluence MCP operations, sprint velocity, portfolio risk, budget, stakeholder reporting, and reusable team templates. | Teams running Jira/Confluence need agile delivery, portfolio, budget, risk, or stakeholder reporting. | Full value depends on Atlassian integrations; it is not local-first private or non-code progress tracking. |
| [PM Skills Marketplace](https://github.com/phuryn/pm-skills) | A large product-management library with chained workflows across discovery, strategy, PRDs, roadmaps, sprints, Retro, launch, growth, and metrics. | Product teams need facilitated discovery, strategy, PRD, roadmap, sprint, launch, growth, or metrics work. | Framework and document advisory; it does not maintain delivery state from logs, Git, and documents or forecast from completed evidence. |
| [CCPM](https://github.com/automazeio/ccpm) | Persistent context, PRD → epic → task → GitHub Issues, parallel agents and worktrees, deterministic status/standup scripts, and full team handoff traceability. | Teams want GitHub Issue-driven parallel coding agents, worktree execution, standups, and human handoffs. | GitHub Issues is the source of truth and the emphasis is code delivery; it requires GitHub for the full workflow and offers no local encrypted progress share. |
| **[Gantt Dashboard](https://github.com/EthanYancey/gantt-dashboard)** | Confirms outcomes, gates task changes by evidence, traces scope changes, derives weighted progress and ETA, and combines a local live board, offline exports, and explicit encrypted read-only sharing. | Long-running coding or non-code goals—especially multi-folder, multi-goal, or private work—where current status, blockers, and an explainable finish date must remain visible. | Smaller Skill ecosystem; it has no team roles, external tracker sync, capacity or budget planning, or code-execution orchestration. |

**Honest limits of Gantt Dashboard**

- Its Skill ecosystem and harness reach are smaller than the largest engineering Skill collections.
- It is not a team issue tracker: it has no assignees, roles, capacity planning, comments, or Jira/Linear/GitHub Issues sync.
- It does not implement code or act as a TDD/review orchestration engine; its five-step workflow governs tracking and gates.
- An ETA is only as good as the recorded completion history. Sparse projects stay low-confidence or show insufficient data.

**Pick by job:** use Superpowers or Addy Osmani for deep engineering execution, Alireza Rezvani or PM Skills for team and product-management frameworks, and CCPM for GitHub issue-driven parallel agents. Use Gantt Dashboard when a long-running goal must stay aligned while evidence-backed progress, blockers, scope changes, and an explainable finish date remain visible across one or many local goals.

### Scenario recipes

Six synthetic walkthroughs show the prompt, expected Agent behavior, and result. See [recipes/README.md](recipes/README.md) for [coding](recipes/coding-project.md), [non-code](recipes/non-code-goal.md), [multi-folder](recipes/multi-folder-project.md), [mid-project adoption](recipes/mid-project-adoption.md), [goal change](recipes/goal-change.md), and [50 parallel tasks](recipes/fifty-parallel-tasks.md).

## Install

### One-command npm install (recommended)

```bash
npx gantt-dashboard@latest install --global
npx gantt-dashboard@latest install --project
npx gantt-dashboard@latest install --rollback
npx gantt-dashboard@latest uninstall --global
```

Node.js 20 or newer is required. There are no runtime npm dependencies. Restart the Agent session after installation so it reloads its Skill.

Ask your Agent to install:

```text
Run npx gantt-dashboard@latest install --global, then run
npx gantt-dashboard@latest doctor --home "$PWD" --json, and tell me when ready.
Do not change update settings unless I explicitly agree.
```

`doctor` is read-only. Exit `0` means no failed checks, `1` means a failed check, and `2` means invalid CLI input.

### Harness support matrix

| Harness | Skill discovery | Evidence path |
|---|---|---|
| **Codex** | `~/.codex/skills` and `~/.agents/skills` | Local JSONL, `--log`, shared CLI |
| **Claude Code** | `~/.claude/skills` and `~/.agents/skills` | Local session discovery, `--log`, shared CLI |
| **`.agents/skills` hosts** | Shared directory when supported | Same CLI and evidence contract |
| **DeepSeek harness** | Load `SKILL.md` or call the CLI; not claimed as native automatic discovery | Generic JSONL and CLI |
| **WorkBuddy-style hosts** | Same CLI path; native plugin discovery is not assumed | Generic JSONL and CLI |
| **Other shell-capable Agents** | Manual `SKILL.md` or `npx` CLI | Local files, `--log`, or CLI |

Optional proactive reminders use `--with-adapters`. MCP is not required. See [installation, updates, adapters, and harnesses](docs/reference/operations.md) for the complete matrix and rollback rules.

## Use it

Start from an outcome. The Agent confirms one stage per turn—goal, scope, and acceptance criteria—then saves `GOAL.md`. It explains **Why this task tree appears** and runs read-only `plan inspect` before any merge.

For an existing project, initialize mid-stream and let Gantt Dashboard scan only configured sources. Use `init --plan` for a reviewed initial task tree. After tracking starts, evidence updates weighted progress, timers, and forecasts; ambiguous items wait in `suggestions.json`.

### Encrypted sharing

Open **Share** in the local dashboard, review exactly what will leave the computer, sign in with email, and choose one confirmed goal. A link always contains exactly one goal; that goal may contain many tasks.

`share prepare` is local-only. `share create` requires the local confirmation token. Every sync needs a fresh preview and confirmation. The Relay stores ciphertext and routing metadata; optional passcodes are derived locally and are not stored in plaintext.

See the [command reference](docs/reference/commands.md) for share, renew, rotate, revoke, and export commands.

## Pricing

| Plan | Price | Term | Active share targets | New links |
|---|---|---|---|---|
| **Free** | **CNY 0** | Forever | None | Local tracking, dashboard, and exports |
| **Monthly** | **CNY 19** | 30 days | Up to 10 | 30 credits |
| **Annual** | **CNY 128** | 365 days | Up to 10 | 365 credits |
| **Experience pass** | **CNY 0.99** | 7 days | Up to 10 | 1 credit per cycle |

All plans fold into one membership bucket: purchase time accumulates, new-link credits accumulate, and each cycle expires as one unit. Repeated experience-pass purchases only extend time; they do not add credits or targets. Viewing a link is free. Renewing, syncing, rotating a passcode, and revoking do not consume creation credits. Alipay is supported; WeChat Pay is deferred. Paid receipts include scoped refund links and eligibility rules.

Account, plans, local targets, bills, checkout, refund, and payment disclosure are at [seekskills.online/quota](https://seekskills.online/quota/).

## What the dashboard shows

| Area | What it shows |
|---|---|
| **Goal** | Confirmed outcome, scope, exclusions, acceptance criteria, start, ETA, confidence, and change trajectory |
| **Progress** | Weighted completion, current stage, colored task lanes, filters, live task details, and Gantt view |
| **Signals** | Requirements, checks, tests, blockers, decisions, suggestions, and recent evidence |
| **Workflow** | Profile, gates, next action, two-axis reviews, risk approval, waivers, and Retro |
| **Exports** | Offline HTML, PNG, PDF, and editable PPTX with the same goal hierarchy |

## Privacy & permissions

| Question | Behavior |
|---|---|
| **What does it read?** | Configured sources, project documents, Git history, `Gantt Dashboard/` state, explicit or cwd-matching Agent logs, and legacy `.gantt-dashboard/` data during the one-time organizer check. |
| **What does it write?** | Tracking files under `Gantt Dashboard/` (self-ignored locally), requested exports, and managed installer/share state only when requested. Verified legacy stores migrate automatically; ambiguous historical files are reported for review. |
| **Does it access the network?** | Normal local tracking and exports do not. Sharing uploads ciphertext only after confirmation; optional update preparation uses npm at most once per 24 hours. |
| **How are logs handled?** | Dedicated adapters redact common secret patterns and store bounded summaries; local project state is not a general-purpose secret vault. |
| **How do I uninstall?** | Use the installer command with `--global` or `--project`. Uninstall removes owned links and state; project tracking data remains until removed explicitly. |
| **What happens on failure or rollback?** | Corrupt JSON is preserved, ambiguous evidence stays as suggestions, failed installs restore prior state, and `doctor` is read-only. |

## Verified evidence

Verified in **v4.1.5** on macOS arm64 + Node.js 26, with GitHub Actions on Node.js 20, 22, and 24.

| Area | Verified evidence | Scope |
|---|---|---|
| Automated tests | `npm test`: 273 local tests, 272 passed, 1 guarded acceptance skipped; `npm run test:relay`: 108 passed | Node.js 20/22/24 CI |
| Browser regressions | `npm run test:browser`: 41/41 passed in clean CI; dashboard, adaptive two-line wall and narrow panel, topbar parity, share dialog, Cloud link login/sync, sharing, quota, bills, refund, feedback, viewer, responsive layout, and offline demo | Playwright Chromium |
| Performance | Idle server: **80.9 MB RSS**; real-project `workflow inspect`: **94.6 ms** median | Local macOS observation |
| Package | npm tarball **0.69 MB**, about **2.12 MB** unpacked, 101 files | `npm pack` |
| Responsive | No page overflow at 375 / 390 / 768 / 1120 / 1440 px across dashboard, sharing, quota, refund, workflow, and viewer | Browser regression |
| Exports | Interactive HTML, PNG, PDF, and editable PPTX; PNG expands past 40 tasks and reports overflow | Automated + browser |

Performance numbers are local observations, not universal guarantees.

## Documentation

- [Command reference](docs/reference/commands.md): start, plan, workflow, sharing, updates, and exports.
- [Installation and operations](docs/reference/operations.md): install paths, updates, adapters, harness contract, development, and release flow.
- [Specification](SPEC.md): complete product, architecture, security, failure, and acceptance contract.
- [Skill contract](skills/gantt-dashboard/SKILL.md): Agent behavior, natural-language entry, and safety boundaries.
- [Adapter contract](skills/gantt-dashboard/adapters/README.md): generic hook and host integration boundary.
- [Scenario recipes](recipes/README.md): six synthetic use cases.
- [Demo project](examples/demo-project/): local starting workspace.

## Third-party notices

- PptxGenJS 4.0.1 — MIT — vendored with its license under `skills/gantt-dashboard/assets/dashboard/vendor/pptxgenjs/`.
- Playwright Test 1.66.0 — Apache-2.0 — development and CI only; excluded from the npm tarball.

## License

MIT — see [LICENSE](LICENSE).
