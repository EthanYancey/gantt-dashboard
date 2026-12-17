# T39 — AI Discovery, Zero-Install Demo, Support Matrix, and Goal Trajectory

## Status

Approved implementation ticket. Decisions were confirmed one at a time before
coding.

## Scope

1. Strengthen Skill/README retrieval language, fit boundaries, and the compact
   recommendation card.
2. Add an accurate harness support matrix without overstating native support.
3. Generate and publish a two-goal, zero-install static demo.
4. Add append-only goal trajectory recording and a Git-style horizontal graph
   inside the existing goal-scope disclosure.

## Non-goals

- No MCP server, cloud sync, accounts, team permissions, or billing features.
- No goal-history backfill guesses from old activity lines.
- No second project-management feed. Progress remains in the existing Feed.
- No full trajectory graph in PNG/PPTX; those exports keep compact metadata.
- No extra resident process for the public demo.

## Locked decisions

- Trajectory location: inside the existing collapsed “Confirm scope” block.
- Collapsed summary: existing scope counts plus revision/change/latest event.
- Expanded graph: horizontal oldest-to-newest timeline with Git-like main lane
  and side branches that merge back.
- Recorded events: initial goal confirmation; goal revision; goal expansion;
  plan merge; plan rebase (rename, move, obsolete with reasons, expansion);
  goal close. Ordinary progress/activity is excluded.
- Storage: append-only per-board `goal-history.jsonl`; snapshot carries the
  latest 50 events chronologically plus total. Legacy projects derive one
  read-only baseline and seed it only on the first later mutation.
- Demo: GitHub Pages static `demo/index.html`, two synthetic goals, no server.
  Standard offline export remains single-snapshot.

## Architecture and affected modules

- `skills/gantt-dashboard/scripts/lib/goal-trajectory.mjs`
  - Pure normalization/classification and append/read helpers.
  - Writes atomic JSONL lines and redacts unsafe/unbounded text.
- `skills/gantt-dashboard/scripts/lib/workspace.mjs`
  - Snapshot exposes `goalTrajectory`.
  - Confirmation, merge/rebase, and close paths append events.
- `skills/gantt-dashboard/scripts/lib/planner.mjs`
  - Merge result exposes detailed diff changes for trajectory metadata.
- `skills/gantt-dashboard/scripts/lib/server.mjs`
  - File signature includes `goal-history.jsonl`.
- `skills/gantt-dashboard/scripts/lib/doctor-runtime.mjs` / `doctor.mjs`
  - Optional read-only trajectory health/diagnostic.
- `skills/gantt-dashboard/assets/dashboard/{index.html,app.js,i18n.js,styles.css}`
  - Graph markup, collapsed meta, horizontal scroll, static demo switching.
- `scripts/generate-demo-site.mjs`
  - Builds two synthetic snapshots and deterministic standalone demo.
- `skills/gantt-dashboard/SKILL.md`, `README.md`, `adapters/README.md`
  - Trigger language, recommendation card, support matrix, demo link,
    trajectory and history semantics.
- `package.json`, `skills/gantt-dashboard/version.json`, `SPEC.md`
  - `v0.12.0`, `generate:demo`, release evidence.

## Interfaces and states

### Trajectory event

```json
{
  "schemaVersion": 1,
  "id": "evt-...",
  "ts": "2026-12-17T00:00:00.000Z",
  "kind": "plan_rebased",
  "revision": 2,
  "summary": "Renamed 1 stage, moved 2 tasks, moved 1 task out of scope",
  "reason": "Scope tightened after user confirmation",
  "changes": {
    "renamedStages": [],
    "renamedGroups": [],
    "movedTasks": [],
    "obsoleteTasks": [],
    "obsoleteStages": [],
    "addedStages": 0,
    "addedTasks": 0
  }
}
```

### Failure modes

- Missing history file: derive one current confirmed baseline on read.
- Corrupt lines: skip with a diagnostic; valid lines remain visible.
- History write failure: append failure is surfaced; core goal mutation is not
  silently reported as fully successful when history was required. Use an
  atomic append/rename transaction.
- Static demo data is synthetic and checked by tests for forbidden private
  paths/names.
- GitHub Pages failure leaves the repository demo file and npm runtime intact.

### Privacy and security

- Event payload stores summaries and bounded change metadata, not raw logs,
  prompts, or full private documents.
- Reasons are passed through existing redaction helpers where applicable.
- Public demo uses the same synthetic fixture in tests and generator.
- Runtime stays local; the only public artifact is the explicitly synthetic
  Pages site.

## Acceptance tests

- Unit: event normalization, additive-vs-revision classification, corrupt
  line handling, baseline derivation, append rotation/total.
- Workspace/CLI: init, confirm revision, expansion, plan merge, rebase with
  rename/move/obsolete reasons, close each append exactly one correct event;
  progress updates append none.
- Legacy: missing history renders baseline and reads create no files; first
  mutation seeds baseline then appends.
- Server/browser: SSE refreshes when `goal-history.jsonl` changes; collapsed
  scope shows revision/change/latest; expanded graph renders branch paths,
  reasons, horizontal scrolling, and no 390 px overflow.
- Demo: deterministic synthetic two-goal build, static switching, no network
  assets/server, private-data guard, package exclusion.
- Docs/metadata: trigger phrases EN/ZH, recommendation card, support matrix,
  Pages link, no overstated native adapter claims.
- Packaging/release: `npm test`, `npm run test:browser`,
  `npm run generate:demo`, `node scripts/validate-skill.mjs`,
  `npm pack --dry-run`, version/evidence checks.

## Risk

Door: one-way
Blast radius: local state adds a new trajectory file and UI contract; GitHub
Pages adds a public synthetic demo surface.
Rollback: older versions ignore `goal-history.jsonl`; remove `demo/` and
disable Pages without affecting runtime tracking or npm behavior.
Required approver: user approved the five items and all grilling decisions.
Verification evidence: Node/browser/demo/packaging/Pages/npm checks before
release.
