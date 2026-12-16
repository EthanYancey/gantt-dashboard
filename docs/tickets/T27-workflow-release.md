# T27 — Workflow Documentation, Packaging, and Release

## Scope

- Update `README.md`, `SKILL.md`, adapter instructions, and `docs/RETRO.md`
  for the complete five-step workflow.
- Refresh synthetic README screenshots with a configured Workflow example.
- Bump package/version metadata to `0.8.0`.
- Add codified multi-harness compatibility smoke tests for Codex, Claude Code,
  DeepSeek harness, WorkBuddy-style generic agents, and arbitrary JSONL
  sources.
- Verify `npm test`, `npm pack --dry-run`, Skill validation, and memory/latency
  budgets.
- Run read-only acceptance against the local FluentTalk for Dota 2 project and
  mutate/gate scenarios in a temporary copy without touching real project
  data.
- Commit, merge, push `main`, tag `v0.8.0`, create GitHub Release, verify
  Actions, and restart FluentTalk using the updated Skill without changing its
  tracking data.

## Dependencies

- T25
- T26

## Affected Modules

- `README.md`
- `SPEC.md`
- `skills/gantt-dashboard/SKILL.md`
- `skills/gantt-dashboard/scripts/lib/adapter.mjs`
- `docs/RETRO.md`
- `package.json`
- `assets/dashboard-*.png`
- `test/packaging.test.mjs`
- `test/adapters.test.mjs`

## Acceptance Tests

- Agent guidance covers Profile confirmation, derived statuses, hard gates,
  explicit waivers, worktree confirmation, Review evidence, and Retro
  writeback confirmation.
- README explains mid-project adoption and all five-step CLI flows.
- Screenshots reflect the final workflow-aware dashboard.
- Package includes new module, metadata, docs, and assets.
- Full suite, validator, pack, Actions, and release checks pass.
- FluentTalk restarts on the new Skill version with state intact.
- Codex, Claude Code, DeepSeek harness, WorkBuddy-style generic harness, and
  JSONL sources all produce valid adapter context, event ingestion, workflow
  inspection, and gate enforcement through the same contract.
- Local FluentTalk `workflow inspect` succeeds read-only; a temporary copy
  passes profile confirmation, mid-project derivation, review/risk gates,
  worktree candidate inspection, Retro, export, and cleanup without altering
  the real FluentTalk state.

## Risk

```text
Door: one-way
Blast radius: public release and Skill behavior documentation
Rollback: revert T27 release commit and publish a corrective patch release
Required approver: user release instruction plus two review rounds
Verification evidence: full tests, validator, package inventory, GitHub Actions, live FluentTalk check
```
