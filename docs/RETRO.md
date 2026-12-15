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

### Where lessons live

- Behavior guardrails: `test/core-domain.test.mjs`,
  `test/cli-server.test.mjs`, `test/acceptance-polish.test.mjs`,
  `test/packaging.test.mjs`.
- Repo-specific rules: `AGENTS.md`.
- Product/architecture behavior: `SPEC.md` and `README.md`.
- Agent workflow: `skills/gantt-diagram-dashboard/SKILL.md`.
