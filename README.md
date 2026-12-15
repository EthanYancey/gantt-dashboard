# Gantt Diagram Dashboard

A portable Agent Skill and local CLI that turns an existing project into a
live project-progress dashboard. It reads project documents, Git history, and
local AI-agent logs, then shows current stage, weighted progress, remaining
work, timers, an adaptive completion forecast, requirements, checks, and an
interactive Progress/Gantt timeline.

Built for Codex, Claude Code, DeepSeek harness, and any shell-capable agent.
Runtime is local-only and uses Node.js 20+ with zero npm runtime dependencies.

![Gantt Diagram Dashboard preview](assets/dashboard-preview.png)

## What it does

- Defines a project by its **goal, definition of done, and sources** — not only
  a folder. A project can include multiple folders, repositories, files, agent
  sessions, and manual work items.
- Bootstraps at any project stage from README, SPEC, PRD, AGENTS/CLAUDE,
  tickets, plans, checklists, Git history, and matching agent logs.
- Tracks weighted progress across tasks, groups, stages, and the whole project.
- Applies progress updates only from explicit evidence; ambiguous log matches
  become review suggestions instead of silently changing state.
- Tracks supplementary requirements, tests, and decisions with derived checks
  for goal clarity, requirement linkage, test health, and evidence coverage.
- Shows project, current-stage, and active-task timers with idle time separated.
- Forecasts optimistic/expected/pessimistic completion dates with confidence
  once at least two weighted items are complete. Planned dates remain visible.
- Serves a low-memory bilingual live dashboard on `127.0.0.1` with SSE updates
  and polling fallback. The focused reference-inspired UI has a spacious hero
  summary, four KPI cards, Progress/Gantt views, filters, task details, and
  secondary requirements, decisions, checks, and activity panels that appear
  only when they contain useful data.
- Exports a single-file interactive offline HTML snapshot, plus PNG, PDF, and
  editable PPTX with the same visual hierarchy. PPTX uses the vendored MIT
  PptxGenJS 4.0.1 bundle; no CDN or network resource is used.

## Install

```bash
git clone git@github.com:YanCeyMichael/gantt-diagram-dashboard.git
cd gantt-diagram-dashboard
./install.sh
```

The default `--global` mode creates symlinks in:

- `~/.agents/skills/gantt-diagram-dashboard`
- `~/.codex/skills/gantt-diagram-dashboard`
- `~/.claude/skills/gantt-diagram-dashboard`

Project-local installation:

```bash
./install.sh --project
```

Clean removal (only links owned by this checkout):

```bash
./install.sh --uninstall
```

If installed with `--project`, remove those local links with:

```bash
./install.sh --project --uninstall
```

## Quick start

### Start from a confirmed agent plan

An agent with local shell/Node access can turn a natural-language goal into a
confirmed task tree in one command:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs init \
  --home "$PWD" \
  --goal "Ship the agreed outcome" \
  --plan plan.json
```

Merge later scope changes without resetting existing progress:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs plan merge \
  --home "$PWD" --file more-work.json
```

Add one stage or task, record process events, or remove a confirmed empty task:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs add stage \
  --home "$PWD" --title "Validation"
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs add task \
  --home "$PWD" --title "Run device checks" --stage Validation --effort 2
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs event \
  --home "$PWD" --type activity --task T01 --summary "Updated parser"
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs event \
  --home "$PWD" --type test.result --name "unit tests" \
  --command "npm test" --status passed --passed-count 18 --failed-count 0
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs remove task T01 \
  --home "$PWD" --confirm
```

The default plan schema is `{ "stages": [{ "title", "tasks": [...] }] }`. At
most five tasks can be `in_progress`; empty tasks are never auto-deleted.

Initialize a project folder:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs init --home "$PWD"
```

Start the live dashboard:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs serve --home "$PWD"
```

Update a task:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs update \
  --home "$PWD" --task T01 --status done --note "Merged parser implementation"
```

Sync Git and agent logs:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs sync --home "$PWD"
```

Refresh requirements, test suites, and decisions discovered in project docs:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs sync \
  --home "$PWD" --docs
```

