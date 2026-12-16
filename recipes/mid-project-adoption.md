# Recipe: Mid-project adoption

**Use when:** The project is already underway and you want an accurate,
evidence-backed view from now on.

## Input

- An existing project with documents, code, notes, or historical logs.
- Partially completed work and unknown remaining work.
- No existing Gantt Dashboard tracking, or an outdated one.

## Copyable prompt

```text
Use @gantt-dashboard to adopt tracking for this project that is already in
progress. Read the repository, docs, tests, and matching local agent history
first. Do not reset or rewrite the project.

Ask me one stage at a time to confirm:
1. the current goal,
2. in-scope work and exclusions,
3. acceptance criteria.

After confirmation, show exactly what the current task tree already has,
what evidence shows is missing, and what you propose to merge or correct.
Wait for separate approval before merging the plan. Then open the dashboard
and record only evidence-backed progress from this point forward.
```

## What the Agent should do

1. Inspect current state read-only: `goal inspect`, `status`, and `plan inspect`.
2. Reconstruct candidate scope from real evidence rather than resetting work.
3. Confirm goal → scope → acceptance criteria one stage at a time.
4. Show a task-tree diff, preserve existing progress and evidence, and get
   separate approval.
5. Run `sync` to ingest matching local logs and Git activity.
6. Reuse the dashboard and explain the confidence behind the forecast.

## Expected result

- A current dashboard showing completed, active, blocked, and remaining work.
- Existing project files and tracking history remain intact.
- A clear evidence trail for every imported or updated task.

## Screenshot

![Mid-project dashboard showing completed discovery work, active migration tasks, and ETA](assets/mid-project-adoption.png)

## Verify and clean up

```bash
GTD="npx gantt-dashboard@latest"
$GTD goal inspect --home "$PWD" --json
$GTD status --home "$PWD" --json
$GTD doctor --home "$PWD" --json
$GTD stop --home "$PWD"
```

If tracking existed before, confirm the merge preview before running
`plan merge`.
