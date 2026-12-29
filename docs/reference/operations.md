# Installation and Operations

## Installation paths

| I want to | Install method |
|---|---|
| Use Gantt Dashboard in every project | `npx gantt-dashboard@latest install --global` |
| Try it in one project | `npx gantt-dashboard@latest install --project` |
| Install from a checkout | Clone the repository and run `./install.sh` |
| Add proactive reminders | Add `--with-adapters` |
| Restore the previous managed version | `npx gantt-dashboard@latest install --rollback` |

The managed installer keeps versions under the platform app-data directory:

- macOS: `Library/Application Support/Gantt Dashboard/installer/`
- Linux: `${XDG_DATA_HOME:-~/.local/share}/gantt-dashboard/`
- Windows: `%LOCALAPPDATA%\Gantt Dashboard\installer/`

It links supported hosts to a stable `current` pointer. Rollback cannot be combined
with `--with-adapters`. Failed installs restore prior links and state.

Checkout installation links only the self-contained `skills/gantt-dashboard/`
folder into `~/.agents/skills`, `~/.codex/skills`, and `~/.claude/skills`.

## Updates

Background preparation is off by default. After explicit consent it checks
`registry.npmjs.org` at most once per 24 hours, downloads and verifies a package,
and never installs without confirmation. No updater daemon runs.

```bash
GD="node /absolute/path/to/current/scripts/gantt-dashboard.mjs"
$GD version policy enable
$GD version status --json
$GD version check --json
$GD version install --confirm --json
```

Use `version policy disable` to keep preparation off. Git checkout installations
update with `git pull`.

## Adapters and harnesses

Adapters are opt-in and provide only a short offer to track suitable work:

```bash
npx gantt-dashboard@latest install --global --with-adapters
npx gantt-dashboard@latest install --project --with-adapters
node "/absolute/path/to/gantt-dashboard/scripts/gantt-dashboard.mjs" adapter context --fail-open
```

| Harness | Skill discovery | Proactive adapter | Evidence path |
|---|---|---|---|
| **Codex** | `~/.codex/skills` and `~/.agents/skills` | Opt-in `SessionStart` hook | Codex JSONL discovery, `--log`, shared CLI |
| **Claude Code** | `~/.claude/skills` and `~/.agents/skills` | Opt-in `SessionStart` hook | Claude discovery, `--log`, shared CLI |
| **`.agents/skills` hosts** | Shared directory when supported | Generic hook or instruction block | Same CLI and evidence contract |
| **DeepSeek harness** | Load `SKILL.md` or call the CLI; not claimed as native automatic discovery | `adapter context --fail-open` | Generic JSONL and CLI |
| **WorkBuddy-style hosts** | Same CLI path; native plugin discovery is not assumed | Generic hook or project instruction | Generic JSONL and CLI |
| **Other Agents** | Manual `SKILL.md` or `npx` CLI | Optional context command | Local files, `--log`, or CLI |

The provider-neutral contract is documented in
`skills/gantt-dashboard/adapters/README.md`. MCP is not required.

## Privacy boundaries

- Automatic session discovery reads the first 30 lines to match cwd; only
  matching or explicitly supplied logs are fully parsed.
- Common secret patterns and `KEY=value` assignments are redacted, and stored
  summaries are capped. Local project state is not fully redacted.
- The managed installer stores versions in the platform app-data version store.
  Uninstall removes only owned links, versions, update state, and marked
  adapter entries; project tracking data remains until removed explicitly.
- Corrupt JSON is preserved. Ambiguous evidence stays in `suggestions.json`.
  Failed installs restore prior state, and `install --rollback` restores the
  previous managed version.

## Health check

`doctor` is read-only and covers Runtime, Install, Adapters, Project, Server, and
Exports. Exit codes are:

- `0 (success)`: no failed checks.
- `1 (fail)`: one or more checks failed.
- `2 (invalid usage)`: invalid CLI arguments.

## Project files

```text
skills/gantt-dashboard/     self-contained Skill and runtime
  SKILL.md                  complete Agent behavior contract
  scripts/                  local CLI and domain logic
  assets/dashboard/         local UI and vendored PptxGenJS
examples/demo-project/       synthetic project
recipes/                    six scenario recipes and screenshots
relay/                      optional sharing and quota service
SPEC.md                     product and engineering specification
```

```text
<home>/Gantt Dashboard/
  .gitignore                local self-ignore (`*`)
  gantt-dashboard.manifest.json  ownership identity and artifact hashes
  organization-report.json  one-time historical candidate review
  GOAL.md                   confirmed authoritative goal
  project.json              board configuration
  state.json                tasks, progress, timers, forecast
  events.jsonl              evidence events
  suggestions.json          ambiguous evidence awaiting review
  goal-history.jsonl        goal and scope trajectory
```

Fresh projects write tracking files only under `Gantt Dashboard/`. Its local
`.gitignore` keeps `git status` clean without changing project files. On first
use after install or upgrade, the current project is checked once: a strictly
valid `.gantt-dashboard/` store is migrated automatically, while ambiguous
historical candidates remain in place and appear in Agent/CLI plus the local
dashboard for explicit review. `doctor` and `adapter context` stay read-only.

Use `gantt-dashboard organize status --home DIR --json` to inspect the report.
Apply explicit choices with `organize decide --accept ID --reject ID --confirm`.
Explicit exports and `--project` installation links/adapters are not organizer
inputs.

## Development

```bash
npm test
npm run test:relay
npm ci
npx playwright install chromium
npm run test:browser
```

`npm test` runs on Node.js 20+. Relay uses `node:sqlite` and runs on Node.js 24+.
Playwright is a development dependency and is excluded from the npm tarball.
Dashboard interaction changes also require `npm run test:browser`; UI changes
require regenerated recipes and, when demo content changes, a regenerated demo.

## Automated npm releases

Publishing a stable GitHub Release tagged `vX.Y.Z` triggers
`.github/workflows/publish.yml`. A read-only verification job checks tag,
package, Skill, local, Relay, and browser gates. A dependent job publishes with
npm Trusted Publishing (OIDC) and provenance. Only the publish job has
`id-token: write`.

No `NPM_TOKEN`, `NODE_AUTH_TOKEN`, OTP, or long-lived npm credential is stored in
GitHub. Release artifact generation stays out of the npm tarball.

### One-time npm package setup

Add a GitHub Actions Trusted Publisher with:

- Organization or user: `EthanYancey`
- Repository: `gantt-dashboard`
- Workflow filename: `publish.yml`

Under Allowed actions, check **Allow npm publish** and leave **Allow npm dist-tag**
unchecked.

## Relay production delivery

Stable GitHub Releases also enter the protected production deployment job in
`.github/workflows/deploy-relay.yml`. After environment approval, GitHub OIDC
is exchanged for short-lived Alibaba Cloud STS credentials; the job uploads
the immutable artifact to private OSS and invokes only the fixed Cloud
Assistant command on the target ECS. The ECS instance role reads from the
internal OSS endpoint, and the root-owned host entry performs locked,
transactional deployment with health verification and automatic compensation.

Manual rollback uses workflow dispatch with the environment, rollback
operation, and exact recorded release ID. Rollback is limited to compatible
application releases and never restores or overwrites Relay SQLite. Routine
delivery is documented in [the Relay deployment runbook](../../relay/deploy/README.md)
and [ADR-0002](../adr/0002-oidc-addressed-relay-delivery.md). Human emergency
SSH uses a separate key outside the repository and CI; normal releases never
use SSH.
