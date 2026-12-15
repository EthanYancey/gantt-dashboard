# T02 — Project Discovery and Agent Log Adapters

## Scope

Implement bootstrap scanning and local evidence ingestion:

- scan configured folders/files for README, SPEC, AGENTS/CLAUDE, docs, tickets,
  plans, TODO/BACKLOG checkboxes, dates, and milestones
- read Git history and commit timestamps when a source is a repository
- parse Codex session logs and Claude Code project logs, filtered by project
  working directory
- ingest generic JSONL events for DeepSeek harness and other agents
- turn ambiguous matches into suggestions instead of state mutations

## Dependencies

- `SPEC.md`
- T01

## Affected Modules

- `skills/gantt-diagram-dashboard/scripts/lib/scanner.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/bootstrap.mjs`
- `skills/gantt-diagram-dashboard/scripts/lib/logs.mjs`
- `test/discovery-*.test.mjs`
- `test/logs-*.test.mjs`

## Acceptance Tests

- Synthetic sample project produces goal, stages, and tasks from docs/tickets.
- Checkbox state and explicit task IDs are extracted.
- Git history contributes first-activity and recent-activity timestamps.
- Codex/Claude fixtures with matching project cwd are accepted; other cwd
  sessions are ignored.
- Malformed JSONL lines do not abort ingestion.
- Generic JSONL `task.completed`, `activity`, and `waiting` events normalize
  correctly.
- An ambiguous title match creates a suggestion and leaves task state intact.

## Risk

```text
Door: two-way
Blast radius: state bootstrapping and automatic activity evidence
Rollback: revert ticket commit; existing state files stay readable
Required approver: two-axis review
```

