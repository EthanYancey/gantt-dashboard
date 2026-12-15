# T09 — Reference-Inspired Interactive Dashboard

## Scope

- Redesign live UI with original Gantt Dashboard identity and reference-inspired
  hierarchy: blue hero, stage strip, four KPI cards, default Progress lanes,
  Gantt toggle, filter chips, task detail dialog, requirements/decisions/checks,
  and activity feed.
- Keep light theme aligned to the reference and retain automatic dark mode.
- Add status filtering, task detail drawer, stage collapse behavior, and
  read-only supplementary displays.
- Make static HTML export a self-contained interactive snapshot with embedded
  CSS, JavaScript, snapshot data, and PPTX library; timers are frozen.
- Preserve SSE, polling fallback, bilingual behavior, and accessibility.

## Dependencies

- T08

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/index.html`
- `skills/gantt-diagram-dashboard/assets/dashboard/styles.css`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/export-shared.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/i18n.js`
- `skills/gantt-diagram-dashboard/scripts/lib/export.mjs`
- `test/dashboard-redesign.test.mjs`

## Acceptance Tests

- Live DOM contains hero, stage strip, KPI cards, Progress/Gantt toggle,
  filters, task dialog, requirements/decisions/checks, and feed.
- Filters hide/show tasks; Progress/Gantt toggle works; task click opens
  details; completed stages collapse while active stage opens.
- Static exported HTML contains no external resources, works offline,
  supports filters/toggle/details/language, and does not request `/api/state`
  or `/api/events`.
- Bilingual strings and timers work; SSE updates remain within two seconds.

## Risk

```text
Door: two-way
Blast radius: all user-facing dashboard markup, CSS, interaction state, and HTML export
Rollback: revert ticket commit; state/CLI unchanged
Required approver: two-axis review
```

