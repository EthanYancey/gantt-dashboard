# T85 — Isolated tracking store and ownership identity

## Scope

- Replace `.gantt-dashboard/` with `<projectHome>/Gantt Dashboard/` for new
  projects and all current-version writes.
- Add the store ownership manifest, random `storeId`, artifact SHA-256 list,
  and `$ganttDashboard` markers for durable object JSON/JSONL and Markdown
  metadata.
- Add the self-ignoring `Gantt Dashboard/.gitignore` containing `*` and prove
  a clean `git status --porcelain` for a tracked project.
- Keep legacy `.gantt-dashboard/` projects readable through an explicit
  compatibility adapter until T86 performs automatic organization.
- Update every runtime path caller: store, goal registry, workspace, logs,
  server, doctor, adapter context, local bridge, CLI, and tests.

## Dependencies

- `v3.0.5` main at `e8f0ae4`.

## Preserved behavior

- No change to task, goal, workflow, share, forecast, or export semantics.
- No change to explicit export destinations or `--project` installation.
- Legacy projects remain readable without moving data before T86.
- No resident process, network request, or dependency is added.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/store.mjs`
- new ownership/organization path helpers under `scripts/lib/`
- `goal-registry.mjs`, `workspace.mjs`, `logs.mjs`, `server.mjs`,
  `doctor-runtime.mjs`, `adapter.mjs`, `local-bridge-store.mjs`, `cli.mjs`
- domain/CLI/server/browser regression tests that construct project stores

## Acceptance tests

- A fresh `init` creates `Gantt Dashboard/`, `.gitignore`, ownership manifest,
  and marked durable files; it creates no `.gantt-dashboard/`.
- In a real temporary Git repository, `Gantt Dashboard/` exists while
  `git status --porcelain` stays empty and no tracked project file changes.
- Manifest validates owner, schema, storeId, canonical projectHome, artifact
  paths, sizes, and SHA-256; tampered or malformed manifests fail closed.
- All local, Relay, and browser tests pass with the new store root.
- Existing legacy fixtures remain readable through the legacy compatibility
  adapter until T86.
- Package, Skill validation, docs gate, and no-external-request checks pass.

## Risk

Door: one-way

Blast radius: local project persistence paths and ownership metadata.

Rollback: keep legacy backup and revert the ticket; readers must retain legacy
directory support during rollback.

Required approver: user approved the in-project `Gantt Dashboard/` location,
self-ignore behavior, and ownership-marker design.
