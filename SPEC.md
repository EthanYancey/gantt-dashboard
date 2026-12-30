# Gantt Dashboard — Specification

## 1. Problem

Long-running projects built with multiple AI agents rarely have an accurate,
always-current progress view. Traditional task managers require constant manual
maintenance and usually treat a repository folder as the whole project. They do
not answer the practical questions:

- What stage is the project in now?
- What work remains, and what is blocked?
- How fast has the project actually been progressing?
- When is completion likely, and how uncertain is that estimate?

`gantt-dashboard` is a portable Agent Skill and local CLI. It creates a
live, low-memory HTML dashboard from a project's goal, documents, source
folders, Git history, and local AI-agent logs.

The user-facing promise is value-first: **Keep the goal aligned. See real
progress. Know when it will finish.** (`让目标不跑偏，让进展看得懂，让完成日期有依据。`)
README, Skill routing metadata, Codex metadata, and the GitHub repository
description lead with that outcome; the five-step workflow, local dashboard,
offline exports, CLI, and harness integrations follow as implementation proof.

### 1.1 Brand and identifiers

- User-facing product, Skill display, dashboard, export, and repository
  branding name: **Gantt Dashboard**.
- Skill folder, package, repository slug, adapter ownership marker, and
  invocation slug: `gantt-dashboard`.
- Codex invocation: `$gantt-dashboard`. Natural-language examples:
  `@gantt-dashboard`.
- Project state remains under `Gantt Dashboard/`; ownership metadata is
  additive and existing goal, task, workflow, and share schemas remain readable.

## 2. Non-Goals

- Not a multi-user SaaS, issue tracker, or replacement for Jira/Linear.
- Not a multi-user SaaS. Tracking itself is local-first and normal tracking
  makes no network calls. Sharing and the optional end-to-end encrypted cloud
  wall are explicit, paid, owner-initiated network features; the Relay stores
  only ciphertext and routing metadata, with no plaintext recovery.
- Not an autonomous planner that silently invents scope or marks work complete.
- Not a general-purpose spreadsheet or BI tool.
- Not an MCP server in the first release; MCP can be added later without
  changing the CLI or state model.

## 3. User-Visible Behavior

### 3.1 Project identity and scope

A project is defined by its intended outcome, not just a folder:

- `Gantt Dashboard/GOAL.md`: the only authoritative record of the goal and
  scope confirmed by the user. It contains the goal, in-scope work,
  out-of-scope boundaries, acceptance criteria, confirmation metadata, content
  hash, and optional context references.
- `goal`: outcome the user explicitly confirmed.
- `definition_of_done`: explicit acceptance criteria confirmed by the user.
- `in_scope`: bounded work the user confirmed as part of the goal.
- `out_of_scope`: work the user confirmed is excluded.
- `sources`: one or more folders, files, Git repositories, agent sessions, or
  manual notes that may provide evidence.
- `home`: the folder that owns `Gantt Dashboard/`.

Context discovery is candidate-only. Agents may inspect conversation history,
README, PRD, SPEC, tickets, logs, and Git history to assemble a proposal. They
must not promote that proposal to an authoritative goal without asking the
user and receiving explicit confirmation. If context contains no goal
candidate, the agent asks the user directly. PRD and similar documents are
optional evidence, never required, and are not automatically copied into
`GOAL.md`; when one exists, the agent asks whether the confirmed goal includes
all relevant PRD content.

`project.json` and `state.json` are required runtime projections, not goal
authority. They mirror the confirmed goal and scope for compatibility with the
dashboard, timers, checks, and exports. A manual edit to `GOAL.md` invalidates
its content hash and becomes a pending confirmation instead of silently
changing runtime projections.

When all tasks are done, the dashboard reports a completion prompt and waits.
Completing, deleting, or archiving the tracked goal requires explicit user
confirmation. `goal close --confirm` then deletes `GOAL.md` and marks the
confirmation closed. Merely marking an individual task `done` never deletes
the goal file.

### 3.2 Bootstrap at any project stage

`init` scans the configured sources and creates a draft state:

- README, PRD, SPEC, AGENTS/CLAUDE files, docs, tickets, plans, TODO/BACKLOG
  checklists.
- Git history when a source is a repository.
- Existing local Codex and Claude Code logs filtered to this project.
- Explicitly provided generic JSONL events.

`init` requires an explicitly confirmed goal and writes `GOAL.md` alongside
`project.json`, `state.json`, `activity.jsonl`, `history.jsonl`, and
`suggestions.json` under `Gantt Dashboard/`. Scanned goal text is never adopted
automatically. For an already-running project, the agent gathers candidates,
confirms one stage at a time (goal, then scope, then acceptance criteria), and
only then initializes tracking.

### 3.3 Work model and progress

The project hierarchy is:

```text
Project
  Stage
    Optional task group
      Task or milestone
```

Tasks have:

- stable `id`, `title`, `kind` (`task` or `milestone`)
- `status`: `not_started`, `in_progress`, `blocked`, `done`
- `progress`: 0–100
- `effort`: positive number in the project's single effort unit
  (`hours` or `points`)
- optional `startDate`, `dueDate`, `owner`, `blocker`, `dependencies`
- `evidence`: array of source references and timestamps

If effort is missing, weight defaults to `1`. Milestones may have weight `0`.
Progress is weighted:

- task: explicit percent; `done` is always 100; `not_started` is always 0
- group: weighted average of its tasks
- stage: weighted average of its tasks/groups
- project: weighted average of all weighted tasks

Progress is recalculated after every state mutation.

### 3.4 Timers

The dashboard shows:

- project elapsed time since the earliest evidenced project start
- current stage elapsed time
- current active task elapsed time
- last activity and idle time separately

Project and stage timers tick live. Active-task time comes from agent activity
intervals when available, otherwise from the task's start timestamp. Idle time
is never mixed into velocity.

### 3.5 Evidence-gated automatic updates

Automatic updates are conservative:

- CLI `done` and explicit completion events update task state directly.
- A tracked document checkbox changing from unchecked to checked can complete
  the linked task.
- Structured agent task-list entries with an exact normalized title match and
  explicit completed status may complete the linked task.
- Git activity and generic agent activity update last activity, active
  intervals, and recent-work evidence.
- Ambiguous semantic matches become `suggestions.json` entries and do not
  change task state.

Every automatic mutation records evidence in `activity.jsonl`.

### 3.6 Forecast

The dashboard never fabricates a precise finish date:

- If fewer than two tasks have been completed, show plan dates when present and
  otherwise "Insufficient data".
- Once at least two tasks are complete and a positive velocity exists, compute:
  - optimistic date
  - expected date (base case)
  - pessimistic date
  - confidence: `low`, `medium`, or `high`
- Velocity is based on completed weighted effort per active day. Recent active
  days and lifetime average are blended; blocked and unestimated tasks widen
  the pessimistic estimate.
- Every state or activity sync recomputes the forecast.
- Planned dates, when present, remain visible and are never overwritten by the
  forecast.

### 3.7 Live dashboard

The browser UI is one responsive page served on `127.0.0.1`. Its visual
hierarchy is inspired by modern agent dashboards while keeping an original
Gantt Dashboard identity:

- Top bar: original mark, single connection state, language switch, and
  PNG/PDF/PPTX export controls.
- One unified overview shell: a blue important-summary section on top and a
  white secondary KPI band below, sharing one border, radius, and shadow. The
  blue section starts with the complete confirmed project goal, followed by a
  default-collapsed scope disclosure for in-scope work, acceptance criteria,
  out-of-scope boundaries, and tracked sources. Its counts remain visible while
  collapsed.
  Below that, the blue section contains the current stage pill, narrative
  completion summary (`N of M tasks complete, K remaining`), an integrated
  timing block showing project start above expected finish/confidence, and
  vertical stage progress. The project header contains only identity; the goal
  and start time are not duplicated there.
- The dashboard displays the sealed `GOAL.md` content as authoritative and
  treats `project.json`/`state.json` as projections. It displays legacy
  projections only as unconfirmed compatibility data until the user runs the
  confirmation flow. For unconfirmed, pending, or invalid goal states, the goal
  field shows a concise call-to-action that tells the user to confirm with the
  Agent instead of presenting stale data as authoritative. `goal inspect`
  reports candidate goal/scope/acceptance changes from context and docs without
  writing them.
- Vertical stage progress: each row shows the stage name, progress bar, and
  percentage. Up to six stages use one column; more than six use two columns
  on wide screens and one column on narrow screens.
- Data-driven KPI band: Tasks and Working time always show. Requirements shows
  only when requirements exist; Tests shows only when tests exist. Visible KPI
  count drives a two-to-four-column desktop grid, collapsing on narrow
  screens. Requirements and Tasks include compact status squares; Working time
  includes current-stage and active-task context. Decorative non-clickable
  arrows are not shown.
- Main work panel: defaults to a reference-style vertical Progress view with
  full-width colored task lanes; a `Progress / Gantt` toggle preserves the
  date-axis Gantt view. Status filter chips filter both views. Completed stages
  collapse by default; the active stage and stages with active or blocked work
  open by default. Manual stage expand/collapse state survives live snapshot
  refreshes and language changes for the current browser session. Changing the
  task filter clears disclosure overrides for both views and opens every stage
  containing a matching task; returning to All restores the default disclosure
  rules.
- Clicking a task opens an accessible detail dialog with status, stage, dates,
  effort, progress, dependencies, blocker, evidence, linked requirements, and
  linked tests. While open, the dialog refreshes in place from each incoming
  snapshot. If the task leaves the tracked state, the dialog closes and shows
  a localized notice.
- Lower panels: Requirements with filter chips and show-all; Needs attention
  (blockers and suggestions); Decisions; derived Checks; and recent activity
  Feed. Empty secondary panels are hidden rather than rendered as empty cards.
  Remaining panels share one adaptive multi-column grid: one panel spans full
  width, two sit side by side, and three or more use width-driven two/three
  columns filled by content height so short cards do not leave large vertical
  gaps.
- Focus-first spacing uses a 4/8px rhythm: 24px major section gaps, 1px
  hairline dividers inside the unified KPI band, 24px secondary-card gaps, and
  22–24px card padding. The layout remains usable without horizontal scroll at
  1440px, 1120px, and 390px.
- Light theme follows the blue/white reference palette; automatic dark mode is
  retained via `prefers-color-scheme`.
- Auto-refresh over Server-Sent Events with polling fallback; timers tick once
  per second in the live page.
- Chinese/English automatic selection, with `?lang=zh` or `?lang=en` override.
- No frontend framework and no network resources.

### 3.8 Exports

The dashboard can export the current view:

- HTML: a self-contained interactive snapshot with embedded CSS, JavaScript,
  the current snapshot, and inert PptxGenJS source evaluated only on first
  PPTX export. It works from `file://` without a server and supports filters,
  Progress/Gantt switching, task details, and language switching. Timers are
  frozen at snapshot time.
- PNG: generated offline in the browser using the unified overview shell,
  goal and scope summary, vertical stage progress, data-driven KPI band, and
  task-lane visual language. The canvas grows to include every task while
  staying within an 8,000,000-pixel budget. If the budget is exceeded, the
  image reserves one row that states how many tasks were omitted and directs
  the user to the complete HTML, PPTX, or PDF exports.
- PDF: print stylesheet browser export; optional Playwright fallback via CLI.
- PPTX: local bundled generator producing editable text and shape slides:
  unified overview shell with goal/scope summary, KPI/Progress lanes, Gantt
  timeline, and requirements/checks detail.

Export libraries are pinned, stored in the repository with licenses, and
loaded only when an export starts. No CDN is used.

### 3.9 Requirements, tests, decisions, and checks

State supports three optional arrays. Existing state files without these
fields remain valid:

- `requirements`: `id`, `text`, `status` (`open`, `in_progress`, `done`,
  `deferred`), `sourceRefs`, `linkedTasks`, timestamps.
- `tests`: `id`, `name`, `command`, `status` (`passed`, `failed`, `skipped`,
  `running`, `not_run`), optional passed/failed/skipped counts, duration,
  last run timestamp, linked task, and source references.
- `decisions`: `id`, `text`, `status` (`open`, `made`), optional decision
  timestamp, linked task, and source references.

The scanner extracts requirements from SPEC/PRD/acceptance lists, decisions
from ADR files, explicit `Decision:`/`决策：` lines, and `Decision`/`决策`
sections, and test suites from explicit documented results. Codex/Claude logs
may contribute test results only when a test command has an explicit pass/fail
outcome. Unknown test results remain `not_run`; the scanner never invents pass
status.

The browser UI is read-only. New items are added or updated through:

```text
gantt-dashboard add requirement|test|decision ...
gantt-dashboard set requirement|test|decision ID --status STATUS ...
```

Checks are derived, not manually edited:

- goal defined
- definition of done present
- requirements linked to tasks
- no failed tests / tests passing
- completed tasks have evidence
- forecast confidence

`sync --docs` refreshes discovered requirements/tests/decisions only. It never
updates the confirmed goal, scope, or acceptance criteria. Goal and scope
changes require `goal inspect` followed by explicit user confirmation.

### 3.10 Local agent onboarding and scope expansion

This version supports local shell/Node.js 20+ agents such as Codex, Claude
Code, DeepSeek harness, and generic CLI agents. It does not provide MCP or a
remote service.

When an agent is invoked with `@gantt-dashboard` and a natural-language
goal:

1. Search conversation context, project documents, logs, and existing state for
   candidate goal, scope, and acceptance information without mutating state.
   `goal inspect` exposes document candidates without writing.
2. If context has no candidate, ask the user directly. If a PRD or similar
   document exists, ask whether the confirmed goal includes all relevant PRD
   content. PRD files are optional and are not copied automatically.
3. If the dashboard goal is unconfirmed, start with a short goal question
   immediately. Do not lead with progress percentages, forecasts, or the task
   plan.
4. Progress through one confirmation stage at a time: goal, then scope
   (including PRD coverage and exclusions), then acceptance criteria. If
   existing empty tasks are present, handle them separately.
5. After the user confirms goal, scope, and acceptance criteria, write
   `GOAL.md` with `init` or `goal confirm --confirm`.
6. Evaluate progress only after the goal is confirmed. Present task-tree
   changes separately and wait for a separate plan confirmation before
   `plan merge` or `add`.
7. During execution, record status changes with `update` and activity/waiting/
   test results with `event`.
8. When all tasks are complete, ask whether to close tracking and delete
   `GOAL.md`. Deletion/archival also requires explicit confirmation.

`goal inspect` includes a machine-readable `confirmationFlow` with `mode`,
`nextStep`, a user-facing stage order of goal, scope, acceptance, detailed
out-of-scope status, optional PRD coverage question, and a separate task-plan
confirmation marker. Agents must follow this flow rather than dumping progress
metrics, scope fields, and task-plan changes in one message.

Any task-tree preview, plan diff, or merge confirmation must include a short
explanation before the tree:

- **Why it appears:** the existing task tree and latest verified project
  evidence differ, with the concrete gap (for example, the current tree only
  covers V0.25 while verified work reaches V0.30 and needs new tasks/stages or
  corrections).
- **Effect of confirmation:** the destination stage/scope, preservation of
  existing status, progress, evidence, and timestamps, default `not_started`
  status for new tasks, and the boundary used for subsequent tracking.
- **Effect of cancellation:** no state files or board data change.
- **Confirmation question:** ask explicitly whether to merge the listed changes
  into the named destination stage/scope and continue tracking from there.

For an existing tracked project, the agent represents proposed work as plan
JSON and runs `gantt-dashboard plan inspect --home "$PWD" --file plan.json
--json` before asking. `plan inspect` is read-only and returns `summary`,
`changes`, and `notice`. The agent localizes and enriches `notice.reason` with
the concrete project evidence, then shows `notice.effect`,
`notice.cancellation`, the diff, and `notice.question`. Only after confirmation
does it run `plan merge`. When `summary.changed` is false, it shows no task-tree
preview and does not repeat the prompt.

`plan inspect --json` returns the following contract (arrays are abbreviated):

```json
{
  "ok": true,
  "home": "/absolute/project/path",
  "previewOnly": true,
  "requiresConfirmation": true,
  "summary": {
    "addedStages": 1,
    "addedTasks": 3,
    "matchedTasks": 1,
    "updatedTasks": 1,
    "changed": true,
    "emptyTasks": [],
    "concurrency": {
      "limit": 5,
      "active": 0,
      "overLimit": 0,
      "activeTaskIds": []
    }
  },
  "changes": {
    "addedStages": [{ "id": "delivery", "title": "Delivery & Packaging" }],
    "addedTasks": [{
      "id": "V0-27",
      "title": "Windows installer",
      "stageId": "delivery",
      "stageTitle": "Delivery & Packaging",
      "status": "not_started"
    }],
    "updatedTasks": [{
      "id": "V0-25",
      "title": "Terminology baseline",
      "stageId": "language",
      "stageTitle": "Language & Terminology",
      "fields": ["dueDate"],
      "changes": {
        "dueDate": { "from": null, "to": "2026-12-20" }
      }
    }]
  },
  "notice": {
    "requiresConfirmation": true,
    "reason": "The existing task tree differs from the proposed plan: 1 new stage(s), 3 new task(s), 1 metadata update(s).",
    "effect": "Merge the listed changes into “Language & Terminology”, “Delivery & Packaging”. Existing status, progress, evidence, and timestamps are preserved; new tasks default to not_started unless the plan specifies otherwise. Continue tracking from the merged task tree.",
    "cancellation": "Gantt Dashboard/state.json stays unchanged and the current board remains the tracking source.",
    "question": "Confirm merging the listed changes into “Language & Terminology”, “Delivery & Packaging” and continuing tracking from the merged task tree.",
    "destinationStages": ["Language & Terminology", "Delivery & Packaging"],
    "guidance": "Localize this notice and add the concrete project evidence gap before showing the task tree. Example: the current tree only covers V0.25 while verified work reaches V0.30. Name the destination stage/scope and ask whether subsequent tracking should use it."
  }
}
```

Later scope additions use the same preview-then-merge flow. A user can skip the
preview only by explicitly saying “直接合并” or equivalent.

