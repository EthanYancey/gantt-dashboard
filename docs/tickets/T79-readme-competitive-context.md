# T79 — README competitive context

## Scope

- Add a bilingual comparison section to `README.md` and `README.zh-CN.md`.
- Compare five high-attention adjacent Agent Skill projects using official
  repository links, without displaying star counts.
- Give each project a concrete strength, explain Gantt Dashboard's difference
  and best-fit scenario, and name where Gantt Dashboard is behind.
- Summarize Gantt Dashboard's honest limits and a short choose-by-job guide.
- Bump the documentation-only release to `3.0.1` and synchronize package,
  Skill, evidence, release notes, and GitHub/npm release.

## Dependencies

- Released `v3.0.0`.
- GitHub research snapshot reviewed 2026-12-20.

## Comparison set

- `obra/superpowers`
- `addyosmani/agent-skills`
- `alirezarezvani/claude-skills` project-management skills
- `phuryn/pm-skills`
- `automazeio/ccpm`

Selection requires Agent Skill format, high GitHub attention, and an adjacent
planning, project-management, or execution workflow. Projects that are not
Agent Skills are excluded. Star numbers are not published in README; links let
readers inspect current popularity themselves.

## Preserved behavior

- No runtime, CLI, Relay, dashboard, share, package dependency, or data-schema
  change.
- Existing pricing, privacy, installation, verification, and competitor claims
  remain factual and do not disparage another project.

## Affected modules

- `README.md`
- `README.zh-CN.md`
- `test/packaging.test.mjs`
- package and Skill version metadata
- `docs/releases/v3.0.1.md`

## Acceptance tests

- English and Chinese READMEs have mirrored heading levels, tables, code
  fences, and line counts within the existing 180–220 line budget.
- Both files include all five official GitHub links.
- The comparison contains strength, difference/best-fit, and limitation
  columns, plus an explicit Gantt Dashboard limitations list.
- Neither language displays star counts.
- README evidence version and package/Skill versions equal `3.0.1`.
- Local, Relay, browser, package-size, and GitHub release workflows pass.

## Risk

Door: two-way

Blast radius: public positioning and documentation only.

Rollback: revert this ticket and publish a follow-up documentation release; no
runtime or data rollback is required.

Required approver: user requested competitor comparison and chose official
links without star counts.
