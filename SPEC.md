# Gantt Diagram Dashboard — Specification

## 1. Problem

Long-running projects built with multiple AI agents rarely have an accurate,
always-current progress view. Traditional task managers require constant manual
maintenance and usually treat a repository folder as the whole project. They do
not answer the practical questions:

- What stage is the project in now?
- What work remains, and what is blocked?
- How fast has the project actually been progressing?
- When is completion likely, and how uncertain is that estimate?

`gantt-diagram-dashboard` is a portable Agent Skill and local CLI. It creates a
live, low-memory HTML dashboard from a project's goal, documents, source
folders, Git history, and local AI-agent logs.

## 2. Non-Goals

- Not a multi-user SaaS, issue tracker, or replacement for Jira/Linear.
- Not a cloud service; no telemetry, accounts, or network calls at runtime.
- Not an autonomous planner that silently invents scope or marks work complete.
- Not a general-purpose spreadsheet or BI tool.
- Not an MCP server in the first release; MCP can be added later without
  changing the CLI or state model.

## 3. User-Visible Behavior

### 3.1 Project identity and scope

A project is defined by its intended outcome, not just a folder:

- `goal`: outcome the project is trying to produce.
- `definition_of_done`: explicit completion conditions.
- `sources`: one or more folders, files, Git repositories, agent sessions, or
  manual notes that may provide evidence.
- `out_of_scope`: work intentionally excluded.
- `home`: the folder that owns `.gantt-dashboard/`.

Default initialization in a folder creates a single source `.`. A project that
spans several folders or repositories selects one home folder and adds other
sources explicitly. Manual work items are allowed even when they have no file
source.

### 3.2 Bootstrap at any project stage

`init` scans the configured sources and creates a draft state:

- README, PRD, SPEC, AGENTS/CLAUDE files, docs, tickets, plans, TODO/BACKLOG
  checklists.
- Git history when a source is a repository.
- Existing local Codex and Claude Code logs filtered to this project.
- Explicitly provided generic JSONL events.

The scan produces `project.json`, `state.json`, `activity.jsonl`,
`history.jsonl`, and `suggestions.json` under `.gantt-dashboard/`.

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
  blue section contains the current stage pill, narrative completion summary
  (`N of M tasks complete, K remaining`), ETA interval and confidence, and
  vertical stage progress. The hero is the only current-stage context in the
  page header.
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
  open by default.
- Clicking a task opens an accessible detail dialog with status, stage, dates,
  effort, progress, dependencies, blocker, evidence, linked requirements, and
  linked tests.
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
  vertical stage progress, data-driven KPI band, and task-lane visual language.
- PDF: print stylesheet browser export; optional Playwright fallback via CLI.
- PPTX: local bundled generator producing editable text and shape slides:
  unified overview shell, KPI/Progress lanes, Gantt timeline, and
  requirements/checks detail.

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

`sync --docs` refreshes discovered requirements/tests/decisions while preserving
existing curated records and statuses.

### 3.10 Local agent onboarding and scope expansion

This version supports local shell/Node.js 20+ agents such as Codex, Claude
Code, DeepSeek harness, and generic CLI agents. It does not provide MCP or a
remote service.

When an agent is invoked with `@gantt-diagram-dashboard` and a natural-language
goal:

1. Inspect the project and available documents without mutating state.
2. Draft stages, tasks, initial progress, and active-task concurrency.
3. Ask the user to confirm the scope before writing state. If existing empty
   tasks are present, ask separately whether to stop tracking and remove them.
4. Apply the confirmed plan with `init --plan`, `plan merge`, or `add`.
5. During execution, record status changes with `update` and activity/waiting/
   test results with `event`.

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
without the default `define-goal` placeholder. `plan merge --file FILE|-`
merges into an existing project without deleting or resetting existing work.
Existing tasks match by explicit ID first and normalized title within a stage
second. Matching preserves status, progress, evidence, and timestamps, and only
fills missing metadata.

At most five tasks may be `in_progress` at once. Any CLI mutation or plan
import that would start a sixth active task exits with code 2 and leaves state
unchanged. Existing state files with more than five active tasks remain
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

## 4. Architecture and Data Flow

