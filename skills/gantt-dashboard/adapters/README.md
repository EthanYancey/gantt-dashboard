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

## Support levels

| Host | Native Skill discovery | Proactive adapter | Evidence path |
|---|---|---|---|
| Codex | Managed `.codex/skills` + `.agents/skills` links | Managed `SessionStart` hook | Codex log discovery or `--log` |
| Claude Code | Managed `.claude/skills` + `.agents/skills` links | Managed `SessionStart` hook | Claude log discovery or `--log` |
| `.agents/skills` clients | Yes when the host implements that convention | Generic hook/instruction | CLI + explicit JSONL |
| DeepSeek harness | Not claimed; load `SKILL.md` or invoke CLI | Generic hook/instruction | Explicit JSONL + CLI |
| WorkBuddy-style harness | Not claimed; load `SKILL.md` or invoke CLI | Generic hook/instruction | Explicit JSONL + CLI |
| Other shell agents | Manual `SKILL.md` loading | Optional generic command | `--log` JSONL + CLI |

MCP is not required. Do not describe CLI compatibility as native automatic
plugin discovery unless that host has its own verified adapter.

For active projects, the emitted instruction also tells the agent to run
`workflow inspect --json` and confirm `WORKFLOW.md` or hard gates before
enabling them. Derived five-step status, reviews, test evidence, Retro
writebacks, and one-way approvals use the same local CLI in every harness.

For multi-goal projects, `adapter context --json` also reports the current
default goal and other tracked goals. The Agent asks one confirmation when user
wording suggests another goal or a scope change, uses `--goal-id` for a
one-off operation, and changes the default only after an explicit request.

For active projects, the adapter instructs the Agent to run
`version prompt --home "$PWD" --claim --json` after a normal non-confirmation
response. The command is local-only and returns an offer at most once per
version/cooldown. Background update preparation remains opt-in; the Agent must
never enable it or install a staged update without an explicit user decision.
When no update prompt is due, the Agent runs `help prompt --home "$PWD" --claim
--json` and shows the six-row quick-action table only when its L2 trigger
returns `kind: "table"`. Routine updates, cooldown, and update-prompt
precedence stay quiet.

## Encrypted sharing safety contract

Share intents include “share progress”, “send to boss/client”, “create a
read-only link”, “external view”, and equivalent Chinese phrases such as
“分享进度”, “发给老板/客户”, “创建只读链接”, and “外部查看”.

- Run `share prepare` first. It is local-only and makes zero network requests.
  Show the sharer the destination `https://seekskills.online`, selected
  confirmed/completed goals, exact included and excluded fields, preset,
  expiry, password choice, preview hash, and revoke behavior.
- Open the returned local confirmation page. Only the sharer's explicit action
  on that page creates the short-lived local consent token. Do not treat a
  chat reply, preparation, or a command flag as equivalent to that action.
- Run `share create --confirm` only after the sharer explicitly asks to publish
  and the local confirmation is complete. Changing goals, scope, preset,
  expiry, password choice, or project progress invalidates the preview.
- Run `share sync` only after a later explicit sharer request. First run
  `share prepare --share-id ID` and require the sharer to confirm that refreshed
  local preview; then run `share sync --request ID --confirm`. Local changes
  never auto-upload. Missing goals are removed; zero remaining goals produces
  a revocation preview and revokes the share link after confirmation.
- Agent-visible text and JSON must never include the optional passcode,
  256-bit encryption key, management token, or complete `#k=` viewer link.
  Secrets appear only in the local sharer **Share** panel, where cards mask
  links and passcodes by default and require an explicit reveal/copy action.
- The sharing email connection uses a short-lived one-time code generated at
  `seekskills.online/billing/`; the long-lived session is stored only in
  local app data and never passes through Agent output.
- Only confirmed or completed goals are shareable. Unconfirmed, draft,
  archived, deleted, and out-of-dashboard goals are rejected. Sharing Relay
  storage is ciphertext-only; third-party viewing is free, while creating a new
  share link may require an active sharer subscription or experience pass.
  Existing active, unrevoked links can still be renewed, synced,
  passcode-rotated, or revoked for free.

Use `./install.sh --uninstall --with-adapters` to remove only entries/blocks
marked by this project. Unrelated hooks, settings, and instructions are
preserved.

## Failure behavior

Adapters are fail-open after Node.js starts. With `--fail-open`, project-read
errors or adapter errors emit nothing and exit 0, so a broken adapter never
blocks the host session. Node.js 20+ remains a prerequisite.
