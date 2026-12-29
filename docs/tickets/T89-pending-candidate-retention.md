# T89 — Keep unresolved organization candidates across version checks

## Scope

- Preserve unresolved candidate entries when a later version rescans a store.
- Re-detect unknown residual entries left in `.gantt-dashboard/` after partial
  migration.
- Include the fix in `v3.1.1` before release.

## Dependencies

- T88 v1 GOAL migration repair.

## Preserved behavior

- Accepted/rejected terminal decisions remain unchanged.
- No additional automatic movement; candidates still require user decisions.
- No Relay production change.

## Acceptance tests

- A pending legacy/unknown candidate remains in the report after a version
  upgrade rescan.
- Residual files left in `.gantt-dashboard/` are re-detected when no further
  automatic migration is possible.
- Full release gates pass for `v3.1.1`.

## Risk

Door: two-way

Blast radius: local organization report only.

Rollback: revert T89; no project content or task state is affected.
