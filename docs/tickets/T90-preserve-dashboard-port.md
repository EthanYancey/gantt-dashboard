# T90 — Preserve the live dashboard URL across store migration

## Scope

- Capture a healthy legacy dashboard registry before store migration stops it.
- Restart the migrated dashboard on the same local port during normal first-use
  organization, except explicit `stop` and foreground `serve` commands.
- Publish the fix as `v3.1.2` and restore the affected local project URL.

## Dependencies

- `v3.1.1` organization and migration compatibility fixes.

## Preserved behavior

- Migration still stops the old process before moving files, so it never reads
  a half-migrated store.
- No production Relay change.
- Explicit `stop` and `serve` keep their requested semantics.

## Affected modules

- `organization.mjs`: return restart metadata for a stopped legacy server.
- `cli.mjs`: restart normal upgraded dashboards on the same port.
- organization migration integration tests, release notes, README evidence.

## Acceptance tests

- A healthy legacy dashboard on an ephemeral port is stopped, migrated, and
  restarted on the same port with the new version.
- The original URL returns healthy after first use post-upgrade.
- Explicit `stop` does not restart the dashboard.
- Full local, Relay, browser, docs, Skill, package, release, and npm gates pass.

## Risk

Door: two-way

Blast radius: local dashboard process lifecycle and port reuse.

Rollback: revert the restart metadata/CLI block; project state remains intact.