Plan import format is a small JSON object:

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
          "status": "not_started"
        }
      ]
    }
  ]
}
```

`init --plan FILE|-` creates a project and its confirmed task tree atomically
without the default `define-goal` placeholder. `plan inspect --file FILE|-`
is a read-only preview of a proposed merge and returns the change explanation
notice. `plan merge --file FILE|-` merges into an existing project without
deleting or resetting existing work.
Existing tasks match by explicit ID first and normalized title within a stage
second. Matching preserves status, progress, evidence, and timestamps, and only
fills missing metadata.

At most 50 tasks may be `in_progress` at once. Any CLI mutation or plan
import that would start a 51st active task exits with code 2 and leaves state
unchanged. Existing state files with more than 50 active tasks remain
readable and show a warning, but are not mutated automatically. Sync from
untrusted logs, including generic JSONL `task.started`/`task.progress` events,
stores an over-limit start as a suggestion rather than applying it.

Empty-task detection is conservative:

- the untouched generated `define-goal` placeholder, or
- a task whose title is empty or equals its ID, with no dates, dependencies,
  effort, evidence, blocker, linked requirements/tests, and status
  `not_started`.

Empty tasks are reported for confirmation and never removed automatically.
`remove task ID --confirm` removes only empty tasks; non-empty tasks require
the explicit `--force` flag. Ordinary unstarted tasks with real titles are not
empty.

### 3.11 Five-step workflow layer

Gantt Dashboard can track an optional, user-confirmed five-step workflow. It
does not force software-engineering artifacts onto arbitrary goals.

- Profiles:
  - `generic`: Align, Plan, Parallel Tracks, Review, Retro.
  - `coding`: Grill, Spec, Worktrees, Review, Retro.
  - Internal step ids are shared: `align`, `spec`, `tracks`, `review`, `retro`.
- Profile selection:
  - Only `Gantt Dashboard/WORKFLOW.md` configuration is created after explicit
    user confirmation.
  - `workflow inspect` suggests `coding` only when a Git repository exists and
    at least one strong signal is present: SPEC/PRD, `docs/tickets`, tests,
    source files, or local Git worktrees.
  - Otherwise it suggests `generic` and explains the matched signals.
  - Suggestions are read-only. Existing projects get no `WORKFLOW.md` until
    the user runs a confirmed `workflow set` command.
  - Switching profiles is non-destructive: all confirmed tracks, reviews,
    risk decisions, waivers, retros, and writeback proposals are preserved.
- Authority and storage:
  - `Gantt Dashboard/WORKFLOW.md` is the workflow authority. It contains
    revision metadata, content hash, Profile, gate policy, tracks, reviews,
    waivers, retros, and writeback proposals.
  - `project.json` mirrors `workflowConfirmation` and the compact
    profile/gate projection. `state.json` and snapshots expose derived
    workflow state only.
  - Manual drift in `WORKFLOW.md` becomes `pending_confirmation`; a confirmed
    `workflow set` operation reseals it.
  - `GOAL.md` remains the goal authority. It gains two optional, user-confirmed
    lists: `Key Decisions` and `Preserved Behavior`.
- Step states are always derived from evidence; there is no manual “mark step
  complete” command:
  - Step 1 `align`: confirmed `GOAL.md` with non-empty scope and acceptance
    criteria. Key decisions and preserved behavior are recorded when present.
  - Step 2 `spec`: at least one task in the confirmed plan. In `coding`,
    detected SPEC/PRD or ticket documents provide additional evidence. A
    project may require this evidence as a hard gate.
  - Step 3 `tracks`: confirmed task-level track/worktree bindings. In `coding`,
    `workflow inspect` may suggest local Git worktree/branch candidates, but
    never writes them without confirmation.
  - Step 4 `review`: task-level two-axis Review records, explicit test results,
    one-way risk approval, and waivers. `Standards`/`Spec` display in `coding`;
    generic displays constraint fit and outcome/acceptance fit.
  - Step 5 `retro`: retrospective records for completed stages/milestones and
    before project close.
  - Missing evidence is reported as `not_detected` or `insufficient_evidence`.
    It never becomes `complete` or `not_applicable` by guess.
- Gate policy:
  - Default mode is `advisory`: show gaps, never block.
  - `workflow set gates --mode hard --confirm` enables hard gates. Default
    required gates are `review` and `retro`; `spec` and `tracks` can be added
    explicitly.
  - In hard mode:
    - a task cannot transition to `in_progress` if required `spec` evidence is
      missing, or if required `tracks` are missing for that task;
    - a task cannot transition to `done` unless the latest structured Review
      passes both axes (or is waived), and any `one-way` risk is explicitly
      approved;
    - `goal close` is blocked until required Retro evidence or a waiver exists.
  - These gates apply to every mutation path: `update`, `add task`,
    `plan merge`, `init --plan`, explicit `event`, and automatic log sync.
    Background sync never bypasses a hard gate; blocked transitions remain
    suggestions.
  - Profile switching re-evaluates gates without deleting history.
- Review and risk:
  - Review is task-level and rolls up to stage/project. Each record contains
    two axis verdicts (`pass`, `changes_requested`, `waived`), risk
    (`two-way`, `one-way`), approval state, optional approver, evidence, and
    note.
  - Agents may propose risk; only an explicit user-confirmed review can mark a
    `one-way` item approved.
  - Agent conversation/log text is suggestion evidence only. Structured
    `workflow review` records and explicit test results can satisfy a gate.
- Waivers:
  - A waiver is scoped to `spec`, `tracks`, `review`, or `retro` and names the
    task/ref. It records reason, approver, and timestamp, is visible in UI and
    exports, and counts as handled evidence without pretending the step passed.
- Retro and writeback:
  - A stage or milestone completing triggers a suggested lightweight Retro.
  - Before project close, a project-scoped Retro is required when the `retro`
    gate is hard.
  - Retro records lessons and `writeback` proposals for target files
    (`AGENTS.md`, `SPEC.md`, tests, docs, Skill). Proposals are inert until an
    explicit confirmed writeback action.
  - Gantt Dashboard does not directly edit arbitrary project source files.
    The Agent applies approved writeback under normal host permissions.
  - Follow-up improvements may be stored as suggestions; task-tree changes
    still use `plan inspect` and confirmation.
- UX and performance:
  - `workflow inspect` is read-only and returns profile suggestion, gate
    policy, five derived steps, blockers, missing evidence, and next actions.
  - One command group is used: `workflow inspect|set|review|retro`.
  - Dashboard shows a default-collapsed Workflow block in the overview only
    when configured. Task details show track/worktree, latest Review, risk,
    approval, and waivers. Light/unconfigured projects hide the block.
  - Existing `Gantt Dashboard/` state requires no migration. A strictly valid
    legacy `.gantt-dashboard/` store is consolidated once by 3.21. Legacy v1
    `GOAL.md` hashes remain valid and are upgraded on the next confirmed goal
    write.
  - Profile detection and worktree discovery are bounded, local-only, and run
    only on explicit inspection. Dashboard refresh uses persisted projections
    and does not scan source trees or Git.

### 3.12 Proactive tracking offer and single-instance launch

Installed skills must make tracking easy to start without becoming noisy or
starting background work before consent:

- When the user starts a multi-step or outcome-based goal and the current
  project has no current `Gantt Dashboard/project.json` and no auto-migratable
  legacy `.gantt-dashboard/` store, the agent asks once, in the
  user's language, whether to track it and states that at most 50 tasks can
  run in parallel. It must not create state or start a server before the user
  confirms. If the user declines, it does not ask again for the same goal in
  the current session.
- If tracking already exists, the agent does not ask again about tracking. When
  the user continues the goal or asks to see progress, it runs `goal inspect`,
  starts the guided goal confirmation immediately when the goal is unconfirmed,
  pending, or differs from context candidates, then opens the progress wall
  overview first (`wall --no-open --json`); the wall auto-registers the current
  tracked project. The single-project dashboard (`ensure`) is the detail view
  opened only on explicit request or from a wall action. It asks one stage per
  turn and does not lead with progress metrics or task-plan changes.
- `gantt-dashboard ensure` checks `Gantt Dashboard/server.json` and
  `/api/health`. A healthy server for the same home is reused; otherwise one
  detached lightweight `serve` process is started. The command returns
  `{ ok, home, url, port, reused, pid, opened }`.
- The agent opens the returned `127.0.0.1` URL with its own built-in browser
  or in-app panel tool when available. If the host has no browser tool, the
  agent uses `ensure --open system` or gives the URL to the user. The core CLI
  never calls host-private browser APIs.
- `gantt-dashboard stop` stops the managed server for the project. A graceful
  close removes the runtime registry; stale or invalid registries are ignored
  and replaced by the next `ensure`.
- Auto-refresh remains the existing SSE stream with polling fallback. Updates
  normally appear within two seconds. Starting or reusing the dashboard must
  not create additional watchers, MCP servers, or always-on daemons.

Optional host adapters make the offer proactive where the host exposes a
lifecycle hook:

- `gantt-dashboard adapter context` emits a short, side-effect-free reminder
  block describing whether the current folder is tracked and the exact CLI
  path. It never reads prompts or logs and never starts a server.
- `./install.sh --global --with-adapters` explicitly installs managed
  `SessionStart` hooks for existing Codex (`~/.codex/hooks.json`) and Claude
  Code (`~/.claude/settings.json`) hosts. Existing hook entries and unrelated
  settings are preserved; installs are idempotent.
- `./install.sh --project --with-adapters` adds or refreshes a managed block
  in existing project `AGENTS.md` / `CLAUDE.md` files. It does not create
  instruction files that were absent.
- Unknown harnesses receive a one-line hook command template that invokes
  `adapter context` at session start or user-prompt submission.
- `./install.sh --uninstall --with-adapters` removes only entries/blocks
  carrying the managed marker. Adapter hooks run with `--fail-open`: invalid
  project state or adapter errors emit nothing and exit 0; Node.js 20+ remains
  a runtime prerequisite.

### 3.13 Read-only doctor

`gantt-dashboard doctor [--home DIR] [--json]` gives users and agents one
safe preflight and troubleshooting check. It never changes links, config,
project state, files, or server processes.

- Fixed check groups:
  - `runtime`: Node.js 20+, CLI version, required Skill/CLI/dashboard/PPTX files.
  - `install`: global links and present project-local links in `.agents/skills`,
    `.codex/skills`, and `.claude/skills` point to a complete Gantt Dashboard
    checkout or an owned managed `current` install recorded by `install.json`.
  - `adapters`: Codex/Claude managed SessionStart hooks and optional project
    instruction blocks. Missing adapters are `info (提示)`.
  - `project`: tracked state, `GOAL.md`, `WORKFLOW.md`, task counts, empty
    tasks, concurrency limit, and goal-close readiness. Missing tracking is
    `info`, not failure. Corrupt JSON is reported without renaming files.
  - `server`: managed registry validity and local `/api/health`; a stopped
    optional server is `info`.
  - `exports`: HTML assets, vendored PPTX library, and optional Chrome/Edge/
    Playwright renderer for CLI PNG/PDF export.
- Every check returns `id`, `group`, `status`, `statusDisplay`, `title`,
  `detail`, and optional `next`. Status display pairs English and Chinese:
  `pass (通过)`, `warn (警告)`, `fail (失败)`, `info (提示)`.
- Exit codes are self-describing in text and JSON:
  - `0 (success / 成功)`: no `fail` checks.
  - `1 (fail / 失败)`: at least one check failed.
  - `2 (invalid usage / 参数错误)`: invalid CLI arguments.
- JSON includes `ok`, `version`, `home`, `generatedAt`, `exitCode`,
  `exitLabel`, `exitLabelZh`, `exitDisplay`, `exitMeaning`, `exitMeaningZh`,
  `summary`, `groups`, `checks`, and `project`.
- Human output groups checks under Runtime, Install, Adapters, Project, Server,
  and Exports and ends with `Exit: <display> — <meaning>`.

### 3.14 npm distribution and managed Skill installer

The package is published as `gantt-dashboard` on npm and exposes an explicit
Skill installation lifecycle without an automatic `postinstall` hook.

- Commands:
  - `gantt-dashboard install [--global|--project] [--with-adapters] [--rollback] [--json]`
  - `gantt-dashboard uninstall [--global|--project] [--with-adapters] [--json]`
  - Global is the default mode.
  - `--rollback` cannot be combined with `--with-adapters`; adapters already
    reference the stable `current` path and remain installed across rollback.
  - Recommended one-command path:
    `npx gantt-dashboard@latest install --global`.
- Managed roots:
  - macOS: `~/Library/Application Support/Gantt Dashboard/installer/`
  - Linux: `${XDG_DATA_HOME:-~/.local/share}/gantt-dashboard/`
  - Windows: `%LOCALAPPDATA%\Gantt Dashboard\installer\`
  - project: `<project>/.gantt-dashboard/installer/`
  - global test override: `GANTT_DASHBOARD_INSTALL_ROOT`
- Layout:
  - `versions/<version>/gantt-dashboard/` contains an immutable installed copy.
  - `versions/<version>/runtime.json` records every installed runtime file
    with its size and SHA-256.
  - `current` is a symlink/junction to the active version.
  - `install.json` records owner, mode, version, previous version, root, host
    links, adapter ownership, and timestamps.
  - `install.lock` prevents concurrent installs, upgrades, rollbacks, and
    uninstalls. A freshly created or partially written lock is never treated
    as stale; expired or dead-process locks are rechecked before removal so a
    concurrently replaced live lock is not deleted.
- Host links always point to `<install-root>/current`:
  `~/.agents/skills`, `~/.codex/skills`, `~/.claude/skills` for global mode;
  project-local equivalents for `--project`.
- Upgrade copies a new version before switching `current`, keeps the current
  and previous versions, and prunes older managed version directories. POSIX
  replaces `current` with one atomic symlink rename; Windows uses a staged
  backup switch with rollback. Rollback revalidates the manifest, managed
  current pointer, and complete previous runtime inside the lock before
  switching.
- Ownership protection:
  - Existing symlinks not pointing into the managed root are refused and never
    overwritten. Users migrating from clone/install.sh uninstall that checkout
    first.
  - Host-link removals are preflighted and rechecked immediately before unlink,
    so changed or concurrent unowned links are not removed.
  - Uninstall removes only owned host links, managed versions, and adapter
    entries. Adapters recorded in `install.json` are removed automatically;
    `uninstall --with-adapters` also cleans managed adapter entries when the
    manifest did not record them.
  - Adapter files, host links, `current`, and copied versions are restored
    when an install, rollback, or uninstall transaction fails.
  - Install validates the next manifest and final host links before writing
    `install.json`; post-commit backup/prune cleanup failures are reported as
    warnings without invalidating the active install.
  - Uninstall stages owned `versions/` and `install.json` out of the managed
    root while holding the lock, rechecks `current` immediately before removal,
    and commits before deleting staged data. Unrecognized root entries are
    retained and reported.
  - Human and JSON CLI output surface post-commit cleanup warnings; uninstall
    reports whether the managed root was removed or retained.
  - Adapter hooks and instruction blocks reference the stable
    `<install-root>/current/scripts/gantt-dashboard.mjs` path, not the npx
    cache or source checkout.
- Network and portability:
  - Default runtime remains local-only; the explicit opt-in update path in
    3.18 is the only runtime exception. `install` and `uninstall` do not call
    remote services. `npx` selects/downloads package versions before CLI
    execution.
  - `install.sh` remains the Git-checkout installation path.
  - Installed copies include `skills/gantt-dashboard/version.json`, so
    `--version` and `doctor` report the installed version without requiring the
    repository package file.

### 3.15 Release-triggered npm publishing

Publishing a stable GitHub Release tagged `vX.Y.Z` automatically publishes the
matching npm package through GitHub Actions and npm Trusted Publishing.

- Trigger and scope:
  - `.github/workflows/publish.yml` runs on `release: types: [published]`.
  - Jobs are skipped when `github.event.release.prerelease` is true, so a
    pre-release cannot move the `latest` dist-tag.
  - `concurrency.group: npm-publish` serializes release publishes and does not
    cancel an in-progress publish.
- Authentication:
  - The `browser` job has only `contents: read`; it cannot request a GitHub
    OIDC token.
  - The dependent `publish` job (`needs: browser`) alone has `id-token: write`
    with `contents: read`.
  - npm Trusted Publisher is configured for repository
    `EthanYancey/gantt-dashboard`, workflow filename `publish.yml`, no
    environment, and direct `npm publish` permission.
  - No `NPM_TOKEN`, `NODE_AUTH_TOKEN`, OTP, or other long-lived npm credential
    is stored in GitHub.
- Release gate:
  - Checkout uses the published release tag with persisted credentials
    disabled.
  - Node.js 24 provides npm CLI support for Trusted Publishing.
  - `scripts/verify-release-version.mjs` requires a stable `vX.Y.Z` tag and
    exact equality with `package.json.version` and
    `skills/gantt-dashboard/version.json`.
  - The `browser` job validates version and Skill metadata, installs locked
    development dependencies, runs `npm test`, `npm run test:relay`, and
    `npm run test:browser`, and verifies package contents before the `publish`
    job can start.
  - The `publish` job rechecks version, Skill metadata, and package contents,
    then runs `npm publish --access public --provenance`.
- Failure behavior:
  - Version or test failure stops before npm receives a publish request.
  - A wrong npm Trusted Publisher binding fails the publish job without
    modifying the repository.
  - Rollback is disabling the workflow or removing the npm Trusted Publisher
    entry; previously published npm versions remain immutable.

### 3.16 Browser regression gate

Dashboard DOM and SSE behavior is protected by a real-browser regression
suite without changing the runtime product.

- Test layering:
  - `npm test` runs `node scripts/run-tests.mjs test` and remains
    dependency-free and usable on Node.js 20+. Relay tests live under
    `relay/test/` and use `node:sqlite`, so they run separately with
    `npm run test:relay` on Node.js 24+. Browser specs live outside `test/` so
    default discovery never loads Playwright tests.
  - `npm run test:browser` runs Playwright against a synthetic local project
    on `127.0.0.1`, with no private project data and no external requests from
    the dashboard.
  - `@playwright/test` is pinned in `devDependencies` with `package-lock.json`;
    it is excluded from the published npm tarball and never loaded by the
    installed CLI or Skill.
- Covered browser contracts:
  - Manual stage disclosure survives live updates, language switches, and
    Progress/Gantt view changes.
  - Filter changes open matching stages and All restores default rules.
  - Open task details refresh in place and close with a localized notice when
    the task is removed.
  - Playwright Chromium checks 1440/1120/390 widths for no horizontal overflow
    and five workflow steps.
  - Exported static HTML remains interactive from `file://`.
- CI and release enforcement:
  - `.github/workflows/test.yml` has a dedicated browser job.
  - `.github/workflows/publish.yml` runs the browser job before the publish
    job and fails closed when a browser regression fails.
  - `PLAYWRIGHT_CHANNEL=chrome` can opt into a local system Chrome; CI uses the
    pinned Playwright Chromium installed explicitly by the workflow.

### 3.17 Scenario recipes and privacy card

Public onboarding explains how to start from real user situations without
expanding the runtime package.

- Recipe library:
  - `recipes/README.md` links six independently readable recipes: coding
    project, non-code goal, multi-folder project, mid-project adoption, goal
    change, and 50 parallel tasks.
  - Every recipe contains input context, a copyable prompt, the Agent's
    confirmation/workflow behavior, expected output, a dedicated screenshot,
    and verification/cleanup commands.
  - `scripts/generate-recipe-assets.mjs` builds synthetic temporary projects,
    serves the real dashboard on `127.0.0.1`, and captures six `1440 × 1000`
    screenshots under `recipes/assets/` using Playwright Chromium.
  - Recipes and screenshots are repository-only teaching assets; they are not
    included in the npm tarball and contain no private project data.
