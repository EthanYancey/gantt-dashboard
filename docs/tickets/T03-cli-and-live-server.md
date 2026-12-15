# T03 — CLI and Local Live Server

## Scope

Implement the cross-agent CLI and localhost server:

- commands: `init`, `sync`, `status`, `update`, `serve`
- `.gantt-dashboard` path resolution and multi-source home handling
- SSE endpoint and polling fallback for live updates
- watch `state.json`, `project.json`, logs, and history
- idle shutdown, port fallback, diagnostic output
- machine-readable `--json` where specified

## Dependencies

- `SPEC.md`
- T01
- T02

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/server.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/cli.mjs`
- `test/cli-*.test.mjs`
- `test/server-*.test.mjs`

## Acceptance Tests

- `init` works in a fresh synthetic project and in a multi-source fixture.
- `update --task ... --status done` recalculates progress, ETA, and history.
- `serve` binds localhost, prints a usable URL, serves API state, and streams
  state changes over SSE.
- State change reaches a connected client within 2 seconds.
- Busy port falls back to another port.
- Server exits after the configured idle period when no clients remain.
- Invalid input exits with code 2 and does not corrupt state.

## Risk

```text
Door: two-way
Blast radius: local process lifecycle and CLI contract
Rollback: revert ticket commit
Required approver: two-axis review
```

