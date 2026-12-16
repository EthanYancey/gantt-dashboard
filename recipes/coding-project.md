# Recipe: Coding project

**Use when:** You have a repository and want a goal-aligned view of code,
tests, reviews, and delivery progress.

## Input

- One repository with source code, tests, and project docs.
- Optional matching local Codex or Claude Code history.
- A rough outcome such as “ship the next usable release.”

## Copyable prompt

```text
Use @gantt-dashboard to track this coding project:
ship the next usable release with the current tests and docs.

First inspect the repository, tests, docs, and matching local agent history,
then ask me one stage at a time to confirm:
1. the goal,
2. the in-scope work and exclusions,
3. the acceptance criteria.
Do not write GOAL.md until I confirm all three stages.

After that, show a separate task-tree preview and explain why it is needed,
what merging will change, and what stays preserved. Wait for my confirmation
before merging, then open the live dashboard.
Suggest the coding workflow profile and ask before enabling hard gates.
Use only explicit evidence for progress updates; keep ambiguous matches in
suggestions.
```

## What the Agent should do

1. Inspect `README`, `SPEC`, docs, tickets, tests, Git history, and matching
   session logs without writing state.
2. Confirm goal → scope/exclusions → acceptance criteria, one stage per turn.
3. Preview the task tree with `plan inspect`, explain the destination stage,
   and wait for a separate confirmation.
4. Initialize or merge the plan, run `ensure`, and open the returned local URL.
5. Suggest the `coding` workflow profile; enable hard gates only if the user
   explicitly agrees.
6. Update tasks through explicit CLI/event evidence, not guesses.

## Expected result

- A confirmed `GOAL.md`, optional `WORKFLOW.md`, and `.gantt-dashboard/` state.
- A live dashboard showing the current stage, completion, ETA range, workflow
  status, requirements, checks, and task details.
- Source files and Git history remain untouched.

## Screenshot

![Coding project dashboard with stages, progress, ETA, tests, and coding workflow](assets/coding-project.png)

## Verify and clean up

```bash
GTD="npx gantt-dashboard@latest"
$GTD doctor --home "$PWD" --json
$GTD status --home "$PWD" --json
$GTD stop --home "$PWD"
```

Tracking data remains under `.gantt-dashboard/`. Remove it only if you no
longer want local history.