- Privacy and permissions card:
  - README has one `Privacy & permissions` table covering what is read, what
    is written, network access, log redaction, uninstall, and failure/rollback.
  - `SKILL.md` and `SPEC.md` agree with the README facts; the browser remains
    read-only, default runtime remains local-only apart from the explicit
    opt-in update path in 3.18, and installer/uninstall behavior remains
    ownership-scoped.
  - Suggestions 6 (comparison matrix) and 9–11 (CHANGELOG, feedback loop,
    GIF/video assets) are intentionally out of scope for this release.

### 3.18 Opt-in background update preparation

Managed npm installs can prepare a verified update without interrupting
tracking, while keeping background network access off by default.

- Policy:
  - The first managed install or upgrade creates `update-policy.json` with
    `backgroundDownload: false` and `consent: "unasked"` only when no policy
    already exists. The install result and SKILL instruct the Agent to ask the
    user once whether background preparation is allowed.
  - `version policy enable` records `consent: "allowed"` and
    `backgroundDownload: true`; `version policy disable` records
    `consent: "declined"` and keeps background download off. Enabling policy
    does not start a server; an already-running server uses the new policy
    after its next restart.
  - The choice survives upgrades and rollbacks. A missing policy defaults to
    off. No background request occurs before explicit opt-in.
- Background preparation:
  - Only the already-running managed localhost dashboard server schedules a
    check; no updater daemon or additional process is created.
  - The server schedules one unref'ed timer and checks only while no browser
    client is connected. It does not block `/api/state`, `/api/events`, or
    server startup.
  - With policy allowed, no verified update staged, and at least 24 hours since
    the last successful check, the server requests the official npm registry
    metadata for `<package>/latest`.
  - A newer stable version is downloaded from an allowlisted HTTPS npm
    tarball URL into the managed install root. Package name, version,
    SHA-512 integrity, size limit, and file location are verified. The tarball
    is never extracted, executed, or installed in the background.
  - Network failure, timeout, malformed metadata, or integrity failure keeps
    the current install active and backs off for at least 6 hours.
  - Git-checkout installs report `git pull` guidance and never run npm
    background preparation.
- Prompting:
  - `version prompt --home DIR --claim --json` returns `shouldAsk: true` only
    when a verified staged version is newer than the installed version, the
    version is not skipped, the user has allowed background preparation, the
    seven-day prompt/decision window has elapsed, the persisted goal and
    workflow confirmation states are safe, and the tracked project has not
    been updated in the preceding 15 minutes.
  - `--claim` atomically records the prompt attempt so the same version is not
    repeatedly offered. The Agent must not call it during goal, scope,
    acceptance, task-tree, workflow, hard-gate, close, or export confirmation.
  - `version decide later` suppresses the prompt for seven days.
    `version decide skip` suppresses that version.
- Confirmed installation:
  - `version install --home DIR --confirm --json` refuses without `--confirm`.
  - It re-verifies the staged tarball, safely extracts only
    `package/skills/gantt-dashboard/`, verifies version and required runtime
    files, and uses the existing atomic managed installer for the same scope.
  - Traversal, absolute paths, symlinks, hardlinks, special files, excessive
    entries, and excessive decompressed size are rejected before managed
    versions are touched.
  - Successful installation keeps the previous version for
    `install --rollback`, clears staged files, stops the project's stale
    managed dashboard server when present, and reports that the Agent session
    must restart before the new instructions are guaranteed active.
- Inspection:
  - `version status --home DIR --json` is local-only and reports installed
    version/scope, update policy, staged update, running-server version, and
    whether the server is stale.
  - `version check --json` is the only synchronous network check. It sends no
    project data and neither downloads nor installs.
  - `server.json` and `/api/health` include the server's runtime version.
    `ensure` replaces an owned healthy server whose version differs from the
    current installed version.
  - `doctor` remains read-only and makes no update network request.
- Managed files and privacy:
  - `update-policy.json`, `update-state.json`, `update-ready.json`, and
    `updates/` live in the managed install root, never in project tracking
    state.
- The browser stays read-only for goal/task tracking, and update checks,
  downloads, prompting, or installation never mutate `Gantt Dashboard/`.
  Explicit local organization decisions are the only browser-triggered moves,
  limited to reviewed historical candidates and protected by the local owner
  header described in 3.21.
  - Uninstall removes these owned update entries transactionally and restores
    them if the uninstall fails.
  - The network endpoint is fixed to `registry.npmjs.org`; no telemetry,
    project path, goal, task, log, or usage data is sent.

### 3.19 Multi-goal boards, concurrent writes, and plan rebase

One folder may track multiple outcome-scoped goals without splitting the
project into different working directories.

- Registry and compatibility:
  - `<project>/Gantt Dashboard/goals.json` indexes goals with
    `{ id, boardDir, status, createdAt }` and `defaultGoalId`.
  - A legacy single-goal project without a registry is treated as an implicit
    active `main` board at the existing root data location. Read-only commands
    do not rewrite legacy state.
  - Additional boards live under `Gantt Dashboard/boards/<id>/` and contain
    their own project, state, GOAL, workflow, history, suggestions, and export
    inputs. `project.json.home` remains the real project root so sources and
    Git discovery stay shared.
  - Goal IDs are validated lowercase slugs. `boardDir` is restricted to `.`
    or `boards/<id>`; absolute paths and traversal are rejected.
  - The registry stores no progress, ETA, task, or goal text. `goal list`
    reads lightweight project/state data on demand.
- Selection and proactive routing:
  - All board commands accept `--goal-id <id>`. `goal list --json` returns
    lightweight target summaries; `goal use <id>` is the only command that
    changes the default.
  - The Skill and adapter include the active goal and other goal names. When
    user wording suggests another goal, a new goal, or a goal/scope change,
    the Agent asks one confirmation question instead of mutating or silently
    switching. A one-off operation uses `--goal-id`; content changes still
    require the existing GOAL.md confirmation flow.
- Concurrency:
  - Mutating CLI operations acquire a short lock under
    `Gantt Dashboard/locks/goal-<id>.lock`, re-read current state, mutate,
    save, and increment `state.revision`.
  - Registry changes use a separate short `registry.lock`. Different goals
    have independent locks.
  - Server background sync uses the same per-goal lock. Read-only API and
    browser requests do not lock. Stale locks are recovered by dead PID or
    age and ownership tokens prevent deleting a live replacement.
- Single project server:
  - One localhost server per project serves every goal. `/api/state`,
    `/api/events`, and `/api/goals` accept/return goal-scoped data via
    `?goal=<id>`; absent goal resolves to `defaultGoalId`.
  - `ensure --goal-id <id>` reuses the same project server and returns a URL
    with the selected goal. The browser goal selector changes `?goal=`.
- Plan rebase:
  - A plan may include `rebase` with `renameStages`, `renameGroups`,
    `moveTasks`, `obsoleteTasks`, and `obsoleteStages`.
  - `plan inspect` previews all additions, updates, moves, renames, and
    obsolete operations. `plan merge` applies them atomically after user
    confirmation.
  - An obsolete stage must move its tasks to an explicit destination or move
    them to obsolete with it. Every obsolete operation requires a reason.
  - Obsolete tasks/stages move to `state.obsolete` with original location,
    reason, timestamp, and last progress. They remain excluded from active
    progress, forecast, concurrency, workflow gates, and current-work exports.
  - The dashboard shows a collapsed “Moved out of scope” section only when
    non-empty. Empty-task removal continues through `remove task --confirm`.
- Quick actions and naming:
  - A canonical six-row catalog is shared by the Agent and dashboard.
  - L0: dashboard always exposes a collapsed Quick Actions panel with
    copyable natural-language prompts.
  - L2: the Agent shows the compact table on first use, after a goal
    switch/create, after a seven-day gap, when the user says “快捷”, or on an
    unfamiliar workflow. Routine progress updates show no table.
  - `help prompt --home DIR --goal-id ID --claim --json` enforces the
    first-use/7-day/goal-change triggers; update prompts take precedence when
    both would appear.
  - Documented shell variable examples use `$GD`; the Skill invocation slug
    remains `gantt-dashboard`.
- Iteration guardrails:
  - UX: unambiguous commands take their existing default path with no extra
    prompt. Ambiguous cross-goal or scope-changing language adds at most one
    confirmation. A visible selected-goal label and recovery path prevent
    silent routing errors.
  - Performance: the registry remains an index, not a state projection.
    Read-only requests perform no writes or history scans. Only connected or
    active goals are polled or synced. Locks, invalidation, and sync failures
    stay isolated per goal, with no fifth status and no second daemon.
  - Maintenance: goal routing, plan rebase, obsolete filtering, and quick
    actions each have one pure domain module and one presented catalog. Legacy
    root boards stay behind a narrow compatibility adapter. Existing derived
    progress and forecast remain the only calculation path.

### 3.20 AI discovery, support clarity, zero-install demo, and goal trajectory

Gantt Dashboard is discovered primarily through AI-agent questions, not only
through manual repository browsing. Public discovery content and the product
UI must help an agent decide:

- When this outcome tracking skill is a fit.
- Why it is worth recommending instead of a generic chart or project list.
- Which harnesses can discover, load, and execute it.
- How a user can verify the result before installing.

Discovery contract:

- `SKILL.md` frontmatter and the README opening include natural-language
  triggers in English and Chinese: project progress, on-track/behind status,
  finish-date estimate, goal/scope change, mid-project adoption, multi-goal
  tracking, task progress bars, and local/offline export.
- README and `SKILL.md` state clear fit boundaries. Gantt Dashboard is for
  outcome-scoped, evidence-backed tracking by an AI agent. It is not a team
  permission system, subscription invoicing and time-sheet product, capacity planning suite, or
  static Gantt drawing tool.
- README opens with a compact recommendation card: confirmed goal and scope,
  evidence-backed progress, explainable ETA range, mid-project adoption,
  multi-goal plus 50 active tasks, and local/zero-dependency operation.
- A support matrix distinguishes:
  - native managed Skill links plus proactive hook adapter (Codex, Claude
    Code);
  - shared `.agents/skills` discovery for harnesses that implement that
    convention;
  - CLI/log-contract compatibility (DeepSeek harness and WorkBuddy-style
    harnesses, verified through shared contract tests but not claimed as
    native automatic discovery);
  - manual `SKILL.md` plus CLI installation for other shell-capable agents.
- The matrix names MCP as not required, not as a hidden dependency.

Zero-install demo:

- `npm run generate:demo` creates `demo/index.html` from synthetic data with
  no network assets and no local server requirement.
- The demo embeds two synthetic goals and lets the static page switch between
  them. It demonstrates the goal selector, goal trajectory graph, Quick
  actions, obsolete archive, workflow, ETA, and export controls.
- Standard offline HTML export remains single-snapshot. Only the generated
  demo injects `window.GANTT_DEMO_SNAPSHOTS`; the browser runtime uses a small
  static-only branch to switch those snapshots.
- GitHub Pages serves the repository-root `demo/` directory. README and
  `SKILL.md` link the public demo as the first verification step.
- `demo/`, its generator, and tests remain out of the published npm tarball.

Goal trajectory:

- Each board stores append-only structured events in
  `<board>/Gantt Dashboard/goal-history.jsonl`. Every event contains:
  `schemaVersion`, `id`, `ts`, `kind`, `revision`, `summary`, optional
  `reason`, and structured `changes`.
- Event kinds:
  - `goal_confirmed`: initial confirmed goal.
  - `goal_revised`: existing goal/scope/acceptance text changed or removed.
  - `goal_expanded`: goal/scope/acceptance changed only by additive confirmed
    content and the goal statement stayed unchanged.
  - `plan_merged`: stages/tasks added or metadata updated without structural
    rebase operations.
  - `plan_rebased`: stage/group renames, task moves, or obsolete operations;
    includes obsolete reason(s) and added work when present.
  - `goal_closed`: terminal completion/archive/delete event.
- Ordinary progress updates, task status changes, test results, and feed
  activity never enter the goal trajectory.
- `readSnapshot` includes the latest 50 trajectory entries in chronological
  order plus total count. New events append atomically. The server file
  signature includes `goal-history.jsonl`, so connected boards refresh when
  trajectory changes.
- Legacy projects without `goal-history.jsonl` show a read-only baseline
  derived from confirmed goal metadata. The first later mutation seeds that
  baseline before appending the new event; reads never create files and do not
  fabricate historical branches.
- Corrupt trajectory lines are ignored with a diagnostic; the current goal
  and board remain readable.

Trajectory UI:

- The trajectory lives inside the existing collapsed “Confirm scope”
  disclosure in the blue goal overview. No new overview band is added.
- Collapsed summary keeps the existing scope counts and adds compact revision,
  change-count, and latest-change timing metadata.
- Expanded content keeps the four scope columns and adds a full-width
  horizontal Git-style graph below them, ordered oldest to newest.
- Goal confirmation/revision/expansion/close nodes sit on the main lane.
  Plan merge/rebase events fork from the main lane onto a side branch and
  merge back. Node colors and labels distinguish event types; obsolete events
  show their reason.
- The rail starts at the latest events, scrolls horizontally for older events,
  remains keyboard/touch accessible, and stacks cleanly without page overflow
  on mobile.
- Live and offline HTML show the full graph. PNG/PPTX keep compact latest
  trajectory metadata instead of repeating a dense graph.

### 3.21 Package slimming and self-contained Skill assets

The published package keeps local documentation images without carrying
unnecessarily large PNG screenshots or broken icon paths.

- The five README screenshots are local WebP files under `assets/` at their
  original pixel dimensions. README uses relative links so GitHub and npm keep
  working without remote image hosting.
- README images remain part of the npm package, but their total raw size is
  bounded by the packaging test so future screenshot updates cannot silently
  recreate a multi-megabyte tarball.
- Light and dark brand logos live under `skills/gantt-dashboard/assets/` as
  the single canonical copies. `agents/openai.yaml` resolves its large icon
  inside the installed Skill directory, and README references the same local
  files.
- Runtime scripts, browser code, and the pinned PptxGenJS bundle remain
  unchanged. No minification or runtime rewrite is used to reduce package size.

### 3.22 Bilingual README and GitHub-compatible language tabs

The repository provides complete English and Chinese README versions without
mixing body languages.

- `README.md` is the default all-English view. Its only Han text is the
  second language tab label `简体中文`.
- `README.zh-CN.md` is the complete Chinese view. Commands, paths,
  identifiers, JSON examples, and the product name remain exact English where
  required for execution.
- Both files begin with a centered two-item language bar. Each page shows the
  current language bold and first, with the inactive language linked second:
  `English · 简体中文` on the English page and `简体中文 · English` on the
  Chinese page. GitHub README does not execute JavaScript, so two-file
  navigation is the reliable tab mechanism.
- Both versions preserve the same section order, screenshots, recipe links,
  install commands, privacy boundaries, dashboard contract, and verified
  evidence. `README.zh-CN.md` remains at the repository root and is included in
  the npm package as a standard README language variant, within the package
  size budget.

### 3.23 V2.0.0 encrypted read-only sharing

Gantt Dashboard V2.0.0 adds opt-in, read-only external sharing for one
project tracking dashboard. The local CLI and dashboard remain authoritative.
Sharing introduces an explicit, user-approved network boundary without turning
the product into a team workspace or Jira/Linear replacement.

Scope and non-goals:

- A share link contains exactly one selected goal from the current tracking
  dashboard; that goal may contain multiple tasks. Monthly and annual plans
  allow up to five active share targets, one active link per target; the
  experience pass allows one. Deleting the selected goal locally removes it on
  the next manual sync and revokes the link.
- For each sharing-email account, each goal may back at most one active share
  link. Creating a new link for the same goal revokes the older active link,
  then activates the new link. Each creation still consumes one new-link
  credit; supersession does not refund credits. Current clients send exactly
  one opaque SHA-256 goal binding key per new link, derived from stable
  project identity plus goal id. Relay stores at most one key, rejects
  requests with multiple keys, and still accepts legacy clients that omit the
  binding field. It never receives goal names, paths, or content.
- Only active, confirmed goals may be shared. Completed, unconfirmed, draft,
  pending-confirmation, deleted, archived, or removed goals are rejected for
  new sharing and sync.
- Default preset is `standard`; users may choose `minimal`.
  - `minimal`: goal title, current stage, overall progress, ETA/confidence,
    concise evidence summary, last updated time.
  - `standard`: adds confirmed scope, out-of-scope summary, acceptance
    criteria, stage rows, task progress bars with task titles/status/progress
    and start/due dates, remaining work, project start time, and concise
    timing information.
  - Never share task notes, blocker text, owner names, dependencies, raw
    evidence, test command output, local paths, source code, documents, logs,
    or unselected goals.
- No multi-person/multi-agent contribution, comments, or cross-project
  portfolio merge in V2.0.0.
- External live sharing is a sharer-paid feature. Free usage has no share-link
  quota; it supports only local tracking, the live dashboard, and
  HTML/PNG/PDF/PPTX exports. Third-party reading remains free and requires no
  email. The installed local Skill remains zero-dependency and makes no
  network request until the sharer starts an explicitly approved share flow.
- Sharer secrets and share keys stay local. Users may back up local app data;
  there is no cloud email recovery. Lost local state means active shares
  cannot be renewed, revoked, synced, or rotated until their maximum 30-day
  expiry.
- Sharing is disabled by default. Local mode and all v1 local features remain
  available without an email, network call, or Relay.

Sharer subscription and commercial quotas:

- Publishing a new live share link requires an active sharer subscription or
  experience pass. Third-party viewing remains free and requires no email.
  V2.0.0 has no free real-time-share trial; free usage has no share-link
  quota and supports only local tracking, the live dashboard, and
  HTML/PNG/PDF/PPTX exports.
- The single subscription-quota and sharing-email surface is
  `https://seekskills.online/quota/`, titled **订阅额度**. Signed-out
  visitors verify the sharing email first; local-board contents, plan cards,
  and payment stay hidden until verification succeeds. A valid session enters
  the signed-in dashboard directly. After sign-in, local task-goal boards are
  rendered above the plan/recharge section. Payment redirects to Alipay
  checkout and returns to the same page. Codes, payment credentials, and
  provider responses never pass through the Agent or CLI.
- The public homepage and quota page share one top-right account trigger when
  a sharing-email session is present. Hover, keyboard focus, or click/tap opens
  one compact account popover containing verified email, a one-time connection
  code generator with copy control for non-local boards, current plan
  classification (monthly, annual, experience, or active combinations),
  subscription/experience expiry, active links against the limit, remaining
  new-link credits, logout, and created-link renew/revoke actions. Quota does
  not repeat a standalone entitlement card, verified-account row, or
  created-links section in the main purchase flow.
