# T24 — Unified Gantt Dashboard Brand

## Scope

- Rename the user-facing product, Skill display name, README title, dashboard
  title, fallback title, CLI heading, export author, example project copy,
  logos, and screenshots to **Gantt Dashboard**.
- Rename the technical Skill slug, package name, repository URLs, installed
  Skill paths, and adapter ownership marker to `gantt-dashboard`.
- Add `skills/gantt-dashboard/agents/openai.yaml` so compatible hosts display
  `Gantt Dashboard` while invoking the Skill with `$gantt-dashboard`.
- Keep `.gantt-dashboard/` project data unchanged. Existing tracked projects
  continue to load with the same state schema.
- Remove every occurrence of the previous product name from tracked text
  files, filenames, HTML titles, CLI help, tests, docs, and generated examples.
- Clear the old locally installed Skill links and managed host hooks, then
  install the `gantt-dashboard` links and hooks from the updated checkout.
- Refresh the logo spacing and all README dashboard screenshots from a
  synthetic confirmed goal.

## Naming Contract

- Display and UI name: `Gantt Dashboard`
- Technical identifier, repository slug, Skill folder, and package:
  `gantt-dashboard`
- Codex invocation: `$gantt-dashboard`
- Natural-language examples: `@gantt-dashboard`

The display name contains a space; the technical identifier uses lowercase
hyphens because host Skill loaders and package registries require URL-safe,
lowercase names.

## Dependencies

- T23

## Affected Modules

- `skills/gantt-dashboard/**`
- `install.sh`
- `package.json`
- `README.md`
- `SPEC.md`
- `AGENTS.md`
- `examples/**`
- `docs/**`
- `test/**`
- `assets/logo-light.svg`
- `assets/logo-dark.svg`
- `assets/dashboard-*.png`

## Acceptance Tests

- No tracked text file or path contains the previous product name.
- `SKILL.md` frontmatter uses `name: gantt-dashboard` and heading
  `# Gantt Dashboard`.
- `agents/openai.yaml` declares `display_name: "Gantt Dashboard"` and a
  `$gantt-dashboard` default prompt.
- CLI help, server fallback page, dashboard title, PPTX author, example
  project README, and README hero all use `Gantt Dashboard`.
- `install.sh` links to `gantt-dashboard` in `.agents`, `.codex`, and
  `.claude` skill directories and uninstall removes only owned links.
- Adapter hooks and instruction markers use `gantt-dashboard` and remain
  idempotent, fail-open, and removable.
- Dashboard wordmark renders `Gantt Dashboard` with a visible space; SVGs have
  `Gantt Dashboard` labels; all README screenshots show the updated brand.
- `npm test`, `npm pack --dry-run --json`, Skill validation, GitHub Actions, and
  release `v0.7.0` pass.
- GitHub repository is renamed to `gantt-dashboard`; package metadata and all
  links resolve to the new repository URL.
- FluentTalk's local dashboard restarts successfully from the renamed Skill
  and preserves its existing `.gantt-dashboard/` data.

## Risk

```text
Door: one-way
Blast radius: public repository URL, Skill invocation name, installed paths, host hooks, package name, visual assets
Rollback: revert the T24 commit, rename the repository back, reinstall prior links/hooks from the prior checkout
Required approver: explicit user request plus two completed two-axis review rounds and release verification
Verification evidence: npm test, npm pack, Skill validator, grep audit, screenshot inspection, local install/hook check, GitHub Actions
```
