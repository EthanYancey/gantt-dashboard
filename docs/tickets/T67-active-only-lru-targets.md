# T67 — Active-only share eligibility and LRU local targets

## Scope

- Make only `active + confirmed` goals shareable. Completed, archived,
  deleted, draft, and unconfirmed goals cannot create new share links.
- Existing viewer links remain readable, renewable, passcode-rotatable, and
  revocable. Sync removes completed/invalid goals and revokes a link when no
  goal remains.
- Add a machine-level derived LRU target cache at
  `<platform app data>/Gantt Dashboard/bridge/local-targets.json`, mode `0600`,
  with the fixed format marker and schema version from `SPEC.md`.
- Store max five target entries plus explicit project enrollment records.
  Project enrollment is default off and can be toggled from the local Share
  panel and CLI.
- Add one shared `touch` helper called only after successful goal-tracking
  mutations. Reads, exports, status checks, and bridge reads never touch LRU.
- Remove entries immediately on goal completion, archive, deletion,
  unconfirmation, missing project, or project opt-out.
- Add atomic file locking so concurrent projects preserve LRU order.

## Non-goals

- No local HTTP bridge, token pairing, or quota-page UI in this ticket.
- No auto-fill when fewer than five goals exist.
- No manual per-goal pinning.

## Preserved behavior

- Local tracking, task concurrency, goal switching, export, and archived
  history remain unchanged.
- Existing share links to completed goals stay readable until removed by sync.
- Project files remain authoritative; the LRU file is a derived cache.

## Acceptance tests

- `completed`, `archived`, `deleted`, draft, and unconfirmed goals cannot
  prepare or create new share snapshots.
- Existing links remain readable; sync removes a completed goal and revokes
  when none remain.
- Real tracking mutations move the goal to the front; reads/exports do not.
- Six active goals keep the five most recently tracked; the sixth touches
  evicts the oldest. Fewer than five stays fewer; empty stays empty.
- Completion/archive/delete/optimization removal and project opt-out remove
  entries immediately.
- Concurrent project updates serialize without losing the newest touch.
- Disabled projects never enter the cache. Re-enabling starts from new
  tracking touches only.

## Dependencies

- None.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/share-policy.mjs`
- `skills/gantt-dashboard/scripts/lib/share-snapshot.mjs`
- new `local-bridge-store.mjs` under `scripts/lib/`
- CLI mutation orchestration and local dashboard APIs/UI
- share, dashboard, and packaging tests

## Risk

Door: one-way

Blast radius: share eligibility and local LRU target metadata.

Rollback: restore prior share policy and remove the additive bridge files;
viewer ciphertext and existing links remain intact.

Required approver: user explicitly restricted target sharing to active
confirmed goals and selected pure automatic LRU.
