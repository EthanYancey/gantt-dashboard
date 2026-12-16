# T31 — npm Distribution and Managed Installer

## Scope

- Publish the zero-dependency CLI/package as `gantt-dashboard@0.9.0` on npm.
- Support explicit managed installation without an automatic npm `postinstall`:
  - `npx gantt-dashboard@latest install --global`
  - `npx gantt-dashboard@latest install --project`
  - `npx gantt-dashboard@latest install --rollback`
  - `npx gantt-dashboard@latest uninstall --global|--project`
- Store the bundled Skill in a versioned managed root with:
  - platform-appropriate application-data directories;
  - immutable `versions/<version>/gantt-dashboard/` copies;
  - `versions/<version>/runtime.json` file sizes and SHA-256 hashes;
  - a stable `current` symlink/junction;
  - ownership manifest `install.json`;
  - exclusive `install.lock` with stale-lock recovery;
  - current + previous version retention for rollback.
- Link `~/.agents/skills`, `~/.codex/skills`, and `~/.claude/skills` to
  `<install-root>/current`; mirror those locations for project mode.
- Keep adapter hooks and instruction blocks on the stable managed CLI path.
- Refuse unowned links, unowned current pointers, corrupt manifests, incomplete
  rollback versions, live locks, and changed-to-unowned links during uninstall.
- Make install, rollback, and uninstall transactional for copied versions,
  `current`, host links, and adapter files.
- Add a bundled `skills/gantt-dashboard/version.json` so installed copies report
  their own version without the repository `package.json`.
- Update README, SPEC, SKILL, Verified evidence, package metadata, tests, and
  Retro.

## Non-Goals

- No automatic npm lifecycle installation hook.
- No remote runtime calls, telemetry, CDN assets, or npm runtime dependencies.
- No AWS/Homebrew/Windows Store packaging.
- No Awesome-list PR, submission copy, or promotional material.
- No changes to existing tracking, workflow, dashboard, export, or state schema
  behavior.

## Dependencies

- Release `v0.8.3`.
- Confirmed decisions: npm publish + one-command install, versioned managed
  copy, ownership manifest, lock, atomic switch, rollback, uninstall, and no
  external promotion work.

## Affected Modules

- `package.json`
- `README.md`
- `SPEC.md`
- `skills/gantt-dashboard/SKILL.md`
- `skills/gantt-dashboard/version.json`
- `skills/gantt-dashboard/scripts/lib/installer.mjs`
- `skills/gantt-dashboard/scripts/lib/installer-runtime.mjs`
- `skills/gantt-dashboard/scripts/lib/cli.mjs`
- `skills/gantt-dashboard/scripts/lib/doctor-runtime.mjs`
- `test/installer.test.mjs`
- `test/packaging.test.mjs`

## Acceptance Tests

- `npx` package installs globally and project-locally; all three host Skill
  directories point to stable `current`.
- Upgrade keeps current + previous version and prunes older owned versions.
- `install --rollback` succeeds only after revalidating the manifest, current
  pointer, and complete previous runtime inside the lock.
- Failed first install removes the managed root, copied version, links, and
  restores adapter files.
- Uninstall restores adapters, links, and `current` when a host link changes or
  cannot be removed; `--with-adapters` cleans managed adapter entries even when
  `install.json` did not record them.
- Doctor recognizes owned managed global and project links as healthy instead
  of warning that they differ from the currently executing npx package.
- One shared runtime-file inventory drives source validation, doctor checks,
  packaging guards, and tests.
- Unowned host links, unowned current pointers, corrupt manifests, live or
  partially written locks, conflicting `--global --project` flags, and
  incomplete rollback versions fail safely.
- `npm test`, Skill validator, `npm pack --dry-run`, guarded local-project
  acceptance, GitHub Actions, npm publication, and GitHub Release `v0.9.0`
  pass.

## Risk

```text
Door: one-way
Blast radius: npm package name/version, CLI install/uninstall contracts, host Skill links, managed application-data directories, adapter entries
Rollback: install --rollback to retained previous version; revert the release commit to disable installer; npm unpublish/deprecate only with explicit owner approval
Required approver: project owner confirmed npm publication and managed A+ installer lifecycle
Verification evidence: installer tests, full npm test, Skill validator, npm pack inventory, guarded local acceptance, npm view/npx smoke test, GitHub Actions, GitHub Release v0.9.0
```
