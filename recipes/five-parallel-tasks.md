# Recipe: Five parallel tasks

**Use when:** Several independent tracks are active at once and you need a
clear cap on concurrency.

## Input

- One project or outcome with several independent workstreams.
- Five tracks that are ready to run in parallel.
- A rule that a sixth track needs an explicit pause or completion decision.

## Copyable prompt

```text
Use @gantt-dashboard to track this release-readiness sprint.
Start with at most five tasks in progress at the same time.

Confirm the goal, scope, and acceptance criteria with me one stage at a time.
Show the planned tracks and wait for separate approval before creating state.
If a sixth task tries to start, stop and ask me which active task to pause or
finish first. Never move a sixth task to in_progress automatically.

Open the local dashboard and update only from explicit evidence.
```

## What the Agent should do

1. Confirm the sprint goal and the five in-scope readiness tracks.
2. Explain the five-task concurrency limit before starting work.
3. Start no more than five tasks with `in_progress`; record the rest as
   `not_started`.
4. If a sixth start is requested, list active tasks and ask which one to pause
   or finish first.
5. Record explicit progress updates and keep blocked/ambiguous work visible.

## Expected result

- A board with exactly five active tasks, clear remaining work, and no silent
  sixth start.
- A warning or confirmation prompt before concurrency would be exceeded.
- One board showing the parallel tracks without losing project scope.

## Screenshot

![Dashboard showing five parallel in-progress tasks and the remaining release gate](assets/five-parallel-tasks.png)

## Verify and clean up

```bash
GTD="npx gantt-dashboard@latest"
$GTD status --home "$PWD" --json
$GTD doctor --home "$PWD" --json
$GTD stop --home "$PWD"
```

The concurrency limit is `5`; it is enforced by CLI and plan-merge paths.
