# Gantt Diagram Dashboard

A portable Agent Skill and local CLI that turns an existing project into a
live project-progress dashboard. It reads project documents, Git history, and
local AI-agent logs, then shows current stage, weighted progress, remaining
work, timers, an adaptive completion forecast, and an interactive Gantt
timeline.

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
- Shows project, current-stage, and active-task timers with idle time separated.
- Forecasts optimistic/expected/pessimistic completion dates with confidence
  once at least two weighted items are complete. Planned dates remain visible.
- Serves a low-memory bilingual live dashboard on `127.0.0.1` with SSE updates
  and polling fallback.
- Exports editable PPTX, standalone HTML, PNG, and PDF offline. PPTX uses the
  vendored MIT PptxGenJS 4.0.1 bundle; no CDN or network resource is used.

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

## State files

```text
<project>/.gantt-dashboard/
  project.json      goal, definition of done, sources, effort unit
  state.json        stages, groups, tasks, milestones, computed summary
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

## Development

Requires Node.js 20 or newer. No npm dependencies are needed to run the skill.

```bash
npm test
```

Tests cover the weighted state engine, document/Git/log scanning, CLI, live SSE
server, bilingual dashboard rendering, offline HTML/PPTX export, and static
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
