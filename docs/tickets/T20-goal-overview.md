# T20 — Goal Summary Inside Unified Overview

## Scope

- Move the project goal from the page header into the top of the blue Hero.
- Keep the goal fully visible and wrapping instead of clamping it to two lines.
- Add a default-collapsed scope disclosure directly below the goal containing:
  - completion conditions
  - out-of-scope boundaries
  - tracked sources
- Show compact counts in the disclosure summary so missing boundaries remain visible.
- Keep the existing lower Checks panel unchanged.
- Keep the confirmed `project.json` goal authoritative over derived
  `state.json` text. Fix auto-discovery so a README lead paragraph is reduced
  to its first sentence instead of swallowing later release updates.
- Sync `goal` and `outOfScope` from explicit Product Goals / Non-Goals sections
  when `sync --docs` runs, so later confirmed goal changes reach the manifest,
  state, and dashboard.
- Ensure initialization preserves an explicitly supplied goal rather than
  replacing it with a scanned paragraph.
- Align the live HTML dashboard, PNG canvas workbook, and PPTX overview slide.
- Update the synthetic demo/data-driven screenshot fixture, README, SPEC, SKILL,
  package version, and release metadata locally.
- Do not push to GitHub until the user explicitly confirms the refreshed preview.

## Dependencies

- T14
- T18
- T19

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/index.html`
- `skills/gantt-diagram-dashboard/assets/dashboard/styles.css`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/i18n.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js`
- `skills/gantt-diagram-dashboard/scripts/lib/bootstrap.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/scanner.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/cli.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/insights.mjs`
- `test/goal-overview.test.mjs`
- `test/dashboard-redesign.test.mjs`
- `test/dashboard-exports.test.mjs`
- `test/acceptance-polish.test.mjs`
- `test/packaging.test.mjs`
- `README.md`
- `SPEC.md`
- `skills/gantt-diagram-dashboard/SKILL.md`
- `package.json`
- `assets/dashboard-*.png`
- `docs/RETRO.md`

## Acceptance Tests

- The page header has no duplicate goal text.
- The blue Hero always displays the complete goal, including long wrapping text.
- The displayed goal comes from current confirmed `project.json` data, not a later
  release note or a drifted `state.json` copy.
- Auto-discovered goals stop at the first sentence. Explicit init goals remain
  unchanged in both manifest and state.
- Updating an explicit Product Goals / Non-Goals section and running
  `sync --docs` updates the project goal, out-of-scope list, and dashboard.
- Scope disclosure is collapsed by default and opens accessibly with native
  `<details>` behavior.
- The disclosure displays completion conditions, out-of-scope boundaries, and
  tracked sources. Empty groups show an explicit empty state.
- The disclosure summary shows all three counts, including zero values.
- Existing bottom Checks remain present and functional.
- HTML, PNG, and PPTX overviews show the same goal and scope-count summary.
- The layout has no horizontal overflow at 1440px, 1120px, and 390px.
- `npm test` and `npm pack --dry-run --json` pass.
- Package version is `0.4.0`.
- FluentTalk's local canonical goal and non-goals are synchronized from its
  current PRD before previewing.
- Local preview is shown to the user before any GitHub push.

## Risk

```text
Door: two-way
Blast radius: overview Hero markup/CSS, browser rendering, PNG/PPTX overview, README screenshots
Rollback: revert the T20 ticket commit
Required approver: two-axis review, then user confirmation before GitHub push
```
