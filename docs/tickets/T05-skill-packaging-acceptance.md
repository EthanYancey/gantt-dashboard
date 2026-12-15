# T05 — Skill Packaging, Installation, Docs, and FluentTalk Acceptance

## Scope

- finalize portable `SKILL.md` for Codex, Claude, DeepSeek harness, and other
  shell-capable agents
- add `install.sh` with global/project install and uninstall
- add README, MIT license, synthetic demo project, and CI test command
- install globally into `.agents/skills`, `.codex/skills`, `.claude/skills`
- initialize and verify the real FluentTalk for Dota 2 folder
- verify only `.gantt-dashboard/` is added inside FluentTalk
- run full test suite and push the repository to GitHub

## Dependencies

- `SPEC.md`
- T01
- T02
- T03
- T04

## Affected Modules

- `skills/gantt-diagram-dashboard/SKILL.md`
- `install.sh`
- `README.md`
- `LICENSE`
- `examples/demo-project/*`
- `.github/workflows/test.yml`
- global skill symlinks (outside repository)
- `/Users/yancey/Documents/ChatGPT/Dota2实时翻译软件/.gantt-dashboard` (not
  committed to this repository)

## Acceptance Tests

- Global install creates the three expected symlinks; uninstall removes only
  those links.
- Fresh clone + demo initialization + server + exports succeed.
- FluentTalk initializes from current docs/Git/logs and renders a populated
  dashboard without source changes.
- Full automated tests pass.
- Commit history exists and `main` is pushed to
  `git@github.com:YanCeyMichael/gantt-diagram-dashboard.git`.

## Risk

```text
Door: one-way
Blast radius: public GitHub repository, global skill discovery, real local project state directory
Rollback: revert push/force-update before sharing; remove global symlinks and FluentTalk .gantt-dashboard
Required approver: explicit user authorization for public push and global installation (already recorded)
```

