# T71 — Default quota-page project inclusion

## Scope

- Remove the project-level checkbox and redundant opt-in copy from the local
  Share dialog.
- Auto-enroll the current project before the local bridge starts.
- Auto-enroll a project on real tracking mutations when no explicit CLI
  override exists.
- Preserve explicit CLI `bridge project disable` / `enable` behavior.
- Update tests, English/Chinese README, SPEC, SKILL, Relay docs, synthetic
  recipe assets, demo, package version, and release notes.

## Non-goals

- No Relay schema or API contract change.
- No change to target eligibility, five-target LRU ordering, pairing, Origin
  checks, or encrypted snapshot payloads.
- No production write test.

## Preserved behavior

- Only active, confirmed goal names may appear through the paired bridge.
- Progress, tasks, paths, logs, and source never cross the bridge.
- Explicit CLI disable remains persistent until CLI enable is called.

## Acceptance tests

- Share dialog has no `#share-bridge-enabled` checkbox.
- Starting the local dashboard enrolls the current project and lists its
  active confirmed goal without user interaction.
- Pair, re-pair, and disconnect still work.
- Tracking mutations do not re-enroll an explicitly disabled project.
- Local, Relay, browser, and packaging checks pass. The guarded FluentTalk
  copy remains read-only; completion is conditional on the source project's
  existing test evidence.

## Dependencies

- T67, T68, T69.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/local-bridge-store.mjs`
- `skills/gantt-dashboard/scripts/lib/server.mjs`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.*`
- `skills/gantt-dashboard/assets/dashboard/i18n.js`
- `test/local-bridge-store.test.mjs`
- `browser-tests/share-dashboard.spec.mjs`

## Risk

Door: one-way

Blast radius: local project-name enrollment default and Share dialog UI.

Rollback: restore the prior local Skill release. No Relay or SQLite rollback is
required. Delete the machine-local `bridge/local-targets.json` cache to
recreate a schema-1 cache for v2.7.0; the older reader already fails closed on
schema 2.

Required approver: repository owner explicitly requested automatic default
inclusion.
