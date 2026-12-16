# T36 — Final Identity Cleanup and Repository Homepage

## Scope

- Update the `LICENSE` copyright attribution to `EthanYancey`.
- Replace every remaining tracked legacy-username reference with
  `EthanYancey`.
- Add a regression test that rejects legacy username leftovers in tracked
  text files and paths.
- Update the GitHub repository homepage URL to
  `https://github.com/EthanYancey/gantt-dashboard#readme`.
- Bump the package/Skill version to `0.9.7` and complete GitHub/npm release
  synchronization.

## Non-Goals

- No runtime, CLI, dashboard, export, installer, or state-schema changes.
- No trigger-precision evaluation set or FluentTalk changes; trigger evaluation
  is deferred until the project has a real user/star base.
- No README positioning, recipe, privacy-card, or discovery-asset redesign.

## Dependencies

- Release `v0.9.6`.

## Affected Modules

- `LICENSE`
- `docs/tickets/T13-readme-and-github-presentation.md`
- `test/packaging.test.mjs`
- `README.md`
- `SPEC.md`
- `package.json`
- `package-lock.json`
- `skills/gantt-dashboard/version.json`
- `test/doctor.test.mjs`
- `test/installer.test.mjs`
- `docs/RETRO.md`

## Acceptance Tests

- `LICENSE` names `EthanYancey`.
- No tracked text file or tracked path contains the legacy GitHub username.
- GitHub repository Homepage points to
  `https://github.com/EthanYancey/gantt-dashboard#readme`.
- `npm test`, `npm run test:browser`, Skill validation, package checks, GitHub
  Actions, Release `v0.9.7`, and npm publication pass.

## Risk

```text
Door: two-way
Blast radius: license attribution, repository metadata, docs/tests, version metadata
Rollback: revert the T36 commit; GitHub homepage can be changed back without runtime impact
Required approver: user explicitly requested EthanYancey copyright and repository cleanup
Verification evidence: identity scan, repository metadata readback, unit/browser tests, validator, pack check, Actions, Release v0.9.7, npm view
```