```text
project.json + state.json
        ▲            │
        │            ▼
documents/Git ──► scan ──► evidence gate ──► progress + timers + forecast
agent logs    ──► normalize                 │
manual CLI    ──────────────────────────────┤
                                           ▼
                                   .gantt-dashboard/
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
- `export`: offline PNG/PDF/PPTX export adapters.
- `cli`: small command interface used by any agent harness.

### 4.2 State files

`.gantt-dashboard/project.json`

- schema version, project id/name, goal, definition of done, home, effort unit,
  sources, out-of-scope, created/started timestamps, locale preference.

`.gantt-dashboard/state.json`

- project metadata plus stages/groups/tasks/milestones, requirements, tests,
  decisions, and computed summary.

`.gantt-dashboard/activity.jsonl`

- append-only normalized activity and evidence events.

`.gantt-dashboard/history.jsonl`

- progress/remaining-effort snapshots used to calculate velocity.

`.gantt-dashboard/suggestions.json`

- unresolved proposed updates with source, confidence, and reason.

All writes are atomic (temporary file in the same directory then rename).

## 5. Interfaces

### 5.1 CLI

```text
gantt-dashboard init [--home DIR] [--goal TEXT] [--source PATH ...]
                    [--plan FILE|-]
gantt-dashboard sync [--home DIR] [--log PATH ...]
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
gantt-dashboard plan merge --file FILE|- [--json]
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

`skills/gantt-diagram-dashboard/SKILL.md` describes:

- when to use the skill
- how to initialize or refresh a project
- how to inspect documents and map outcomes to stages/tasks
- how to update state only with evidence
- how to start the local dashboard
- privacy and safety boundaries

The skill is usable by any harness that can read `SKILL.md` and run Node.js.

## 6. Failure Modes and Recovery

- Missing `.gantt-dashboard/`: `status`/`serve` report initialization needed;
  `init` creates it without deleting user files.
- Corrupt JSON: preserve the corrupt file as `*.corrupt-<timestamp>`, report the
  path, and refuse silent overwrite.
- Unreadable source/log: record a diagnostic and continue.
- Port already in use: select another ephemeral port and print the URL.
- Browser disconnected: keep serving until idle timeout, then exit cleanly.
- No forecast history: show insufficient data, never zero/negative dates.
- Ambiguous log suggestion: store in `suggestions.json`, do not mutate tasks.
- Invalid plan: reject the entire merge, report field and stage/task context,
  and leave state untouched.
- Sixth concurrent task: reject with the active task IDs listed and leave state
  untouched.
- Empty-task removal: require `--confirm`; reject non-empty tasks unless
  `--force` is also supplied.
- Invalid event: reject before appending to `events.jsonl`.

## 7. Security and Privacy Boundaries

- Local-only by default: server binds `127.0.0.1`, no telemetry, no external
  resources, no upload.
- Source reads are limited to configured sources plus explicitly enabled local
  agent log roots.
- Agent logs are filtered by recorded working directory matching the project
  home or configured source roots; other sessions are ignored unless explicitly
  linked.
- Only summaries, timestamps, task references, and evidence paths are written
  into activity/state. Secrets in log content are not copied.
- The browser UI is read-only; state mutation happens through local CLI or
  files.
- Export libraries execute locally and are loaded only on demand.
- The public repository contains synthetic examples only; real project data
  from FluentTalk is never committed.
- Plan imports and events are local CLI inputs only; no MCP, remote service, or
  network mutation endpoint is added.
- Empty tasks are never silently deleted; task removal requires explicit
  confirmation.

## 8. Acceptance Criteria

1. Public GitHub repository contains MIT license, README, standard
   `SKILL.md`, installer, CLI, dashboard, exports, tests, and a synthetic demo.
2. A fresh project can initialize in one command; a multi-folder project can
   configure multiple sources while keeping one home.
3. FluentTalk for Dota 2 (`/Users/yancey/Documents/ChatGPT/Dota2实时翻译软件`)
   initializes successfully at its current stage, imports its README/SPEC/
   tickets/Git history, and produces a populated dashboard.
4. Only `.gantt-dashboard/` is added inside FluentTalk; source files and Git
   history are untouched.
5. Weighted progress updates correctly at task, group, stage, and project
   levels after completion events.
6. Fewer than two completions shows plan date or insufficient data; later
   completions produce three ETA dates and confidence, recalculated on sync.
7. Dashboard displays one unified overview shell with blue summary and white
   KPI band, vertical stage progress, data-driven KPIs, Progress/Gantt toggle,
   task filter chips, task detail dialog, requirements/decisions/checks, feed,
   timers, and current stage/ETA.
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
21. At most five tasks are `in_progress`; a sixth start returns exit code 2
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

## 9. Rollout, Rollback, and Migration

- Initial rollout is a new repository and local symlink installation.
- No existing data migration is required; schema version starts at `1`.
- Rollback removes global symlinks and `.gantt-dashboard/` from a project.
- All state is plain JSON/JSONL, so users can back up, diff, or delete it
  without affecting source repositories.
- New plan/event/remove commands are additive; existing state schemas and CLI
  calls remain valid.
- Rollback by reverting the ticket commits; no state migration is required.