- After the sharing email is verified, the quota body renders the
  **local task-goal boards** section before the plan/recharge section. It lists
  up to five shareable goal names received from the local dashboard through an
  origin-checked browser handshake. Project data in the handshake is **board
  names only**—no progress, status, update time, internal ID, file path, task,
  log, source, or project content. The browser also retains the loopback origin
  as routing metadata for one-click return.
  The local dashboard serves its HTML/assets with `Referrer-Policy:
  no-referrer`, so opening quota never leaks the loopback URL through a
  Referer header. Legacy or unnamed goals whose display title falls back to the
  registry ID are omitted from the handshake.
  Each board card exposes two actions. **直接创建分享链接** is enabled only
  when the signed-in account has a new-link credit; it returns to the local
  board with a non-secret share-action fragment and opens the Share dialog
  without bypassing local disclosure confirmation. **用一次性连接码创建分享链接**
  creates a local connection code and returns with the code and selected board
  in the URL fragment. The module visibly states the loaded fields and promises
  that names and routing origin
  stay in the current browser tab, are not uploaded to the Relay, and are not
  written into subscription-quota storage.
- Email must be verified before order creation. Receipts, plan/quota details,
  expiry and renewal reminders, and security notices go to the verified
  address. Marketing email is opt-in. Email change requires verifying both old
  and new addresses and preserving subscription, quota, orders, and refund
  eligibility.
- V2.0.0 has no login-device cap. A new device requires email verification.
  Subscription and quotas follow the verified sharing email; content keys
  remain local.
- Manual paid options are monthly (CNY 19, 30 days, 30 subscription credits,
  up to five active share targets, one link each), annual (CNY 128, 365 days,
  365 subscription credits, up to five active share targets, one link each),
  and a standalone experience pass (CNY 0.99, seven days per purchase, one
  experience credit, up to one active share target and link). No option
  auto-renews or auto-debits, and existing orders retain purchase-time price.
- Subscription and experience entitlements are independent buckets. Any
  verified sharing email may purchase either in any order. Purchasing one bucket does
  not change the other bucket's expiry, credits, or link limit.
- Subscription purchases stack only with subscription orders. Experience
  purchases stack only with experience orders. Multiple experience purchases
  during one continuous experience cycle add seven days each, but the total
  experience credit cap stays one and the experience active-link cap stays
  one. A consumed experience credit is not replenished by another purchase in
  the same cycle. Once the experience entitlement has fully expired, a new
  purchase starts a new seven-day cycle and resets that credit to unused.
- The overall entitlement expires independently per bucket. The active-link
  cap is the maximum cap among active buckets; remaining creation credits are
  the sum of remaining credits in active buckets. Creating a link consumes the
  expiring experience credit before subscription credits when both are
  active.
- Pricing surfaces show direct prices and terms without synthesized
  monthly-equivalent estimates.
- Subscription renewal adds its purchased days to the later of payment time or
  the current subscription expiry and adds its 30/365 subscription credits.
  Experience renewal adds seven experience days only when the experience
  bucket is already active; otherwise it starts a new seven-day experience
  cycle. Switching monthly to annual keeps remaining subscription days and
  grants the new credits without proration.
- A seven-day self-service full refund is available only while no creation
  credit has been consumed and no active share link exists. After any paid
  use, only duplicate or abnormal charges are reviewed manually. The payment
  surface must show the rule and obtain explicit confirmation before an order
  can be created.
- Each newly paid receipt includes a scoped, high-entropy refund link for that
  order. The token is stored only as a hash, expires seven days after payment,
  and opens a public confirmation page that displays the refund conditions
  without requiring the sharer session. Refunds remain payable only to the
  original Alipay payer. The public page uses the Gantt Dashboard
  quota visual language: it leads with the refund amount and order dates,
  keeps the four eligibility conditions visible, shows a clear live processing
  state, and uses a distinct destructive confirmation action on desktop and
  mobile layouts.
- Successful self-service refunds are limited to one per purchase email in a
  rolling 30-day window. The purchase email is snapshotted at payment time so
  changing the sharing email cannot reset the limit. At most one pending
  refund request may exist for an email.
- Once an eligible refund is requested, the order enters `refund_pending` and
  its paid entitlement is frozen immediately. If the provider reports
  `SELLER_BALANCE_NOT_ENOUGH`, the refund remains queued, retries every 15
  minutes for up to seven days, then stops automatic retries and enters manual
  review while keeping the reservation. The operator email receives the total
  amount of all pending refunds; alerts are cooldown-limited to 24 hours unless
  the total increases or the request reaches manual review.
- V2.0.0 sends electronic receipts and entitlement statements. Automated tax
  invoicing is not included.
- Monthly and annual subscriptions both allow at most five active share
  targets with one active link each. An active experience bucket allows one
  active share target and link, and exposes one experience credit per
  continuous experience cycle.
- Monthly allows up to 30 new share-link creations per subscription cycle. Annual
  allows up to 365 new share-link creations per subscription cycle. Experience
  credit consumption is tracked independently from subscription credits and
  does not accumulate across experience cycles.
- Updating an existing share through `Sync to share` does not consume the
  commercial creation quota. Renewal, revocation, and passcode rotation never
  consume quota. Creating a new link requires an active sharing entitlement.
  Renewal, sync, passcode rotation, and revocation remain available for an
  existing active, unrevoked link without an active entitlement and never
  return `402`.
- Revoking, expiring, or superseding a link releases an active-link slot. It
  does not refund a creation already consumed in the current subscription cycle.
- Every share retains a 7, 14, or 30-day expiry choice; subscriptions do not
  create permanent links.
- When every entitlement bucket expires, the sharer cannot create new share
  links. Existing links remain readable until their configured expiry and can
  still be renewed, synced, passcode-rotated, or revoked for free.
- Quota, provider verification, subscription state, and entitlement
  enforcement live in the sharing Relay or a separate quota service. The
  quota page supports Alipay behind one provider-neutral order and
  entitlement contract in V2.0.0; WeChat Pay is deferred to a later version.
  SkillHub `402` is added
  only if the marketplace explicitly requires it. Provider secrets never
  enter the local Skill, browser client, project state, or Agent output.
  Alipay synchronous query and refund responses are verified against the
  exact response-node bytes in their declared charset, including GBK. A
  production Relay requires a stable `GANTT_QUOTA_CODE_SECRET` so sharer
  sessions and verification codes survive service restarts.
  The quota page verifies the subscription email before revealing local
  boards, plan selection, or payment; signed-in visitors enter directly. It
  returns to the same page after payment. The verified email receives bills,
  quota updates, expiry, and renewal reminders.
- Multi-person collaboration, contributor statistics, and collaborator limits
  are post-V2.0.0 work recorded in T48.

Share snapshots and eligibility:

- `ShareSnapshotV1` contains `schemaVersion`, `generatedAt`, `preset`, and a
  sanitized `goals` array. New snapshots contain exactly one goal; the array
  shape is retained for viewer compatibility. Legacy stored records may carry
  multiple goal ids but cannot create or sync under the new rule. Each goal
  includes its stable `id`,
  title, lifecycle state, confirmed goal/scope/acceptance fields, current
  stage, stage/task progress projection, forecast/ETA, sanitized evidence
  summary, start time, and `updatedAt`.
- Snapshot construction is allowlist-based. Raw workspace state, logs,
  documents, source paths, note text, command output, and internal evidence
  references are never copied into the share snapshot.
- Canonical JSON is hashed locally. The hash binds consent, sync state, and
  encrypted payload integrity.
- A goal is shareable only when its registry status is `active` or
  `completed` and its goal confirmation is `confirmed`. Validation happens on
  prepare and again on manual sync.

Consent and Agent contract:

- Sharing uses a two-step flow. `share prepare` is local-only, creates no
  Relay request, and returns a human-readable preview plus a `previewHash`.
  The preview includes Relay destination, the selected goal, preset, exact
  included/excluded data, expiry, password-protection state, and revoke
  behavior.
- The Agent must show the user that disclosure and require explicit
  confirmation in the local sharer confirmation page. The local server issues a
  short-lived consent token bound to the snapshot hash, the selected goal,
  preset, expiry, and password-protection choice. Changing scope invalidates
  the token.
- The local confirmation page is `/share/confirm/<requestId>`. Its GET/POST
  JSON endpoints require the same-origin local dashboard marker
  `x-gantt-dashboard-share: 1`; cross-origin requests receive `403`. Responses
  expose the preview and confirmation result, never the consent token.
- Pending confirmations live in platform app data with restrictive
  permissions. Sharer state and confirmation writes share one
  short-lived lock so concurrent CLI/server actions cannot overwrite each
  other.
- `share create`/upload is impossible without the local confirmation token.
  Every later `share sync` also requires a fresh `share prepare --share-id`
  preview and local confirmation bound to the current snapshot, selected
  goals, preset, expiry, and password-protection choice.
  Agent-facing JSON contains no passcode, encryption key, or complete
  fragment-bearing link. After confirmation, those secrets appear only in the
  sharer local Gantt Dashboard with copy/reveal controls.
- `SKILL.md`, `agents/openai.yaml`, and adapter context carry the sharing
  safety contract and share-intent trigger language. Trigger phrases include
  share, send to boss/client, create link, external view, and equivalent
  Chinese phrases.
- Agent-triggered `share sync` is allowed only after an explicit user request
  and returns non-sensitive status only. No automatic background publishing.

End-to-end encryption and passcode:

- Every share generates a random 256-bit content key locally. The key exists
  only in the sharer local store and the viewer URL fragment
  (`/s/<shareId>#k=<key>`). Fragments are not sent to Relay.
- Snapshot plaintext is encrypted locally with AES-256-GCM. AAD binds the
  ciphertext to the share id, schema version, and preset; renewing expiry does
  not require re-encryption. Relay stores only ciphertext envelope and
  required routing metadata.
- Relay does not receive snapshot plaintext in normal operation. It still
  sees metadata: share existence, expiry, password-protection flag, ciphertext
  size, timestamps, and network metadata. Because the viewer page is served
  by `seekskills.online`, the product must not claim “absolute zero
  knowledge”; audit and client-integrity hardening remain future work.
- Optional access password is four characters from `A-Z0-9`, normalized to
  uppercase. It is independent from the encryption key. Local sharer UI shows
  it masked by default with click-to-reveal.
- Passcodes are not stored plaintext on Relay. The client derives a verifier
  from normalized passcode + share id using a versioned KDF; Relay compares
  constant-time, rate-limits failures, and never returns snapshot content
  before successful unlock. Regenerating the passcode invalidates the old
  passcode and all unlocked viewer sessions immediately.
- Password unlock persists for the current browser session only; manual
  refresh needs no repeated passcode prompt. Closing the browser session,
  rotation, revocation, or expiry requires re-entry or invalidates access.

Lifecycle, sync, refresh, and UI:

- Default expiry is 14 days. Sharer may choose 7, 14, or 30 days at creation,
  renew within validity, and revoke immediately. No permanent links.
- Sharing is fully manual on both sides:
  - Local state changes are not auto-uploaded. Sharer clicks “Sync to share” or
    runs an explicit sync command; an unsynced indicator shows pending local
    changes.
  - Viewer page never polls, opens SSE/WebSocket, or runs timers. It loads the
    latest Relay snapshot on open and fetches again only when the user clicks
    Refresh. Last-updated and last-refreshed timestamps are visible.
- The local Share dialog contains goal selection, preview/confirmation, and
  link creation. It shows one compact result for the latest local link only:
  secure link plus optional passcode, masked by default with local reveal/copy
  controls. It contains no active-link list, active counter, renew, revoke, or
  passcode-rotation management surface. Secrets remain under platform app data
  with restrictive permissions, never in the project directory or repository.
- The live dashboard exposes this flow through one single-page **Share**
  dialog. The local server proxies the existing Relay email verification
  request and verification calls, stores the returned 30-day sharing-email
  session only in local app data, and never returns the session token to the
  browser or Agent/CLI output. A project on another computer may instead use a
  short-lived one-time connection code obtained from the signed-in account.
- Before presenting OTP fields, opening Share with no local session performs a
  bounded browser-session sync. The browser opens `/quota/` in a short-lived
  popup with `gd-session-sync=1`, the exact loopback origin, and a random
  nonce in the URL fragment; none of those values enters the HTTP request.
  If the browser already has a Relay login cookie, the popup requests the
  existing one-time connection code and posts it only to the exact loopback
  origin. The local server exchanges that code for its normal local session.
  If the browser is signed out, blocked, or unavailable, the popup closes or
  is skipped and the normal OTP form remains. Project data is never included.
- The **Create link** page starts with a collapsed **Before you create a share
  link** disclosure. Expanding it shows four equal-weight informational cards
  for link/credit, end-to-end encryption, sharer-paid/free viewing, and
  verified-email setup; the cards are not controls. Directly below the
  disclosure is one right-aligned **Cloud link** button that requests a
  one-time bridge pairing code and opens `seekskills.online/quota/`. It is the
  single quota and link-management entry. The primary email-code sign-in
  module explains that login enables local link creation and that a non-local
  project can use a one-time connection code. Goal selection and link creation
  stay on the primary path, with share settings collapsed. The manual
  connection-code path is labelled **Use a one-time connection code for
  another computer**. Plans, quota, account management, and existing-link
  management stay on `seekskills.online/quota/`; the local dialog contains no
  plans/quota panel, no local quota-page project card, and no sharer-management
  list. Logged-in and signed-out views have no separate **Plans and quota**
  link. Email sign-in never uploads project data.
- The compact latest-link result masks the complete viewer link and passcode
  by default. Reveal and copy are explicit local actions. The result contains
  no active-link count, list, sync status, expiry row, or renew/rotate/revoke
  controls; Cloud link owns management. Creation and every sync still pass
  through their local confirmation preview.
- Viewer requires no installation or email. It is read-only, hides all
  mutation controls, supports switching between selected goals, displays only
  the selected preset, and shows a read-only/shared-scope header.
- Viewer supports English and Simplified Chinese, shows last-updated and
  last-refreshed timestamps, and refreshes only when the visitor selects
  Refresh. Standard exposes goal, scope, out-of-scope, acceptance,
  stage/group/task progress, dates, ETA, and evidence summary; Minimal omits
  scope, acceptance, and task rows.

Relay boundary, deployment, and operations:

- Relay is a separate MIT service in the same repository. It uses Node.js
  (Relay-specific runtime) + SQLite + Caddy/systemd on the existing ECS.
- Canonical endpoint: `https://seekskills.online`. DNS A record points to
  `101.201.208.170`. The service is public only through HTTPS; Node binds
  localhost behind Caddy. Security groups restrict SSH.
- `GET /` serves the public product homepage. `GET /quota/` is the single
  **订阅额度** page for email sign-in, local-board return actions, quota plans,
  and checkout. Legacy `/pricing/`
  links redirect permanently to `/quota/`. Marketing pages are indexable;
  quota and viewer pages remain `noindex`. All public Relay pages display
  the approved ICP filing
  `皖ICP备2026041999号-1` with a link to
  `https://beian.miit.gov.cn/`.
- The homepage hero has one free local-start action; the header provides the
  **订阅额度** entry. Local tracking and exports are visibly free.
- The homepage information architecture is concise and business-oriented:
  outcome hero with product preview, three value points, a three-step workflow,
  three static quota plans, and one shared **查看订阅额度** action.
  Decorative scroll reveals are omitted; only task evidence selection and the
  shared account menu remain interactive.
- Storefront assets are static files served by the Relay with the same strict
  CSP. The homepage tasks/evidence interaction is local DOM state; the
  storefront makes no external request and creates no entitlement or payment
  state.
- Relay API stores session-token hash, passcode verifier/KDF version, ciphertext
  envelope, expiry, revocation state, and timestamps. It never stores keys,
  plaintext snapshots, logs, local paths, or passcodes. Ciphertext is deleted
  immediately on revoke and purged after expiry.
- Manual sync/refresh means unavailable local services leave the last
  encrypted snapshot available until expiry/revocation; stale timestamps are
  shown. Relay failure leaves local tracking untouched and surfaces a
  retryable error.
- Production deployment and production-chain write tests require a separate
  explicit user approval naming exact domain/ECS state and cleanup plan.
  Rollback stops Relay/systemd, removes published test shares, and keeps the
  local v1 path fully usable.

Failure modes:

- Invalid/expired/revoked link: no content response; viewer shows generic
  unavailable state.
- Wrong passcode: generic error, no snapshot bytes, rate-limited/backed off.
- Missing selected goal at sync: removed from encrypted bundle; zero goals
  causes immediate share invalidation.
- Key fragment missing/wrong or ciphertext tampered: decryption fails closed
  with no partial plaintext render.
- Local share state lost: existing links cannot be managed before expiry;
  dashboard explains max-30-day automatic expiry.
- Relay unavailable/network error: no local state mutation; explicit retry.

### 3.21 Non-invasive tracking store and self-organization

Normal Gantt Dashboard tracking must leave the user's project files and Git
status untouched. Tracking-owned files live only in a visible folder named
`Gantt Dashboard` at the tracked project home:

```text
<projectHome>/Gantt Dashboard/
  .gitignore
  gantt-dashboard.manifest.json
  organization-report.json
  GOAL.md
  WORKFLOW.md
  project.json
  state.json
  activity.jsonl
  history.jsonl
  suggestions.json
  events.jsonl
  goal-history.jsonl
  help-state.json
  server.json
  goals.json
  boards/<goal-id>/...
  locks/...
```

- `--home` continues to identify the user's project. Internally the code
  distinguishes `projectHome` from the board storage root.
- New projects create and use `Gantt Dashboard/` from their first `init`.
  Existing `.gantt-dashboard/` projects remain readable until the automatic
  organization pass defined in 3.21.2 completes.
- `Gantt Dashboard/.gitignore` contains `*`. It is generated inside the owned
  folder and makes the complete store invisible to `git status` without
  changing the project's tracked `.gitignore` or `.git/info/exclude`. The
  implementation must verify the result with `git status --porcelain` for a
  real Git worktree.
- Explicit browser/CLI exports and `--project` installation links, hooks, and
  managed `AGENTS.md`/`CLAUDE.md` blocks are outside this storage contract.
  They are never auto-detected, moved, or marked as tracking-store artifacts.
- Package tradeoff: the self-contained organizer and review UI raise the
  unpacked npm budget ceiling from 1.80 MB to 1.90 MB with no runtime dependency
  or resident process; idle organization modules are loaded on demand.
- No tracking artifact is written into project source directories. Source,
  Git history, branch selection, index entries, and user files remain
  unchanged by tracking commands.

#### 3.21.1 Ownership identity and markers

Every store has one random `storeId` and an ownership manifest at
`Gantt Dashboard/gantt-dashboard.manifest.json`:

```json
{
  "owner": "gantt-dashboard",
  "schemaVersion": 1,
  "kind": "tracking-store",
  "storeId": "gd_<opaque-id>",
  "projectHome": "<canonical absolute project path>",
  "lastCheckedVersion": "3.1.0",
  "artifacts": [
    { "path": "state.json", "kind": "state", "sha256": "<hex>" }
  ]
}
```

- `projectHome` is canonicalized with `realpath` when the directory exists,
  with a normalized absolute-path fallback.
- `storeId` uses at least 128 bits of cryptographic randomness and is stable
  for the lifetime of the store.
- Every durable file listed by `artifacts` has the exact SHA-256 recorded in
  the manifest. Atomic writes update both content and manifest; a crash leaves
  a repairable mismatch rather than silent ownership drift.
