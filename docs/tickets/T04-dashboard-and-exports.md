# T04 — Bilingual Dashboard and Offline Exports

## Scope

Implement the live static dashboard and exports:

- zero-framework HTML/CSS/JS page
- header: current stage, overall progress, remaining work, three timers, ETA
  range, confidence, export buttons
- stage-grouped Gantt timeline, colored task bars, milestones, Today line,
  blockers/risks, next actions, recent activity, suggestions
- Chinese/English auto-selection and URL override
- accessible keyboard interactions and reduced motion
- offline PNG and PDF via browser, PPTX via bundled local library
- CLI export commands with optional Playwright fallback

## Dependencies

- `SPEC.md`
- T03

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/*`
- `skills/gantt-diagram-dashboard/vendor/*`
- `skills/gantt-diagram-dashboard/scripts/lib/export.mjs`
- `test/dashboard-*.test.mjs`
- `test/export-*.test.mjs`

## Acceptance Tests

- Rendered page shows stage, weighted progress, remaining work, timers, ETA,
  task bars, blockers, and recent activity.
- Chinese and English strings switch correctly.
- Open dashboard updates within 2 seconds after state mutation.
- Browser timer ticks once per second.
- PNG, PDF, and PPTX are produced offline; PPTX opens with editable shapes and
  text.
- No page network requests outside localhost.
- Idle Node server RSS is <= 80 MB.

## Risk

```text
Door: two-way
Blast radius: browser rendering and export artifacts
Rollback: revert ticket commit; state files remain valid
Required approver: two-axis review
```

