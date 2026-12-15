# T07 — Correct Project Start Label

## Scope

Use a dedicated localized "Started" label for the project start date shown in
the project timer card instead of the unrelated "Target" copy.

## Dependencies

- T04
- T06

## Affected Modules

- `skills/gantt-diagram-dashboard/assets/dashboard/i18n.js`
- `skills/gantt-diagram-dashboard/assets/dashboard/app.js`
- `test/start-label.test.mjs`

## Acceptance Tests

- Chinese and English dictionaries include the start-date label.
- The project timer note uses that label.

## Risk

```text
Door: two-way
Blast radius: dashboard timer copy only
Rollback: revert ticket commit
Required approver: two-axis review
```
