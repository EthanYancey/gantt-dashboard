# T68 — Local quota bridge with pairing and Origin checks

## Scope

- Extend the existing on-demand local dashboard server process to also listen
  on fixed `127.0.0.1:4277`.
- Serve exact-origin CORS and Private Network Access preflight for
  `https://seekskills.online` only.
- Add single-use pairing code storage and one active hashed 256-bit device
  token in platform app data (`bridge/pairing.json`, mode `0600`).
- Add endpoints:
  - `POST /api/quota/bridge/pair`
  - `GET /api/quota/bridge/targets`
  - `POST /api/quota/bridge/open`
- Validate Origin and bearer token on every target/open request. Reject
  malformed payloads, missing/wrong origin, stale/revoked token, and
  non-loopback requests.
- Return only opaque target IDs and display names from the LRU cache after
  revalidating active+confirmed status and project enrollment.
- `open` reuses or starts the target project's dashboard server and returns
  its loopback URL; no path or target content goes to the Relay.
- Port collision leaves the dashboard running and exposes an explicit bridge
  unavailable status. Bridge stops with the existing dashboard idle lifecycle.

## Non-goals

- No permanent bridge daemon or auto-login item.
- No target editing or project selection UI in this ticket.

## Preserved behavior

- Existing dashboard localhost origin, server reuse, idle shutdown, and local
  file operations remain unchanged.
- Local bridge responses never include project paths, task state, progress,
  timestamps, logs, or source.

## Acceptance tests

- Valid code pairs once; reuse/expiry fails. Re-pair rotates token and
  invalidates old token.
- Exact `Origin: https://seekskills.online` works; missing/other origins and
  disallowed hosts are rejected. No wildcard CORS header appears.
- Preflight returns only required methods/headers and private-network approval.
- Targets return at most five active confirmed entries; invalid/disabled
  entries are dropped; empty remains empty.
- Open returns a loopback URL for the correct project/goal and never exposes
  local paths to the Relay-facing payload.
- Port occupied produces explicit status; idle shutdown closes bridge.

## Dependencies

- T67 LRU target store.
- T66 `/api/quota/*` naming.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/server.mjs`
- new local bridge service/auth modules under `scripts/lib/`
- `skills/gantt-dashboard/scripts/lib/share-service.mjs` if local dashboard
  launch reuse is needed
- bridge unit and browser tests

## Risk

Door: one-way

Blast radius: local loopback listener, machine pairing token, local dashboard
launch path.

Rollback: remove the second listener and bridge auth files; existing local
dashboard remains functional. Rotate/delete stored token state.

Required approver: user explicitly approved fixed-port bridge with pairing
token and Origin checks.
