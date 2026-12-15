# T01 — Core Domain: Manifest, State, Progress, Forecast, Timers

## Scope

Create the self-contained skill package skeleton and the pure domain modules:
- project manifest validation
- state schema and atomic persistence
- weighted progress rollups
- evidence-gated state mutations
- deterministic ETA forecast
- project/stage/task timers and idle accounting

No CLI, network server, dashboard UI, or log adapters in this ticket.

## Dependencies

- `SPEC.md`
- None (first implementation ticket)

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/manifest.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/store.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/progress.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/evidence.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/forecast.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/timers.mjs`
- `test/core-*.test.mjs`

## Acceptance Tests

- Manifest validates single-folder and multi-source projects.
- Progress calculates weighted task, group, stage, and project percentages.
- `done` forces 100 and `not_started` forces 0; missing effort uses weight 1.
- Explicit completion evidence mutates state and appends activity evidence;
  ambiguous evidence does not mutate state.
- Forecast returns insufficient data below two completions, then produces
  optimistic/expected/pessimistic dates and confidence.
- Timers compute project elapsed, stage elapsed, active task time, and idle
  time from deterministic injected clocks.
- Store writes atomically and preserves corrupt files instead of overwriting.

## Risk

```text
Door: two-way
Blast radius: domain model and all later tickets
Rollback: revert ticket commit; no external data yet
Required approver: two-axis review
```

