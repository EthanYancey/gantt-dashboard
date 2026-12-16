# T33 — Live Dashboard Continuity and Complete PNG Export

## Scope

- Preserve user-toggled Progress and Gantt stage disclosure state across live
  snapshot refreshes and language changes in the current browser session.
- Reset both view disclosure overrides when the task filter changes; stages
  containing matching tasks open automatically, and returning to All restores
  default disclosure rules.
- Refresh an open task-detail dialog from each incoming snapshot. If the task
  leaves the tracked state, close the dialog and show a localized notice.
- Remove the fixed 40-task PNG export cap. Grow the canvas to include all
  visible tasks while keeping a bounded pixel budget. When the budget is
  exceeded, draw one localized row stating how many tasks were omitted and
  which complete export formats remain available.

## Non-Goals

- No changes to CLI commands, state schema, forecast logic, or server APIs.
- No new UI controls, filters, pages, or runtime dependencies.
- No persistence of disclosure state across browser reloads or processes.
- No redesign of the unified overview, task lanes, or export visual hierarchy.

## Dependencies

- Release `v0.9.1` and T32.

## Affected Modules

- `skills/gantt-dashboard/assets/dashboard/app.js`
- `skills/gantt-dashboard/assets/dashboard/i18n.js`
- `test/dashboard-redesign.test.mjs`
- `test/dashboard-exports.test.mjs`
- `test/acceptance-polish.test.mjs`
- `SPEC.md`
- `README.md`
- `skills/gantt-dashboard/SKILL.md`
- `package.json`
- `skills/gantt-dashboard/version.json`
- `docs/RETRO.md`
- `test/packaging.test.mjs`
- `test/publish-automation.test.mjs`

## Acceptance Tests

- Auto-refresh and language changes preserve manual stage open/closed state in
  both Progress and Gantt views.
- Filter changes open stages with matching tasks and clear stale overrides for
  both views.
- An open task dialog reflects updated task fields without reopening.
- A task removed from the next snapshot closes the dialog and shows a
  bilingual localized toast.
- A PNG with more than 40 tasks includes all tasks when within budget.
- A PNG over the canvas pixel budget includes an explicit localized omitted
  task count instead of silently truncating.
- `npm test`, Skill validation, package validation, GitHub Actions, GitHub
  Release `v0.9.2`, and npm publication pass.

## Risk

```text
Door: two-way
Blast radius: browser-local presentation state and PNG export rendering
Rollback: revert the T33 commit and publish a corrective patch if needed
Required approver: user confirmed scope and options
Verification evidence: unit/markup tests, browser/manual smoke check, full npm test, Skill validator, npm pack, Actions, Release v0.9.2, npm view
```
