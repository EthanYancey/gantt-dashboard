# T40 — npm Package Slimming, Compact README Assets, and Skill Icon Fix

## Status

Approved implementation ticket. The user selected option A: replace README
screenshots with local WebP assets and release the result as `v1.0.0`.

## Scope

1. Replace the five repository-root README screenshots with WebP versions at
   the same pixel dimensions, without remote image URLs.
2. Move the light and dark brand logos into the self-contained Skill assets so
   `agents/openai.yaml` resolves `icon_large` inside an installed Skill and the
   logos have one canonical location.
3. Keep runtime code, browser behavior, exports, and vendored PptxGenJS intact.
4. Add packaging regression checks for compact README images and icon
   resolution.
5. Release the package, Skill, docs, GitHub tag/Release, and npm package as
   `1.0.0` because the user explicitly requested that version.

## Non-goals

- No JavaScript/CSS minification.
- No rewrite or replacement of the vendored PptxGenJS bundle.
- No remote README screenshots or CDN dependency.
- No removal of README visual examples.
- No functional change to tracking, workflow, goal, server, or export behavior.

## Dependencies

None. The work uses the existing Node.js 20+ toolchain and repository tests;
no runtime dependency is added.

## Locked decisions

- User chose option A: keep README screenshots local and inside the npm
  package, converting PNG to WebP.
- User requested the final release version `1.0.0`.
- All current runtime module files are referenced; none are removed merely to
  reduce file count.
- `pptxgen.bundle.js` remains because it is required for editable PPTX export.

## Explicit change list

- `assets/dashboard-*.png` replaced by `assets/dashboard-*.webp`.
- `assets/logo-light.svg` and `assets/logo-dark.svg` moved to
  `skills/gantt-dashboard/assets/` and README references updated.
- `README.md` image links updated; verified evidence and package-size evidence
  updated for `v1.0.0`.
- `skills/gantt-dashboard/agents/openai.yaml` icon path now resolves inside the
  installed Skill.
- `skills/gantt-dashboard/scripts/lib/runtime-inventory.mjs` lists the bundled
  logos and requires the large icon.
- `test/packaging.test.mjs` checks WebP screenshots, total README image budget,
  logo location, and icon resolution.
- Version metadata, `SPEC.md`, and `SKILL.md` synchronized to `1.0.0`.

## Explicit preserved behavior

- Runtime remains local-only, dependency-free, and MCP-free.
- Existing dashboards, tracking state, goal trajectory, workflow, server, and
  HTML/PNG/PDF/PPTX export behavior remain unchanged.
- README images remain local and work without remote image hosting.
- Existing CLI commands and workspace schemas remain compatible.

## Acceptance criteria

- Five README screenshots are WebP at their original dimensions and total
  README image bytes are at most 400,000 bytes.
- The npm tarball shrinks by at least 50% from the `0.12.1` baseline of
  2,010,940 bytes.
- `skills/gantt-dashboard/agents/openai.yaml` icon paths exist inside the
  package-root Skill directory.
- No README image uses a remote URL.
- Package and Skill versions are `1.0.0`; README Verified evidence says
  `Verified in v1.0.0`.
- `npm test`, `npm run test:browser`, `node scripts/validate-skill.mjs`,
  `node scripts/verify-release-version.mjs v1.0.0`, and a real
  `npm pack` check pass.
- GitHub `main`, tag `v1.0.0`, Release, Actions, and npm `latest` agree.

## Affected modules

- `AGENTS.md`
- `README.md`
- `assets/`
- `docs/RETRO.md`
- `skills/gantt-dashboard/assets/`
- `skills/gantt-dashboard/agents/openai.yaml`
- `skills/gantt-dashboard/SKILL.md`
- `skills/gantt-dashboard/scripts/lib/runtime-inventory.mjs`
- `test/packaging.test.mjs`
- `test/version-cli.test.mjs`
- `package.json`, `package-lock.json`, `skills/gantt-dashboard/version.json`
- `SPEC.md`

## Risk

```text
Door: one-way
Blast radius: public npm package assets, Skill icon resolution, and the 1.0.0
version contract; runtime state and exports are unchanged.
Rollback: revert the code commit; Git history retains the prior PNGs. A
published npm 1.0.0 cannot be reused for different content, so any follow-up
needs a new semver.
Required approver: user explicitly selected option A and requested version
1.0.0.
Verification evidence: package-size delta, unit/browser tests, package audit,
GitHub Actions, GitHub Release, and fresh-cache npm install.
```
