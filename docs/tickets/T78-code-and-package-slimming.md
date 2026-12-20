# T78 — V3 redundant code and package slimming

## Scope

- Inventory and remove unreferenced shipped files, especially four root WebP
  assets used only by packaging assertions.
- Consolidate repeated pure helpers and duplicate presentation rules where a
  narrow existing shared boundary preserves architecture.
- Remove dead exports, unused CSS, stale generated artifacts, and tests that
  only preserve unreferenced files.
- Preserve readable source and the vendored PPTX renderer.
- Measure and record the final npm package contents and sizes.

## Dependencies

- T75 and T76 complete presentation refactors.
- T77 completes README documentation and media changes.

## Preserved behavior

- No feature, route, CLI behavior, output format, or data contract changes.
- No npm runtime dependency, source minification, CDN, or runtime download.
- Browser and server export capability, including editable PPTX, remains.
- Portable Skill layout and all runtime inventory assertions remain.

## Affected modules

- unused root `assets/`
- browser and runtime modules with proven duplicated pure logic
- CSS and browser bundles with proven dead rules
- `package.json` files list where appropriate
- packaging, size, runtime-inventory, and export tests
- `SPEC.md` and verified release evidence when versions change

## Acceptance tests

- All local, Relay, browser, export, packaging, and Skill-validation tests pass.
- `npm pack --dry-run --json` contains no unreferenced images, temporary, or
  build-source files.
- Tarball is at most 0.60 MB and unpacked size at most 1.80 MB.
- No byte-identical duplicate shipped file is introduced; semantic duplication
  has a recorded owner or narrow shared helper.
- No runtime dependency is added; readable source and PPTX rendering remain.
- Package output can be installed/read from the supported portable Skill
  locations and existing runtime inventory checks pass.

## Risk

Door: two-way

Blast radius: source maintainability and package contents; no persisted user
data.

Rollback: revert helper consolidation and asset cleanup; all behavior changes
are covered by tests.

Required approver: user selected behavior-preserving slimming without
minification or vendor replacement.
