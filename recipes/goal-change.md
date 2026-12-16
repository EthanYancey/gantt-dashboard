# Recipe: Goal change

**Use when:** The user changes the outcome, scope, or acceptance criteria of a
project that is already being tracked.

## Input

- An existing tracked project with `.gantt-dashboard/GOAL.md`.
- A proposed change from conversation, a PRD, or a recent decision.
- Existing progress that must be preserved.

## Copyable prompt

```text
Use @gantt-dashboard to evaluate a goal change for this tracked project.
The proposed change is:
add offline PDF export to V1.

Inspect the current GOAL.md, project documents, and recent conversation.
Show me the candidate changes to the goal, scope, and acceptance criteria
one stage at a time. Explain what will change and what stays preserved.
Wait for my explicit confirmation before updating GOAL.md.

After GOAL.md is confirmed, show a separate task-tree diff for the new work
and wait for approval before merging. Do not erase existing progress,
evidence, timestamps, or history.
```

## What the Agent should do

1. Run `goal inspect` and identify candidate changes without writing them.
2. Present changed goal → scope/exclusions → acceptance criteria separately.
3. After explicit confirmation, update `GOAL.md` with `goal confirm --confirm`
   or `--from-file` and record the new decision.
4. Show a read-only `plan inspect` diff for added or adjusted tasks.
5. Merge only after separate approval, then refresh the dashboard.

## Expected result

- `GOAL.md` shows the revised, user-confirmed outcome and scope.
- Existing task progress and evidence remain intact.
- New work appears in the task tree after separate confirmation.

## Screenshot

![Dashboard after confirmed goal change with PDF export included in scope](assets/goal-change.png)

## Verify and clean up

```bash
GTD="npx gantt-dashboard@latest"
$GTD goal inspect --home "$PWD" --json
$GTD plan inspect --home "$PWD" --file plan.json --json
$GTD status --home "$PWD" --json
$GTD stop --home "$PWD"
```

Never overwrite `GOAL.md` directly for an unconfirmed change.
