# T15 — Lower Panel Column Balance

## Scope

- Keep lower panels block-level inside the CSS multi-column layout so tall
  panels distribute across all available columns.
- Fix the four-panel layout where the third column could be left empty on
  real projects such as FluentTalk.
- Bump the package version to `0.2.1`.

## Dependencies

- T14

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/styles.css`
- `test/dashboard-redesign.test.mjs`
- `test/packaging.test.mjs`
- `package.json`
- `docs/RETRO.md`

## Acceptance Tests

- Four visible lower panels at 1440px use three columns with no empty third
  column: requirements, decisions, and checks/feed.
- Five visible lower panels still balance across three columns at 1440px, two
  at 1120px, and one at 390px.
- No horizontal overflow at 1440px, 1120px, or 390px.
- `npm test` passes and package version is `0.2.1`.

## Risk

```text
Door: two-way
Blast radius: dashboard lower-panel CSS
Rollback: revert ticket commit; state and CLI unchanged
Required approver: two-axis review
```
