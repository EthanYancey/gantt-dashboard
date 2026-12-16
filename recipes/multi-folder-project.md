# Recipe: Multi-folder project

**Use when:** One outcome spans several folders or repositories, but you want
one progress view and one goal.

## Input

- One project home folder that will own `.gantt-dashboard/`.
- Two or more source folders, files, or repositories.
- One shared outcome across those sources.

## Copyable prompt

```text
Use @gantt-dashboard to track one shared outcome across these source folders:
- /path/to/program
- /path/to/materials
- /path/to/operations

Keep one project home and treat all three folders as tracked sources. Inspect
them for candidate goal, scope, and acceptance criteria, then ask me one stage
at a time to confirm. Do not copy or overwrite files from the source folders.

After confirmation, propose a plan that covers the combined outcome and wait
for approval before writing state. Open one live dashboard for the project.
```

## What the Agent should do

1. Ask which folder should own `.gantt-dashboard/`.
2. Add the other folders explicitly as sources instead of copying them.
3. Confirm the combined goal, scope, exclusions, and acceptance criteria.
4. Build stages that cut across the real work, not merely one folder per
   column.
5. Run `ensure` once and reuse the same dashboard URL.
6. Keep all source folders and their Git histories unchanged.

## Expected result

- One dashboard with “Sources 3” visible in the goal scope summary.
- One current stage, one progress total, and one completion estimate for the
  combined outcome.
- Source folders stay untouched; state lives only in the chosen home.

## Screenshot

![Multi-folder project dashboard with three tracked sources and combined stages](assets/multi-folder-project.png)

## Verify and clean up

```bash
GTD="npx gantt-dashboard@latest"
$GTD doctor --home "/path/to/project-home" --json
$GTD status --home "/path/to/project-home" --json
$GTD stop --home "/path/to/project-home"
```

Use the project home path, not an individual source folder, for dashboard
commands.
