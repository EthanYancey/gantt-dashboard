# T26 — Workflow Dashboard and Exports

## Scope

- Render a default-collapsed Workflow overview block when configured.
- Show derived five-step statuses, gates, next action, and missing evidence.
- Extend the task-detail dialog with track/worktree, latest Review, risk,
  approval, and waivers.
- Add bilingual copy and responsive styling without new dependencies.
- Include workflow status in HTML, PNG, PPTX, and printed PDF representations.
- Add tests for markup, visibility, accessibility, and export alignment.

## Dependencies

- T25

## Affected Modules

- `skills/gantt-dashboard/assets/dashboard/index.html`
- `skills/gantt-dashboard/assets/dashboard/app.js`
- `skills/gantt-dashboard/assets/dashboard/i18n.js`
- `skills/gantt-dashboard/assets/dashboard/styles.css`
- `skills/gantt-dashboard/assets/dashboard/export-shared.js`
- `skills/gantt-dashboard/scripts/lib/server.mjs`
- `test/dashboard-redesign.test.mjs`
- `test/dashboard-exports.test.mjs`
- `test/workflow-dashboard.test.mjs` (new)

## Acceptance Tests

- Unconfigured workflow renders nothing on the dashboard.
- Configured workflow renders one collapsed block with five steps and gate
  state; task details show the task's workflow evidence.
- Chinese/English labels switch correctly.
- Live refresh picks up `WORKFLOW.md` changes within the existing SSE window.
- HTML, PNG, and PPTX include workflow status when configured.
- 1440px, 1120px, and 390px layouts have no horizontal overflow.
- Existing exports and dashboard tests remain green.

## Risk

```text
Door: two-way
Blast radius: dashboard presentation and export rendering
Rollback: revert the T26 commit; core workflow CLI/state remains valid
Required approver: standards/spec review
Verification evidence: DOM/markup tests, browser snapshots, export tests
```
