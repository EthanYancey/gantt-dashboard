---
name: gantt-diagram-dashboard
description: >
  Create and maintain a live project progress dashboard with a Gantt timeline,
  weighted progress bars, timers, evidence-gated updates, adaptive completion
  forecasts, requirements/tests/decisions/checks, and offline interactive
  HTML plus PNG/PDF/PPTX exports. Use when the user asks how a project is
  progressing, wants a project status overview, roadmap dashboard, Gantt chart,
  progress tracking, completion estimate, or wants to track work across
  folders, repositories, documents, and AI-agent logs.
---

# Gantt Diagram Dashboard

Turn an existing project into a current, evidence-backed dashboard. The skill
works at any project stage and is designed for Codex, Claude Code, DeepSeek
harness, and any agent that can read this file and run Node.js 20+.

## Core principles

- A project is its **outcome and required work**, not only one folder.
- A dashboard is useful only if updates are **evidence-gated**.
- Completion dates are **ranges with confidence**, never invented precision.
- All runtime work is local. Do not upload project content, logs, or state.
- Do not overwrite project documents or mark ambiguous work complete.

## Command locations

When this skill is installed through `install.sh`, the skill directory is
usually one of:

- `~/.agents/skills/gantt-diagram-dashboard`
- `~/.codex/skills/gantt-diagram-dashboard`
- `~/.claude/skills/gantt-diagram-dashboard`

Throughout this file, `$GTD` means running the CLI from the installed skill
directory:

```bash
GTD="node /absolute/path/to/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs"
$GTD --help
```

If the current working directory is already the skill directory, use
`GTD="node scripts/gantt-dashboard.mjs"`. If `gantt-dashboard` is linked into
your `PATH`, `$GTD` can simply be `gantt-dashboard`.

## Workflow

### 1. Initialize or refresh

For a new dashboard in the current project folder:

```bash
$GTD init --home "$PWD"
```

For a project spanning several folders, choose one home directory and add
sources explicitly:

```bash
$GTD init \
  --home /path/to/project-home \
  --goal "Ship the outcome described in the product docs" \
  --source . \
  --source ../shared-docs \
  --source ../other-repository
```

`init` scans README, SPEC, PRD, AGENTS/CLAUDE files, docs, tickets, plans,
TODO/BACKLOG checklists, Git history, and local Codex/Claude sessions whose
recorded working directory matches this project. It creates:

```text
<home>/.gantt-dashboard/
  project.json
  state.json
  activity.jsonl
  history.jsonl
  suggestions.json
```

The scan also captures requirements from SPEC/PRD/acceptance lists, decisions
from ADR files, explicit decision lines, and `Decision`/`决策` sections, and
test suites from test files or documented pass/fail results. Unknown test
outcomes stay `not_run`.

If `.gantt-dashboard/` already exists, run `sync` instead.

### 2. Review the draft state

The scanner creates a draft. Before treating it as authoritative:

1. Read `project.json` and confirm `goal`, `definition_of_done`, `sources`, and
   `out_of_scope`.
2. Read `state.json`. Confirm stage names, task titles, weights, dates, and
   dependencies make sense for the actual project.
3. Fix or enrich the state by editing `state.json` or using the CLI. Keep only
   actions required to reach the outcome. Manual work items are allowed.
4. If the user has not provided estimates, leave effort empty; the model uses
   equal weights and keeps confidence low rather than inventing precision.
5. Review discovered `requirements`, `tests`, and `decisions`. Keep conservative
   statuses when evidence is incomplete.

Do not add speculative tasks or invent progress percentages. A reasonable
initial stage can be named after the current delivery phase; rename arbitrary
ticket buckets when the project has clearer product phases.

### 3. Update progress with evidence

Use the CLI when work status changes:

```bash
$GTD update \
  --home "$PWD" --task T01 --status done --note "Merged parser implementation"

$GTD update \
  --home "$PWD" --task T02 --status in_progress --progress 60
```

Supported statuses: `not_started`, `in_progress`, `blocked`, `done`.
`done` sets progress to 100; `not_started` sets it to 0.

Evidence policy:

- **Apply directly:** explicit CLI updates, explicit `task.completed` /
  `task.started` / `task.blocked` / `task.progress` events, clearly checked
  document checkboxes linked to a task, and exact-title matches from an agent's
  explicit task list.
- **Suggest only:** unmatched, fuzzy, duplicate-title, or semantically
  ambiguous log entries. They land in `suggestions.json` and never change
  progress automatically.
- Record a short note or source reference for every completion.

### 4. Maintain requirements, tests, and decisions

Use the CLI for supplementary records:

```bash
$GTD add requirement --home "$PWD" --text "Export must work offline" --task T04
$GTD add test --home "$PWD" --name "npm test" --command "npm test" --status passed
$GTD add decision --home "$PWD" --text "Keep runtime local" --status made

$GTD set requirement R01 --home "$PWD" --status done
$GTD set test TEST-01 --home "$PWD" --status passed --command "npm test"
$GTD set decision D01 --home "$PWD" --status made
```

Supported requirement statuses: `open`, `in_progress`, `done`, `deferred`.
Supported test statuses: `passed`, `failed`, `skipped`, `running`, `not_run`.
Supported decision statuses: `open`, `made`.

