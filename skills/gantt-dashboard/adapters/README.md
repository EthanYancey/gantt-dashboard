# Host Adapters

Host adapters make the proactive tracking offer appear when a session starts,
using one shared command:

```bash
node "/absolute/path/to/gantt-dashboard/scripts/gantt-dashboard.mjs" \
  adapter context --fail-open
```

The command is side-effect-free. It checks only whether the current folder is
tracked, then prints a short instruction. It never reads prompts or agent logs
and never starts a server.

## Recommended integration

- **Codex:** run `./install.sh --global --with-adapters`. This merges a managed
  `SessionStart` hook into `~/.codex/hooks.json`. The Codex host may ask you to
  trust the hook with `/hooks` before it runs.
- **Claude Code:** the same command merges a managed `SessionStart` hook into
  `~/.claude/settings.json` when `~/.claude` exists.
- **Project-level instruction files:** run
  `./install.sh --project --with-adapters`. Existing `AGENTS.md` and
  `CLAUDE.md` files receive a marked reminder block; absent files are not
  created.
- **Other harnesses:** add the one-line generic command above as a
  session-start or user-prompt hook if the harness supports hooks. If it only
  reads an instruction file, use `--project --with-adapters` for an existing
  `AGENTS.md` / `CLAUDE.md`, or paste the `adapter context` text into that
  file.
- **DeepSeek harness and WorkBuddy-style harnesses:** use the same
  `adapter context --fail-open` command or managed instruction block. Native
  Codex/Claude sessions and generic JSONL events feed the same evidence and
  workflow gates; harness identity never creates a separate state model.

For active projects, the emitted instruction also tells the agent to run
`workflow inspect --json` and confirm `WORKFLOW.md` or hard gates before
enabling them. Derived five-step status, reviews, test evidence, Retro
writebacks, and one-way approvals use the same local CLI in every harness.

For active projects, the adapter instructs the Agent to run
`version prompt --home "$PWD" --claim --json` after a normal non-confirmation
response. The command is local-only and returns an offer at most once per
version/cooldown. Background update preparation remains opt-in; the Agent must
never enable it or install a staged update without an explicit user decision.

Use `./install.sh --uninstall --with-adapters` to remove only entries/blocks
marked by this project. Unrelated hooks, settings, and instructions are
preserved.

## Failure behavior

Adapters are fail-open after Node.js starts. With `--fail-open`, project-read
errors or adapter errors emit nothing and exit 0, so a broken adapter never
blocks the host session. Node.js 20+ remains a prerequisite.
