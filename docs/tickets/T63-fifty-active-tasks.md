# T63 — Raise active-task concurrency limit to 50

## Scope

- Change the per-goal `in_progress` task limit from 5 to 50.
- Keep one canonical limit in `scripts/lib/planner.mjs`.
- Update CLI behavior, Agent adapter instructions, Skill documentation,
  bilingual READMEs, SPEC acceptance criteria, tests, and the synthetic
  parallel-task recipe.

## Non-goals

- No global project-count limit.
- No change to the five-board billing handshake limit.
- No change to subscription, active-link, or experience-pass limits.

## Preserved behavior

- A mutation that would start task 51 returns exit code 2 and leaves state
  unchanged.
- External logs never bypass the limit; an over-limit start remains a
  suggestion.
- Legacy over-limit state remains readable and warns without automatic
  mutation.

## Acceptance criteria

- `MAX_ACTIVE_TASKS` is 50.
- Starting 50 tasks succeeds; starting a 51st is rejected across `init --plan`,
  `update`, `add task`, `plan merge`, and log sync.
- Existing over-limit warning behavior works at 51 active tasks.
- English and Chinese user-facing copy consistently state 50.
- The synthetic recipe and screenshot are named and generated as
  `fifty-parallel-tasks`.
- Relay tests continue to prove five active share links and five board names.

## Dependencies

- Existing concurrency enforcement in `scripts/lib/planner.mjs`.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/planner.mjs`
- `skills/gantt-dashboard/scripts/lib/adapter.mjs`
- `skills/gantt-dashboard/SKILL.md`
- `README.md`, `README.zh-CN.md`, `SPEC.md`
- `test/agent-onboarding.test.mjs`, `test/adapters.test.mjs`,
  `test/packaging.test.mjs`, `test/recipes-privacy.test.mjs`
- `recipes/`, `scripts/generate-recipe-assets.mjs`

## Risk

Door: two-way

Blast radius: local task concurrency policy and mirrored documentation.

Rollback: restore `MAX_ACTIVE_TASKS = 5` and the corresponding copy/tests.

Required approver: user explicitly requested global expansion from 5 to 50.
