# T41 — Bilingual README with Top Language Tabs

## Status

Approved implementation ticket. The user requested a full English README with
no mixed Chinese body copy and a full Chinese version selectable from a
two-item language tab bar at the top.

## Scope

1. Keep `README.md` as the default all-English documentation.
2. Add a GitHub-compatible language tab bar at the very top of `README.md`:
   active `English` first, `简体中文` second (`English · 简体中文`).
3. Add `README.zh-CN.md` as a complete Chinese translation with the same
   structure, images, tables, commands, links, and release evidence.
4. Keep `README.zh-CN.md` at the repository root and include it explicitly in
   the npm package as a README language variant; the English README language
   tab links to the GitHub-hosted Chinese file and the package stays within
   its size budget.
5. Add packaging tests that enforce language cleanliness, top navigation,
   mirrored key content, relative image links, and release evidence versions.
6. Release the documentation update as `1.0.1`.

## Non-goals

- No JavaScript or interactive Markdown tabs; GitHub README does not execute
  scripts.
- No runtime, CLI, state, server, dashboard UI, export, or workflow changes.
- No localization of `SKILL.md`; this ticket is limited to repository READMEs.
- No remote image hosting or new external image dependencies.

## Dependencies

None. Uses existing Node.js 20+ tests and GitHub/npm release automation.

## Locked decisions

- GitHub-compatible two-file switcher is the tab mechanism:
  - `README.md` is the default English view.
  - `README.zh-CN.md` is the complete Chinese view.
- Each README starts with a centered two-item language bar; the current
  language is bold and first, while the other language is linked to the GitHub
  file second (`English · 简体中文` on the English page; `简体中文 · English`
  on the Chinese page).
- The English README body contains no Han characters except the `简体中文` tab
  label.
- Chinese README prose is Chinese; commands, paths, identifiers, JSON, and
  product names remain exact.
- `README.zh-CN.md` is explicitly included in `package.json` `files`; npm also
  treats README language variants as package documentation.

## Explicit change list

- Add top language tab bars to `README.md` and `README.zh-CN.md`.
- Translate all mixed Chinese samples/status explanations in `README.md` into
  English.
- Create the full Chinese `README.zh-CN.md` mirror.
- Update release evidence and package/Skill/lock versions to `1.0.1`.
- Update `SPEC.md`, `AGENTS.md`, `docs/RETRO.md`, packaging tests, language
  trigger tests, and version CLI fixtures.

## Explicit preserved behavior

- All commands, links, screenshots, tables, warnings, privacy details, and
  release contracts remain present in both language versions.
- README images remain local WebP files with no remote `img src`.
- Runtime behavior, CLI, state schema, browser UI, and exports remain
  unchanged; both README variants stay within the package-size budget.
- The default GitHub/npm README remains English.

## Acceptance criteria

- `README.md` starts with a visible `English · 简体中文` tab bar.
- `README.zh-CN.md` starts with the matching language bar and is complete
  Chinese documentation.
- English README has no Han characters in its body except `简体中文`.
- Both READMEs contain the same section set, screenshot links, six recipe
  links, install commands, privacy table, dashboard table, and release
  evidence for `v1.0.1`.
- Both READMEs contain no remote image URLs or PNG README image references.
- `README.zh-CN.md` is included in the npm tarball and package size remains
  under 1,000,000 bytes.
- `npm test`, `npm run test:browser`, Skill validation, release verification,
  package audit, GitHub Actions, GitHub Release, and fresh npm install pass.

## Affected modules

- `README.md`
- `README.zh-CN.md`
- `AGENTS.md`
- `SPEC.md`
- `docs/RETRO.md`
- `package.json`, `package-lock.json`, `skills/gantt-dashboard/version.json`
- `test/packaging.test.mjs`
- `test/ai-discovery.test.mjs`
- `test/version-cli.test.mjs`

## Risk

```text
Door: one-way
Blast radius: public GitHub documentation and npm metadata for version 1.0.1.
Rollback: revert documentation changes with Git; published npm 1.0.1 is
immutable, so any correction requires a newer patch version.
Required approver: user explicitly requested the bilingual README and top
language tabs.
Verification evidence: bilingual packaging assertions, Node/browser tests,
package audit, GitHub Actions, Release, and fresh npm install.
```
