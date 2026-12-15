# T14 — Unified Adaptive Overview and Vertical Stage Progress

## Scope

- Merge the blue Hero and white KPI area into one bounded overview container:
  blue important summary on top, white secondary KPI band below, one outer
  border, radius, and shadow.
- Replace the horizontal stage strip with vertical stage rows. Each row shows
  the stage name, progress bar, and percentage. Up to six stages use one
  column; more than six use two columns on wide screens and one column on
  narrow screens.
- Make the overview and lower panels data-driven:
  - Tasks and Working time always show.
  - Requirements KPI appears only when requirements exist.
  - Tests KPI appears only when tests exist.
  - KPI columns follow the visible KPI count (2–4) and collapse on narrow
    screens.
  - Lower secondary panels use one adaptive grid: one panel is full width, two
    are side by side, and three or more become width-driven two/three columns,
    filled by content height so short cards do not leave large vertical gaps.
- Keep long titles and content wrapping without horizontal overflow.
- Align dashboard, static HTML, PNG, PDF print CSS, and PPTX around the same
  visual hierarchy.
- Refresh the synthetic README screenshots and bump the project version to
  `0.2.0`.

## Dependencies

- T09
- T11
- T13

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/index.html`
- `skills/gantt-diagram-dashboard/assets/dashboard/styles.css`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js`
- `test/dashboard-redesign.test.mjs`
- `test/dashboard-exports.test.mjs`
- `test/packaging.test.mjs`
- `SPEC.md`
- `README.md`
- `skills/gantt-diagram-dashboard/SKILL.md`
- `package.json`
- `assets/dashboard-overview.png`
- `assets/dashboard-progress.png`
- `assets/dashboard-details.png`
- `assets/dashboard-preview.png`

## Acceptance Tests

- The page contains one `.overview-shell`; blue `.overview-hero` and white
  `.overview-kpis` live inside it, with no nested floating KPI cards.
- Stage progress is vertical: name + bar + percentage per row; more than six
  stages gets `.is-two-column` on wide screens and one column at narrow widths.
- Empty Requirements or Tests KPI cards are hidden; Tasks and Working time
  remain visible; the grid column count follows the visible KPI count on wide
  screens and collapses responsively.
- Lower panels are direct children of `#lower-grid`; no fixed left/right stacks
  remain. One panel is full width, two are side by side, and three or more
  follow width-driven two/three-column rules without fixed column wrappers.
- Static HTML export, PNG, PDF print CSS, and PPTX use the unified overview and
  vertical stage progress language.
- Long content wraps or shrinks without horizontal overflow at 1440px, 1120px,
  and 390px in light and dark themes.
- `npm test` passes; package version is `0.2.0`; README screenshots are
  regenerated from the final synthetic demo.

## Risk

```text
Door: two-way
Blast radius: dashboard markup/CSS/JS, browser exports, documentation, synthetic preview assets
Rollback: revert ticket commit; state schema and CLI unchanged
Required approver: two-axis review
```
