# ADR-0003: Non-invasive tracking store and self-organization

- Status: Accepted
- Date: 2026-12-27

## Context

Tracking state previously lived in `<project>/.gantt-dashboard/`, which made a
normally tracked Git project appear dirty. Historical projects may still use
that directory. Moving arbitrary lookalike files would risk taking ownership
of user data.

## Decision

Normal tracking writes only `<project>/Gantt Dashboard/`. The directory owns
its own `.gitignore` containing `*`, so Git ignores it without changing the
project's tracked `.gitignore` or `.git/info/exclude`.

Every store has a random identity in `gantt-dashboard.manifest.json` and
artifact SHA-256 records. Current JSON/JSONL and Markdown artifacts carry the
same owner and store identity. Only a strictly validated `.gantt-dashboard/`
store is migrated automatically. Ambiguous historical files are listed once
in a persistent report for explicit local Agent/CLI or dashboard decisions.

Detection runs only on first use after install or upgrade and only inside the
current tracked project. It is bounded, on-demand, and creates no watcher or
resident process. Explicit exports and `--project` installation stay outside
the organizer.

## Rejected alternatives

- Keep `.gantt-dashboard/`: leaves normal Git status dirty.
- Move every filename that resembles tracking state: risks moving unrelated
  project files.
- Scan the user's whole home directory: expands the privacy and performance
  boundary without need.
- Add a resident organizer daemon: violates the local, on-demand runtime.

## Consequences

Fresh tracked projects remain Git-green. Existing projects get one automatic
migration when their validated legacy store is encountered. Ambiguous data
stays under user control and never moves without an explicit decision. The
package grows modestly to include the organizer and its report/decision UI.