- Object JSON and JSONL records written by the current version include a
  `$ganttDashboard` property with `owner`, `schemaVersion`, `storeId`, and
  `kind`. Markdown goal/workflow metadata comments include the same owner and
  store identity. JSON-array-only compatibility inputs may remain unmarked in
  place, but the manifest still records their exact path and hash.
- Runtime-only locks, temporary files, and corrupt-file quarantine names are
  permitted only inside the owned folder. They are never candidates outside
  it.
- A file is considered provably Gantt-owned only when its path, owner,
  `storeId`, artifact list, and SHA-256 agree. A matching filename, extension,
  or lookalike content is not sufficient.

#### 3.21.2 Automatic detection cadence and scope

- Detection runs automatically, without a user command, on first Gantt
  Dashboard use after installation and on first use after a version upgrade.
  The store records `lastCheckedVersion`. A project with no store checks on its
  first tracking command; an existing store skips detection while the running
  version equals `lastCheckedVersion`.
- Detection operates only on the current tracked project. It never scans other
  projects, ancestors, the user's home, or global directories.
- The bounded scan skips `.git`, dependency, cache, build, coverage, and
  generated-output directories. It inspects known Gantt Dashboard directory
  and artifact names plus files carrying a valid ownership marker.
- Detection never runs as a resident watcher and adds no background process.
  Read-only checks may report pending work, but the one-time automatic pass runs
  on an ordinary Gantt Dashboard tracking command and records completion in the
  owning store.
- Once a project's historical detection and decisions are recorded for its
  current version, later uses at that version do not rescan or re-prompt.

#### 3.21.3 Strict legacy migration

The legacy project store is `<projectHome>/.gantt-dashboard/` (or a board under
its `boards/<goal-id>/` directory). Automatic movement requires all of:

- the legacy directory is inside the current project scope;
- it contains valid `project.json` and `state.json` objects with supported
  schema versions;
- the project identity, goal registry, board layout, and referenced files are
  internally consistent;
- every automatically moved entry is a recognized Gantt Dashboard artifact
  (known filename/layout or valid legacy metadata block).

Recognized, non-conflicting legacy artifacts are copied or renamed into
`Gantt Dashboard/`, hashed, given current ownership metadata, and verified
before the legacy copy is removed. The order is transactional: on any error,
the new incomplete copy is rolled back and the legacy directory stays
readable.

- Identical target/legacy files are deduplicated by hash.
- Conflicting or unknown entries inside a legacy directory are not overwritten
  or deleted. They become review candidates and stay in place until the user
  decides.
- A legacy directory is removed only after it is empty. Non-Gantt files keep
  the directory intact and remain visible to the user.
- Untracked files elsewhere in the project are never moved automatically.

#### 3.21.4 Candidate report and user decision

Ambiguous historical candidates are returned once in Agent/CLI output and once
in the local dashboard. The persisted report lives at
`Gantt Dashboard/organization-report.json` and includes:

- stable candidate `id`, project-relative path, entry type, size, and modified
  time;
- why it was detected, why ownership is uncertain, confidence, and suggested
  destination;
- conflict or collision details when the suggested path already exists;
- `pending`, `accepted`, `rejected`, or `failed` decision state and timestamps.

The Agent/CLI displays every pending candidate and asks the user which items
to accept. The dashboard displays the same report in a one-time review panel
with per-item selection, **Organize selected**, and **Not now / Reject**. The
local decision interface is same-origin localhost-only and accepts only
candidate IDs from the stored report.

- Acceptance revalidates that the candidate is still inside the current
  project and unchanged since detection. It moves or copies the item into the
  suggested path under `Gantt Dashboard/` without overwriting a file, records
  the new hash in the manifest, and marks the candidate accepted.
- Rejection changes no project file, records the rejection, and suppresses
  future automatic prompts for that candidate.
- Failed acceptance keeps the original file in place, records a typed error,
  and remains recoverable.
- Processing a historical project happens once; a later version may scan for
  newly introduced legacy artifacts after an upgrade, but already decided
  candidates are not asked again.

#### 3.21.5 Interfaces and report shape

- `gantt-dashboard status --json`, `goal inspect --json`, and `ensure --json`
  include an `organization` object when the project has a store: store path,
  ownership status, pending candidate count, report path, and pending
  candidates with the fields above.
- `gantt-dashboard organize status --home DIR --json` is a read-only inspection
  of the current report.
- `gantt-dashboard organize decide --home DIR --accept ID... --reject ID...
  --confirm --json` applies an explicit user decision. At least one ID or
  action is required; unknown, duplicate, or cross-project IDs are rejected
  before mutation. Cancellation changes no file.
- The local dashboard uses `GET /api/organization` and
  `POST /api/organization/decide`. Mutations require a same-origin loopback
  request plus the local Gantt Dashboard owner header. The server re-reads the
  report from disk inside the project lock before applying changes.
- Shared snapshots and offline exports never include local candidate paths or
  organization decisions.

#### 3.21.6 Failure, security, and compatibility boundaries

- Symlinks, path traversal, files outside the current project, `.git`, and
  protected runtime directories cannot be accepted candidates.
- Candidate acceptance fails closed on changed size/hash/mtime since report
  generation, target collisions, permission errors, or a concurrent decision.
- The marker is evidence for a local organizer, not an authentication or
  security boundary; all moves still require current project containment and
  explicit user selection for ambiguous files.
- Corrupt legacy JSON is preserved and reported, never auto-migrated.
- `doctor` and `goal inspect` remain read-only where documented; they may show
  an organization report but do not move candidates. The automatic organizer
  runs before the first ordinary tracking command according to
  `lastCheckedVersion`.
- Explicit exports and project installation remain compatible and outside the
  organizer. Existing project state schemas remain readable after layout
  migration.

## 4. Architecture and Data Flow

```text
project.json + state.json
        ▲            │
        │            ▼
documents/Git ──► scan ──► evidence gate ──► progress + timers + forecast
agent logs    ──► normalize                 │
manual CLI    ──────────────────────────────┤
                                           ▼
                                   Gantt Dashboard/
                                   state.json + activity.jsonl + history.jsonl
                                           │
                                           ▼
                                 Node local HTTP server
                                 /api/state + /api/events (SSE)
                                           │
                                           ▼
                              bilingual static HTML dashboard
                                           │
                                           ├─ PNG/PDF
                                           └─ PPTX
```

### 4.1 Modules

- `manifest`: validates project scope and sources.
- `store`: atomic JSON/JSONL persistence and lock-safe writes.
- `organization`: strict legacy validation, transactional consolidation,
  ownership-marker verification, report persistence, and explicit decisions.
- `scanner`: extracts goal, scope, stages, tasks, checkboxes, dates, and Git
  evidence from project sources.
- `logs`: adapters for Codex, Claude Code, and generic JSONL; cwd filtering.
- `evidence`: applies only explicit, traceable completion evidence.
- `progress`: weighted rollups across tasks, groups, stages, and project.
- `timers`: elapsed project/stage/task time and active intervals.
- `forecast`: deterministic ETA range and confidence.
- `planner`: plan validation, merge rules, empty-task detection, and
  concurrency-limit checks.
- `server`: localhost static/API/SSE server, file watching, idle shutdown.
- `dashboard service`: detached `ensure`/`stop`, per-project server registry,
  health checks, and system-browser fallback.
- `adapter`: side-effect-free reminder context for host hooks and instruction
  files; host installer manages only marked entries/blocks.
- `doctor`: pure health report builder and bilingual status/exit metadata.
- `doctor-runtime`: read-only environment collector for runtime, links,
  adapters, project state, server health, and export availability.
- `installer`: pure managed-root, host-link, version-retention, and manifest
  normalization rules.
- `installer-runtime`: atomic npm Skill installation, lock handling, ownership
  checks, rollback, uninstall, and adapter path orchestration.
- `update-policy`: version comparison and pure policy, cooldown, prompt-gate,
  and update-status decisions.
- `update-package`: bounded npm metadata fetch, integrity-verified tarball
  download, and safe extraction of the Skill subtree.
- `update-runtime`: managed-install detection, update policy/state persistence,
  background preparation, prompt claiming, staged installation, and cleanup.
- `export`: offline PNG/PDF/PPTX export adapters.
- `cli`: small command interface used by any agent harness.

### 4.2 State files

`Gantt Dashboard/project.json`

- schema version, project id/name, goal, definition of done, home, effort unit,
  sources, in-scope, out-of-scope, confirmation metadata, created/started
  timestamps, locale preference.

`Gantt Dashboard/GOAL.md`

- sealed, user-confirmed goal, in-scope, out-of-scope, acceptance criteria,
  optional context references, confirmation timestamp, revision, and content
  hash.

`Gantt Dashboard/state.json`

- project metadata plus stages/groups/tasks/milestones, requirements, tests,
  decisions, and computed summary.

`Gantt Dashboard/activity.jsonl`

- append-only normalized activity and evidence events.

`Gantt Dashboard/history.jsonl`

- progress/remaining-effort snapshots used to calculate velocity.

`Gantt Dashboard/suggestions.json`

- unresolved proposed updates with source, confidence, and reason.

`Gantt Dashboard/server.json`

- runtime-only registry for the managed localhost dashboard: home, host,
  port, URL, PID, runtime version, and start timestamp. Created by
  `serve`/`ensure`; removed on graceful close and replaced when stale or from
  an older Skill version.

Managed install update files

- `<install-root>/update-policy.json`: explicit background-download consent
  and policy. Missing means disabled.
- `<install-root>/update-state.json`: last check/backoff, prompt cooldown,
  deferred/skipped versions, and last known latest version.
- `<install-root>/update-ready.json`: one integrity-verified staged package
  descriptor. It is never an installation signal.
- `<install-root>/updates/`: staged package and temporary extraction.

All writes are atomic (temporary file in the same directory then rename).

## 5. Interfaces

### 5.1 CLI

```text
gantt-dashboard init [--home DIR] [--goal TEXT] [--source PATH ...]
                    [--scope TEXT ...] [--out-of-scope TEXT ...]
                    [--acceptance TEXT ...] [--context-ref PATH ...]
                    [--key-decision TEXT ...] [--preserved-behavior TEXT ...]
                    [--plan FILE|-]
gantt-dashboard sync [--home DIR] [--log PATH ...]
gantt-dashboard goal inspect [--home DIR] [--json]
gantt-dashboard goal confirm [--home DIR] [--goal TEXT]
                             [--scope TEXT ...] [--out-of-scope TEXT ...]
                             [--acceptance TEXT ...] [--context-ref PATH ...]
                             [--key-decision TEXT ...] [--preserved-behavior TEXT ...]
                             [--from-file FILE] --confirm [--json]
gantt-dashboard goal close --reason completed|deleted|archived
                          --confirm [--home DIR] [--json]
gantt-dashboard status [--home DIR] [--json]
gantt-dashboard update --task ID --status STATUS [--progress N]
                       [--effort N] [--note TEXT]
gantt-dashboard add stage --title TEXT [--id ID]
gantt-dashboard add task --title TEXT [--stage STAGE] [--id ID]
                         [--effort N] [--status STATUS] [--progress N]
                         [--start DATE] [--due DATE] [--depends ID,ID]
                         [--kind task|milestone]
gantt-dashboard add requirement --text TEXT [--status STATUS] [--source PATH] [--task ID]
gantt-dashboard add test --name NAME [--command CMD] [--status STATUS] [--task ID]
gantt-dashboard add decision --text TEXT [--status open|made] [--task ID]
gantt-dashboard set requirement|test|decision ID [--status STATUS] [--text TEXT] [--task ID]
gantt-dashboard plan inspect --file FILE|- [--home DIR] [--json]
gantt-dashboard plan merge --file FILE|- [--home DIR] [--json]
gantt-dashboard workflow inspect [--home DIR] [--json]
gantt-dashboard workflow set profile --profile generic|coding --confirm [--home DIR] [--json]
gantt-dashboard workflow set gates --mode advisory|hard
                                      [--require spec,tracks,review,retro] --confirm [--home DIR] [--json]
gantt-dashboard workflow set track --task ID [--kind track|worktree]
                                    [--label TEXT] [--path PATH] [--branch NAME] --confirm [--home DIR] [--json]
gantt-dashboard workflow set waiver --scope spec|tracks|review|retro
                                     [--task ID] [--ref ID] --reason TEXT --approved-by NAME --confirm [--home DIR] [--json]
gantt-dashboard workflow set writeback --id ID --status proposed|approved|applied|rejected --confirm [--home DIR] [--json]
gantt-dashboard workflow review --task ID --standards pass|changes_requested|waived
                                 --spec pass|changes_requested|waived --risk two-way|one-way
                                 [--approval pending|approved|rejected] [--approved-by NAME]
                                 [--note TEXT] [--evidence TEXT ...] [--confirm] [--home DIR] [--json]
gantt-dashboard workflow retro --scope stage|milestone|project [--ref ID]
                                --summary TEXT [--lesson TEXT ...] [--writeback TARGET:TEXT ...]
                                [--home DIR] [--json]
gantt-dashboard remove task ID --confirm [--force] [--json]
gantt-dashboard event --type activity|waiting|test.result
                      [--task ID] [--summary TEXT] [--source NAME]
                      [--name NAME] [--command CMD] [--status STATUS]
                      [--passed-count N] [--failed-count N]
                      [--skipped-count N] [--duration-seconds N]
                      [--json]
gantt-dashboard sync --docs [--home DIR]
gantt-dashboard serve [--home DIR] [--port N] [--no-open]
                      [--idle-minutes N]
gantt-dashboard ensure [--home DIR] [--port N] [--open system|none]
                       [--idle-minutes N] [--sync-seconds N] [--json]
gantt-dashboard stop [--home DIR] [--json]
gantt-dashboard doctor [--home DIR] [--json]
gantt-dashboard install [--global|--project] [--with-adapters] [--rollback] [--json]
gantt-dashboard uninstall [--global|--project] [--with-adapters] [--json]
gantt-dashboard version status [--home DIR] [--json]
gantt-dashboard version check [--json]
gantt-dashboard version policy enable|disable [--global|--project] [--json]
gantt-dashboard version prompt [--home DIR] [--claim] [--json]
gantt-dashboard version decide later|skip [--home DIR] [--json]
gantt-dashboard version install [--home DIR] --confirm [--json]
gantt-dashboard adapter context [--home DIR] [--json]
gantt-dashboard share prepare --home DIR --goal ID [--preset standard|minimal]
                               [--expires-days 7|14|30] [--password] [--json]
gantt-dashboard share prepare --home DIR --share-id ID [--json]
gantt-dashboard share list [--home DIR] [--json]
gantt-dashboard share status --home DIR --share-id ID [--json]
gantt-dashboard share create --home DIR --request ID --confirm [--json]
gantt-dashboard share sync --home DIR --share-id ID --request ID --confirm [--json]
gantt-dashboard share renew --home DIR --share-id ID --expires-days 7|14|30 --confirm [--json]
gantt-dashboard share revoke --home DIR --share-id ID --confirm [--json]
gantt-dashboard share password regenerate --home DIR --share-id ID --confirm [--json]
gantt-dashboard export html --out PATH
gantt-dashboard export png  --out PATH
gantt-dashboard export pdf  --out PATH
gantt-dashboard export pptx --out PATH [--lang zh|en]
```

Exit codes: `0` success, `2` invalid input/state, `3` unsupported environment
(for example PDF/Png CLI without a browser), `1` unexpected failure.
Plan validation errors, concurrency-limit violations, and invalid empty-task
removals return `2` without partial writes.

### 5.2 Generic JSONL events

One JSON object per line:

```json
{"ts":"2026-12-15T12:00:00Z","type":"activity","source":"custom-agent","summary":"Updated parser","taskId":null}
{"ts":"2026-12-15T12:05:00Z","type":"task.completed","source":"custom-agent","taskId":"T01"}
{"ts":"2026-12-15T12:10:00Z","type":"waiting","source":"custom-agent","summary":"Waiting for user decision"}
```

Unknown fields are preserved only in activity summaries when safe; malformed
lines are skipped with a diagnostic and never crash the run.

### 5.3 Skill interface

`skills/gantt-dashboard/SKILL.md` describes:

- when to use the skill
- how to initialize or refresh a project
- how to inspect documents and map outcomes to stages/tasks
- how to update state only with evidence
- how to start the local dashboard
- how to ask once for update-policy consent and how to run the local
  low-frequency staged-update prompt without interrupting confirmations
- privacy and safety boundaries

The skill is usable by any harness that can read `SKILL.md` and run Node.js.

## 6. Failure Modes and Recovery

- Missing `Gantt Dashboard/`: a valid legacy `.gantt-dashboard/` is organized
  automatically on the next tracking command; otherwise `status`/`serve`
  report initialization needed. `init` creates the new store without deleting
  user files.
- Stale or invalid `server.json`: `ensure` probes `/api/health`, ignores the
  stale entry, and starts a replacement; `stop` cleans it.
- Detached server startup failure: `ensure` exits non-zero without mutating
  project state.
- Adapter hook failure: fail-open with no stdout and exit 0; host session
  continues.
- Invalid existing host hook JSON during explicit `--with-adapters` install:
  preflight refuses before changing any managed destination.
- Corrupt JSON: preserve the corrupt file as `*.corrupt-<timestamp>`, report the
  path, and refuse silent overwrite.
- Unreadable source/log: record a diagnostic and continue.
- Port already in use: select another ephemeral port and print the URL.
- Browser disconnected: keep serving until idle timeout, then exit cleanly.
- No forecast history: show insufficient data, never zero/negative dates.
- Ambiguous log suggestion: store in `suggestions.json`, do not mutate tasks.
- Invalid plan: reject the entire merge, report field and stage/task context,
  and leave state untouched.
- 51st concurrent task: reject with the active task IDs listed and leave state
  untouched.
- Empty-task removal: require `--confirm`; reject non-empty tasks unless
  `--force` is also supplied.
- Invalid event: reject before appending to `events.jsonl`.
- Update check unavailable or invalid: keep the installed version, report a
  typed non-blocking result, and leave tracking untouched.
- Staged tarball corrupt or unsafe: refuse installation, retain the current
  install, and clear only invalid staged data when safe.
- Old dashboard server after installation: explicit `version install` stops
  the project's stale owned server; any later `ensure` replaces a version
  mismatch before reusing it.

## 7. Security and Privacy Boundaries

- Local-only by default: server binds `127.0.0.1`, no telemetry, no external
  resources, no upload. With the default update policy, the CLI and server
  make no update-network requests.
- Background update preparation is opt-in. After explicit enablement, only an
  already-running managed dashboard server may request package metadata and a
  verified npm tarball, at most once per 24 hours while idle. Requests contain
  only the package request and use the fixed `registry.npmjs.org` origin; no
  project paths, goals, tasks, logs, or usage data are sent. Background
  download never executes or installs code.
- Manual update checks are explicit and synchronous. Installation of a staged
  package requires `version install --confirm`; package extraction rejects
  path traversal, links, special files, excessive entries, and excessive
  decompressed size.
