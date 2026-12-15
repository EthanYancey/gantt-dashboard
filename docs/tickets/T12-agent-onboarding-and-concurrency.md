# T12 — Local Agent Onboarding, Plan Merge, Events, and Concurrency

## Scope

- Add pure planning helpers for plan validation, merge, empty-task detection,
  ID generation, and the five-active-task limit.
- Add `init --plan`, `add stage`, `add task`, `plan merge`, `remove task`, and
  `event` CLI commands.
- Enforce at most five `in_progress` tasks for CLI, plan merge, and event/log
  evidence paths. Legacy over-limit states warn without automatic mutation.
- Never auto-delete empty tasks; require confirmation and protect non-empty
  tasks behind `--force`.
- Add immediate sync for `event` entries so the live dashboard refreshes.
- Update `SKILL.md` for `@gantt-diagram-dashboard` natural-language
  confirmation, preview-before-merge, incremental scope expansion, empty-task
  prompts, and local-only shell/Node support without MCP.
- Add behavior tests for all new domain/CLI/server/export interactions.

## Dependencies

- T11

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/planner.mjs` (new)
- `skills/gantt-diagram-dashboard/scripts/lib/cli.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/evidence.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/logs.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/progress.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/server.mjs`
- `skills/gantt-diagram-dashboard/SKILL.md`
- `README.md`
- `SPEC.md`
- `test/agent-onboarding.test.mjs` (new)
- `test/cli-server.test.mjs`
- `test/supplementary-model.test.mjs`

## Acceptance Tests

- `init --plan` creates stages/tasks without a placeholder and rejects the
  entire plan on validation failure.
- `plan merge` is idempotent, matches ID first and normalized title second,
  preserves status/progress/evidence/timestamps, and only fills missing
  metadata.
- `add stage` and `add task` extend a blank or existing project.
- Sixth active task is rejected with exit code 2 and no partial state change.
- Legacy >5 active states load and warn without mutation.
- Empty tasks are reported, never auto-deleted; `remove task --confirm` only
  removes empty tasks; non-empty requires `--force`.
- `event` records activity/waiting/test.result and appears in snapshots and the
  live server without hand-written JSONL.
- Natural-language confirmation workflow is documented in `SKILL.md`.
- Full `npm test` and browser smoke checks pass.

## Risk

```text
Door: two-way
Blast radius: local CLI/state mutation, evidence gate, agent workflow docs
Rollback: revert ticket commit; new CLI options are additive
Required approver: two-axis review
```
