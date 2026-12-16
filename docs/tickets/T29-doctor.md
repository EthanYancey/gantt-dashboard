# T29 — Read-Only Doctor and 60-Second First-Run Guidance

## Scope

- Add `gantt-dashboard doctor [--home DIR] [--json]`.
- Check six fixed groups without mutation:
  - Runtime: Node 20+, required Skill/CLI/dashboard/PPTX files.
  - Install: three portable Skill links.
  - Adapters: Codex/Claude managed hooks and optional project instructions.
  - Project: tracking, `GOAL.md`, `WORKFLOW.md`, tasks, empty tasks,
    concurrency limit, and close readiness. Untracked is `info`.
  - Server: registry validity and local `/api/health`. Stopped is `info`.
  - Exports: HTML assets, vendored PPTX library, browser renderer for PNG/PDF.
- Pair every status and exit code with English + Chinese meaning:
  - `pass (通过)`, `warn (警告)`, `fail (失败)`, `info (提示)`
  - `0 (success / 成功)`, `1 (fail / 失败)`,
    `2 (invalid usage / 参数错误)`
- JSON report: `ok`, `version`, `home`, `generatedAt`, `exitCode`,
  `exitLabel`, `exitLabelZh`, `exitDisplay`, `exitMeaning`, `exitMeaningZh`,
  `summary`, `groups`, `checks`, `project`.
- Add the three-line expected first-run behavior under the README
  "Try it in 60 seconds" prompt.
- Document `doctor` in README, SPEC, and SKILL.
- Bump package version to `0.8.2` and complete GitHub release sync.

## Non-Goals

- No automatic repair or mutation.
- No third-party harness version probing beyond shared adapters.
- No new runtime dependencies or network access outside `127.0.0.1` health.

## Dependencies

- T28 and release `v0.8.1`.

## Affected Modules

- `skills/gantt-dashboard/scripts/lib/doctor.mjs` (new)
- `skills/gantt-dashboard/scripts/lib/doctor-runtime.mjs` (new)
- `skills/gantt-dashboard/scripts/lib/cli.mjs`
- `test/doctor.test.mjs` (new)
- `test/packaging.test.mjs`
- `README.md`
- `SPEC.md`
- `skills/gantt-dashboard/SKILL.md`
- `package.json`

## Acceptance Tests

- Exit and status displays always include English + Chinese labels.
- Untracked project and stopped server return `info`, not failure.
- Broken Skill symlinks, low Node versions, missing files, and corrupt state
  produce `fail` and exit `1`.
- Corrupt state is never renamed by doctor.
- CLI emits structured JSON and grouped human text.
- Invalid CLI usage returns exit `2 (invalid usage / 参数错误)`.
- `doctor` never writes project or host configuration and never starts/stops
  servers.
- `npm test`, Skill validator, `npm pack --dry-run`, GitHub Actions, and
  `v0.8.2` Release pass.

## Risk

```text
Door: one-way
Blast radius: new public CLI contract and health-report JSON schema
Rollback: revert T29 commit and publish corrective patch if needed
Required approver: user approved Q1-Q6 and implementation plan; two review rounds
Verification evidence: doctor tests, full suite, validator, package, Actions, Release
```