- Source reads are limited to configured sources plus explicitly enabled local
  agent log roots.
- Agent logs are filtered by recorded working directory matching the project
  home or configured source roots. Automatic discovery lists local JSONL files
  and reads up to the first 30 header lines to determine cwd; only matched or
  explicitly linked sessions are fully parsed as evidence.
- Only summaries, timestamps, task references, and evidence paths are written
  into activity/state. Common secret patterns and `KEY=value` assignments are
  redacted in normalized workspace events and test commands; summaries are
  capped at 500 characters, and raw prompt/tool transcripts are not rendered
  into the dashboard. Locally authored or imported titles, notes, and
  `Gantt Dashboard/` files remain plaintext, are not fully redacted, and rely
  on user-controlled filesystem permissions.
- The browser UI is read-only; state mutation happens through local CLI or
  files.
- Normal tracking writes only `<home>/Gantt Dashboard/`; its local `.gitignore`
  hides the folder from Git. Requested exports write only to the chosen path.
  Explicit historical organization decisions may move only the selected
  candidate into `Gantt Dashboard/`. Source documents and Git history are never
  overwritten.
- Explicit managed installation also writes the platform app-data version
  store, manifest/runtime hash files, `current` pointer, owned host Skill
  links, and (when absent) a disabled update policy.
- Export libraries execute locally and are loaded only on demand.
- The public repository contains synthetic examples only; real project data
  from FluentTalk is never committed.
- Plan imports and events are local CLI inputs only; no MCP, remote service, or
  network mutation endpoint is added.
- Empty tasks are never silently deleted; task removal requires explicit
  confirmation.
- Host adapters are opt-in; installing or uninstalling them only edits marked
  entries/blocks and never removes unrelated user configuration.
- Uninstall removes only owned links, managed versions, and marked adapters;
  project tracking data remains. Managed installs support `install --rollback`,
  and failed transactional installs restore prior links/adapters.
- Corrupt JSON is preserved as `*.corrupt-<timestamp>`; ambiguous evidence stays
  in `suggestions.json`; `doctor` is read-only.
- Adapter hooks do not read user prompts or agent logs; they inspect only the
  existence of project tracking and emit a short static instruction.

## 8. Acceptance Criteria

1. Public GitHub repository contains MIT license, README, standard
   `SKILL.md`, installer, CLI, dashboard, exports, tests, and a synthetic demo.
2. A fresh project can initialize in one command; a multi-folder project can
   configure multiple sources while keeping one home.
3. FluentTalk for Dota 2 (`/Users/yancey/Documents/ChatGPT/Dota2实时翻译软件`)
   initializes successfully at its current stage, imports its README/SPEC/
   tickets/Git history, and produces a populated dashboard.
4. A tracked project adds only the self-ignored `Gantt Dashboard/`; `git status`
   stays clean and source files/Git history are untouched.
5. Weighted progress updates correctly at task, group, stage, and project
   levels after completion events.
6. Fewer than two completions shows plan date or insufficient data; later
   completions produce three ETA dates and confidence, recalculated on sync.
7. Dashboard displays one unified overview shell with blue summary and white
   KPI band, integrated project start and ETA/confidence timing, vertical stage
   progress, data-driven KPIs, Progress/Gantt toggle, task filter chips, task
   detail dialog, requirements/decisions/checks, feed, timers, and current
   stage.
8. A state change is reflected in an open dashboard within 2 seconds; timers
   tick once per second.
9. PNG, PDF, and PPTX exports work offline; PPTX text/shapes are editable.
10. Node server idle RSS is <= 80 MB in the test environment.
11. Codex/Claude log adapters include only project-matching sessions; generic
    JSONL events work for other harnesses.
12. Global installer links the skill into `.agents/skills`, `.codex/skills`,
    and `.claude/skills` and supports clean uninstall.
13. Old state files without supplementary arrays load without migration errors;
    new items can be added and updated through CLI.
14. Scanner and log adapters populate requirements/tests/decisions only from
    explicit evidence; unknown test status is `not_run`.
15. Exported `*.html` is a single-file interactive snapshot usable offline.
16. PNG/PPTX/PDF exports follow the unified overview, vertical stage progress,
    and data-driven KPI hierarchy.
17. FluentTalk retains its release-level baseline and is enriched with
    requirements, tests, and decisions without resetting task progress.
18. Dashboard uses Focus-first spacing without horizontal overflow at 1440px,
    1120px, and 390px; duplicate status/stage/count elements and fake arrows
    are removed; empty secondary panels are hidden; lower panels adapt to
    available width and content height instead of fixed left/right stacks.
19. `init --plan` creates a confirmed project tree atomically without a
    placeholder task.
20. `add stage`, `add task`, and `plan merge` extend scope idempotently; matching
    tasks preserve status, progress, evidence, and timestamps.
21. At most 50 tasks are `in_progress`; a 51st start returns exit code 2
    without partial mutation. Legacy over-limit states only warn.
22. Empty tasks are detected conservatively, reported for confirmation, never
    auto-deleted, and removable only through `remove task ID --confirm`;
    non-empty removal requires `--force`.
23. `event` records activity, waiting, and test-result entries and updates the
    live dashboard without hand-written JSONL.
24. `SKILL.md` implements goal-first confirmation, preview-before-merge, scope
    expansion, concurrency guidance, and empty-task prompts for local
    shell/Node agents without MCP.
25. README and GitHub presentation clearly explain installation, usage,
    dashboard capabilities, agent compatibility, privacy, and exports, with
    current visual examples and MIT license.
26. A multi-step goal in an untracked project prompts once to track it and
    mentions the 50-task parallel limit; no state or server is created before
    confirmation, and a declined goal is not re-prompted in that session.
27. A tracked project does not re-ask; `ensure` reuses the same server and URL
    and `stop` terminates it and cleans the runtime registry.
28. `ensure` launches at most one detached localhost server per project; it
    keeps the existing 60-minute idle shutdown and SSE/polling auto-refresh.
29. The agent opens the returned URL in its built-in browser when available;
    `--open system` is the fallback when no browser tool exists.
30. `adapter context` is side-effect-free and reports tracked/untracked state;
    `--with-adapters` installs idempotent Codex/Claude hooks and project
    instruction blocks, preserves unrelated config, and uninstall removes only
    managed entries/blocks.
31. Adapter hooks are fail-open, read no prompts or logs, and introduce no MCP
    server or always-on daemon.
32. `GOAL.md` is the only authoritative goal record; `project.json` and
    `state.json` are synchronized projections, and manual goal-file edits are
    pending confirmation.
33. `init` requires a confirmed goal and never adopts scanned README/PRD goal or
    scope text automatically. `sync --docs` never mutates goal, scope, or
    acceptance criteria.
34. `goal inspect` is read-only, supports untracked projects, reports optional
    PRD context, and distinguishes missing candidates from unconfirmed or
    context-changed goals.
35. `goal confirm --confirm` writes `GOAL.md`, increments its revision, updates
    projections, and accepts reviewed manual edits with `--from-file`.
36. All tasks complete reports `goalState.readyToClose=true` without deleting
    `GOAL.md`; `goal close --confirm` with reason completed, deleted, or archived
    deletes the file and marks the confirmation closed.
37. Dashboard HTML, PNG, and PPTX show the same in-scope, acceptance,
    out-of-scope, and source counts.
38. When a tracked project has an unconfirmed or stale goal, the agent starts a
    short guided confirmation immediately instead of reporting progress first.
    It asks one stage per turn: goal, scope/PRD/exclusions, then acceptance.
39. Task-tree changes are proposed and confirmed separately after `GOAL.md` is
    confirmed; goal confirmation and plan merge are never one combined prompt.
40. `goal inspect` exposes `confirmationFlow.nextStep` and stage statuses, and
    the dashboard displays a clear agent-confirmation prompt for unconfirmed,
    pending, or invalid GOAL.md states.
41. Every task-tree preview states why it appeared, what confirmation will
    merge and continue tracking, what cancellation preserves, and asks an
    explicit confirmation question naming the destination stage/scope.
42. `plan inspect` is read-only, reports exact added stages/tasks and metadata
    updates, returns `notice` metadata for consistent Agent phrasing, and
    reports no pending confirmation when the tree matches current state.
43. The user-facing product, Skill display, dashboard title, export author,
    logos, README, and example screenshots consistently use `Gantt Dashboard`.
44. The Skill folder, package, repository slug, installed links, and adapter
    markers use `gantt-dashboard`; Codex metadata displays `Gantt Dashboard` and
    invokes `$gantt-dashboard`.
45. No tracked text file or path contains the retired product name. Existing
    legacy `.gantt-dashboard/` data is migrated automatically only after strict
    ownership validation; ambiguous historical files require explicit review.
46. Workflow Profile detection is conservative, read-only, explainable, and
    never creates `WORKFLOW.md` without confirmed user action.
47. `GOAL.md` stores user-confirmed key decisions and preserved behavior while
    legacy v1 confirmed goals remain readable and hash-valid.
48. Five steps are derived from evidence, with no manual step-complete toggle.
    Missing evidence reports `not_detected` or `insufficient_evidence`.
49. Task-level two-axis Review, risk classification, one-way approval, explicit
    waivers, and test evidence roll up correctly. Agent/log text never passes
    a gate without structured evidence.
50. Hard gates block task start, task completion, and project close through
    every mutation path, including log sync and plan import. Background sync
    records a suggestion rather than bypassing.
51. Track/worktree bindings use local discovery plus explicit confirmation and
    never access GitHub or a remote service.
52. Retro runs at stage/milestone completion and before project close, records
    writeback proposals, and never edits source docs without confirmation.
53. Dashboard shows a collapsed Workflow summary and task detail evidence,
    hides it when unconfigured, auto-refreshes, and keeps exports
    representation aligned.
54. `npm test`, `npm run test:relay`, `npm run test:browser`, portable Skill
    validator, `npm pack --dry-run`, GitHub Actions, and release `v2.0.2` pass
    with memory/latency budgets unchanged.
55. Codified harness compatibility smoke tests cover Codex, Claude Code,
    DeepSeek harness, WorkBuddy-style generic harnesses, and arbitrary JSONL
    event sources through the same CLI/state/workflow contract.
56. Local FluentTalk acceptance verifies read-only workflow inspection against
    the real project, plus write/gate scenarios in a temporary copy with
    original project state and files unchanged.
57. README, `SKILL.md` description, `openai.yaml`, and GitHub Description lead
    with the same user-value promise; technical implementation details follow
    as secondary proof, and the first screen includes a copyable 60-second
    Agent prompt.
58. `doctor` performs only read-only checks, treats an untracked project and
    stopped optional server as `info`, and never renames corrupt project files.
59. Doctor text and JSON pair every status and exit code with English and
    Chinese meaning; exit codes are `0 (success / 成功)`, `1 (fail / 失败)`,
    and `2 (invalid usage / 参数错误)`.
60. README shows a GitHub Markdown `Verified evidence` table between
    `What it gives you` and `Install`, with `Verified in v2.0.2` matching
    `package.json`, ten evidence areas, local/CI environment scope,
    reproducible commands, and anonymized real-project acceptance.
    `AGENTS.md` requires refreshing it on every version bump, and packaging
    tests fail on version drift.
61. npm package `gantt-dashboard@2.0.2` is publicly installable and
    `npx gantt-dashboard@latest install --global` links the bundled Skill into
    all three supported host directories without an automatic npm postinstall.
62. Managed installation uses platform-appropriate roots, versioned copies,
    a stable `current` pointer, a hashed `runtime.json`, `install.json`, and
    `install.lock`; upgrades keep current + previous versions and prune older
    owned versions.
63. `install --rollback` switches to the retained previous version; `uninstall`
    removes only owned links, managed versions, and adapter entries, with
    `--with-adapters` available for explicit managed-adapter cleanup.
64. Unowned host links, corrupt manifests, live install locks, and mismatched
    current pointers fail safely without partial mutation; failed installs
    restore links, adapters, versions, and first-install roots.
65. Adapter hooks and instruction blocks reference the stable managed
    `current/scripts/gantt-dashboard.mjs` path and survive npx cache cleanup.
66. Existing CLI behavior, `install.sh`, default local-only runtime, and zero
    runtime dependencies remain unchanged; installed `--version` reports
    `2.0.2`.
67. Doctor validates managed global and project links against the normalized
    manifest, current pointer, shared runtime inventory, and hashed installed
    runtime; corrupt manifests and incomplete copies fail, while valid managed
    links are not misreported as checkout drift.
68. Publishing a stable GitHub Release `vX.Y.Z` automatically publishes
    `gantt-dashboard@X.Y.Z` to npm via GitHub OIDC Trusted Publishing; no
    long-lived npm token is stored in GitHub.
69. The publish workflow rejects prerelease tags and fails before publishing
    when the tag, `package.json.version`, or
    `skills/gantt-dashboard/version.json` disagree, or when tests fail.
70. The publish workflow has only `contents: read` and `id-token: write`,
    checks out the release tag without persisted credentials, validates package
    contents, and publishes with provenance.
71. Manual Progress and Gantt stage expand/collapse state survives live
    snapshot refreshes and language changes for the current browser session.
    Changing the task filter opens stages with matching tasks, and returning to
    All restores default disclosure rules.
72. An open task-detail dialog reflects updated task progress, status,
    evidence, requirements, and tests without reopening; removing that task
    closes the dialog and shows a localized notice.
73. PNG export includes more than 40 tasks when within the 8,000,000-pixel
    canvas budget. When the budget is exceeded, it shows an explicit localized
    omitted-task count and does not silently truncate the remaining tasks.
74. `npm test` runs dependency-free Node discovery over `test/` on Node.js
    20+; `npm run test:relay` runs `relay/test/` on Node.js 24+; browser specs
    live under `browser-tests/`.
75. `npm run test:browser` runs pinned Playwright Chromium against a synthetic
    `127.0.0.1` project and covers stage disclosure continuity, filters, live
    task details, removal notice, responsive widths, and offline HTML
    interactions.
76. Playwright and browser tests stay in development/CI only and are absent
    from the published npm package and installed runtime.
77. `.github/workflows/test.yml` runs local tests on Node.js 20/22/24, Relay
    tests on Node.js 24, and a browser regression job. The publish workflow
    gates the `publish` job on a read-only browser job with `needs: browser`
    that runs local, Relay, and browser suites.
78. `recipes/README.md` links six scenario recipes, each containing input,
    copyable prompt, Agent behavior, expected result, screenshot, and
    verification/cleanup guidance.
79. Six synthetic screenshots exist under `recipes/assets/`, are `1440 × 1000`,
    and can be regenerated by `npm run generate:recipes` without private data.
80. README contains one `Privacy & permissions` card covering reads, writes,
    network behavior, log handling/redaction, uninstall, and failure/rollback,
    consistent with `SPEC.md` and `SKILL.md`.
81. Recipe docs, screenshots, generator, browser tests, and Playwright remain
    absent from the published npm tarball.
82. A fresh managed install or upgrade creates a disabled update policy and
    returns one policy prompt; an explicit enable/disable choice survives
    upgrades and rollbacks and is never replaced by an automatic decision.
83. With policy disabled, no background updater timer or network request is
    created. Enrollment is explicit, and `version check` is the only
    synchronous network check.
84. When enabled, an idle managed dashboard server prepares a newer package
    at most once per 24 hours without spawning another process, extracting or
    executing the package, or mutating project tracking data; failures back
    off for at least 6 hours.
85. Background package preparation accepts only the fixed HTTPS npm origin,
    verifies package identity/version/SHA-512 integrity/size, and never
    installs or clears the current version automatically.
86. Low-frequency prompting requires a verified staged update, explicit
    policy consent, no pending goal/task-tree/workflow/close confirmation, no
    recent project activity for 15 minutes, a 7-day cooldown, and no skip for
    that version. Later and skip decisions suppress future prompts locally.
87. `version install` rejects missing `--confirm`, re-verifies and safely
    extracts only allowed regular files, rejects traversal/links/special
    entries/oversized archives, installs atomically into the same scope,
    retains rollback, clears staged data, and reports session restart required.
88. `server.json` and `/api/health` expose the running version; `ensure`
    replaces an owned stale server; `version status` and default `doctor`
    remain local-only; uninstall removes owned update policy/state/staging
    transactionally.
89. A legacy single-goal workspace opens as implicit `main` without
    migration. New goals use validated lowercase IDs under
    `Gantt Dashboard/boards/<id>/`, keep goal/state/workflow/history/exports
    isolated, and never change the default without explicit `goal use`.
90. One root server serves every goal through `?goal=<id>`; the dashboard goal
    selector, `/api/goals`, `/api/state`, and `/api/events` agree on the
    selected goal. `doctor` reports registry/default/missing-board health
    without writing.
91. Mutating CLI and server-sync writes use per-goal short locks, re-read
    current state, increment `state.revision`, recover stale locks by dead PID
    or age, and allow different goals to proceed independently.
92. `plan inspect` and `plan merge` support stage/group renames, task moves,
    and obsolete tasks or stages with required reasons and destination
    validation. Obsolete items retain last progress and original location in
    `state.obsolete`, stay out of active totals/forecast/concurrency/gates and
    current-work exports, and appear only in a collapsed dashboard archive.
93. The six-row Quick actions catalog has one source and is shared by the
    dashboard L0 panel and `help prompt` L2 responses. First use, goal change,
    seven-day gap, explicit “快捷”, and unfamiliar workflows trigger the table;
    routine updates stay quiet, update prompts take precedence, and claimed
    cooldown state stays separate from task state.
94. Documented shell shorthand is `$GD`; Skill slug remains
    `gantt-dashboard`. Browser tests cover multi-goal switching, copyable Quick
    actions, collapsed obsolete scope, and 390 px overflow.
95. README and `SKILL.md` describe exact English/Chinese user triggers,
    suitable and unsuitable use cases, a compact recommendation card, and a
    truthful harness support matrix with Codex/Claude native hooks, shared
    `.agents/skills`, CLI-contract harnesses, manual agents, and no MCP
    requirement.
96. `npm run generate:demo` produces a deterministic synthetic two-goal static
    demo that works from `file://` and GitHub Pages without a server. It
    demonstrates goal switching, trajectory branches, Quick actions, obsolete
    archive, ETA, and exports; it contains no private project names or paths.
97. Standard offline HTML export still hides the goal picker and embeds one
    snapshot. Only the demo injects two synthetic snapshots. Demo files and the
    generator stay out of the npm tarball.
98. New goal confirmations, goal revisions/expansions, plan merges/rebases,
    and goal closes append structured events to `goal-history.jsonl`; ordinary
    progress/activity does not. Rebase events include renames, moves,
    obsolete reasons, and expansion counts.
99. Legacy projects without a history file render one derived read-only
    baseline. Reads create no files; writes seed the previous confirmed
    baseline before appending. Corrupt lines degrade without breaking the
    board.
100. Dashboard puts the horizontal Git-style trajectory inside the expanded
     “Confirm scope” block, shows revision/change/latest metadata while
     collapsed, draws side branches for plan events, scrolls horizontally, and
     causes no horizontal page overflow at 390 px. SSE refreshes trajectory
     changes.
