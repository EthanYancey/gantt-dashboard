# T88 — Preserve legacy v1 GOAL confirmation during organization

## Scope

- Preserve the source GOAL schema version and content hash when organizing a
  legacy store.
- Repair already-migrated stores whose v1 GOAL was rewritten as schema v2 while
  `project.json` retained the v1 confirmation hash.
- Publish the regression fix as `v3.1.1` and rerun local-project organization.

## Dependencies

- `v3.1.0` organization release.

## Preserved behavior

- Confirmed legacy goals remain confirmed without user re-approval.
- Goal/scope/acceptance text, history, tasks, exports, and candidate decisions
  are unchanged.
- No Relay runtime change.

## Affected modules

- `goal.mjs`: optional schema version for rendering/hash compatibility.
- `organization.mjs`: preserve legacy version and repair v1 hash mismatch.
- confirmed-goal / organization tests and release evidence.

## Acceptance tests

- A valid legacy schema-v1 GOAL migrates with `goalState.status: confirmed`.
- A store already rewritten to v2 with a matching v1 manifest hash is repaired
  to a confirmed state on the next version check.
- Existing v2 goals and unconfirmed/manual edits remain unchanged.
- Full local, Relay, browser, docs, Skill, packaging, release, and npm gates
  pass for `v3.1.1`.

## Risk

Door: one-way

Blast radius: local GOAL metadata compatibility for already-migrated stores.

Rollback: keep the recovery backup; revert the hotfix if needed. No source
project documents, goal text, or Relay production state are modified.
