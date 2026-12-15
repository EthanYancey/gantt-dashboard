# Retro

## 2026-12-15

### Durable lessons

1. **Evidence replay must be idempotent.** Re-applying the same log event must
   not add task evidence or history entries again. This was fixed in the
   evidence engine and covered by CLI dedupe tests.
2. **Check log source changes before rescanning.** Real projects can have
   hundreds of agent sessions. The server now compares a log-source signature
   and only runs background sync when relevant JSONL files change.
3. **Make live timers visibly live.** Multi-day timers must show seconds;
   otherwise a once-per-second update is invisible. The dashboard uses precise
   clock formatting for timer cards.
4. **Focus the current stage.** Completed Gantt stages collapse by default and
   the active stage stays open; long goals clamp to two lines with the full text
   retained in the `title` attribute.
5. **Installer changes need preflight.** Check all destinations before linking,
   canonicalize symlink targets, and roll back links created in the current
   run on failure.
6. **Scanner output is a draft.** Real projects such as FluentTalk benefit from
   outcome-level curation using acceptance records and an outstanding
   checklist. Keep ticket-level scan output as the raw bootstrap, then review
   stages and weights with the user.
7. **Separate task progress from supplementary evidence.** `sync --docs`
   enriches requirements, tests, and decisions without changing weighted task
   progress, and preserves curated requirement statuses.
8. **Test status must stay explicit and current.** Unknown results remain
   `not_run`; stale counts are cleared/ignored; logged commands are reduced to
   canonical runner names so credentials never enter state.
9. **Keep heavy offline export libraries lazy.** Static HTML stores PptxGenJS
   as inert JSON and evaluates it only on first PPTX export. Static mode never
   calls `/api/state` or `/api/events`, and timers are frozen.
10. **Verify exports from rendered artifacts.** Visual checks caught a
    white-on-white PNG title and wrapped PPTX row numbers; behavior tests now
    cover the canvas, print plan, lazy static vendor loading, and editable
    deck structure.
11. **Whitespace and empty-state pruning improve dashboards more than extra
    cards.** Focus-first gaps, removed duplicate chrome, and hidden empty
    secondary panels made the page calmer without dropping useful data.
    Viewport measurements now guard 1440/1120/390 layouts.
12. **Goal-first agents must confirm before writing state.** `init --plan`
    creates the agreed tree without a placeholder; later `plan merge` calls
    preview the delta and preserve existing status, progress, evidence, and
    timestamps.
13. **Safety limits belong in the domain layer.** The five-active-task cap and
    conservative empty-task detection are enforced in `planner.mjs` and reused
    by CLI, plan import, updates, and log evidence rather than duplicated in
    each command.
14. **Public README assets stay original and local.** The refreshed README uses
    original logos, synthetic dashboard screenshots, local links, and current
    CLI examples instead of copying reference branding or exposing a private
    project's state.

### Where lessons live

- Behavior guardrails: `test/core-domain.test.mjs`,
  `test/cli-server.test.mjs`, `test/acceptance-polish.test.mjs`,
  `test/packaging.test.mjs`, `test/dashboard-exports.test.mjs`,
  `test/dashboard-redesign.test.mjs`, `test/supplementary-model.test.mjs`,
  `test/agent-onboarding.test.mjs`.
- Repo-specific rules: `AGENTS.md`.
- Product/architecture behavior: `SPEC.md` and `README.md`.
- Agent workflow: `skills/gantt-diagram-dashboard/SKILL.md`.

## 2026-12-15 — T14 Adaptive Overview

### Durable lessons

1. **Group the summary and its metrics under one shell.** A blue important
   summary and white secondary KPI band belong to one bounded overview surface;
   separate floating KPI cards read as competing blocks.
2. **Let project data choose the layout.** Hide empty Requirements/Tests KPI
   cells, derive KPI columns from the visible count, and switch stage progress
   from one to two columns only when the stage count exceeds six.
3. **Fill variable-height panels by content height.** CSS multi-column flow on
   one `#lower-grid` avoids the large vertical gaps of equal-height grid rows
   without restoring fixed left/right stacks.
   Keep panels block-level with `break-inside: avoid`; `inline-block` can
   prevent tall panels from balancing across all available columns.
4. **Keep print sections intact.** The unified overview needs
   `break-inside: avoid`, long task panels must be allowed to paginate, and a
   task row plus its note must stay in the same `break-inside: avoid` group.
5. **Do not let export surfaces drift.** Dashboard, browser PNG canvas, print
   PDF, and editable PPTX all use the unified overview shell, vertical stage
   rows, and data-driven KPI band.

### Where lessons live

- Behavior guardrails: `test/dashboard-redesign.test.mjs`,
  `test/dashboard-exports.test.mjs`, `test/packaging.test.mjs`.
- Product/spec behavior: `SPEC.md`, `README.md`,
  `skills/gantt-diagram-dashboard/SKILL.md`.
- Visual examples: `assets/dashboard-*.png` generated from the synthetic demo.
