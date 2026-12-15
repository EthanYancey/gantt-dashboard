# T16 — Detached Dashboard Ensure and Stop

## Scope

- Write a runtime `.gantt-dashboard/server.json` registry when the local
  dashboard starts; remove it on graceful close.
- Add `gantt-dashboard ensure` with health-check reuse, detached server launch,
  optional `--open system`, and JSON output `{ ok, home, url, port, reused, pid,
  opened }`.
- Add `gantt-dashboard stop` for the managed server and stale-registry cleanup.
- Reuse existing SSE/polling refresh and 60-minute idle shutdown; no new
  watcher, database, or daemon.
- Add tests for reuse, stale registry, detached start, stop, and registry
  cleanup.

## Dependencies

- T14
- T15

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/server.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/cli.mjs`
- `test/cli-server.test.mjs`
- `SPEC.md`

## Acceptance Tests

- Starting a server writes a valid `server.json`; graceful close removes it.
- First `ensure --home DIR --json` starts one detached server and returns its
  localhost URL; second `ensure` reuses the same URL/port without spawning a
  duplicate.
- A stale/invalid registry is replaced and a failed launch exits non-zero
  without state mutation.
- `stop` terminates the managed server and removes/cleans the registry.
- Existing SSE auto-refresh still passes; idle shutdown still passes.
- `npm test` passes.

## Risk

```text
Door: two-way
Blast radius: local server lifecycle, CLI commands, ephemeral registry
Rollback: revert ticket commit; state schema and existing serve behavior remain compatible
Required approver: two-axis review
```
