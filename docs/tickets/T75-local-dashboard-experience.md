# T75 — V3 local dashboard experience

## Scope

- Introduce the restrained evidence-first visual tokens shared by V3
  documentation and later public-surface tickets.
- Restructure the local dashboard so goal identity, progress, ETA, current
  stage, and the first task row fit within the first viewport at 1440×900 and
  390×844.
- Move detailed goal scope, trajectory, workflow, and quick actions into clear
  progressive-disclosure summaries.
- Normalize type, spacing, radii, borders, status treatments, toolbar order,
  filters, task rows, lower panels, and task-dialog states.
- Add keyboard/focus, reduced-motion, target-size, and minimum-type coverage
  for the local dashboard.

## Dependencies

- Approved V3 decision: full user chain, structural information architecture,
  restrained evidence-workbench direction.
- No runtime ticket dependency.

## Preserved behavior

- No state, snapshot, calculation, CLI, server API, export, or evidence-gate
  changes.
- Existing language switches, goal selection, Progress/Gantt views, filters,
  task dialogs, quick actions, trajectory navigation, and live updates remain.
- Sharing behavior is outside this ticket.

## Affected modules

- `skills/gantt-dashboard/assets/dashboard/index.html`
- `skills/gantt-dashboard/assets/dashboard/styles.css`
- `skills/gantt-dashboard/assets/dashboard/app.js`
- `skills/gantt-dashboard/assets/dashboard/i18n.js`
- `browser-tests/dashboard.spec.mjs`
- relevant local browser helpers and generated synthetic demo output

## Acceptance tests

- Local, Relay, and browser suites pass.
- A 1440×900 browser test sees task progress and the first task row without
  scrolling.
- A 390×844 browser test sees goal identity, progress, ETA, current stage, and
  the first task row without scrolling.
- No page-level horizontal overflow at 375, 390, 768, 1120, or 1440px.
- Essential desktop controls meet the documented target sizes; mobile primary
  controls meet 44px; visible type meets 14/16px body and 12px metadata rules.
- Dialog Escape, focus placement, focus return, labeled controls, reduced
  motion, and state announcements pass browser checks.
- Existing dashboard interactions and export entry points remain available.

## Risk

Door: two-way

Blast radius: local dashboard presentation and responsive layout.

Rollback: revert this ticket; no persisted state or schema changes exist.

Required approver: user approved structural V3 experience work.
