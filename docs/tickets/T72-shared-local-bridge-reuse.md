# T72 — Shared local bridge reuse

## Scope

- Detect an already-running Gantt Dashboard bridge on the configured loopback
  port during reconnect.
- Reuse that bridge for pairing codes without starting another resident
  process.
- Retry ownership if no valid bridge answers.
- Keep unrelated port owners fail-closed.

## Non-goals

- No Relay API, payment, quota, encryption, or UI layout change.
- No resident daemon, polling loop, or non-loopback bridge.

## Preserved behavior

- Pairing still exchanges a one-time code for one hashed device token.
- Target data remains allowlisted to opaque id and display name.
- Existing browser pairing can still be disconnected from any dashboard.

## Acceptance tests

- Secondary server starts on a different dashboard port while the primary
  server owns the bridge port.
- Secondary `/api/share/bridge/pair` returns a pairing URL.
- The primary bridge accepts and exchanges that code.
- Wrong Origin and unrelated port owners do not count as valid bridges.

## Dependencies

- T68, T69, T71.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/local-quota-bridge.mjs`
- `skills/gantt-dashboard/scripts/lib/server.mjs`
- `test/local-quota-bridge.test.mjs`
- `test/share-server.test.mjs`

## Risk

Door: one-way

Blast radius: local loopback bridge ownership and pairing action.

Rollback: restore v2.7.1. No server-side migration required.

Required approver: explicit user request after observing two dashboard
instances.
