# T65 — One goal per share link

## Scope

- A share link contains exactly one confirmed or completed goal.
- One goal may contain many tasks; the task concurrency limit remains 50
  `in_progress` tasks per goal.
- Monthly and annual plans keep up to five active share targets, one active
  link per target. The experience pass keeps one active share target/link.
- The local Share UI uses radio selection, CLI accepts `--goal ID`, and legacy
  `--goals ID` remains a single-goal compatibility alias.
- Relay rejects a new request containing more than one opaque goal binding key.
- Existing local records with legacy multiple goal ids remain deserializable so
  stored state is not corrupted during upgrade. Their status and sync paths
  show an explicit revoke-and-recreate action.

## Non-goals

- No change to the 50-task per-goal concurrency limit.
- No change to pricing, credits, expiry, passcode, refund, or tax behavior.
- No cross-project sharing and no multi-goal viewer link.
- No automatic revival of revoked links.

## Preserved behavior

- Confirmed and completed goals remain shareable; draft, archived, deleted, and
  unconfirmed goals remain rejected.
- Creating a newer link for the same goal still revokes the older link and
  consumes a new-link credit.
- Sync, renew, passcode rotation, revoke, and viewer access remain unchanged.
- Encrypted snapshots remain AES-256-GCM ciphertext; Relay never receives
  goal names, tasks, progress, paths, or content.

## Acceptance criteria

- `validateShareGoalIds(['main'])` succeeds and `['main', 'second']` fails with
  a single-goal validation error.
- Share snapshot and binding-key builders reject multiple goals.
- The Share UI renders radio controls; choosing one goal clears the previous
  selection and the confirmation shows one goal.
- `share prepare --goal ID` succeeds; `share prepare --goals main,second` exits
  with code 2; legacy `--goals main` still works.
- Relay rejects multiple `goalKeys` with 400 `invalid_share_goal_keys` and still
  enforces one active link per account/goal at the five-target cap.
- Updating another goal does not mark the shared goal as sync pending.

## Dependencies

- Existing local Share lifecycle, Relay share bindings, and billing quota
  counters from T64.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/share-policy.mjs`
- `skills/gantt-dashboard/scripts/lib/share-store.mjs`
- `skills/gantt-dashboard/scripts/lib/cli.mjs`
- `skills/gantt-dashboard/scripts/lib/adapter.mjs`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`
- `skills/gantt-dashboard/assets/dashboard/i18n.js`
- `relay/lib/share-store.mjs`
- `relay/assets/billing/index.html`
- `relay/assets/site/index.html`
- `relay/assets/shared/account.js`
- `test/share-core.test.mjs`, `test/share-cli.test.mjs`,
  `relay/test/server.test.mjs`, `browser-tests/share-dashboard.spec.mjs`

## Risk

Door: one-way

Blast radius: active share-link lifecycle, commercial share-target counts,
Relay request validation, and viewer link scope.

Rollback: deploy the previous Skill and Relay release. Legacy local records
remain deserializable; links already superseded or revoked are not restored
automatically.

Required approver: user explicitly requested that one link correspond to one
goal while each goal may contain multiple tasks.
