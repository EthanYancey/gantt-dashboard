# T38 — Multi-Goal Boards, Safe Concurrent Writes, and Plan Rebase

## Scope

Add four coupled capabilities without adding a resident daemon or a second
source of truth:

1. Goal registry with isolated full boards in one `.gantt-dashboard/`.
2. Proactive target-routing rules and compact shortcut guidance.
3. Per-board short mutation locks with `state.revision`.
4. `plan merge` rebase support for rename, move, obsolete tasks/stages, and
   collapsed obsolete history.

Standardize the documented CLI shell shorthand as `$GD`. Keep Skill slug
`gantt-dashboard`.

## Non-goals

- No cloud sync, accounts, or cross-project global portfolio.
- No direct browser writes.
- No automatic default-goal switch and no automatic GOAL.md rewrite.
- No 24-hour one-line shortcut footer. Use L0 persistent dashboard panel plus
  L2 event-triggered table.
- No fifth active task status. Removed scope goes to `state.obsolete`.

## Locked decisions

- Registry is an index only: `id`, `boardDir`, `status`, `createdAt`.
- Legacy root board is implicit `main`; existing commands remain compatible.
- New boards live under `.gantt-dashboard/boards/<id>/`.
- One project-root localhost server serves all goals via `?goal=<id>`.
- Mutating commands acquire a per-goal short lock, re-read state, mutate, save,
  and increment `state.revision`. Different goals do not block each other.
- Target ambiguity triggers one confirmation question; never silent switch.
- Quick actions: L0 collapsed dashboard table plus L2 table on first use,
  7-day cooldown, goal switch/create, explicit “快捷”, or unfamiliar action.
- Removed scope enters `state.obsolete` with reason/time/location and is
  excluded from active progress, forecast, concurrency, and workflow gates.

## Design guardrails

- **Great user experience:** an unambiguous same-goal operation keeps its
  current one-step path. Ambiguity adds one recommended confirmation, never a
  questionnaire. The selected goal is always visible, and rejected actions
  state how to recover.
- **Higher performance:** one on-demand server serves every goal; only
  connected goals are polled, and only active goals receive background sync.
  Goal reads do not scan history or write files. Each goal has independent
  locking and change detection.
- **Lower maintenance:** registry data is an index; active progress, forecast,
  obsolete filtering, and quick actions have one domain source each. Browser,
  CLI, adapters, and docs consume the same catalog. Legacy boards are read
  through one compatibility layer instead of forked command paths.

## Acceptance criteria

- Existing single-goal data opens unchanged as `main`; no migration required.
- Multiple goals can be created, listed, selected, archived/closed, and
  isolated for state, GOAL.md, WORKFLOW.md, history, forecast, and exports.
- `--goal-id <id>` selects one operation; `goal use <id>` explicitly changes
  default. No command silently changes default.
- Agent instructions require confirmation when wording suggests another goal
  or goal/scope change.
- One server process serves all boards; browser goal selector switches via
  `?goal=` without a second port.
- Concurrent writers to one board do not lose updates; different boards write
  in parallel. State revision increments on writes.
- Plan rebase preview/apply supports stage/group rename, task move, task or
  stage obsolete with reason, destination validation, atomic rollback, and
  immediate forecast/progress recalculation.
- Obsolete items appear in a collapsed dashboard section and stay absent from
  active totals and exports that represent current work.
- Dashboard has a collapsed quick-actions table with copyable natural-language
  prompts. Agent L2 table uses the same canonical rows and respects cooldown.
- Examples, recipes, SKILL, README, prompts, and tests use `$GD`.
- Unambiguous single-goal commands produce no additional prompt or extra file
  write. Goal selection is visible, and errors name the recovery command.
- Read-only goal listing does not scan history, archived goals do not receive
  background work, and two different goals do not block each other's writes.
- Quick-action labels and prompts occur once in code and are reused by the
  Agent and dashboard; obsolete filtering is implemented once for progress,
  forecast, concurrency, workflow gates, and exports.
- Full Node and browser suites pass; package version, README evidence, SPEC,
  SKILL, release, GitHub, and npm remain synchronized.

## Risk

One-way door: storage layout, multi-goal routing, and local server contract.
Keep legacy root board compatible and reject path escapes. Registry/board
changes must be atomic and testable.
