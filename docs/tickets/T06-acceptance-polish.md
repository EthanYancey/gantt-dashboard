# T06 — Acceptance-Driven Sync Performance and Gantt Focus

## Scope

- Avoid rereading hundreds of unchanged agent log files on every background
  sync tick.
- Collapse completed Gantt stages by default and keep the active stage open.
- Clamp long project goals in the header while preserving the full text as a
  tooltip.

## Dependencies

- `SPEC.md`
- T03
- T04
- T05

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/logs.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/server.mjs`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/styles.css`
- `test/acceptance-polish.test.mjs`

## Acceptance Tests

- Log-source signature changes when a relevant JSONL file changes.
- Background server sync skips unchanged log roots and still ingests a new
  event after a file changes.
- Completed stages are collapsed by default in Gantt markup; the active stage
  remains open.
- Full test suite still passes.

## Risk

```text
Door: two-way
Blast radius: dashboard visualization and background sync scheduling
Rollback: revert ticket commit
Required approver: two-axis review
```
