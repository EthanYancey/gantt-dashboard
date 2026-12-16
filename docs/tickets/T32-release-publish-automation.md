# T32 — Release-Triggered npm Publishing

## Scope

- Add `.github/workflows/publish.yml` triggered by stable GitHub Release
  `published` events.
- Use npm Trusted Publishing with GitHub OIDC:
  - repository: `YanCeyMichael/gantt-dashboard`
  - workflow filename: `publish.yml`
  - environment: none
  - allowed direct action: `npm publish`
  - no `npm dist-tag` permission
- Require exact equality among:
  - GitHub Release tag `vX.Y.Z`
  - `package.json.version`
  - `skills/gantt-dashboard/version.json`
- Reject prerelease tags so they cannot move `latest`.
- Validate the portable Skill package before running tests.
- Run `npm test` and `npm pack --dry-run` before publishing.
- Publish with provenance through OIDC; store no npm tokens in GitHub.
- Bump release version to `0.9.1`, refresh README evidence, SPEC, AGENTS,
  package metadata, tests, and Retro.

## Non-Goals

- No long-lived npm token, OTP input, bypass token storage, or manual
  `workflow_dispatch` publish.
- No npm `postinstall` hook or runtime dependency.
- No change to local runtime behavior, dashboard UI, export formats, or
  installer lifecycle.
- No staged publishing workflow; releases publish directly after all gates.

## Dependencies

- `v0.9.0` npm publication and managed installer.
- npm package Trusted Publisher configuration for the GitHub repository and
  `publish.yml`.

## Affected Modules

- `.github/workflows/publish.yml`
- `.github/workflows/test.yml`
- `scripts/verify-release-version.mjs`
- `scripts/validate-skill.mjs`
- `test/publish-automation.test.mjs`
- `test/packaging.test.mjs`
- `test/doctor.test.mjs`
- `test/installer.test.mjs`
- `package.json`
- `skills/gantt-dashboard/version.json`
- `README.md`
- `SPEC.md`
- `AGENTS.md`
- `docs/RETRO.md`

## Acceptance Tests

- A stable GitHub Release `vX.Y.Z` triggers `publish.yml`; prerelease releases
  skip the publish job.
- Workflow uses `contents: read` and `id-token: write` only.
- Workflow checks out the release tag with persisted credentials disabled.
- Version mismatch in either manifest fails before tests and publish.
- Portable Skill validation passes before tests and publish.
- `npm test` and `npm pack --dry-run` pass before `npm publish --access public
  --provenance`.
- Workflow contains no `NPM_TOKEN`, `NODE_AUTH_TOKEN`, secrets, or OTP input.
- Publishing `v0.9.1` via GitHub Release automatically produces
  `gantt-dashboard@0.9.1` on npm.

## Risk

```text
Door: one-way
Blast radius: public npm release pipeline, GitHub OIDC trust relationship, npm latest dist-tag
Rollback: disable publish.yml or remove the npm Trusted Publisher binding; existing npm versions are immutable and should be deprecated rather than unpublished
Required approver: project owner requested release-to-npm automation
Verification evidence: publish automation tests, full npm test, workflow YAML validation, GitHub Actions on main/tag, GitHub Release v0.9.1, npm registry version/latest check, npx smoke test
```
