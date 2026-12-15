# T08 — Requirements, Tests, Decisions, Checks, and CLI

## Scope

- Add optional `requirements`, `tests`, and `decisions` arrays to state with
  normalization, summaries, and backward compatibility.
- Add derived `checks` from goal/DoD, requirement-task links, test failures,
  task evidence, and forecast confidence.
- Extract requirements from SPEC/PRD/acceptance lists, decisions from ADRs and
  explicit decision lines, and conservative test results from documented
  results and test-command logs.
- Add CLI `add` and `set` commands for the three item types.
- Add `sync --docs` to refresh discovered items while preserving curated state.

## Dependencies

- `SPEC.md`
- T01
- T02
- T03

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/insights.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/progress.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/scanner.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/logs.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/bootstrap.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/workspace.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/cli.mjs`
- `test/supplementary-model.test.mjs`

## Acceptance Tests

- Old state without new arrays normalizes to empty arrays and loads.
- Requirements/tests/decisions normalize statuses and summaries.
- FluentTalk-style docs and logs yield conservative items; unknown tests stay
  `not_run`; explicit pass/fail is recorded.
- `add` and `set` update items and derived checks.
- `sync --docs` adds new discovered items without resetting existing task
  progress or curated requirement status.
- Full existing test suite passes.

## Risk

```text
Door: two-way
Blast radius: state schema extensions, scanner/log extraction, CLI
Rollback: revert ticket commit; new arrays are optional and ignored by old code
Required approver: two-axis review
```

