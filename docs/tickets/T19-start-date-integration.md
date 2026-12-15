# T19 — Integrate Start Date into Hero Timing Block

## Scope

- Remove the standalone Started chip from the project header.
- Move project start time into the unified overview Hero, directly above the
  expected finish timing block, separated by a subtle divider.
- Keep the timing block right-aligned on desktop and left-aligned on narrow
  screens.
- Align HTML, PNG canvas, and PPTX slide rendering.
- Refresh README screenshots and bump the package version to `0.3.1`.
- Push the final main branch and publish the GitHub release.

## Dependencies

- T14
- T18

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/index.html`
- `skills/gantt-diagram-dashboard/assets/dashboard/styles.css`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js`
- `test/start-label.test.mjs`
- `test/dashboard-redesign.test.mjs`
- `test/dashboard-exports.test.mjs`
- `test/packaging.test.mjs`
- `README.md`
- `SPEC.md`
- `skills/gantt-diagram-dashboard/SKILL.md`
- `package.json`
- `assets/dashboard-*.png`
- `docs/RETRO.md`

## Acceptance Tests

- Project header contains no standalone started chip.
- Hero timing block shows the localized Started label/date above Expected
  finish, in one integrated right-side block.
- At 1440px and 390px there is no horizontal overflow; timing remains readable
  and properly aligned.
- PNG canvas and PPTX hero slide include the integrated start label/date.
- `npm test` passes and package version is `0.3.1`.
- GitHub `main`, tag `v0.3.1`, release, examples, and Actions are updated.

## Risk

```text
Door: two-way
Blast radius: dashboard Hero markup/CSS, PNG/PPTX hero timing, README screenshots
Rollback: revert ticket commit
Required approver: two-axis review
```