Add or update supplementary items:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs add requirement \
  --home "$PWD" --text "Export must work offline" --task T04
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs add test \
  --home "$PWD" --name "npm test" --command "npm test" --status passed
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs add decision \
  --home "$PWD" --text "Keep runtime local" --status made
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs set \
  requirement R01 --home "$PWD" --status done
```

Export:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs export pptx \
  --home "$PWD" --out reports/status.pptx --lang zh
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs export html \
  --home "$PWD" --out reports/status.html --lang zh
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs export png \
  --home "$PWD" --out reports/status.png
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs export pdf \
  --home "$PWD" --out reports/status.pdf
```

## Multi-source project

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs init \
  --home /path/to/project-home \
  --goal "Ship the product outcome" \
  --source . \
  --source ../shared-docs \
  --source ../other-repository
```

The selected `--home` owns `.gantt-dashboard/`. Every other source is explicit
in `project.json`.

## Supported agent logs

`sync` reads local logs without uploading them:

- Codex: `~/.codex/sessions`, `~/.codex/archived_sessions`
- Claude Code: `~/.claude/projects`
- Generic: `.gantt-dashboard/events.jsonl` and any `--log FILE`

Sessions from Codex/Claude are included only when their recorded working
directory matches the project home or a configured source directory.

Other harnesses, including DeepSeek harness, can append or supply JSONL:

```json
{"ts":"2026-12-15T12:00:00Z","type":"activity","source":"deepseek-harness","summary":"Working on dashboard"}
{"ts":"2026-12-15T12:05:00Z","type":"task.completed","source":"deepseek-harness","taskId":"T04"}
```

Test results are accepted only from explicit pass/fail evidence. Unmatched tests
remain `not_run`; undocumented status is never guessed.

## Supplementary project model

The state can include:

- `requirements`: `open`, `in_progress`, `done`, or `deferred`
- `tests`: `passed`, `failed`, `skipped`, `running`, or `not_run`
- `decisions`: `open` or `made`
- derived `checks`: goal, definition of done, requirement linkage, tests,
  evidence coverage, and forecast confidence

`sync --docs` adds newly discovered records without resetting task progress or
overwriting curated statuses. `add` and `set` manage records explicitly from
any agent harness. The browser remains read-only.

Discovery reads requirements from SPEC/PRD/acceptance lists, decisions from
ADRs, explicit decision lines, and `Decision`/`决策` sections, and tests from
test files or documented pass/fail results.

## State files

```text
<project>/.gantt-dashboard/
  project.json      goal, definition of done, sources, effort unit
  state.json        stages, groups, tasks, milestones, requirements, tests,
                    decisions, and computed summary/checks
  activity.jsonl    append-only normalized evidence and activity
  history.jsonl     progress snapshots used for velocity
  suggestions.json  ambiguous or unmatched log items for review
```

State writes are atomic. Corrupt JSON is preserved as
`*.corrupt-<timestamp>` instead of being overwritten.

## Design boundaries

- Local-only: server binds `127.0.0.1`, no telemetry, no external runtime assets.
- Not a SaaS or replacement for Jira/Linear/GitHub Projects.
- No MCP server in v1; the CLI and `SKILL.md` are the cross-agent interface.
- The browser dashboard is read-only; mutate state through the CLI or files.
- Unmatched or ambiguous agent entries are never auto-applied.
- Public examples are synthetic. Real project data stays in the local project.
- Exported HTML embeds its CSS, JavaScript, snapshot, and PPTX library so it
  remains interactive from `file://` without a server or network.

## Development

Requires Node.js 20 or newer. No npm dependencies are needed to run the skill.

```bash
npm test
```

Tests cover the weighted state engine, supplementary model and checks,
document/Git/log scanning, CLI, live SSE server, bilingual redesigned
dashboard, PNG canvas output, offline interactive HTML/PPTX export, and static
asset integrity. CLI PNG/PDF uses Playwright or a local Chrome/Edge channel
when available; the browser buttons work without Playwright.

The dashboard preview is generated from the synthetic demo project in
`examples/demo-project`.

## Third-party notices

- PptxGenJS 4.0.1 — MIT — vendored at
  `skills/gantt-diagram-dashboard/assets/dashboard/vendor/pptxgenjs/`.
  Its license is included beside the bundle.

## License

MIT — see [LICENSE](LICENSE).
