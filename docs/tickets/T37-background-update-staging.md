# T37 — Opt-in Background Update Preparation

## Scope

Add an explicit, privacy-preserving update lifecycle for managed npm installs:

- background download preparation is disabled by default;
- the first managed install or upgrade surfaces one update-policy question;
- an explicit user decision enables or declines background preparation;
- when enabled, the existing localhost dashboard server may check npm at most
  once per day and download a verified package tarball during an idle window;
- downloading never installs, extracts, or executes the downloaded package;
- installation requires an explicit user-confirmed command;
- no new daemon, service, or runtime dependency is added;
- git-checkout installs report checkout guidance and never use npm background
  preparation;
- a staged update can only install into the same managed scope and retains the
  previous version for rollback;
- the browser remains read-only and the tracking data directory is never
  mutated by update checks or downloads.

## Non-goals

- No automatic installation or silent restart.
- No update checks from an inactive Skill.
- No background process when the dashboard server is not running.
- No use of `update` as the new command namespace: `update` remains the task
  progress command.
- No remote release-note fetching or telemetry.
- No changes to trigger-precision evaluation or unrelated dashboard UI.

## User-visible behavior

### First install or upgrade

`gantt-dashboard install --global|--project` creates `update-policy.json` with
`backgroundDownload: false` and `consent: "unasked"` when no policy exists.
The result includes `updatePolicyPrompt`, which the Agent surfaces once after
install/upgrade:

> Allow Gantt Dashboard to occasionally check for and prepare updates in the
> background? It will not install automatically or upload project content.

The user's answer is recorded with:

```bash
gantt-dashboard version policy enable
gantt-dashboard version policy disable
```

Existing policy choices survive upgrades and rollbacks.

### Background preparation

Only an already-running managed dashboard server may perform background
preparation, and only while:

- policy consent is `allowed`;
- no verified update is already staged;
- the last npm check is older than 24 hours;
- no browser client is connected.

The server schedules one unref'ed timer. It does not block requests, spawn a
new process, or keep the server alive beyond its existing idle shutdown.
It queries only the official npm registry, verifies the package name, version,
HTTPS tarball host, package integrity, size limit, and writes a tarball under
the managed install root. It never extracts or executes it.

### Prompting

The Agent may call:

```bash
gantt-dashboard version prompt --home DIR --claim --json
```

The command returns `shouldAsk: true` only when:

- a verified staged version is newer than the installed version;
- the version is not skipped;
- the 7-day defer/cooldown window has elapsed;
- the persisted goal/workflow confirmation gates are safe (the Agent also
  avoids calling it during an interactive plan/task-tree confirmation);
- the tracked project has not been updated in the preceding 15 minutes.

With `--claim`, it records the prompt attempt atomically so the same version is
not repeatedly offered. The Agent must not ask during goal/scope/acceptance
confirmations, plan merges, workflow confirmations, hard-gate reviews, or
exports.

User answers:

```bash
gantt-dashboard version decide later --home DIR --json
gantt-dashboard version decide skip --home DIR --json
gantt-dashboard version install --home DIR --confirm --json
```

`later` suppresses the prompt for 7 days. `skip` suppresses it for that version.
`install` verifies the staged tarball again, extracts only
`package/skills/gantt-dashboard/`, verifies required runtime files and version,
installs atomically into the original managed scope, preserves the previous
version for rollback, clears the staged package, and stops the project's old
managed dashboard server when applicable. It reports that a new Agent session
is required.

### Status and manual check

`gantt-dashboard version status --home DIR --json` is local-only and reports
installed version/scope, policy, staged update, and running-server freshness.

`gantt-dashboard version check --json` is the only command that performs a
synchronous network check. It sends no project data and does not download or
install.

## Architecture and data flow

- `scripts/lib/update-policy.mjs`: version comparison and pure eligibility,
  policy, cooldown, and prompt-gate decisions.
- `scripts/lib/update-package.mjs`: npm metadata fetch, bounded tarball
  download/integrity verification, and safe extraction of the Skill subtree.
- `scripts/lib/update-runtime.mjs`: managed-install detection, policy/status
  files, background preparation, prompt claiming, staged installation, and
  cleanup.
- `installer-runtime.mjs` creates the default disabled policy after a
  successful managed install/upgrade and preserves it across upgrades and
  rollback.
- `server.mjs` records its runtime version in `server.json` and
  `/api/health`, schedules background preparation only for a managed install
  with opted-in policy, and never starts a second process.
- `cli.mjs` adds the `version` command namespace. Existing `update` task
  semantics are unchanged.
- `SKILL.md`, adapters, README, SPEC, privacy text, and package version are
  updated together.

Managed-root update files:

- `update-policy.json`
- `update-state.json`
- `update-ready.json`
- `updates/` (verified tarball and temporary extraction only)

Uninstall removes these managed entries and restores them on transaction
rollback, just like other owned install data.

## Failure modes

- Network unavailable, timeout, malformed metadata, unexpected version,
  non-allowlisted tarball origin, missing integrity, oversized response, or
  integrity mismatch: keep the current install, return a typed non-blocking
  result, and retry no sooner than 6 hours in background mode.
- Corrupt staged metadata or tarball: refuse installation, clear only the
  invalid staged files when safe, and keep the current version active.
- Extraction path traversal, links, special files, or oversized tar entries:
  reject the entire package before touching the managed versions.
- Failed atomic install: existing installer rollback restores links/manifest;
  staged tarball remains for a later retry when integrity is still valid.
- Old server after install: any later `ensure` detects version mismatch and
  replaces the owned stale server; explicit update install also stops the
  project's stale server.

## Acceptance criteria

1. A fresh managed install creates policy with background download disabled and
   returns one policy prompt; an existing policy is preserved and does not
   prompt again.
2. With policy disabled, the server makes zero update-network requests.
3. With policy enabled and no connected client, a test server invokes one
   mocked npm check, stages a verified tarball, and never executes or installs
   it.
4. A second check within 24 hours does not call the network; a failed check
   backs off for at least 6 hours.
5. Tarball verification rejects wrong package/version, non-HTTPS or foreign
   origin, missing/bad integrity, and oversized content.
6. Extraction rejects traversal, absolute paths, symlinks, hardlinks, special
   files, and packages missing required runtime files.
7. `version prompt --claim` requires a verified staged update, confirmed goal,
   no pending workflow confirmation, no goal close prompt, and a 15-minute
   quiet period; it records one claim and respects 7-day later/skip suppression.
8. `version install` without `--confirm` refuses without mutating state.
9. `version install --confirm` installs the staged package into the original
   scope, keeps the previous version for rollback, clears staged files, stops
   the project's stale server, and reports session restart required.
10. Checkout installs report git-update guidance and never stage npm packages.
11. `version status` and default `doctor` remain local-only.
12. Uninstall removes update policy/state/staging only when owned and restores
    them if the uninstall transaction fails.
13. Existing `update --task` behavior and all prior tests remain unchanged.
14. README, SPEC, SKILL, adapters, privacy card, package version, release, and
    npm publishing stay synchronized.

## Dependencies and risk

- Depends on existing managed installer, runtime inventory, server lifecycle,
  and CLI/error contract.
- Risk: one-way-door change for network/privacy behavior. Requires explicit
  opt-in, default-off regression tests, safe extraction, and two review rounds.
