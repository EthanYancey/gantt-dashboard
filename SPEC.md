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

The browser UI is one responsive page served on `127.0.0.1`:

- Header: project name, current stage, overall progress, remaining work,
  project/stage/task timers, ETA interval and confidence.
- Main view: stage-grouped Gantt timeline with a Today line, colored task bars
  (done, in-progress, blocked, not-started), milestones, percent labels, and
  optional dependency indicators.
- Detail areas: blockers and risks, next actions, recent agent activity,
  unresolved suggestions.
- Collapsible stages/groups; keyboard accessible; reduced-motion support.
- Auto-refresh over Server-Sent Events with polling fallback.
- Chinese/English automatic selection, with `?lang=zh` or `?lang=en` override.
- No frontend framework and no network resources.

### 3.8 Exports

The dashboard can export the current view:

- PNG: generated offline in the browser from the current summary/Gantt.
- PDF: print stylesheet browser export; optional Playwright fallback via CLI.
- PPTX: local bundled generator producing editable text and shape slides:
  overview, Gantt timeline, stage detail.

Export libraries are pinned, stored in the repository with licenses, and
loaded only when an export starts. No CDN is used.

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
- `server`: localhost static/API/SSE server, file watching, idle shutdown.
- `export`: offline PNG/PDF/PPTX export adapters.
- `cli`: small command interface used by any agent harness.

### 4.2 State files

`.gantt-dashboard/project.json`

- schema version, project id/name, goal, definition of done, home, effort unit,
  sources, out-of-scope, created/started timestamps, locale preference.

`.gantt-dashboard/state.json`

- project metadata plus stages/groups/tasks/milestones and computed summary.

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
gantt-dashboard sync [--home DIR] [--log PATH ...]
gantt-dashboard status [--home DIR] [--json]
gantt-dashboard update --task ID --status STATUS [--progress N]
                       [--effort N] [--note TEXT]
gantt-dashboard serve [--home DIR] [--port N] [--no-open]
                      [--idle-minutes N]
gantt-dashboard export html --out PATH
gantt-dashboard export png  --out PATH
gantt-dashboard export pdf  --out PATH
gantt-dashboard export pptx --out PATH [--lang zh|en]
```

Exit codes: `0` success, `2` invalid input/state, `3` unsupported environment
(for example PDF/Png CLI without a browser), `1` unexpected failure.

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
7. Dashboard displays current stage, remaining work, colored task bars,
   project/stage/task timers, Gantt timeline, blockers, and recent activity.
8. A state change is reflected in an open dashboard within 2 seconds; timers
   tick once per second.
9. PNG, PDF, and PPTX exports work offline; PPTX text/shapes are editable.
10. Node server idle RSS is <= 80 MB in the test environment.
11. Codex/Claude log adapters include only project-matching sessions; generic
    JSONL events work for other harnesses.
12. Global installer links the skill into `.agents/skills`, `.codex/skills`,
    and `.claude/skills` and supports clean uninstall.

## 9. Rollout, Rollback, and Migration

- Initial rollout is a new repository and local symlink installation.
- No existing data migration is required; schema version starts at `1`.
- Rollback removes global symlinks and `.gantt-dashboard/` from a project.
- All state is plain JSON/JSONL, so users can back up, diff, or delete it
  without affecting source repositories.

