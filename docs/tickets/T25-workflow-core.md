# T25 — Five-Step Workflow Core

## Scope

- Extend `GOAL.md` with confirmed Key Decisions and Preserved Behavior while
  preserving v1 hash compatibility.
- Add authoritative `.gantt-dashboard/WORKFLOW.md` with metadata, content hash,
  Profile, gates, tracks, reviews, waivers, retros, and writeback proposals.
- Add conservative read-only Profile detection and local Git worktree
  discovery.
- Derive all five workflow steps from evidence. Never accept manual step
  completion.
- Add `workflow inspect|set|review|retro` CLI and workspace functions.
- Enforce advisory/hard gate policy across update, plan import, add task,
  event, sync, and goal close paths.
- Keep snapshot generation free of source-tree or Git scans.

## Dependencies

- T24

## Affected Modules

- `skills/gantt-dashboard/scripts/lib/goal.mjs`
- `skills/gantt-dashboard/scripts/lib/workflow.mjs` (new)
- `skills/gantt-dashboard/scripts/lib/scanner.mjs`
- `skills/gantt-dashboard/scripts/lib/manifest.mjs`
- `skills/gantt-dashboard/scripts/lib/progress.mjs`
- `skills/gantt-dashboard/scripts/lib/bootstrap.mjs`
- `skills/gantt-dashboard/scripts/lib/workspace.mjs`
- `skills/gantt-dashboard/scripts/lib/cli.mjs`
- `skills/gantt-dashboard/scripts/lib/server.mjs`
- `test/workflow-core.test.mjs` (new)
- `test/confirmed-goal.test.mjs`
- `SPEC.md`

## Acceptance Tests

- `GOAL.md` round-trips Key Decisions and Preserved Behavior.
- A legacy schema-v1 `GOAL.md` still validates against its stored hash.
- `workflow inspect` is read-only; returns Profile suggestion and signals.
- `workflow set profile --confirm` creates `WORKFLOW.md` and JSON projections.
- Profile switching preserves all records.
- Five derived step states correctly report complete, in-progress, blocked,
  needs-changes, waived, not-detected, and insufficient-evidence.
- Hard gates reject task start, task completion, and goal close when required
  evidence is missing; waivers allow explicit exceptions.
- Log sync/event paths cannot bypass hard gates; blocked items become
  suggestions.
- Local worktree discovery never mutates Git or WORKFLOW.md.
- No new runtime dependencies; bounded detection limits.
- `npm test` passes.

## Risk

```text
Door: one-way
Blast radius: workflow authority files, CLI/state contract, all mutation gates
Rollback: revert the T25 commit; WORKFLOW.md is optional and ignored by old versions
Required approver: explicit user approval plus two review rounds
Verification evidence: unit/integration tests, CLI smoke test, memory/latency checks
```
