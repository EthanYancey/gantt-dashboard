# Recipe: 50 parallel tasks

**Use when:** Many independent tracks are active at once and you need a clear
cap on concurrency.

## Input

- One project or outcome with many independent workstreams.
- Up to 50 tracks that are ready to run in parallel.
- A rule that a 51st track needs an explicit pause or completion decision.

## Copyable prompt

```text
Use @gantt-dashboard to track this release-readiness sprint.
Start with at most 50 tasks in progress at the same time.

Confirm the goal, scope, and acceptance criteria with me one stage at a time.
Show the planned tracks and wait for separate approval before creating state.
If a 51st task tries to start, stop and ask me which active task to pause or
finish first. Never move a 51st task to in_progress automatically.

Open the local dashboard and update only from explicit evidence.
```

## What the Agent should do

1. Confirm the sprint goal and the in-scope readiness tracks.
2. Explain the 50-task concurrency limit before starting work.
3. Start no more than 50 tasks with `in_progress`; record the rest as
   `not_started`.
4. If a 51st start is requested, list active tasks and ask which one to pause
   or finish first.
5. Record explicit progress updates and keep blocked/ambiguous work visible.

## Expected result

- A board with up to 50 active tasks, clear remaining work, and no silent 51st
  start.
- A warning or confirmation prompt before concurrency would be exceeded.
- One board showing the parallel tracks without losing project scope.

## Screenshot

![Dashboard showing 50 parallel in-progress tasks and the remaining release gate](assets/fifty-parallel-tasks.png)

## Verify and clean up

```bash
GD="npx gantt-dashboard@latest"
$GD status --home "$PWD" --json
$GD doctor --home "$PWD" --json
$GD stop --home "$PWD"
```

The concurrency limit is `50`; it is enforced by CLI and plan-merge paths.
