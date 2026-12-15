# T10 — Redesigned Exports and FluentTalk Refresh

## Scope

- Redesign PNG canvas and PPTX slides to match the new hero/stage strip/KPI/
  progress-lane visual language.
- Update README, SKILL.md, preview image, and UI-focused tests.
- Enrich the existing FluentTalk `.gantt-dashboard` state with extracted
  requirements/tests/decisions via `sync --docs`, preserving the 25/40 release
  baseline.
- Regenerate FluentTalk HTML/PNG/PDF/PPTX exports and verify the local-only
  source boundary.
- Run full tests, browser checks, memory check, CI, and push `main`.

## Dependencies

- T08
- T09

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `skills/gantt-diagram-dashboard/scripts/lib/export.mjs`
- `README.md`
- `skills/gantt-diagram-dashboard/SKILL.md`
- `assets/dashboard-preview.png`
- `test/dashboard-exports.test.mjs`
- `/Users/yancey/Documents/ChatGPT/Dota2实时翻译软件/.gantt-dashboard/`

## Acceptance Tests

- PNG export draws hero, stage strip, KPIs, and task lanes.
- PPTX contains overview, KPI/lane, Gantt, and checks/detail slides with
  editable text/shapes.
- FluentTalk retains 62.5% / 25-of-40 task baseline while gaining populated
  requirements/tests/decisions.
- FluentTalk exports are regenerated and only `.gantt-dashboard/` changes.
- Full test suite and GitHub Actions pass; preview image refreshed.

## Risk

```text
Door: two-way
Blast radius: export visuals, documentation, local FluentTalk dashboard state
Rollback: revert ticket commit and regenerate local exports from previous state
Required approver: two-axis review
```
