# T30 — Verified Evidence Card

## Scope

- Add a GitHub Markdown `## Verified evidence` section to README between
  `What it gives you` and `Install`.
- Show `Verified in v0.8.3` with local environment scope (macOS arm64,
  Node.js 26) and CI scope (Node.js 20/22).
- Add a three-column table (`Area | Verified evidence | Scope`) with six rows:
  automated tests, performance, responsive layout, offline exports, agent
  harnesses, and anonymized real-project acceptance.
- Re-measure for this release:
  - `npm test` count and guarded acceptance behavior.
  - Idle dashboard server RSS.
  - Real-project `workflow inspect` latency.
  - 1440/1120/390 responsive `scrollWidth == innerWidth`.
  - Export/harness/real-project acceptance evidence.
- Add reproducible commands below the table.
- Add a release-gated rule to `AGENTS.md`: every version bump must re-measure
  and update the table and `Verified in vX.Y.Z`.
- Update `test/packaging.test.mjs` to fail on README/package version drift,
  missing rows, wrong section order, or public private-project names.
- Bump package version to `0.8.3` and complete GitHub release sync.

## Non-Goals

- No runtime, CLI, dashboard UI, export, state-schema, or workflow changes.
- No new benchmark dependency or auto-generated evidence pipeline.
- No public disclosure of private project name, path, logs, or task progress.

## Dependencies

- T29 and release `v0.8.2`.

## Affected Modules

- `README.md`
- `AGENTS.md`
- `SPEC.md`
- `package.json`
- `test/packaging.test.mjs`

## Acceptance Tests

- Evidence section order is `What it gives you` → `Verified evidence` → `Install`.
- README version marker equals `package.json`.
- Table has required header and six areas, with measured RSS/latency/widths.
- Evidence section contains no private project name or progress details.
- `AGENTS.md` requires refreshing evidence on every version bump.
- `npm test`, Skill validator, `npm pack --dry-run`, GitHub Actions, and
  `v0.8.3` Release pass.

## Risk

```text
Door: two-way
Blast radius: README evidence copy, test assertions, release metadata
Rollback: revert T30 commit and republish release notes if needed
Required approver: user approved Q1-Q5 and implementation plan
Verification evidence: packaging/full tests, validator, package inventory, Actions, GitHub Release
```
