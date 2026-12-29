# T86 — Automatic legacy organization and candidate report

## Scope

- Run one bounded organization check on first use after installation and on
  first use after a version upgrade, using `lastCheckedVersion` in the store
  manifest.
- Strictly validate legacy `.gantt-dashboard/` structure and transactionally
  move recognized artifacts into `Gantt Dashboard/`.
- Preserve unknown/conflicting entries as review candidates; never move
  unmarked scattered project files automatically.
- Persist `organization-report.json`, include it in status/goal-inspect/ensure
  output, and add `organize status` plus explicit `organize decide` commands.
- Record accept/reject decisions once and suppress repeat automatic prompts.

## Dependencies

- T85.

## Preserved behavior

- Read-only doctor remains read-only.
- Explicit exports and project installation/adapters are never candidates.
- No global scan, watcher, daemon, or network operation.

## Affected modules

- new organization domain and runtime modules under `scripts/lib/`
- `store.mjs`, `workspace.mjs`, `cli.mjs`, `doctor-runtime.mjs`
- migration/report/rollback/CLI tests

## Acceptance tests

- First command after simulated fresh install performs one detection; same
  version later commands do not rescan; changing the installed version
  triggers a new pass.
- A valid legacy store migrates transactionally, retains hashes, writes the
  ownership manifest, removes only empty legacy directories, and keeps the
  project green.
- Malformed, conflicting, symlinked, unknown, and out-of-project entries are
  never auto-moved.
- A user can accept or reject candidates via CLI; rejection changes no file,
  acceptance moves safely, and a repeated decision is idempotent or rejected
  without corruption.
- Status, goal inspect, and ensure return the same pending report data.
- Failure injection after copy but before legacy cleanup restores the original
  readable state.

## Risk

Door: one-way

Blast radius: historical project file migration and persistent decision state.

Rollback: keep backup/recovery copies and legacy originals until verification;
revert the ticket and restore the legacy directory from the recorded backup.

Required approver: user approved automatic detection after install/upgrade,
strict legacy recognition, and one-time ambiguous-candidate reporting.
