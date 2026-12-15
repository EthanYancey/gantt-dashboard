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

### Where lessons live

- Behavior guardrails: `test/core-domain.test.mjs`,
  `test/cli-server.test.mjs`, `test/acceptance-polish.test.mjs`,
  `test/packaging.test.mjs`, `test/dashboard-exports.test.mjs`,
  `test/dashboard-redesign.test.mjs`, `test/supplementary-model.test.mjs`.
- Repo-specific rules: `AGENTS.md`.
- Product/architecture behavior: `SPEC.md` and `README.md`.
- Agent workflow: `skills/gantt-diagram-dashboard/SKILL.md`.
