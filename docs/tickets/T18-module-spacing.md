# T18 — Major Module Spacing

## Scope

- Give `<main>` its own vertical grid gap so major dashboard modules do not
  touch:
  - unified overview shell
  - task progress panel
  - adaptive lower-panel grid
- Use the existing spacing scale: 24px desktop, 20px at <=860px, 16px at
  <=620px, and 12px in print.
- Refresh README screenshots to reflect the final spacing.

## Dependencies

- T14
- T15
- T17

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/styles.css`
- `test/dashboard-redesign.test.mjs`
- `assets/dashboard-*.png`
- `docs/RETRO.md`

## Acceptance Tests

- At 1440px, the gap between overview shell and task progress, and between task
  progress and lower panels, is 24px.
- At 390px, the same vertical gaps are 16px and there is no horizontal
  overflow.
- Print CSS keeps major sections separated by 12px.
- Dashboard redesign tests assert the `main` grid gap.
- `npm test` passes.

## Risk

```text
Door: two-way
Blast radius: dashboard spacing, README screenshots
Rollback: revert ticket commit
Required approver: two-axis review
```
