# T23 — Task-Tree Change Explanations

## Scope

- Never show a bare task tree, plan diff, or merge preview. Always precede it
  with a short, plain-language explanation:
  - **Why it appears:** the existing task tree and verified project evidence
    differ. Name the concrete gap, for example: the current tree only reaches
    V0.25 while verified work reaches V0.30, so tasks, stages, progress, or
    acceptance items need addition or correction.
  - **What confirmation does:** name the destination stage or scope and the
    continuation boundary. State that existing status, progress, evidence, and
    timestamps are preserved, and new tasks default to `not_started`.
  - **What cancellation does:** no files or board state change.
  - **Confirmation question:** explicitly ask whether to merge the listed
    changes into the destination stage/scope and continue tracking from it,
    for example: “是否将这些变更统一并入 V0.30 阶段，并按该任务树继续追踪？”
- Add a read-only `gantt-dashboard plan inspect --file FILE|- [--home DIR]
  [--json]` command for existing tracked projects. It compares a proposed plan
  with current state and returns structured `summary`, `changes`, and `notice`
  data without mutating `.gantt-dashboard/`.
- Keep `plan merge` as the explicit mutation after user confirmation.
- If the plan matches current state (`summary.changed = false`), do not show a
  task-tree confirmation or ask again.
- Update adapters, `SKILL.md`, README, SPEC, tests, package version, and the
  GitHub release.

## Dependencies

- T22

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/planner.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/cli.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/adapter.mjs`
- `skills/gantt-diagram-dashboard/SKILL.md`
- `README.md`
- `SPEC.md`
- `package.json`
- `docs/RETRO.md`
- `test/agent-onboarding.test.mjs`
- `test/adapters.test.mjs`
- `test/packaging.test.mjs`

## Acceptance Tests

- `plan inspect --file ... --json` is read-only and returns accurate added
  stages, added tasks, and metadata-updated tasks.
- The response includes `notice.requiresConfirmation`, `notice.reason`,
  `notice.effect`, `notice.cancellation`, `notice.question`,
  `notice.destinationStages`, and concrete presentation guidance.
- Human `plan inspect` output starts with a read-only preview marker and
  includes why/if-confirmed/if-cancelled/question sections.
- Re-inspecting an already-merged plan returns `changed = false`,
  `requiresConfirmation = false`, and does not ask for confirmation.
- Agent instructions for tracked and untracked projects require the explanation
  before any task-tree preview and name the destination stage/continuation
  boundary in the question.
- `npm test`, `npm pack --dry-run --json`, GitHub Actions, and release `v0.6.0`
  pass.

## Risk

```text
Door: two-way
Blast radius: new read-only CLI preview, Agent guidance, docs, tests
Rollback: revert the T23 commit
Required approver: two-axis review and release verification
```
