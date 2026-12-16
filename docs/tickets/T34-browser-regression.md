# T34 — Browser Regression Gate for Live Dashboard Interactions

## Scope

- Add a pinned `@playwright/test` development dependency and lockfile.
- Add a browser regression suite under `browser-tests/` using a synthetic local
  project and the real local dashboard server/SSE path.
- Cover these user-visible contracts in Chromium:
  - manual Progress/Gantt stage disclosure survives live snapshot updates;
  - disclosure survives language changes;
  - filter changes open matching stages and returning to All restores defaults;
  - an open task-detail dialog updates in place and closes with a localized
    notice when the task leaves tracked state;
  - responsive widths 1440/1120/390 have no horizontal overflow and keep the
    five workflow steps;
  - static HTML export remains interactive from `file://`.
- Add `npm run test:browser`; keep `npm test` as the fast dependency-free unit
  and integration suite by keeping browser specs outside `test/`.
- Add a browser job to `.github/workflows/test.yml` and run browser tests in
  `.github/workflows/publish.yml` before package verification and npm publish.
- Keep Playwright out of the published runtime package and preserve the
  zero-runtime-dependency, local-only product contract.

## Non-Goals

- No runtime code or dashboard visual changes.
- No conversion of existing unit tests to Playwright.
- No Safari or WebKit matrix in this ticket.
- No browser download or Playwright dependency in the installed CLI/Skill.
- No change to npm Trusted Publishing or release permissions.

## Dependencies

- Release `v0.9.2` and T33.

## Affected Modules

- `package.json`
- `package-lock.json`
- `playwright.config.mjs`
- `browser-tests/dashboard.spec.mjs`
- `.github/workflows/test.yml`
- `.github/workflows/publish.yml`
- `test/publish-automation.test.mjs`
- `test/packaging.test.mjs`
- `AGENTS.md`
- `SPEC.md`
- `README.md`
- `docs/RETRO.md`

## Acceptance Tests

- `npm test` runs only the fast unit/integration suite and passes on Node 20+.
- `npm run test:browser` launches Chromium via Playwright, starts a synthetic
  local project on `127.0.0.1`, and passes all browser interaction tests.
- The browser suite fails if stage disclosure, filter behavior, live dialog
  updates, removed-task close notice, responsive overflow, or static HTML
  interaction regresses.
- `test.yml` runs the browser suite in CI; `publish.yml` runs it before
  `npm pack --dry-run` and `npm publish`.
- The published npm tarball contains no browser tests, Playwright dependency
  files, or runtime dependency additions.
- `npm test`, `npm run test:browser`, Skill validation, package checks, GitHub
  Actions, GitHub Release `v0.9.3`, and npm publication pass.

## Risk

```text
Door: two-way
Blast radius: development/CI test gate only; no runtime behavior
Rollback: remove the browser job/script and devDependency; existing runtime package remains unchanged
Required approver: user approved the T34 browser-regression approach
Verification evidence: unit suite, browser suite, validator, pack check, Actions, Release v0.9.3, npm view
```
