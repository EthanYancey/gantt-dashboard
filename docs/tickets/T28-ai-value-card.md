# T28 — AI-First Value Card and Release Sync

## Scope

- Replace the README technical-first opening with a value-first card:
  - English headline: **Keep the goal aligned. See real progress. Know when it
    will finish.**
  - Chinese subtitle: **让目标不跑偏，让进展看得懂，让完成日期有依据。**
  - Three user outcomes: Stay aligned, See real progress, Know when it will
    finish.
  - Five implementation-proof items: five-step workflow, live local dashboard,
    HTML/PNG/PDF/PPTX, Codex/Claude Code/DeepSeek/WorkBuddy, zero-dependency
    local CLI.
  - A copyable "Try it in 60 seconds" Agent prompt with an Install link.
- Move the existing technical introduction below the first screen into
  "How it works" without deleting details.
- Align `SKILL.md` description and opening, `agents/openai.yaml`, and GitHub
  Repository Description with the same value-first positioning.
- Bump package version to `0.8.1`, update packaging assertions, SPEC, and
  release metadata.

## Non-Goals

- No first-screen "not for" section (deferred by user decision).
- No runtime, CLI, state-schema, dashboard UI, or export changes.
- No new comparison matrix, landing page, or prompt library in this ticket.

## Dependencies

- T27 and release `v0.8.0`.

## Affected Modules

- `README.md`
- `SPEC.md`
- `skills/gantt-dashboard/SKILL.md`
- `skills/gantt-dashboard/agents/openai.yaml`
- `package.json`
- `test/packaging.test.mjs`
- GitHub repository Description

## Acceptance Tests

- README first screen contains the approved English headline, Chinese
  subtitle, three value bullets, five proof items, copyable 60-second prompt,
  and Install link.
- Technical paragraphs still exist later in README.
- `SKILL.md` description includes both user value and trigger scenarios;
  opening is value-first.
- `openai.yaml` uses the approved short description and default prompt.
- `npm test`, Skill validator, and `npm pack --dry-run` pass.
- Package version is `0.8.1`.
- Main is pushed; tag `v0.8.1`, GitHub Release, and successful Actions exist.
- GitHub Repository Description uses the approved value-first wording.

## Risk

```text
Door: two-way
Blast radius: public README, Skill metadata, package version, GitHub metadata
Rollback: revert the T28 commit and publish corrective patch if needed
Required approver: user approved Q1-Q10 and implementation plan
Verification evidence: unit/packaging tests, Skill validator, npm pack, Actions, GitHub Release
```
