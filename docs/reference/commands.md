# Command Reference

`$GD` means `node /absolute/path/to/current/scripts/gantt-dashboard.mjs`.
Every command also works through `npx gantt-dashboard@latest`.

## Start, inspect, and export

| Command | What it does |
|---|---|
| `$GD init --home "$PWD"` | Inspect context and start goal confirmation |
| `$GD init --home "$PWD" --plan plan.json` | Create a confirmed initial tree from a reviewed plan |
| `$GD goal inspect --home "$PWD" --json` | Read-only goal confirmation check |
| `$GD goal confirm --home "$PWD" --confirm` | Save the confirmed `GOAL.md` |
| `$GD sync --home "$PWD"` | Rescan configured evidence and apply gated updates |
| `$GD ensure --home "$PWD" --json` | Start or reuse the local dashboard |
| `$GD doctor --home "$PWD" --json` | Read-only setup health check |
| `$GD export html --home "$PWD" --out status.html` | Write an interactive offline report |
| `$GD export png --home "$PWD" --out status.png` | Write a PNG report |
| `$GD export pdf --home "$PWD" --out status.pdf` | Write a PDF report |
| `$GD export pptx --home "$PWD" --out status.pptx` | Write editable slides |
| `$GD stop --home "$PWD"` | Stop the project dashboard server |

## Plan and task tracking

| Command | What it does |
|---|---|
| `$GD plan inspect --file plan.json --home "$PWD"` | Preview task-tree changes without writing |
| `$GD plan merge --file plan.json --home "$PWD"` | Merge a confirmed plan and preserve progress |
| `$GD add stage --title "Release" --home "$PWD"` | Add a stage |
| `$GD add task --title "Write tests" --stage release --home "$PWD"` | Add a task |
| `$GD update --task ID --status in_progress --progress 40 --home "$PWD"` | Update a task with evidence |
| `$GD event --type activity --task ID --summary "Evidence" --home "$PWD"` | Record explicit evidence |
| `$GD remove task ID --confirm --home "$PWD"` | Remove a confirmed empty task |

## Five-step workflow

| Command | What it does |
|---|---|
| `$GD workflow inspect --home "$PWD" --json` | Suggest a workflow profile |
| `$GD workflow set profile --profile coding --confirm --home "$PWD"` | Activate a confirmed profile |
| `$GD workflow set gates --mode advisory --confirm --home "$PWD"` | Set advisory or hard gates |
| `$GD workflow review --task ID --standards pass --spec pass --risk two-way --home "$PWD"` | Record a two-axis review |
| `$GD workflow retro --scope project --summary "Retro" --home "$PWD"` | Record Retro and writeback proposals |

## Encrypted sharing

| Command | What it does |
|---|---|
| `$GD share prepare --home "$PWD" --goal ID --expires-days 14 --password --json` | Build a local disclosure preview |
| `$GD share create --home "$PWD" --request ID --confirm --json` | Publish after local confirmation |
| `$GD share sync --home "$PWD" --share-id ID --request ID --confirm --json` | Sync the selected goal |
| `$GD share renew --home "$PWD" --share-id ID --expires-days 14 --confirm` | Renew an existing share |
| `$GD share password regenerate --home "$PWD" --share-id ID --confirm` | Rotate the four-character passcode |
| `$GD share revoke --home "$PWD" --share-id ID --confirm` | Revoke access and clear ciphertext |

Sharing is manual. Prepare makes no upload. Create and every sync require a fresh
local confirmation. Agent-facing output never contains the share key, passcode,
or complete secret link.

## Version and updates

| Command | What it does |
|---|---|
| `$GD version status --json` | Show local update policy and staged state |
| `$GD version check --json` | Check npm without downloading |
| `$GD version install --confirm --json` | Install a verified staged update |
| `$GD version decide later` | Suppress the prompt for seven days |
| `$GD version policy enable|disable` | Change opt-in background preparation |

See [Installation and Operations](operations.md) for installer paths, adapters,
harness support, tests, release automation, and rollback details.
