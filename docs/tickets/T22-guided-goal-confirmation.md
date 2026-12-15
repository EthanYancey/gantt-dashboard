# T22 — Guided, Proactive Goal Confirmation

## Scope

- If a tracked project has no confirmed `GOAL.md`, make the agent begin a short
  guided confirmation immediately when the user asks to track or view progress.
- Ask one confirmation stage at a time:
  1. Goal
  2. Scope, including optional PRD coverage and exclusions
  3. Acceptance criteria
- Do not begin with progress percentages, forecasts, and a task-plan merge when
  the goal is still unconfirmed.
- Treat task-tree changes as a separate confirmation after `GOAL.md` is
  confirmed.
- Add a structured `confirmationFlow` to `goal inspect` JSON so every harness
  can choose the correct next stage consistently. The user-facing stage order
  is goal, scope (including exclusions), acceptance; `stages.outOfScope` stays
  available as a detailed scope status.
- Show a clear unconfirmed/pending-goal call-to-action in the read-only
  dashboard instead of a generic missing-goal message.
- Update SKILL, host adapter instructions, README, SPEC, tests, package version,
  GitHub release, and local dashboard assets.

## Dependencies

- T21

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/cli.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/adapter.mjs`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/i18n.js`
- `skills/gantt-diagram-dashboard/SKILL.md`
- `test/confirmed-goal.test.mjs`
- `test/adapters.test.mjs`
- `test/packaging.test.mjs`
- `README.md`
- `SPEC.md`
- `package.json`
- `docs/RETRO.md`

## Acceptance Tests

- Unconfirmed `goal inspect` returns `confirmationFlow.nextStep = "goal"` and
  stage statuses for goal, scope, acceptance, and out-of-scope.
- Empty context returns goal status `missing`; candidate context returns
  `candidate`; confirmed context with no changes returns `nextStep = null`.
- Pending manual edits return `nextStep = "review_manual_edit"`.
- All-tasks-complete confirmed goals return `nextStep = "confirm_close"`.
- PRD coverage is a scope-stage question only when a PRD exists during an
  unconfirmed flow.
- The dashboard displays a concise "goal not confirmed" or "pending" prompt
  rather than an empty generic goal field.
- SKILL and adapter instructions explicitly forbid dumping progress and plan
  details before goal confirmation and require separate plan confirmation.
- `npm test`, `npm pack --dry-run --json`, GitHub Actions, and release `v0.5.1`
  pass.

## Risk

```text
Door: two-way
Blast radius: goal inspect JSON, CLI human output, adapter guidance, dashboard empty-state copy
Rollback: revert the T22 commit
Required approver: two-axis review and release verification
```
