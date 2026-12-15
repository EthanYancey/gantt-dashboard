# T11 — Focus-First Layout and Redundancy Cleanup

## Scope

- Rebuild dashboard spacing with a 4/8px rhythm and wider major/card gaps.
- Keep the main hierarchy focused on Hero, four KPIs, and Progress/Gantt.
- Remove duplicated connection status, duplicated header stage context,
  non-clickable KPI arrows, duplicate requirement counts, and redundant
  section kicker text.
- Hide empty secondary panels without removing their DOM hooks.
- Refresh responsive spacing, dark mode, print layout, tests, and preview image.

## Dependencies

- T09
- T10

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/index.html`
- `skills/gantt-diagram-dashboard/assets/dashboard/styles.css`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/i18n.js`
- `assets/dashboard-preview.png`
- `test/dashboard-redesign.test.mjs`
- `test/dashboard-exports.test.mjs`
- `SPEC.md`
- `README.md`
- `skills/gantt-diagram-dashboard/SKILL.md`

## Acceptance Tests

- Dashboard renders with 24px major gaps, 16px KPI gaps, 20–24px lower-card
  gaps, and 22–24px panel padding.
- Single connection state and single current-stage context remain.
- KPI fake arrows and duplicate requirement count text are absent.
- Empty Needs/Feed/Requirements/Decisions panels are hidden.
- 1440px, 1120px, and 390px viewports have no horizontal overflow.
- Print CSS, dark mode, Progress/Gantt, filters, task dialog, and exports pass.
- Full `npm test` passes.

## Risk

```text
Door: two-way
Blast radius: dashboard CSS/markup, responsive layout, preview assets
Rollback: revert ticket commit; state and CLI unchanged
Required approver: two-axis review
```
