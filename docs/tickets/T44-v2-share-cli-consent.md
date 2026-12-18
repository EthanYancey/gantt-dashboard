# T44 — V2.0.0 Owner CLI, Local Consent Flow, and Agent Share Contract

### Implementation progress

- Done: `share prepare|list|status|create|sync|renew|revoke|password regenerate`;
  local-only create and sync previews; short-lived signed consent bound to the
  exact snapshot, goals, preset, expiry, password choice, and operation;
  same-origin local confirmation page/API; strict Owner-marker protection;
  secret-free Agent JSON/human output; create upload and every sync require
  local confirmation; missing goals are removed by sync and a zero-goal sync
  produces a revocation preview; Owner state/request writes use an atomic
  short-lived lock and per-share network lifecycle operations serialize so
  sync/passcode rotation cannot restore an old verifier; EN/ZH trigger and
  safety contracts updated; CLI/server/browser/contract/canary tests added.
- Pending: hosted-account connection UX and Owner share panel presentation
  (T45/T47), production Relay deployment and final V2 release (T46).

## Scope

1. Add `gantt-dashboard share` CLI commands for prepare, list/status, explicit
   sync, renew, revoke, and passcode rotation.
2. Keep `share prepare` local-only and return exact included/excluded
   disclosure, destination, expiry, and preview hash.
3. Add local Owner confirmation endpoints/page hook in `127.0.0.1` server with
   short-lived token bound to selection/preset/expiry/password choice.
4. Ensure upload/sync requires confirmation token; no Agent path returns
   passcode, encryption key, or complete fragment link.
5. Add `SKILL.md`, `agents/openai.yaml`, and adapter-context sharing safety
   contract with EN/ZH triggers.
6. Serialize Owner share-state writes between CLI and local server with a
   short lock so concurrent sync/rotate/renew cannot lose records.
7. Add CLI/server/Agent contract tests and canary secret tests.

## Non-goals

- No Owner dashboard visual redesign in this ticket (T45 owns UI).
- No Relay implementation changes beyond client contract.
- No automatic sync or Agent-visible secrets.

## Dependencies

- T42, T43.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/cli.mjs`, `server.mjs`,
  `share-*.mjs`, `adapter.mjs`, `runtime-inventory.mjs`
- `skills/gantt-dashboard/SKILL.md`, `agents/openai.yaml`, `adapters/README.md`
- `test/share-cli.test.mjs`, `test/share-server.test.mjs`,
  `test/share-agent-contract.test.mjs`

## Acceptance tests

- `share prepare --json` makes zero network calls and returns no secrets.
- `share create/sync` without local consent token returns error and no Relay
  request; mutated scope/expiry/password choice invalidates token.
- CLI output lacks `#k`, passcode, and management token; Agent contract tests
  enforce disclosure and explicit confirmation wording.
- `share list/status/sync/renew/revoke/password regenerate` enforce explicit
  user request semantics; secrets remain local Owner-only.
- Missing goal on sync removes it; zero remaining goals invalidates share.
- Concurrent Owner CLI/server writes preserve every share record and fail
  cleanly on a live lock.

## Risk

```text
Door: one-way
Blast radius: Agent-facing CLI, local share API, and privacy consent contract.
Rollback: remove share commands/endpoints and contract docs; local v1 remains.
Required approver: user approved Agent disclosure/hard gates and secret isolation.
Verification evidence: CLI/HTTP/contract tests, secret canary tests, v1 regression.
```
