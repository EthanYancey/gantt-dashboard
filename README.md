<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/logo-light.svg">
    <img src="assets/logo-light.svg" alt="Gantt Diagram Dashboard" width="430">
  </picture>
</p>

<p align="center"><strong>Describe the outcome. Confirm the work. Watch progress move.</strong></p>

<p align="center">Local-only · Node.js 20+ · Zero runtime npm dependencies · MIT</p>

Gantt Diagram Dashboard is a portable Agent Skill and local CLI that turns an
outcome into an evidence-backed progress dashboard. It reads project documents,
Git history, and local AI-agent logs, then shows the current stage, weighted
progress, remaining work, timers, an adaptive completion forecast,
requirements, tests, decisions, checks, and an interactive Gantt timeline.

It works with Codex, Claude Code, DeepSeek harness, and any local agent that can
read `SKILL.md` and run Node.js 20+. There is no MCP server, remote service,
CDN, telemetry, or upload.

<p align="center">
  <a href="assets/dashboard-overview.png"><img src="assets/dashboard-overview.png" width="260" alt="Unified overview: blue summary, vertical stage progress, forecast, and a white data-driven KPI band"></a>
  <a href="assets/dashboard-progress.png"><img src="assets/dashboard-progress.png" width="260" alt="Progress view with colored task lanes and status filters"></a>
  <a href="assets/dashboard-details.png"><img src="assets/dashboard-details.png" width="260" alt="Adaptive requirements, checks, decisions, and activity panels"></a>
</p>

<p align="center"><sub>Overview · task progress · requirements and checks — <a href="assets/dashboard-preview.png">open the full dashboard</a></sub></p>

---

## What it gives you

- **Goal-first onboarding.** Give an agent a natural-language goal. It inspects
  the project, drafts stages and tasks, and asks you to confirm the scope before
  writing anything.
- **Outcome-scoped projects.** A project can span multiple folders,
  repositories, documents, agent sessions, and manual tasks.
- **Incremental scope updates.** Add stages, tasks, or a full JSON plan later.
  Matching tasks keep their status, progress, evidence, and timestamps.
- **Evidence-gated tracking.** Explicit updates are applied. Ambiguous or
  unmatched agent activity stays in `suggestions.json` for review.
- **Safe concurrency.** At most five tasks can be `in_progress` at once. Empty
  tasks are reported for confirmation and are never deleted automatically.
- **Live local dashboard.** A read-only page on `127.0.0.1` updates through
  Server-Sent Events with polling fallback. The overview and lower panels adapt
  to the project's actual data and available width.
- **Offline exports.** Save an interactive single-file HTML snapshot, PNG, PDF,
  or editable PPTX using the same visual hierarchy.
- **No lock-in.** State is plain JSON/JSONL inside `<project>/.gantt-dashboard/`.

## Install

### Let your agent install it

Paste this into a local coding agent:

```text
Clone https://github.com/YanCeyMichael/gantt-diagram-dashboard.git into a local
folder, run ./install.sh from that checkout, and tell me when the skill links
are ready. Do not install extra packages.
```

Then restart the agent session so it reloads its skills.

### From the terminal

```bash
git clone https://github.com/YanCeyMichael/gantt-diagram-dashboard.git
cd gantt-diagram-dashboard
./install.sh
```

The default `--global` install links the self-contained skill into:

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
./install.sh --project --uninstall   # if installed locally
```

**Requires:** Node.js 20 or newer. No npm packages are needed at runtime.

## Use it

Open a local agent in the project folder and invoke the skill with an outcome:

```text
@gantt-diagram-dashboard Track this outcome: ship the first working release
and make the remaining validation work visible.
```

The agent should:

1. Inspect the project, documents, and any existing `.gantt-dashboard` state
   without changing them.
2. Propose stages, tasks, effort, dates, dependencies, and at most five active
   tasks.
3. Show you the scope preview and wait for confirmation.
4. Create or merge the confirmed plan.
5. List any empty tasks separately and ask whether to stop tracking them.

Later, ask the same skill to add more scope:

```text
@gantt-diagram-dashboard Add security review and release validation to the
tracked scope. Show me the new tasks before merging.
```

The agent previews the difference and uses `plan merge` or `add stage/task`.
Existing progress is preserved. If you explicitly say “直接合并”, the agent may
skip the preview.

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

For a new project, `init --plan` writes the confirmed tree atomically without
creating the `define-goal` placeholder:

```bash
GTD="node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs"

$GTD init \
  --home "$PWD" \
  --goal "Ship the agreed outcome" \
  --plan plan.json
```

For an existing project:

```bash
$GTD plan merge --home "$PWD" --file more-work.json
$GTD plan merge --home "$PWD" --file -   # read JSON from stdin
```

### Track progress

```bash
$GTD update --home "$PWD" --task T01 --status in_progress --progress 60 \
  --note "Core flow implemented"
$GTD update --home "$PWD" --task T01 --status done \
  --note "Merged core flow"

$GTD add stage --home "$PWD" --title "Validation"
$GTD add task --home "$PWD" --title "Run device checks" \
  --stage Validation --effort 2 --due 2026-12-18