Checks are derived, never manually edited:

- project goal and definition of done are explicit
- requirements are linked to tasks
- tests have no failures and pending tests are visible
- completed tasks have evidence
- forecast confidence is adequate

Refresh discovered records without resetting task progress:

```bash
$GTD sync --home "$PWD" --docs
```

`sync --docs` preserves existing curated statuses and adds only new scan
findings.

### 5. Sync logs and Git history

```bash
$GTD sync --home "$PWD"
```

The sync reads:

- Codex sessions under `~/.codex/sessions` and `~/.codex/archived_sessions`
- Claude Code sessions under `~/.claude/projects`
- `.gantt-dashboard/events.jsonl`
- any `--log FILE` or `--session FILE` explicitly provided

Only Codex/Claude sessions whose working directory matches the project home or
a configured source directory are included. For other harnesses, write generic
JSONL events:

```json
{"ts":"2026-12-15T12:00:00Z","type":"activity","source":"deepseek-harness","summary":"Working on dashboard"}
{"ts":"2026-12-15T12:05:00Z","type":"task.completed","source":"deepseek-harness","taskId":"T04"}
{"ts":"2026-12-15T12:10:00Z","type":"waiting","source":"deepseek-harness","summary":"Waiting for user decision"}
```

Then run `sync` with `--log <file>`. Malformed lines are ignored with a
diagnostic. Never copy secrets, prompts, or raw tool output into the event
summary.

### 6. Start the live dashboard

```bash
$GTD serve \
  --home "$PWD" --port 4276
```

The server binds only `127.0.0.1`. It serves a responsive bilingual dashboard:

- spacious blue hero with current stage, weighted completion summary,
  ETA/confidence, and stage-progress strip
- four KPI cards for requirements, tasks, tests, and working time
- Progress view by default plus a Gantt toggle, status filters, collapsible
  stages, and an accessible task-detail dialog
- secondary requirements, blockers/suggestions, decisions, derived checks, and
  recent activity panels; empty panels stay hidden
- PNG and PPTX browser exports, PDF via print dialog

The page updates automatically when state changes (SSE, with polling fallback).
State changes normally appear within two seconds. The server stops after 60
idle minutes by default; `--idle-minutes 0` disables idle shutdown.

### 7. Export

```bash
$GTD export html \
  --home "$PWD" --out reports/status.html --lang zh
$GTD export pptx \
  --home "$PWD" --out reports/status.pptx --lang zh
$GTD export png \
  --home "$PWD" --out reports/status.png
$GTD export pdf \
  --home "$PWD" --out reports/status.pdf
```

HTML export is a single-file interactive snapshot: CSS, JavaScript, current
state, and the PPTX library are embedded, so filters, view switching, task
details, and language switching work offline from `file://`. Timers are frozen
at snapshot time.

PPTX generation is fully local using the pinned MIT PptxGenJS 4.0.1 bundle.
Slides use the same hero, stage strip, KPI, task-lane, Gantt, and
requirements/checks hierarchy with editable text and shapes. PNG/PDF are
generated in the browser by default. CLI PNG/PDF uses an installed Playwright
or Chrome/Edge channel; if neither exists, it exits with code 3.

## State model

```text
Project (goal + definition of done + sources)
  Stage
    Optional group
      Task or milestone
Supplementary
  Requirements + linked tasks
  Tests + explicit status/counts
  Decisions
  Derived checks
```

Tasks contain id, title, status, progress, effort, optional dates, dependencies,
and evidence. Effort is hours or points; missing effort falls back to weight 1.

Rollups are weighted by effort. Stage and project progress recalculate after
every accepted mutation. Milestones may have weight 0.

The forecast stays honest:

- fewer than two completed weighted items: `insufficient_data`
- two or more completions: optimistic / expected / pessimistic dates and a
  low/medium/high confidence
- blocked and unestimated tasks widen the pessimistic estimate
- planned dates remain visible and are never overwritten by the forecast

History snapshots and active agent days drive velocity. Idle days do not inflate
progress speed.

The browser dashboard is read-only. Mutate state only through the CLI, agent
workflow, or files. Ambiguous evidence stays in `suggestions.json`.

## Safety boundaries

- Never delete or overwrite source documents, Git history, or unrelated files.
- The only default project mutation is `<home>/.gantt-dashboard/`.
- Never mark a task complete from a guess. Store ambiguity in
  `suggestions.json`.
- Do not include real project logs or state in a public example.
- Do not make network requests at dashboard runtime; all assets are local.
- Do not expose the server beyond `127.0.0.1`.

## Troubleshooting

- `No Gantt Dashboard project found`: run `init` or check `--home`.
- Corrupt JSON: the store preserves it as `*.corrupt-<timestamp>` and exits
  with code 2; inspect the backup before reinitializing.
- Empty dashboard: run `status --json`, check that `state.json` contains stages
  and tasks, and that documents are under a configured source folder.
- Logs not appearing: verify the agent session `cwd` matches the project home or
  configured source, or pass an explicit generic `--log` file.
- Requirements missing: run `sync --docs`; verify headings include
  Requirements, Acceptance Criteria, or their Chinese equivalents.
- Tests all `not_run`: add explicit pass/fail output or use `add test` / `set
  test`; the scanner does not infer test status.