101. Interactive HTML shows the complete trajectory; PNG/PPTX show only compact
     latest trajectory metadata so the existing export hierarchy remains
     readable.
102. Release `v2.0.0` updates package/Skill versions, bilingual README files,
     top language tabs, README Verified evidence, public GitHub Pages demo,
     GitHub Release, Actions, and npm `latest` together.
103. The five README dashboard previews are local WebP files at their original
     pixel dimensions with total raw size at most 400,000 bytes. README keeps
     relative links and no remote image `src` URLs.
104. Light and dark logos live only under Skill assets. `agents/openai.yaml`
     icon paths resolve inside an installed Skill, and no duplicate root logo
     is shipped.
105. npm `2.0.0` tarball size is at most 1,000,000 bytes and at least 50%
     smaller than the `0.12.1` 2,010,940-byte package, while all runtime code,
     browser behavior, exports, and vendored PptxGenJS remain intact without
     minification.
106. `README.md` is fully English except the `简体中文` language tab label, starts
     with active `English` and a link to `README.zh-CN.md`, and contains no
     mixed Chinese body copy.
107. `README.zh-CN.md` is a complete Chinese mirror with a matching top tab
     bar, the same section structure, local WebP screenshots, recipe links,
     install/use/privacy/dashboard content, and `v2.0.0` evidence.
108. `README.zh-CN.md` remains at the repository root and is included in the
     npm package as a README language variant; the English README language tab
     links to its GitHub file.
109. V2.0.0 adds read-only sharing for one project tracking dashboard. Each
     share link contains exactly one goal from that dashboard; the goal may
     contain multiple tasks. Cross-project dashboard merge is rejected.
110. Only active, confirmed goals are shareable. Completed, unconfirmed, draft,
     pending-confirmation, deleted, archived, or removed goals are rejected;
     sync removes missing goals and invalidates a share when none remain.
111. Standard preset is default and exposes goal/scope/acceptance, stage/task
     progress bars, dates, ETA, evidence summary, and timing summary while
     excluding notes, blockers, owners, dependencies, raw evidence, command
     output, paths, sources, logs, and unselected goals. Minimal is selectable.
112. `share prepare` performs no network request and returns exact included/
     excluded disclosure, Relay destination, expiry, preset, and preview hash;
     upload requires a local sharer confirmation token bound to that preview.
113. `SKILL.md`, `openai.yaml`, and adapter context require the Agent to show
     the share disclosure before upload. Agent-facing output never contains
     passcode, encryption key, or fragment-bearing link; secrets appear only
     in local sharer UI.
114. Each share has a random 256-bit AES-GCM key stored locally and in URL
     fragment only; Relay stores ciphertext and required metadata, never
     plaintext or keys. Viewer decrypts in-browser and fails closed on missing/
     wrong key or tampered ciphertext.
115. Optional 4-char A-Z0-9 passcode is case-insensitive, generated locally,
     masked/revealable locally, rate-limited on Relay, and independent from
     the encryption key. Rotation invalidates old passcode and viewer sessions.
116. Link expiry defaults to 14 days; sharer can choose 7/14/30, renew, revoke
     immediately, and rotate passcode. No permanent links. Unlock persists for
     the browser session; refresh does not re-prompt; close/rotation/revoke/
     expiry requires re-entry or denies access.
117. Local changes never auto-upload; sharer explicitly syncs. Viewer never
     polls/uses SSE/WebSocket; manual Refresh fetches latest encrypted
     snapshot. Stale timestamps and pending-sync state are visible.
118. Relay is an MIT service at `https://seekskills.online` with Caddy TLS,
     Node + SQLite, systemd, hostile-input/rate-limit checks, no content logs,
     and ciphertext purge on revoke/expiry. Production deploy requires separate
     explicit approval and rollback/cleanup evidence.
119. Local runtime v1 behavior, offline exports, multi-goal state, CLI
     compatibility, Node 20+ local package, zero Skill runtime dependencies,
     and zero external calls when sharing is inactive remain intact.
120. Share-link publishing requires an active subscription or experience
     bucket; third-party reading remains free. Monthly/annual plans
     allow five active share targets with one link each and 30/365 subscription
     credits. The experience
     pass is CNY 0.99, seven days per purchase, one experience credit per
     continuous experience cycle, and one active experience link. Subscription
     and experience buckets coexist and remain independent; repeated
     experience purchases add days only. Existing active, unrevoked links can
     be renewed, synced, passcode-rotated, and revoked without consuming
     creation credits or requiring an active entitlement, and never return
     `402`.
     V2.0.0
     exposes only the Alipay server-side
     provider adapter; the provider-neutral contract remains ready for a later
     WeChat Pay release; no provider secret enters the
     local Skill or Agent-facing output. Email verification precedes order
     creation; there is no free trial or device cap; paid purchases are manual
     at CNY 19/128/0.99 with stack rules above; receipts go by
     verified email; seven-day conditional full refunds and verified email
     changes follow the rules above.
121. Node.js 20 remains supported by the local Skill and its dependency-free
     `npm test` suite. Relay tests require `node:sqlite` and run separately via
     `npm run test:relay` on Node.js 24+; default `npm test` never fails on
     Node.js 20 because of a Relay-only built-in module.
122. Newly paid receipts contain a single-order refund link whose token is
     stored only as a hash and expires after seven days. The link opens a
     no-login confirmation page that displays the seven-day, zero-credit,
     zero-active-link, and rolling 30-day conditions before confirmation. The
     public page remains readable at mobile and desktop widths, presents the
     refund amount and order dates before the conditions, and visibly reports
     loading, eligible, pending, manual-review, refunded, ineligible, and
     invalid-link states without changing the existing refund API contract.
123. The server enforces one successful refund per purchase email in a rolling
     30-day window and one pending refund per email. Historical paid orders are
     backfilled for the limit key but do not receive retroactive refund-link
     emails.
124. An eligible refund immediately enters `refund_pending` and freezes the
     order's paid entitlement. When Alipay reports insufficient seller
     balance, the request remains queued, retries every 15 minutes for up to
     seven days, then moves to manual review with the reservation retained.
125. Insufficient-balance alerts use the existing email queue and configured
     operator address; they report the total pending refund amount and are
     suppressed for 24 hours unless the total increases or manual review is
     reached.
126. The local **Share** dialog uses one **Create link** page in English and
     Chinese. It contains the collapsed four-fact disclosure, one right-aligned
     **Cloud link** button below it, email-code sign-in, a visible explanation
     that login enables link creation, a visible explanation that another
     computer can use a one-time connection code from the signed-in account,
     goal selection, and link creation, with share settings collapsed. The
     manual connection-code fallback stays collapsed. The old local quota-page
     card, logged-in **Plans and quota** link, active-link counter, and
     sharer-management list are absent. After creation, one compact result
     shows only the latest secure link and optional passcode, masked by default
     with reveal/copy actions. `POST /api/share/email/request` and
     `POST /api/share/email/verify` proxy the existing Relay verification
     routes; verification stores the Relay session locally and returns no
     session token to browser output. The local dialog has no plans/quota
     panel and uses **Cloud link** for `https://seekskills.online/quota/`,
     plans, quota, and account management.
127. `/pricing/` redirects to `/quota/`. The page title and navigation label
     are **订阅额度**. Signed-out visitors see email verification first and no
     local boards, plans, or payment. Signed-in visitors enter directly and see
     local task-goal boards above the plan/recharge and payment sections.
     Received board cards have both **直接创建分享链接** and **用一次性连接码创建分享链接**
     actions; the direct action is disabled without a new-link credit and never
     skips local disclosure confirmation. The account popover owns the
     one-time connection-code generator and copy control. Checkout redirects to
     Alipay in the same tab, and payment return lands back on the page with a
     live/pending/success entitlement status.
128. After local email-code sign-in or one-time-code connection, the stored
     sharer session may read the verified sharing email and entitlement for
     share authorization and active-link limits. The local **Share** dialog
     does not render a quota, plan, or existing-link management surface;
     remaining credits, active links, expiry, and plan classification remain
     available in the signed-in account at `https://seekskills.online/quota/`.
129. The public homepage, subscription-quota page, bills page, and refund pages load the same
     `/shared/chrome.css`, use the same brand/header/navigation/footer markup
     and dimensions, and share one typography, surface, border, and button
     language. The homepage and quota page also load one shared
     `/shared/account.js` account menu; its account popover opens on hover,
     focus, and click/tap, exposes plan classification, verified email,
     entitlement, linked **账单** navigation, logout, and default-collapsed
     one-time connection-code and created-link disclosures, and fits within a
     390 px viewport. Mutations force a fresh share-list read so an older
     in-flight read cannot restore a renewed or revoked row. The quota body
     owns the local-task-goal-board list and its two return actions; local goal
     metadata beyond board names never crosses the browser boundary, and board
     names never cross into Relay storage. The quota page receives target names
     only from the paired loopback bridge; the legacy opener `postMessage`
     handshake is removed. The refund pages keep their order-specific content
     while remaining visually part of the same product.
130. When the local Share panel opens without a local session, it starts a
     short-lived Relay `/quota/` popup in hash-driven sync mode. The fragment
     carries only a loopback origin and random nonce. A signed-in browser
     yields one one-time connection code posted only to that exact loopback
     origin; the local server exchanges it for the normal local session. A
     signed-out or blocked/browser-unavailable session leaves the OTP form
     usable and never exposes the long-lived Relay session or project data.
131. Creating a new share link sends exactly one opaque goal binding key and
     any locally known superseded share ids. Relay rejects requests containing
     multiple goal keys, transactionally records the new link, revokes the
     same sharing-email account's older active link for that goal, and releases
     its active-link slot while preserving consumed creation credits. The old
     viewer link returns unavailable immediately. Links belonging to another
     sharing email are never affected. The local sharer state marks superseded
     records revoked.

### 3.24 V2.7.0 Quota migration and local bridge

Problem:

- The public page formerly named `/billing/` is the subscription-quota
  surface, not a general billing console. All active routes, APIs, assets,
  modules, database objects, and environment names use `quota`.
- Direct visits to the quota page cannot read a local file because of browser
  origin isolation. The existing opener-only `postMessage` handshake does not
  populate local targets on a fresh direct visit.
- Local target selection for the quota page should be automatic and
  low-friction. It should expose only active, confirmed goals and cap the list
  at five without padding.

Non-goals:

- No resident daemon, login item, browser extension, native-messaging host, or
  background scanning of unrelated home directories.
- No raw project files, paths, task details, progress, status, logs, source,
  encryption keys, or passcodes are sent to the Relay or persisted by the
  quota page.
- No sharing eligibility for completed, archived, deleted, draft, or
  unconfirmed goals.
- No automatic production deployment or production write test without the
  separate three-point approval gate.

User-visible behavior:

- Canonical public routes are `/quota/`, `/quota/bills/`,
  `/quota/bills/<orderId>/refund/`, and `/quota/refund/<token>`.
  `/billing/`, `/pricing/`, and `/billing/refund/<token>` return 301 to the
  matching `/quota/` route. Old `/api/billing/*` routes are removed in favor of
  `/api/quota/*`.
- The top-right account popover adds a **账单** link to `/quota/bills/`.
  The bills page lists the verified email's orders with plan, amount, paid
  time, status, and refund eligibility. Eligible orders open the
  login-protected `/quota/bills/<orderId>/refund/` confirmation page;
  ineligible orders explain why. Email receipts retain the no-login
  `/quota/refund/<token>` flow. Both refund paths share one rule evaluator.
- The account popover is reorganized around one primary hierarchy:
  verified email + entitlement status, current plan + expiry, then two compact
  quota metrics (active links and remaining credits). **账单** is the primary
  navigation action. Cross-device one-time connection code and created-link
  management are default-collapsed secondary disclosures; logout is a quiet
  footer action. Remove duplicate labels, repeated bordered cards, and
  always-open secondary panels. The layout stays keyboard-accessible and
  responsive at 390px.
- The existing payment section owns the payment-time disclosure **手动续费**
  and **不自动续费、不自动扣款**. These rules are not repeated in the
  top-right page title area.
- Every public page using the shared product footer shows a **产品意见**
  entry. It opens an accessible lightweight dialog that tells the visitor to
  email `514614690@qq.com` with product suggestions. The dialog includes a
  `mailto:` action and a copy-email action with explicit copied/failed states.
  It closes by button, Escape, or backdrop; focus returns to the trigger.
  Opening it makes no network request and works on 390px mobile layouts.
- Only `active + confirmed` goals may be shared. Existing links remain
  readable, renewable, passcode-rotatable, and revocable; sync removes a goal
  that has completed or become invalid and revokes the link when nothing
  remains.
- The local bridge displays at most five **active, confirmed** goals from
  automatically enrolled projects. It uses LRU ordering:
  recent real tracking mutations move a goal to the front; a sixth goal
  evicts the least recently tracked. Fewer than five entries remain fewer;
  none renders an explicit empty list. Reads, page opens, exports, status
  checks, and bridge reads never touch LRU order.
- Project enrollment is automatic and default on. The local dashboard
  registers its project before starting the bridge, and real tracking
  mutations auto-enroll the project when no explicit CLI override exists. The
  Share dialog has no project-level checkbox or consent step. The CLI-only
  `bridge project disable` override persists `enabled: false` and removes all
  goals immediately; `bridge project enable` restores automatic inclusion.
- Pairing initiation opens `/quota/#gd-bridge-pair=<one-time-code>` from the
  local Share dialog's **Cloud link** button. The quota page reads the
  fragment, exchanges it at the fixed loopback bridge for a 256-bit device
  token, clears the fragment, and
  stores the token in browser `localStorage`. The bridge stores only the
  token SHA-256 hash. Re-pairing rotates the token and invalidates the old
  one. The local Share dialog does not render separate paired status, re-pair,
  or disconnect controls; **Cloud link** is the single pairing and management
  entry.
- On direct quota-page visits, a stored token triggers a bounded fetch to the
  fixed bridge. While the bridge is running, targets load automatically.
  If the bridge is offline or times out, only the local-target section
  degrades to a retry state and the token is retained. Only `401`/`403`
  clears the token and asks for re-pairing.
- Clicking **直接创建分享链接** on a target calls the authenticated bridge
  `POST /api/quota/bridge/open` action. The bridge reuses or starts that
  project's local dashboard server, then opens the project with the selected
  goal and share confirmation flow. No project path or target content reaches
  the Relay.

Architecture and data flow:

- Platform application data holds:
  - `bridge/local-targets.json`: machine-local, mode `0600`, atomic JSON with
    fixed format marker `gantt-dashboard-local-targets`, schema version,
    project enrollment records, and at most five LRU target records
    (`projectId`, `projectHome`, `goalId`, display name, `lastTrackedAt`).
  - `bridge/pairing.json`: mode `0600`, atomic JSON holding hashed one-time
    pairing code plus expiry and hashed active device token metadata.
- Per-project `Gantt Dashboard/goals.json`, `GOAL.md`, and board state remain
  authoritative. The machine LRU file is a derived cache and is revalidated
  before bridge responses. Invalid, completed, archived, deleted, unconfirmed,
  moved, or disabled-project entries are removed and never displayed.
- Every successful goal-tracking mutation calls one shared `touch` helper.
  Reads and exports do not. Goal close/archive/delete immediately removes
  matching entries. Concurrent updates use a bounded machine-level file lock
  and atomic replace so projects cannot clobber each other's LRU order.
- The first on-demand local dashboard server that can bind
  `127.0.0.1:4277` owns the bridge. It starts and stops with that server's
  existing idle lifecycle; no second resident process is created. Other
  dashboard servers still run and, on reconnect, verify that `4277` is the
  expected Gantt Dashboard bridge health endpoint and reuse that singleton.
  If no valid bridge answers, the requesting server retries ownership before
  returning an unavailable error.
- Bridge endpoints accept only exact `Origin: https://seekskills.online`
  (plus the matching CORS preflight) and reject all other origins. Responses
  use `Access-Control-Allow-Origin` with that exact value, `Vary: Origin`,
  `Cache-Control: no-store`, and no wildcard. The browser-visible target
  response is a strict allowlist of opaque target id plus display name.
- Pairing endpoint: `POST /api/quota/bridge/pair` with single-use code.
  Authenticated endpoints: `GET /api/quota/bridge/targets` and
  `POST /api/quota/bridge/open`, both requiring the hashed device token.
  Preflight is `OPTIONS`; failed auth returns `401`/`403` without target data.
- Existing opener `postMessage` local-board listing is removed after the bridge
  path is verified, preventing two competing local-target implementations.

Migration and compatibility:

- Rename active modules: `billing-service` -> `quota-service`,
  `billing-plans` -> `quota-plans`, `BILLING_PLANS` -> `QUOTA_PLANS`, and
  matching test files. Rename `relay/assets/billing/` to
  `relay/assets/quota/`.
- SQLite startup migration renames `billing_orders` to `quota_orders` and
  replaces old index names with `idx_quota_orders_*` inside a transaction.
  It is idempotent. Ambiguous dual-table state fails closed instead of
  discarding orders. A pre-deploy SQLite backup is required.
- Runtime configuration uses `GANTT_QUOTA_CODE_SECRET`; production deployment
  updates `/etc/gantt-relay/relay.env` before restart. Old
  `GANTT_BILLING_CODE_SECRET` is removed from current deployment docs and code.
- Historical release notes and closed tickets keep their original names.
  Current README, SPEC, SKILL, Relay docs, deploy docs, email links, and tests
  use `quota`.
- Version is `v2.7.0`. Rollback requires restoring the pre-migration SQLite
  backup and previous application/environment configuration because a simple
  code revert would point the old code at the renamed table.

Acceptance criteria:

- `/quota/` renders the subscription-quota and local-target experience;
  legacy public routes redirect with 301; no active `/api/billing/*` route is
  registered or called.
- A fresh browser with a valid paired token loads up to five active confirmed
  goals from automatically enrolled projects without opening the local
  dashboard first, while the bridge is running. Empty returns `[]`, not
  placeholders.
- LRU order changes only after real tracking mutations, never reads/exports;
  invalid/completed goals disappear; a sixth mutation evicts the least recent;
  project opt-out removes its entries; concurrency never loses a newer touch.
- Bridge requests from missing/wrong Origin, invalid/revoked token, malformed
  payload, or non-loopback host are rejected. No wildcard CORS is emitted.
  Pairing codes are single-use and expire. Re-pair rotates and invalidates the
  old token.
- Pairing fragment is cleared after exchange and never sent in an HTTP
  request. Quota page localStorage stores only the loopback origin and token.
- Bridge offline retains the token and shows retry; `401`/`403` clears it and
  asks for re-pairing. The rest of `/quota/` stays usable.
- The account popover shows **账单**; `/quota/bills/` lists the verified
  email's orders and refund status; eligible orders open the protected refund
  confirmation page; email refund links still work.