$GTD event --home "$PWD" --type activity --task T01 \
  --source deepseek-harness --summary "Inspected parser"
$GTD event --home "$PWD" --type test.result --name "unit tests" \
  --command "npm test" --status passed --passed-count 18 --failed-count 0
```

Other harnesses can pass events through `--log FILE` or append generic JSONL
to `.gantt-dashboard/events.jsonl`.

Remove an empty task only after confirming with the user:

```bash
$GTD remove task define-goal --home "$PWD" --confirm
```

Non-empty tasks require `--force` in addition to `--confirm`.

### Open and export

```bash
$GTD serve --home "$PWD"

$GTD export html --home "$PWD" --out reports/status.html --lang zh
$GTD export png  --home "$PWD" --out reports/status.png
$GTD export pdf  --home "$PWD" --out reports/status.pdf
$GTD export pptx --home "$PWD" --out reports/status.pptx --lang zh
```

The server binds only `127.0.0.1`. The exported HTML embeds CSS, JavaScript,
the snapshot, and inert PptxGenJS source, and works offline from `file://`.

### More commands

```bash
$GTD sync --home "$PWD"              # rescan Git and matching agent logs
$GTD sync --home "$PWD" --docs       # refresh requirements, tests, decisions
$GTD add requirement --home "$PWD" --text "Export must work offline"
$GTD set requirement R01 --home "$PWD" --status done
$GTD init --home "$PWD" --source . --source ../shared-docs
```

Run `$GTD --help` for every flag. `SPEC.md` and
`skills/gantt-diagram-dashboard/SKILL.md` document the full state and workflow.

## What the dashboard shows

| Block | What it shows |
|---|---|
| **Overview shell** | One bounded block: blue current-stage summary, weighted completion, ETA/confidence, and vertical stage progress |
| **KPI band** | Tasks and working time always show; requirements and tests appear when present, reflowing the white band from two to four columns |
| **Progress / Gantt** | Colored task lanes, status filters, collapsible stages, timeline axis, and task details |
| **Requirements / Checks** | Documented requirements, task links, test health, evidence coverage, and forecast reliability |
| **Attention / Decisions / Feed** | Blockers, unresolved suggestions, recorded decisions, and recent agent activity |
| **Exports** | PNG, PDF, and editable PPTX with the same hierarchy |

Empty secondary panels are hidden, and remaining panels flow into one adaptive
two/three-column grid instead of fixed left and right stacks. Timers tick once
per second in the live page; the static HTML snapshot freezes timers but keeps
filters, Progress/Gantt switching, task details, and language switching
interactive.

## How it works

1. **Scan.** Read configured sources, Git history, and matching Codex/Claude
   sessions. Other agents can contribute through generic JSONL or `event`.
2. **Confirm.** Turn the outcome into stages and tasks, review the draft, and
   confirm the scope before committing it.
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
| Codex | Install the skill; run the local CLI |
| Claude Code | Install the skill; run the local CLI |
| DeepSeek harness | Install the skill; use the CLI and generic events |
| Any local shell/Node agent | Read `SKILL.md` and run the CLI |

`skills/gantt-diagram-dashboard/` is self-contained and portable. This version
is intentionally local-only and does not include MCP or a remote API.

## Privacy and boundaries

- Runtime binds `127.0.0.1` only; no CDN, telemetry, or external requests.
- The browser is read-only; mutate state through the CLI, Agent, or local files.
- Only `<home>/.gantt-dashboard/` is written by normal use.
- Source documents and Git history are never overwritten.
- Evidence with ambiguous matches stays in `suggestions.json`.
- Empty tasks are never deleted automatically.
- Public examples remain synthetic. A real project's state stays local.
- Not a SaaS or replacement for Jira, Linear, or GitHub Projects.

## Project files

```text
skills/gantt-diagram-dashboard/
  SKILL.md                 portable agent instructions
  scripts/gantt-dashboard.mjs
  scripts/lib/             scanner, planner, evidence, forecast, server, export
  assets/dashboard/        local UI and pinned PptxGenJS bundle
examples/demo-project/     synthetic demo
SPEC.md                    product and engineering spec
docs/tickets/              implementation tickets
```

Project state:

```text
<home>/.gantt-dashboard/
  project.json
  state.json
  events.jsonl
  activity.jsonl
  history.jsonl
  suggestions.json
```

## Development

```bash
npm test
```

Tests cover weighted progress, plan merge, concurrency limits, empty-task
protection, document/Git/log scanning, CLI, live SSE server, bilingual
dashboard, offline HTML/PNG/PDF/PPTX exports, installer, and packaging.

CLI PNG/PDF requires Playwright and can fall back to an installed Chrome/Edge
channel. The browser export buttons need no extra package.

## Third-party notices

- PptxGenJS 4.0.1 — MIT — vendored under
  `skills/gantt-diagram-dashboard/assets/dashboard/vendor/pptxgenjs/`.
  Its license is included beside the bundle.

## License

MIT — see [LICENSE](LICENSE).
