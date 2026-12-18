# T50 — Split Local Skill and Relay Test Runtimes

## Status

Released in `v2.0.2`.

## Problem

`node --test` auto-discovered both `test/` and `relay/test/`. The Relay billing
store uses `node:sqlite`, which is unavailable on Node.js 20. The local Skill
still supports Node.js 20+, so the Node 20 CI job failed on three Relay test
files even though the local Skill suite was healthy.

## User-visible behavior

- `npm test` runs only `test/` and remains dependency-free on Node.js 20+.
- `npm run test:relay` runs only `relay/test/` on Node.js 24+.
- CI runs local tests on Node.js 20, 22, and 24, and runs Relay tests on
  Node.js 24.
- The release publish gate runs local, Relay, and browser suites before npm
  publish.

## Affected modules

- `package.json`, `package-lock.json`
- `.github/workflows/test.yml`, `.github/workflows/publish.yml`
- `test/packaging.test.mjs`, `test/publish-automation.test.mjs`
- `README.md`, `README.zh-CN.md`, `SPEC.md`, `AGENTS.md`

## Acceptance tests

- `npm test` passes on Node.js 26 locally and in Node.js 20/22/24 CI.
- `npm run test:relay` passes on Node.js 24 locally and in CI.
- `npm run test:browser` still passes.
- Packaging tests assert the separated scripts, CI matrix, and release gate.
- GHSA/secret-scanning test fixture uses a non-provider-shaped WeChat app id.

## Risk

```text
Door: two-way
Blast radius: test commands, CI configuration, release verification, and documentation.
Rollback: revert v2.0.2 commit and restore the previous workflow; runtime behavior is unchanged.
Required approver: repository owner.
Verification evidence: local Skill 228 tests (227 pass, 1 guarded skip),
  Relay 50 tests, browser 18 tests, and GitHub Actions.
```
