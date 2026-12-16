# T35 — Scenario Recipes and Privacy & Permissions Card

## Scope

- Add a repository-level `recipes/` library with six synthetic, copyable
  scenarios:
  - Coding project
  - Non-code goal
  - Multi-folder project
  - Mid-project adoption
  - Goal change
  - Five parallel tasks
- Each recipe includes input context, a copyable Agent prompt, expected Agent
  confirmation/workflow, expected output, a dedicated synthetic screenshot,
  and verification/cleanup guidance.
- Add a reproducible `scripts/generate-recipe-assets.mjs` generator and six
  `1440 × 1000` screenshots under `recipes/assets/`.
- Add a single README `Privacy & permissions` card covering reads, writes,
  network behavior, log handling/redaction, uninstall, and failure rollback.
- Keep recipes and generated screenshots out of the published npm tarball.
- Update `SPEC.md`, `README.md`, `skills/gantt-dashboard/SKILL.md`, packaging
  tests, version metadata, and `docs/RETRO.md`.

## Non-Goals

- No runtime CLI, dashboard, state-schema, export, or server behavior changes.
- No replacement-comparison matrix (suggestion 6 intentionally skipped).
- No CHANGELOG, issue templates, feedback loop, or GIF/video assets
  (suggestions 9–11 deferred as low ROI).
- No real project data, private paths, or FluentTalk screenshots in recipes.

## Dependencies

- Release `v0.9.3` and T34.

## Affected Modules

- `recipes/README.md`
- `recipes/*.md`
- `recipes/assets/*.png`
- `scripts/generate-recipe-assets.mjs`
- `package.json`
- `package-lock.json`
- `skills/gantt-dashboard/version.json`
- `README.md`
- `SPEC.md`
- `skills/gantt-dashboard/SKILL.md`
- `AGENTS.md`
- `docs/RETRO.md`
- `test/recipes-privacy.test.mjs`
- `test/packaging.test.mjs`
- `test/doctor.test.mjs`
- `test/installer.test.mjs`

## Acceptance Tests

- Six recipe pages exist, are linked from `recipes/README.md`, and each
  includes prompt, Agent behavior, expected output, screenshot, and cleanup.
- Six generated PNGs exist at `1440 × 1000`, are non-trivial, and contain no
  private project data in surrounding docs or generator fixtures.
- `npm run generate:recipes` regenerates the six screenshots from synthetic
  temporary projects using the real local dashboard/Playwright path.
- README has one centralized `Privacy & permissions` card covering all six
  required topics and a `Scenario recipes` entry.
- `Recipe` and generator assets are excluded from `npm pack --dry-run`;
  Playwright remains dev-only.
- `npm test`, `npm run test:browser`, Skill validation, package checks, GitHub
  Actions, Release `v0.9.4`, and npm publication pass.

## Risk

```text
Door: two-way
Blast radius: repository documentation, synthetic screenshots, dev-only generator
Rollback: revert T35 commit and remove recipes/assets; runtime/package behavior remains unchanged
Required approver: user approved recipes (#7) and privacy card (#8), chose repo-only assets (A), deferred 9-11
Verification evidence: doc/asset tests, generator run, full tests, browser tests, validator, pack check, Actions, Release v0.9.4, npm view
```
