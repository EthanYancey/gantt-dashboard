# Recipe: Non-code goal

**Use when:** The outcome is research, writing, operations, planning, or
another result that is not tied to a code repository.

## Input

- A folder of notes, documents, or a blank project home.
- The desired outcome, boundaries, and evidence of completion.
- No requirement for code, SPEC files, repositories, or worktrees.

## Copyable prompt

```text
Use @gantt-dashboard to track this outcome:
interview 12 support leads and publish an evidence-ranked onboarding brief.

Search this folder for context, then ask me one stage at a time to confirm:
1. the goal,
2. what is in scope and out of scope,
3. the acceptance criteria.
Do not invent code tasks or require a software specification.

After I confirm, propose a simple stage/task plan and wait for separate
approval before creating state or opening the dashboard. Use the generic
workflow profile. Record progress only from explicit notes, events, or
confirmed updates.
```

## What the Agent should do

1. Scan only the configured folder for goal and acceptance candidates.
2. Ask the user to confirm goal, scope, and acceptance criteria separately.
3. Propose a non-code plan with stages such as Research, Synthesis, and Review.
4. Confirm the generic five-step profile without requiring SPEC or worktrees.
5. Open the local dashboard and update tasks only from explicit evidence.
6. Leave tests hidden when they are not relevant to the outcome.

## Expected result

- Confirmed goal and scope stored in `GOAL.md`.
- A dashboard showing the current stage, weighted progress, deliverables, and
  an explainable completion range.
- No code-specific files invented or required.

## Screenshot

![Non-code project dashboard with research and review stages, goal, and progress](assets/non-code-goal.png)

## Verify and clean up

```bash
GTD="npx gantt-dashboard@latest"
$GTD doctor --home "$PWD" --json
$GTD status --home "$PWD" --json
$GTD stop --home "$PWD"
```

Tracking files stay in this folder’s `.gantt-dashboard/` directory.