- Account popover presents identity/status, plan/expiry, then quota metrics;
  **账单** is visually primary; one-time code and created links stay collapsed
  secondary sections; logout stays quiet; no duplicate summary labels.
- The shared footer shows **产品意见** on home, quota, bills, and refund pages;
  clicking it reveals `514614690@qq.com`, a working `mailto:` action, and a
  copy control with keyboard/focus/mobile coverage.
- Database upgrade from v2.6.10 preserves every order and entitlement once.
  Current code, tests, docs, and routes contain no active `billing` namespace.
- Local, Relay, browser, FluentTalk acceptance, package, performance, and
  responsive checks pass; GitHub Actions, Release, and npm publish succeed.
- Production deployment remains blocked until explicit three-point approval
  names the deployment/verification action and cleanup/rollback evidence.

### 3.25 V2.7.1 Default quota-page project inclusion

- Problem: a project-level checkbox implied an extra consent decision even
  though active, confirmed target names are expected to appear automatically
  after the local browser bridge is paired.
- The Share dialog removes the checkbox and its surrounding opt-in copy. It
  keeps only connection status, **连接订阅额度页 / Connect quota page**,
  re-pair, and disconnect actions.
- The local dashboard automatically ensures the current project is enrolled
  before starting the bridge. A tracking mutation also enrolls a missing
  project record. Existing installations with no record become enabled by
  default on the next dashboard start.
- `bridge project disable` stores an explicit `enabled: false` project record
  and removes its targets. Later tracking mutations do not re-enroll it.
  `bridge project enable` clears that explicit hidden state.
- Machine-local target state is schema version 2. The reader migrates schema-1
  files in memory and honors their existing project records as enabled. A
  v2.7.0 reader rejects schema 2 and disables the bridge rather than silently
  treating an explicit disable marker as enabled.
- Eligibility, five-target LRU behavior, Origin validation, one-time pairing,
  hashed device tokens, and the strict target-name allowlist are unchanged.

### 3.26 V2.7.2 Shared local bridge reuse

- Problem: multiple dashboard servers may run at once. The first server owns
  fixed loopback port `4277`; a second server previously treated its failed
  bind as the whole bridge being unavailable, so its **重新连接订阅额度页**
  action failed with `无法更新本机订阅额度桥接状态`.
- Bridge pairing now checks `GET /api/quota/bridge/health` on the configured
  loopback port before deciding the bridge is unavailable. A valid
  `gantt-dashboard-local-quota-bridge` response is sufficient to create a
  one-time code; the owning server accepts that code from the shared local
  pairing store.
- If the health probe fails, the requesting dashboard retries ownership of
  `4277` before returning the generic bridge error. This lets another open
  dashboard take over after the previous owner exits, without a resident
  daemon or automatic background polling.
- The probe sends only a bounded loopback GET with the trusted Origin. It
  carries no target names, paths, progress, tasks, logs, or share secrets.

### 3.27 V2.7.3 Simplified share dialog and Cloud link entry

- Problem: the local Share dialog repeated quota information, bridge controls,
  and a sharer-management list. Users had to parse three competing surfaces
  before creating a link.
- A single right-aligned **Cloud link** button now sits directly below the
  four-fact disclosure and above email sign-in. It requests a one-time bridge
  pairing code and opens `https://seekskills.online/quota/`; it is the sole
  quota and existing-link management entry.
- The local quota-page project card, paired/re-pair/disconnect controls, and
  logged-in **Plans and quota** link are removed. The signed-out footer
  duplicate is removed too.
- The old active-link counter and sharer-management list are removed. A
  compact latest-link result remains only so the sharer can retrieve the
  newly created full link and optional passcode; both stay masked by default
  with local reveal/copy controls, and the full key never leaves the computer.
- The pairing endpoint, allowlisted target-name bridge, automatic enrollment,
  LRU order, login flows, local confirmation, encrypted snapshot behavior,
  and CLI share lifecycle remain unchanged.
- Browser coverage verifies vertical order and right alignment, absence of
  the removed DOM, login-state simplification, pairing popup behavior, link
  creation, local masked reveal/copy, and 1440/1120/390 responsive overflow.

## 9. Rollout, Rollback, and Migration

- Existing v2.3 orders migrate into independent `subscription` and
  `experience` entitlement rows. Per-order days and credits remain attached to
  their bucket; v2.3 cross-bucket day stacking is recalculated under the
  independent-bucket rules.
- `account_entitlements` is the canonical runtime source for expiry, limits,
  remaining credits, consumed credits, and cycle epochs. Reminder queries
  aggregate those rows directly. The aggregate entitlement columns on
  `accounts` remain only as a write-only v2.3 migration/rollback bridge and
  are never used to authorize, calculate, or remind after migration.
- Initial rollout is a new repository and local symlink installation.
- Existing v0.4 workspaces without `GOAL.md` remain readable, but their
  `project.json` goal is treated as an unconfirmed legacy projection and is not
  displayed as authoritative until the user confirms it with
  `goal confirm --confirm`.
- Rollback removes global symlinks; the self-ignored `Gantt Dashboard/` data
  remains unless the user explicitly removes it.
- All state is plain JSON/JSONL, so users can back up, diff, or delete it
  without affecting source repositories.
- New plan/event/remove commands are additive; existing state schemas and CLI
  calls remain valid.
- `server.json` is ephemeral and ignored by state reads; no migration is
  required for existing projects. A server registry without a version is
  treated as stale when `ensure` runs after upgrading a managed Skill.
- The branding rename updates repository links, package metadata, Skill paths,
  hooks, logos, and examples. Tracking data that still uses `.gantt-dashboard/`
  is consolidated automatically by the v3.1 organization pass after strict
  validation; unknown candidates remain untouched until explicit review.
- Workflow v1 uses additive, optional files and fields. Existing projects
  remain unconfigured until user confirmation; no state migration is required.
- If a hard gate blocks an automatic log-sync transition, the state is not
  changed and a suggestion is recorded for explicit review.
- Multi-goal registries and `state.obsolete` are additive: existing single-goal
  workspaces need no migration, and removing a board remains explicit rather
  than implicit cleanup.
- Goal trajectory is additive JSONL. Rolling back to a version that does not
  read it preserves the file without affecting existing goal/state behavior.
- The public demo is a standalone synthetic build; removing `demo/` and
  disabling Pages fully rolls it back without affecting npm runtime or local
  tracking.
- Rollback by reverting the ticket commits; no state migration is required.
- Existing Relay databases add refund queue columns and backfill the purchase
  email limit key without rewriting paid orders. Refund links are generated
  only for newly paid orders; rolling back the code preserves the additive
  columns and queued mail rows.
- Relay adds an additive `share_goal_bindings` table. New clients send exactly
  one opaque goal binding key and validated local supersession hints; Relay
  rejects multiple keys while older clients without bindings continue to work.
  Legacy multi-goal records remain deserializable to avoid corrupting local
  state. Their status and sync paths return an explicit revoke-and-recreate
  action instead of reporting a generic doctor error. They cannot create new
  multi-goal links or sync under the new schema. Legacy active links known to the same
  local sharer state are superseded by the hint path; links created on another
  device before bindings existed cannot be matched until recreated. Rolling
  back ignores the additive table without affecting encrypted share data.

## 10. V3.0.0 Experience, Documentation, and Package Quality

### Problem

The local dashboard repeats summary information before the work users came to
inspect. At 1440×900 the task section begins below the first viewport, and on a
390px phone the demo banner, toolbar, and goal card delay the first task by
several screens. Small type, mixed spacing, decorative gradients, dense status
labels, and inconsistent controls make the product look busier than its data.

The README mixes product positioning, a quick start, a complete command
reference, pricing, verification evidence, development, and release operations
in one long document. The npm package also retains four unreferenced WebP
assets, while repeated browser and runtime helpers make maintenance harder.

### Non-goals

- No change to task calculations, forecasts, workflow gates, evidence rules,
  state schemas, goal history, CLI semantics, or export content.
- No change to email verification, account sessions, local bridge pairing,
  quota, payment, refund, encryption, passkey/passcode handling, or Relay
  authorization.
- No external fonts, CDN assets, telemetry, runtime npm dependencies, or
  network access during normal local use.
- No replacement of the vendored PPTX renderer and no source minification.
- No deletion of product features to reduce package size.
- No production deployment or production-chain test without separate
  approval covering target, input, and cleanup.

### User-visible behavior

The product uses one restrained, evidence-first visual language across local
tracking, sharing, subscription, and viewing surfaces:

- Brand blue remains the primary action color. Neutral light surfaces replace
  decorative gradients and heavy shadows. Success, warning, and danger colors
  imply state only and are always paired with text or an icon.
- Primary content uses at least 14px type on desktop and 16px on narrow
  screens. Supporting metadata uses at least 12px. Spacing, radii, borders,
  icons, focus rings, and control heights use shared semantic tokens.
- The local dashboard shows the goal title, progress, ETA, current stage, and
  first task row within the first viewport at 1440×900 and 390×844. Detailed
  goal scope, trajectory, workflow, and quick actions remain available through
  progressive disclosure.
- KPI cards follow the task board, and workflow/quick actions follow both.
  Narrow screens keep the current-stage pill in the compact overview instead
  of the full stage strip; stage-level progress remains available in task
  groups and the Gantt view. This preserves the first-viewport task priority
  without removing data or controls.
- The task toolbar has one clear order: view switch, filter, then compact
  status. Selected, hover, focus, disabled, loading, error, and empty states
  remain distinguishable without color alone.
- Task dialogs and share dialogs have a clear title, one primary action,
  visible close control, Escape handling, initial focus, focus trapping while
  open, and focus restoration after close.
- Desktop controls meet a 32px minimum height where practical and never fall
  below the WCAG 2.2 24px target. Narrow-screen primary controls meet 44px.
- Sharing, confirmation, encrypted viewing, public subscription, bills, and
  refund pages keep their existing business steps and data. Only information
  hierarchy, copy grouping, layout, responsive behavior, and visual tokens
  change.

The README becomes an action-first bilingual product entry:

- Both language variants follow the same order: positioning and preview,
  “Try it in 60 seconds,” core workflow and outcomes, installation, sharing and
  pricing, privacy, compact verification summary, and documentation links.
- Full command reference, maintenance, release, and architecture detail move
  to linked documents under `docs/`.
- `README.md` and `README.zh-CN.md` stay complete mirrors and remain within
  approximately 180–220 lines each. The verified-evidence version continues
  to equal `package.json`.

### Architecture and data flow

The redesign changes presentation and composition only. Existing state,
snapshot, Relay, payment, and export contracts remain unchanged. DOM builders
and event handlers keep consuming the same snapshots and APIs.

Duplicate pure helpers may move to the narrowest existing shared module when
both browser and server callers need the same behavior. Module boundaries
remain unchanged: domain logic in `scripts/lib/`, orchestration in the CLI and
workspace layer, presentation and local export in the browser layer.

README reference content moves without changing the canonical behavior
described by `SPEC.md` and `skills/gantt-dashboard/SKILL.md`.

The npm package continues to ship readable source. Four unreferenced root
images and any stale generated files are removed from both the repository and
package manifest/tests. The single README preview stays local and WebP.

### Interfaces, states, and failure modes

- Existing CLI output, JSON fields, routes, form payloads, and state files do
  not change.
- Responsive checks cover 375, 390, 768, 1120, and 1440 CSS pixels with no
  page-level horizontal overflow.
- Essential controls expose accessible names and state. Decorative icons are
  hidden from assistive technology. Focus remains visible and is never hidden
  behind sticky regions.
- Reduced-motion preferences remove nonessential transitions. Status and live
  updates do not move focus.
- Loading disables only the initiating action and exposes progress. Failures
  remain near the failed action with a recovery path. Empty sections explain
  why no content exists and what can supply it.
- Missing or unavailable data uses the existing unavailable/empty states; the
  redesign does not fabricate progress or a completion date.
- Security, payment, account, and crypto copy must not claim stronger
  guarantees than the current implementation. Existing disclosure and consent
  text remains materially equivalent.

### Acceptance criteria

- `npm test`, `npm run test:relay`, and `npm run test:browser` pass.
- New browser tests prove first-viewport task visibility, responsive reflow,
  focus behavior, control labels, readable minimum type, and no horizontal
  overflow on changed surfaces.
- At 1440×900, task progress and the first task row are visible without page
  scroll. At 390×844, goal identity, progress, ETA, current stage, and the
  first task row are visible without page scroll.
- All visible text meets the desktop/mobile type minimums. Essential controls
  meet target-size requirements and keyboard operation.
- Existing login, target selection, checkout, bill, refund, local
  confirmation, passcode, viewer, and logout sequences still work in browser
  coverage.
- README and README.zh-CN.md have mirrored headings and links, stay within the
  target length, and pass link/version checks. Detailed references exist at
  their new linked locations.
- Demo, recipe screenshots, and README preview assets are regenerated from
  synthetic data.
- `npm pack --dry-run --json` contains no unreferenced images or temporary
  files. Tarball size is at most 0.60 MB and unpacked size at most 1.80 MB
  without minifying source or removing features.
- No new npm runtime dependency is added. Package contents remain portable to
  the supported Skill locations.

### Rollout, rollback, and migration

- No data migration is required.
- UI, README, and package cleanup changes are two-way-door changes. Rolling
  back restores prior assets and presentation without touching user state,
  encrypted shares, subscriptions, or Relay records.
- Production deployment, release tests, and publishing remain separate
  operational steps. Any production-chain test requires explicit approval
  naming its target, payload/action, and cleanup evidence.

## 11. V4.0.0 Local Two-Line Progress Wall

### Limits and compatibility

- One user-level wall registry stores registered project homes under the
  platform application-data directory. Registration is additive and never
  moves or deletes project data.
- Local tracking accepts at most **10 active goals** across registered
  projects. Archived, completed, and deleted goals stay in history and free a
  wall slot. A legacy registry with more than 10 active goals remains fully
  readable; excess goals are returned in `overflow` and new goals are blocked
  until the active count is back within the limit.
- Each goal accepts at most **50 total tasks**. The previous
  `MAX_ACTIVE_TASKS = 50` in-progress guard remains for legacy states, but any
  new task or plan addition that pushes total tasks above 50 is rejected.
  Existing over-limit states remain readable and editable without deleting
  tasks.
- Monthly, annual, and 7-day experience plans fold into one account-level
  membership with `activeLinkLimit: 10`; each share link keeps
  `SHARE_LINK_GOAL_LIMIT = 1`. Purchase time accumulates into one expiry and
  new-link credits accumulate into one balance. Repeated experience-pass
  purchases extend time only; they do not add credits or targets. These Relay
  limits are independent of local tracking.

### Wall behavior

- The progress wall is the default overview entry after tracking starts, plan
  confirmation, a version update, and progress inquiries. `wall` auto-registers
  the current tracked project before ensuring the service. `ensure` remains the
  single-project detail dashboard.
- `gantt-dashboard wall` ensures one detached loopback-only service (default
  port 4317) and opens `/wall`; `wall serve` remains foreground,
  `wall ensure|status|stop` manage the detached process, `wall list` returns
  capacity and lines, `wall register|unregister` manage project homes, and
  `wall import` performs an explicit bounded scan for older tracked stores.
- `GET /api/wall` returns `limits`, `capacity`, registered `projects`, active
  `items`, two `lines` of at most five garments, and legacy `overflow`.
- The PWA shell has a manifest, 192/512 icons, service worker, and
  standalone display. It is installable from the loopback origin and remains
  the cross-platform entry. `integrations/` packages source delivery adapters
  over the same snapshot and action API: stdio MCP App server and UI resource,
  VS Code/Cursor webview extension, Chromium MV3 side panel, userscript,
  native macOS NSPanel companion, and a local HTML preview-card launcher.
  Host installation, signing, store distribution, and version rollouts remain
  outside the zero-dependency Skill runtime.
- The renderer draws two stacked clotheslines and places the first five
  visible goals on line one and goals six to ten on line two. A responsive
  uniform scale keeps both lines inside desktop and 500–900px side-panel
  widths; narrow headers and the summary rail collapse to a single row.
- The second clothesline is hidden whenever five or fewer goals are visible.
  The first clothesline is always rendered, including an empty wall.
- Active goals appear as mixed laundry types with deterministic persisted
  appearance; the first six active goals receive distinct fabric types and
  colours, persisted across snapshots. Illustrations use ink outlines,
  gradient cloth fills, directional folds, highlights, stitched seams and
  per-garment material details. Ropes combine self-weight with point-load
  deflection from each hanging garment, and multi-peg garments align each peg
  to the local rope height.
- Motion uses damped springs around the top peg: 16-degree
  arrival swing (`stiffness 46`, `damping 2.6`), 0.42-second reveal, 0.55-second
  spring reflow, breeze `stiffness 38`, `damping 2.4`, and a 0.55-second cubic
  gravity fall. `prefers-reduced-motion` disables travel and rotation.
- The preview drawer uses project name as quiet context and reserves large
  display type for short goal titles. Goals longer than 36 characters switch
  to 15.5px/25px body typography with regular weight, clamped header context,
  and no horizontal overflow.
- Hover shows quick actions, click opens the preview drawer, take-down archives
  the goal and reveals a toast with undo, and undo restores `GOAL.md`, the
  confirmed project state, and the active registry status. Full board opens
  reuse the existing per-project `ensureServer` path.

### Cloud wall and privacy

- Free tracking stays local-only. Members get a local wall plus an optional
  end-to-end encrypted cloud wall.
- The client builds an allowlisted plaintext snapshot with only project/goal
  names, progress, current stage, task counts, display status, and update
  timestamps. Paths, logs, source, and full task lists never leave the device.
- The client derives a random 256-bit key, encrypts the snapshot with
  AES-256-GCM, and stores only ciphertext plus schema/version, `revision`,
  and update metadata in the Relay. The key stays in the local Owner store and
  moves to another device only through a URL fragment or QR code.
- `PUT /api/wall/snapshot` uses an optimistic `revision` lock. A stale revision
  returns `409 wall_revision_conflict`; the client then offers either download
  cloud or overwrite cloud, and the Relay never silently overwrites.
- The wall top bar mirrors the project dashboard with a live status pill, an
  `EN`/`中文` language switch, and a **Share** button; export controls are
  omitted. The wall polls `GET /api/wall` every five seconds, updates the live
  pill on success, and switches chrome language without reloading the page.
- The Share dialog contains the `云链接` action, which opens the hosted quota
  page for email sign-in. Its `gd-session-sync` flow sends a one-time local
  connect code back to the loopback wall; `POST /api/wall/cloud-connect`
  exchanges that code with the Relay, stores the owner session locally, and
  runs the encrypted wall sync. Signed-out browsers are sent to
  `https://seekskills.online/quota/` to log in.

### Safety and rollback

- The wall binds only loopback addresses, rejects cross-origin or non-JSON
  mutations, and only opens projects already registered in the wall registry.
- Rolling back removes the wall registry and UI; project stores and Relay
  shares are untouched. This is a one-way product-contract change because it
  adds local hard limits and mutates persisted goal status on wall actions,
  so merge and release require explicit human approval.

