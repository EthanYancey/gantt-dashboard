# T17 — Proactive Tracking Contract and Host Adapters

## Scope

- Add side-effect-free `gantt-dashboard adapter context [--home DIR] [--json]`
  for tracked/untracked reminder instructions.
- Add opt-in `./install.sh --with-adapters`:
  - global: managed Codex/Claude `SessionStart` hooks for existing host dirs;
  - project: managed blocks in existing `AGENTS.md` / `CLAUDE.md`;
  - unknown harness: print a one-line hook command template.
- Add safe, idempotent uninstall that removes only marked hook entries/blocks.
- Update `SKILL.md` with the proactive goal-offer contract, five-task reminder,
  built-in browser first / system fallback, and reusable `ensure` flow.
- Update README, SPEC, package metadata, and version `0.3.0`.
- Add tests for adapter context, installer/idempotency/uninstall, hook fail-open,
  and documentation contract.

## Dependencies

- T16

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/adapter.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/cli.mjs`
- `skills/gantt-diagram-dashboard/scripts/install-adapters.mjs`
- `skills/gantt-diagram-dashboard/adapters/README.md`
- `install.sh`
- `skills/gantt-diagram-dashboard/SKILL.md`
- `README.md`
- `SPEC.md`
- `package.json`
- `test/adapters.test.mjs`
- `test/packaging.test.mjs`

## Acceptance Tests

- `adapter context` is side-effect-free, reports untracked/tracked state,
  includes the five-task limit and exact CLI path, and never reads prompts/logs
  or starts a server.
- `install.sh --global --with-adapters` adds one managed SessionStart hook for
  existing Codex and Claude configs, preserves unrelated hooks/settings, is
  idempotent, and `--uninstall --with-adapters` removes only managed entries.
- `install.sh --project --with-adapters` adds/replaces a marked block only in
  existing AGENTS.md/CLAUDE.md files; absent files are not created.
- Unknown harness template invokes `gantt-dashboard adapter context`.
- Hook command failure is fail-open with no stdout and exit 0.
- `SKILL.md` states the manual confirmation, decline suppression, reuse/open,
  five-task concurrency, and browser fallback rules.
- `npm test` passes; package version is `0.3.0`; README documents installation
  and limits.

## Risk

```text
Door: two-way with explicit opt-in
Blast radius: optional host hook configs, managed project instruction blocks, Skill behavior
Rollback: run ./install.sh --uninstall --with-adapters or revert ticket commit
Required approver: two-axis review
```
