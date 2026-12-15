# T21 — User-Confirmed Goal File and Lifecycle

## Scope

- Make `.gantt-dashboard/GOAL.md` the only authoritative record for the
  user-confirmed goal, in-scope items, out-of-scope items, acceptance criteria,
  and optional context references.
- Keep `project.json` and `state.json` as synchronized runtime projections only.
- Remove automatic goal/scope adoption from `init`, bootstrap, and `sync --docs`.
- Require an explicit, user-confirmed goal when initializing a tracked project.
- Add read-only candidate inspection, confirmed writes, manual-edit detection,
  and explicit close/delete/archive cleanup:
  - `goal inspect`
  - `goal confirm --confirm`
  - `goal close --reason completed|deleted|archived --confirm`
- Show in-scope items in the dashboard goal disclosure and align HTML, PNG, and
  PPTX counts.
- Update host-adapter and skill instructions so agents collect candidates from
  conversation/docs, ask the user when needed, confirm scope and acceptance,
  and never auto-write confirmed goals.
- Publish package version `0.5.0` after the repository's required review,
  tests, release, and GitHub verification.

## Dependencies

- T17
- T20

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/goal.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/store.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/manifest.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/scanner.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/bootstrap.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/cli.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/adapter.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/server.mjs`
- `skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/i18n.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/styles.css`
- `test/confirmed-goal.test.mjs`
- existing CLI, dashboard, export, adapter, and packaging tests
- `README.md`
- `SPEC.md`
- `skills/gantt-diagram-dashboard/SKILL.md`
- `package.json`
- `assets/dashboard-*.png`
- `docs/RETRO.md`

## Acceptance Tests

- `goal inspect` is read-only and works before `init`; it returns candidate
  context and whether user input or confirmation is needed.
- `init` refuses to create tracking without a user-confirmed `--goal`; it writes
  `GOAL.md` and synchronized projections when given one.
- `sync --docs` never updates the goal, scope, or acceptance criteria.
- Manual edits to `GOAL.md` appear as pending confirmation and do not change
  dashboard projections until confirmed.
- `goal confirm --confirm` rewrites `GOAL.md`, increments revision, and updates
  `project.json` and `state.json`.
- `goal confirm --from-file --confirm` accepts a reviewed manual edit.
- All tasks complete yields `goalState.readyToClose=true` without deleting the
  file. `goal close` requires `--confirm`; completion/delete/archive removes
  `GOAL.md` and marks the confirmation closed.
- Dashboard HTML, PNG, and PPTX show goal, in-scope, acceptance, out-of-scope,
  and source counts consistently.
- `npm test`, `npm pack --dry-run --json`, GitHub Actions, tag, and release
  `v0.5.0` pass.

## Risk

```text
Door: two-way
Blast radius: goal persistence, init/sync semantics, CLI commands, dashboard goal data, adapters
Rollback: revert the T21 ticket commit; legacy project.json/state.json projections remain readable
Required approver: standards and spec review, then release verification
```
