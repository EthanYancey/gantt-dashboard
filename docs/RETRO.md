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
- Agent workflow: `skills/gantt-dashboard/SKILL.md`.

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
  `skills/gantt-dashboard/SKILL.md`.
- Visual examples: `assets/dashboard-*.png` generated from the synthetic demo.

## 2026-12-15 — T16/T17 Proactive Tracking and Adapters

### Durable lessons

1. **Proactive tracking is an offer, not automatic mutation.** Ask once for a
   multi-step goal, state the five-task parallel limit, and do not write
   `.gantt-dashboard` or start a server before confirmation.
2. **One detached server per project is safer than agent background shells.**
   `ensure` uses a runtime registry, health checks, and a short lock to reuse
   the existing URL; `stop` and graceful close clean up. Keep the idle shutdown
   and SSE/polling refresh instead of adding a daemon.
3. **Browser ownership belongs to the host.** The CLI returns a local URL;
   the agent opens it with its built-in browser when available, with
   `--open system` as the fallback.
4. **Put adapter logic in one side-effect-free command.** Host hooks and
   instruction blocks only call `adapter context`; it reads tracking existence,
   emits a short reminder, and never reads prompts/logs or starts a server.
5. **Managed hooks need ownership markers and preflight.** Preserve unrelated
   host configuration, refuse invalid JSON before linking, make installs
   idempotent, and remove only marked entries/blocks on explicit adapter
   uninstall.

### Where lessons live

- Behavior guardrails: `test/dashboard-ensure.test.mjs`,
  `test/adapters.test.mjs`, `test/packaging.test.mjs`.
- Product/spec behavior: `SPEC.md`, `README.md`,
  `skills/gantt-dashboard/SKILL.md`,
  `skills/gantt-dashboard/adapters/README.md`.

## 2026-12-15 — T18 Major Module Spacing

### Durable lesson

CSS grid gaps on `.app` do not propagate to grandchildren. The dashboard's
`<main>` needs its own responsive grid gap so the overview shell, task progress
panel, and lower-panel grid remain visually separated at every viewport.

### Where lessons live

- Behavior guardrail: `test/dashboard-redesign.test.mjs`.
- Visual result: `assets/dashboard-*.png`.

## 2026-12-15 — T19 Integrated Start/Finish Timing

### Durable lesson

Project identity belongs in the page header; temporal context belongs together
in the Hero. Keep project start date directly above expected finish and
confidence so the schedule reads as one progression, aligned across HTML, PNG,
and PPTX.

### Where lessons live

- Behavior guardrails: `test/start-label.test.mjs`,
  `test/dashboard-redesign.test.mjs`, `test/dashboard-exports.test.mjs`.
- Visual result: `assets/dashboard-*.png`.

## 2026-12-15 — T20 Goal Summary and Scope Disclosure

### Durable lessons

1. **Keep the outcome and its boundaries together.** A one-goal dashboard should
   show the complete goal inside the important Hero, not as truncated header
   copy. Put completion conditions, out-of-scope boundaries, and tracked
   sources in a default-collapsed disclosure directly beneath it.
   The goal itself is the current confirmed intended outcome, never the latest
   release summary. Prefer the confirmed manifest value over derived state
   copies, extract explicit Goal/Non-Goals sections for `sync --docs`, and trim
   auto-discovered README prose to its first sentence.
2. **Use native disclosure semantics.** `<details>/<summary>` preserves keyboard
   and screen-reader behavior, and because live renders only replace the inner
   body, the user's expanded state survives automatic refreshes.
3. **Do not expose absolute source paths in the UI.** Keep the source label and
   relative path; raw home-directory paths should not leak into screenshots or
   exported artifacts.
4. **Keep export surfaces aligned.** The browser PNG canvas and editable PPTX
   overview must show the same goal and scope counts as HTML, without adding a
   second summary card.

### Where lessons live

- Behavior guardrails: `test/goal-overview.test.mjs`,
  `test/dashboard-exports.test.mjs`, `test/dashboard-redesign.test.mjs`.
- Product/spec behavior: `SPEC.md`, `README.md`,
  `skills/gantt-dashboard/SKILL.md`.
- Visual result: `assets/dashboard-overview.png`,
  `assets/dashboard-goal-scope.png`, `assets/dashboard-preview.png`.

## 2026-12-15 — T21 User-Confirmed Goal File

### Durable lessons

1. **Scanned text is a candidate, never authority.** README, PRD, SPEC, logs,
   and legacy projections may supply candidate goal, scope, and acceptance
   information, but none may write the confirmed goal without asking the user.
   When context has no candidate, ask the user directly; when PRD-like context
   exists, ask whether the confirmed goal includes all relevant content.
2. **Keep one authoritative record.** `GOAL.md` owns the confirmed goal,
   in-scope work, out-of-scope boundaries, acceptance criteria, revision, and
   content hash. `project.json` and `state.json` are projections only.
3. **Make manual edits pending, not trusted.** Any drift between `GOAL.md`
   content and the stored hash is surfaced for confirmation; only
   `goal confirm --confirm` reseals the file and updates projections.
4. **Do not auto-adopt discovered goals at init or sync.** `init` requires a
   confirmed goal, and `sync --docs` refreshes only supplementary records.
5. **Confirm lifecycle removal.** All tasks complete only sets
   `goalState.readyToClose`; completed, deleted, and archived tracking remove
   `GOAL.md` only after user confirmation through `goal close --confirm`.

### Where lessons live

- Behavior guardrails: `test/confirmed-goal.test.mjs`,
  `test/dashboard-exports.test.mjs`, `test/cli-server.test.mjs`.
- Product/spec behavior: `SPEC.md`, `README.md`,
  `skills/gantt-dashboard/SKILL.md`, and adapter instructions.
- Visual result: `assets/dashboard-overview.png`,
  `assets/dashboard-goal-scope.png`, `assets/dashboard-preview.png`.

## 2026-12-15 — T22 Guided Goal Confirmation

### Durable lessons

1. **An unconfirmed goal is an invitation to start a conversation, not a status
   report.** The Agent must immediately ask the first short goal question rather
   than saying the goal is missing or asking whether it should start confirming.
2. **Confirm in stages.** Ask for the goal first, then scope (including optional
   PRD coverage and exclusions), then acceptance criteria. Do not dump progress
   percentages, forecasts, and the task plan into one wall of text.
3. **Keep plan confirmation separate.** Once `GOAL.md` is confirmed, propose
   task-tree changes and ask for a second, independent confirmation before any
   plan merge.
4. **Expose the next step in structured data.** `goal inspect` includes
   `confirmationFlow.nextStep` and stage statuses so Codex, Claude, DeepSeek,
   and generic harnesses follow the same UX.
5. **Use explicit dashboard copy for unconfirmed state.** Show “目标尚未确认 — 请在
   Agent 对话中确认…” instead of an empty goal field that looks like broken data.

### Where lessons live

- Behavior guardrails: `test/confirmed-goal.test.mjs`,
  `test/adapters.test.mjs`, `test/packaging.test.mjs`.
- Product/spec behavior: `SPEC.md`, `README.md`,
  `skills/gantt-dashboard/SKILL.md`.

## 2026-12-15 — T23 Task-Tree Change Explanations

### Durable lessons

1. **A bare task tree is not a confirmation prompt.** Before showing a task
   tree or merge preview, explain why it appeared, what the user's confirmation
   will merge and continue tracking, and what cancellation preserves.
2. **Use concrete project evidence in the reason.** Compare the current tree
   boundary with verified project evidence, such as V0.25 versus V0.30, rather
   than saying only “changes are available”.
3. **Name the destination and continuation boundary.** The confirmation
   question must say which stage(s)/scope receive the changes and what boundary
   future tracking will use; ask explicitly if the user wants consolidation
   into one target stage.
4. **Make the preview deterministic and read-only.** `plan inspect` returns
   added stages/tasks, metadata updates, destination stages, and a notice
   object without touching state. `plan merge` remains a separate mutation
   after user confirmation.
5. **Idempotence prevents noisy prompts.** When the proposed plan matches
   `state.json`, `summary.changed` is false and the agent shows no task-tree
   prompt.

### Where lessons live

- Behavior guardrails: `test/agent-onboarding.test.mjs`,
  `test/adapters.test.mjs`, `test/packaging.test.mjs`.
- Product/spec behavior: `SPEC.md`, `README.md`,
  `skills/gantt-dashboard/SKILL.md`, and adapter instructions.

## 2026-12-15 — T24 Unified Gantt Dashboard Brand

### Durable lessons

1. **Separate display name from technical slug.** `Gantt Dashboard` is the
   product and Skill display name; `gantt-dashboard` is the lowercase,
   URL-safe slug used by the Skill folder, package, installed links, adapter
   markers, and invocation syntax.
2. **Rename every surface together.** Product copy, dashboard titles, CLI help,
   PPTX author metadata, logos, screenshots, README links, package metadata,
   tests, and docs must change in the same release.
3. **Keep project data stable.** The `.gantt-dashboard/` directory and its
   JSON/JSONL schema do not change during the branding rename.
4. **Clean local installation artifacts.** Reinstall Skill links and host hooks
   after renaming so no local command points at a retired path.
5. **Verify with a repository-wide audit.** A packaging test must fail if any
   tracked text file or path still contains the retired product name.

### Where lessons live

- Behavior guardrails: `test/packaging.test.mjs`, `test/adapters.test.mjs`.
- Product/spec behavior: `SPEC.md`, `README.md`,
  `skills/gantt-dashboard/SKILL.md`, and `skills/gantt-dashboard/agents/openai.yaml`.

## 2026-12-16 — T25–T27 Five-Step Workflow, Dashboard, and Harness Release

### Durable lessons

1. **Keep workflow derivation pure and isolate local discovery.** Schema,
   hashing, record mutations, five-step derivation, and gate policy stay in
   `workflow.mjs`; filesystem walking and Git worktree discovery live in
   `workflow-discovery.mjs` and are invoked only by explicit workspace
   commands. Server refresh reads persisted projections and never scans source
   trees or Git.
2. **Derive steps from evidence, never a manual completion flag.** Align,
   Plan/Spec, Tracks/Worktrees, Review, and Retro report `not_detected` or
   `insufficient_evidence` when proof is missing. Profile switching preserves
   all tracks, reviews, waivers, retros, and writeback proposals.
3. **Enforce hard gates at the shared transition boundary.** Task start,
   completion, plan import, explicit updates, goal close, and automatic log
   sync must all evaluate the same gate policy. Background sync downgrades
   blocked events to `suggestions.json` instead of mutating progress.
4. **Structured evidence is the authority.** Coding reviews require both
   two-axis verdicts and explicit passing tests; failed tests block completion.
   One-way risk approval and waivers require explicit confirmation. Retro
   writebacks remain inert proposals until separately approved.
5. **All harnesses share one contract.** Codex and Claude native session
   formats, DeepSeek and WorkBuddy-style JSONL, and arbitrary JSONL adapters
   must pass through the same CLI, gates, suggestions, and workflow view.
   Harness compatibility is proven by behavior tests, not a host-name matrix.
6. **Test real projects through an isolated copy.** FluentTalk read-only
   inspection verifies local discovery and profile recommendations against
   real documents and worktrees. Every mutating gate, review, Retro, and export
   test runs on a temporary copy, and the test asserts the original tracking
   tree hashes remain unchanged.
7. **Collapsed workflow details preserve context without clutter.** The
   dashboard block stays inside the overview shell, default-collapsed,
   bilingual, and responsive at 1440/1120/390. PNG, static HTML, print PDF, and
   PPTX draw from the same workflow helpers.
8. **Mobile grids need explicit single-column overrides.** CSS `column-count`
   does not collapse a grid; the 390px KPI band needs
   `grid-template-columns: 1fr`, verified in a real browser rather than only
   source assertions.

### Where lessons live

- Behavior guardrails: `test/workflow-core.test.mjs`,
  `test/workflow-dashboard.test.mjs`, `test/workflow-harnesses.test.mjs`,
  `test/fluenttalk-acceptance.test.mjs`, and `test/packaging.test.mjs`.
- Product/spec behavior: `SPEC.md`, `README.md`,
  `skills/gantt-dashboard/SKILL.md`, and
  `skills/gantt-dashboard/adapters/README.md`.
- Visual examples: `assets/dashboard-*.png` generated from a synthetic
  workflow-enabled demo project.

## 2026-12-16 — T29 Read-Only Doctor

### Durable lessons

1. **Read-only diagnostics need a mutation-proof read path.** `store.readJson`
   deliberately renames corrupt files before throwing. Doctor must pre-parse
   raw JSON itself before calling snapshot readers, so a corrupt `state.json`
   or `suggestions.json` produces a `fail` report without creating a `.corrupt-*`
   file or touching mtimes.
2. **Optional capabilities are information, not failures.** An untracked
   project, absent host adapter, stopped optional server, or missing
   Chrome/Playwright renderer must be `info` or `warn`; `fail` is reserved for
   real health problems such as broken install links, missing runtime files,
   corrupt project state, or unsupported Node versions.
3. **Self-describing exit codes belong in both text and JSON.** Keep machine
   fields (`exitCode`, `status`) and add bilingual display fields
   (`0 (success / 成功)`, `1 (fail / 失败)`,
   `2 (invalid usage / 参数错误)`). The CLI must return the doctor exit code
   instead of hard-coding success for every completed command.
4. **Separate pure health policy from environment collection.** `doctor.mjs`
   builds reports from injected facts; `doctor-runtime.mjs` collects
   filesystem, link, adapter, project, server, and export facts. Tests can now
   simulate low Node versions, corrupt files, broken links, and healthy local
   servers without mutating the real machine.

### Where lessons live

- Behavior guardrails: `test/doctor.test.mjs`, `test/packaging.test.mjs`.
- Product/spec behavior: `SPEC.md` section 3.13, `README.md`, and
  `skills/gantt-dashboard/SKILL.md`.

## 2026-12-16 — T30 Verified Evidence Card

### Durable lessons

1. **Evidence claims are release artifacts.** A README table that says
   `Verified in vX.Y.Z` must be refreshed with the same version bump as
   `package.json`; otherwise it becomes stale marketing copy.
2. **Static proof still needs a drift guard.** Keep the table manually
   maintained for readability, but make `packaging.test.mjs` assert exact
   section order, version equality, required rows, and measured units.
3. **Show scope beside every measurement.** Write local OS/Node/date scope and
   CI Node versions next to latency/RSS numbers; call them single-machine
   observations, not universal guarantees.
4. **Public proof must anonymize private projects.** State that a private
   multi-stage project passed read-only and temporary-copy acceptance without
   publishing its name, path, logs, or private task progress.

### Where lessons live

- Guardrails: `AGENTS.md` Verified evidence synchronization and
  `test/packaging.test.mjs`.
- Public presentation: `README.md` `## Verified evidence`.

## 2026-12-16 — T31 npm Distribution and Managed Installer

### Durable lessons

1. **Never link a host Skill into the npx cache.** Copy the bundled Skill into
   an owned versioned store and let every host link target one stable
   `current` pointer. Cache cleanup must not break an installed Skill.
2. **Installed metadata must travel with the Skill.** `version.json` inside
   `skills/gantt-dashboard/` is the installed runtime's version source;
   relying only on the repository `package.json` breaks standalone copies.
3. **Stale-lock recovery is a race-sensitive mutation.** A lock that was just
   created or is partially written is not stale. Re-read and compare the lock
   identity before deleting it so one installer cannot remove another process's
   live lock.
4. **Revalidate rollback inputs inside the lock.** Previous-version presence
   checked before acquiring the lock can be stale after a concurrent upgrade.
   Re-read the manifest, verify the full runtime, and verify `current`
   ownership before switching.
5. **Use direct adapter snapshots for rollback.** Running the inverse adapter
   command is not an exact transaction. Snapshot the adapter write targets
   before mutation and restore their original bytes or absence on failure.
6. **Recheck owned links immediately before unlink.** Preflight alone leaves a
   time-of-check/time-of-use gap. Confirm the symlink target still belongs to
   the managed root before removing it.
7. **Test failure exits, not only happy paths.** Installer coverage must include
   first-install cleanup, adapter restore, rollback incompleteness, lock races,
   unowned migration refusal, conflicting flags, and `--with-adapters`
   uninstall.
8. **Write the manifest last; prune after commit.** Validate the complete next
   manifest and host links before `install.json` becomes the commit point.
   Backup and old-version cleanup failures should leave a valid active install
   and return warnings, not roll the pointers back.
9. **Stage uninstall data while the lock is held.** Move owned versions and
   manifest to unique sibling staging paths, recheck `current`, commit, then
   clean up. Never release the lock before removing owned data, only rmdir an
   empty root after release, and never remove unrecognized files.
10. **Doctor must understand managed links.** Running `npx ... doctor` from an
    npx cache is not drift when the host link points into an owned
    `install.json` managed root.
11. **A copied runtime needs its own integrity manifest.** Write
    `versions/<version>/runtime.json` with file sizes and SHA-256 values, and
    verify it before rollback and during doctor. A file-existence check cannot
    prove the copied CLI is complete or unchanged.
12. **Manifest version and `current` must agree.** Upgrade, rollback, uninstall,
    and doctor must reject a `current` pointer that resolves to a version other
    than `install.json.version`.
13. **Stale-lock reclamation needs its own mutex.** Serialize stale-lock
    removal through a short-lived reclaim lock before deleting the primary
    lock; direct rename/unlink recovery can steal a concurrently replaced live
    lock.
14. **Post-commit cleanup must never throw the command back into rollback.**
    Once `install.json` or uninstall commit has happened, inspect/delete errors
    become `cleanupWarnings`. Never delete a same-version backup until every
    other fallible cleanup has finished.
15. **Acquire the lock before inspecting root contents.** A first install has
    `install.lock` plus `versions/` before `install.json` exists. Any root
    validation before locking creates a false-corruption race for a second
    installer.
16. **Managed-layout detection cannot require the manifest to be intact.**
    `current` plus either `install.json` or `versions/` identifies a managed
    root. Missing or wrong-owner manifests must then fail doctor validation,
    not downgrade to an ordinary checkout warning.

### Where lessons live

- Behavior guardrails: `test/installer.test.mjs`,
  `test/packaging.test.mjs`.
- Product/install contract: `SPEC.md` section 3.14 and `README.md` `Install`.
- Agent instructions: `skills/gantt-dashboard/SKILL.md` `Managed npm
  installation`.
- Release evidence: `README.md` `Verified evidence`.

## 2026-12-16 — T32 Release-Triggered npm Publishing

### Durable lessons

1. **A GitHub Release is not an npm publish by itself.** Bind a dedicated
   release workflow to npm Trusted Publishing; never assume GitHub and npm
   state are synchronized.
2. **Gate publishing on three equal versions.** The release tag,
   `package.json.version`, and bundled `skills/gantt-dashboard/version.json`
   must match before tests or publish start.
3. **Keep release authority in GitHub OIDC, not stored secrets.** The workflow
   needs `contents: read` and `id-token: write`; no `NPM_TOKEN`,
   `NODE_AUTH_TOKEN`, or OTP handling belongs in the repository.
4. **Grant only direct publish, not dist-tag management.** A release workflow
   calls `npm publish`; it does not need separate `npm dist-tag` permission.
5. **Skip prereleases unless explicitly designed.** Publishing a prerelease
   without a separate tag strategy can move `latest` unexpectedly.
6. **Make the publish workflow testable without network.** A pure version-gate
   module and workflow contract tests catch tag drift, missing OIDC
   permissions, stored tokens, wrong Node versions, or publish-before-test
   ordering before GitHub runs them.

### Where lessons live

- Workflow: `.github/workflows/publish.yml`.
- Version gate: `scripts/verify-release-version.mjs` and
  `test/publish-automation.test.mjs`.
- Product/release contract: `SPEC.md` section 3.15 and `README.md`
  `Automated npm releases`.
- Repository rule: `AGENTS.md` GitHub release synchronization.

## 2026-12-16 — T33 Live Dashboard Continuity and Complete PNG Export

### Durable lessons

1. **Live DOM replacement must preserve explicit user state.** Store manual
   `<details>` overrides outside the re-rendered markup, key them by view and
   stage, and ignore synthetic toggle events caused by rendering.
2. **Filter changes need a predictable disclosure reset.** Because the filter
   is shared between Progress and Gantt, clear overrides for both views so
   matching work is never hidden in the inactive view.
3. **Open detail dialogs need snapshot-driven content.** Separate dialog model
   construction from DOM writing so each refresh can update an open task in
   place; close it only when the task genuinely leaves tracked state.
4. **Exports must state capacity limits.** A bounded canvas cannot silently
   drop work. Reserve an explicit localized overflow row with the omitted count
   and point to complete export formats.
5. **Verify interaction continuity in a real browser.** Pure helpers and markup
   tests are necessary but do not prove trusted toggle events, language
   re-rendering, SSE refreshes, or dialog lifecycle. Use a temporary headless
   Chrome check when touching those paths.

### Where lessons live

- Behavior guardrails: `test/dashboard-redesign.test.mjs`,
  `test/dashboard-exports.test.mjs`, and `test/acceptance-polish.test.mjs`.
- Product/export contract: `SPEC.md` sections 3.7 and 3.8.
- Agent guidance: `skills/gantt-dashboard/SKILL.md`.
- Release evidence: `README.md` `Verified evidence`.

## 2026-12-16 — T34 Browser Regression Gate

### Durable lessons

1. **DOM event wiring needs a real-browser contract test.** Pure helpers and
   rendered markup tests cannot prove trusted `toggle` events, modal inertness,
   SSE-driven rerenders, or dialog lifecycle. Keep a committed Chromium suite
   for these interactions.
2. **Keep the fast test path dependency-free and cross-platform.** Keep browser
   specs outside `test/` (`browser-tests/`) so `npm test` can stay plain
   `node --test`, which works on Windows and Node 20 without shell globbing.
3. **Test the user's real interaction path.** A modal dialog makes background
   language controls inert. Browser tests must close the dialog before using
   background controls instead of calling hidden DOM methods directly.
4. **Gate releases without widening publish privileges.** Run dependency
   installation and browser tests in a read-only `browser` job; make the
   `publish` job depend on it (`needs: browser`) and keep `id-token: write`
   only on that publish job.
5. **Keep Playwright out of runtime.** Pin `@playwright/test` as a
   devDependency with an official-registry lockfile, use
   `npm ci --ignore-scripts`, install Chromium explicitly, and verify the
   published package file whitelist excludes tests/config.
6. **Exercise offline HTML in a browser too.** The static export uses the same
   inline dashboard logic, so the browser gate should load it from `file://`
   and verify filters, view switching, language, and task details.

### Where lessons live

- Browser gate: `browser-tests/dashboard.spec.mjs` and `playwright.config.mjs`.
- CI/release wiring: `.github/workflows/test.yml` and
  `.github/workflows/publish.yml`.
- Repository rule: `AGENTS.md` Tests and documentation section.
- Product/release contract: `SPEC.md` sections 3.15 and 3.16, `README.md`
  Development and Verified evidence.

## 2026-12-16 — T35 Scenario Recipes and Privacy & Permissions Card

### Durable lessons

1. **Recipes are executable contracts.** A useful recipe names the copyable
   prompt, the Agent confirmation sequence, the expected artifacts, and the
   verification commands. Do not reduce it to a feature description.
2. **Generate screenshots from the real dashboard, not mockups.** A dev-only
   generator can create synthetic temporary projects, serve them on localhost,
   force a deterministic time/light theme, and capture the actual rendered UI.
3. **Keep teaching assets out of runtime distribution.** `recipes/` and the
   generator live in the repository but not in the npm tarball; only Playwright
   remains a pinned development dependency.
4. **Privacy wording must stay code-faithful.** Verify read scopes, write
   targets, redaction patterns, uninstall ownership, and rollback paths before
   summarizing them. Local `.gantt-dashboard/` plaintext must be stated
   explicitly.
5. **Documentation links and asset dimensions need tests.** Packaging tests
   should fail when a recipe link, required section, synthetic screenshot, or
   package exclusion drifts.

### Where lessons live

- Recipes and screenshots: `recipes/README.md`, `recipes/*.md`,
  `recipes/assets/*.png`.
- Generator: `scripts/generate-recipe-assets.mjs` (`npm run generate:recipes`).
- Privacy card: `README.md` `Privacy & permissions`, `SPEC.md` sections 3.17
  and 7, `skills/gantt-dashboard/SKILL.md` Safety boundaries.
- Guardrails: `test/recipes-privacy.test.mjs` and `test/packaging.test.mjs`.

## 2026-12-17 — T36 Final Identity Cleanup and Repository Homepage

### Durable lessons

1. **A GitHub username rename does not update every metadata surface.** The
   repository remote, npm package URLs, README, Trusted Publisher, LICENSE
   attribution, and GitHub Homepage field must be audited together.
2. **Make identity cleanup regression-proof.** Add a packaging test that scans
   tracked text and paths for the retired username. Build the forbidden pattern
   from fragments so the test file itself is not an offender.
3. **Keep legal attribution and package checks synchronized.** A LICENSE
   attribution change must update the packaging assertion and release version
   like any other repository metadata change.
4. **Do not fold deferred discovery work into metadata cleanup.** Trigger
   precision evaluation remains deferred until real usage/stars provide
   meaningful samples.

### Where lessons live

- License attribution: `LICENSE`.
- Historical docs consistency: `docs/tickets/T13-readme-and-github-presentation.md`.
- Guardrail: `test/packaging.test.mjs` identity test.
- External metadata: GitHub repository Homepage.

## 2026-12-17 — T37 Opt-in Background Update Preparation

### Durable lessons

1. **Download and installation must remain separate states.** A staged tarball
   is untrusted bytes until metadata, origin, version, size, and SHA-512
   integrity are rechecked again at explicit install time. Background work
   may download and verify; it must never extract, execute, or switch
   `current`.
2. **Reuse the existing dashboard process.** Background preparation belongs
   inside the already-running localhost server with an unref'ed idle timer.
   Adding an updater daemon would violate the low-memory/portable boundary.
3. **Privacy text changes with the network boundary.** Default-off consent,
   fixed registry origin, no project payload, 24-hour checks, 6-hour failure
   backoff, and no automatic installation are product contracts, not
   implementation details.
4. **Low-frequency prompting needs hard gates, not random chance.** Require a
   verified staged update, explicit policy consent, no pending confirmation,
   a 15-minute quiet period, a 7-day cooldown, and per-version skip. The Agent
   must never interrupt goal, plan, workflow, gate, close, or export
   confirmations.
5. **Versioned runtime behavior must be visible.** Record server version in
   `server.json` and `/api/health`; replace stale owned servers on `ensure`;
   report that a new Agent session is required after installation.
6. **Tests must follow the current Skill version.** Never hardcode the previous
   package version when installing the real Skill source; derive it from
   `version.json` so a release bump does not masquerade as a source failure.

### Where lessons live

- Update contract: `SPEC.md` section 3.18.
- Policy and safety guardrails: `skills/gantt-dashboard/SKILL.md`, README
  `Update Gantt Dashboard`, and `Privacy & permissions`.
- Runtime: `update-policy.mjs`, `update-package.mjs`, `update-store.mjs`,
  `update-runtime.mjs`, `server.mjs`, and `installer-runtime.mjs`.
- Guardrails: `test/update-policy.test.mjs`, `test/update-package.test.mjs`,
  `test/update-runtime.test.mjs`, `test/update-server.test.mjs`,
  `test/version-cli.test.mjs`, and packaging/privacy tests.

## 2026-12-17 — T40 Package Slimming and Self-Contained Skill Icons

### Durable lessons

1. **Measure the packed tarball before touching code.** The README PNG
   screenshots accounted for about 81% of the `0.12.1` package, while every
   runtime module was referenced. Optimize the measured heavy asset first.
2. **Keep documentation visuals local and compact.** WebP screenshots preserve
   the original dimensions and offline README behavior while removing more
   than a megabyte from the tarball. Add a raw-byte budget test so PNG or
   full-resolution screenshots cannot silently return.
3. **Resolve Skill metadata from the installed Skill root.** `openai.yaml`
   icons must point to files under `skills/gantt-dashboard/assets/`; one
   canonical logo copy avoids both broken metadata and duplicate package
   assets.
4. **Do not minify working runtime code for a small marginal win.** Keep all
   referenced modules and the pinned PptxGenJS bundle intact unless profiling
   identifies a real dead path. Size work should preserve maintainability and
   export behavior.
5. **Use the explicit release version.** The user requested `1.0.0`; package,
   Skill, README evidence, tag, Release, Actions, and npm must agree.

### Where lessons live

- Package budget and local WebP rule: `AGENTS.md`, `test/packaging.test.mjs`.
- Product contract: `SPEC.md` section 3.21 and acceptance criteria 103–105.
- Release evidence: `README.md` Verified evidence and
  `docs/tickets/T40-package-slimming.md`.
- Runtime inventory: `skills/gantt-dashboard/scripts/lib/runtime-inventory.mjs`.

## 2026-12-18 — T41 Bilingual README and Language Switcher

### Durable lessons

1. **GitHub README cannot execute JavaScript.** Use two complete files with a
   centered language bar at the top: bold current language first, linked
   inactive language second. Default `README.md` is English; `README.zh-CN.md`
   is the complete Chinese view.
2. **Keep each language version semantically pure.** The English README may
   describe bilingual CLI behavior, but it must not contain Chinese sample
   prose. The only Han label in `README.md` is the `简体中文` switch.
3. **Mirror structure, not translation strings.** Tests should compare heading
   levels, fenced blocks, tables, screenshot paths, recipe links, commands, and
   release evidence across both files, while separately asserting that the
   English body has no mixed Chinese text.
4. **Accept npm's README-language convention.** Npm automatically packages
   README language variants even when they are not in `files`; make the
   inclusion explicit and budget the small (~16 KB compressed) cost instead of
   fighting the packlist.

### Where lessons live

- Bilingual documentation contract: `SPEC.md` section 3.22 and acceptance
  criteria 106–108.
- Repository guardrail: `AGENTS.md` Tests and documentation.
- Regression tests: `test/packaging.test.mjs` language-tab test.
- Release record: `docs/tickets/T41-bilingual-readme.md` and both README
  Verified evidence tables.

## 2026-12-18 — T42 V2.0.0 Share Core

### Durable lessons

1. **Separate content encryption from access passcode.** The 4-character
   passcode is weak by itself; a random 256-bit AES-GCM key in the URL
   fragment keeps content safe while the passcode remains an independently
   rate-limited gate.
2. **Build snapshots from an allowlist, never redact full state later.**
   Canary tests must place secrets in notes, blockers, owners, dependencies,
   evidence, commands, and paths, then prove none appear in standard/minimal
   snapshots or ciphertext.
3. **Bind consent to exact scope and preview hash.** A local Owner confirmation
   token must become invalid if goals, preset, expiry, password choice, or
   snapshot content changes.
4. **Keep secrets out of Agent output and project state.** Share keys,
   management tokens, and passcodes live in restrictive app-data files; only
   non-sensitive share status may cross CLI/Agent boundaries.
5. **Verify browser compatibility in crypto tests.** Node AES-GCM and PBKDF2
   outputs must match WebCrypto so the relay viewer can decrypt without a
   server-side plaintext fallback.

### Where lessons live

- Product/security contract: `SPEC.md` section 3.23 and acceptance 109–119.
- Ticket and acceptance: `docs/tickets/T42-v2-share-core.md`.
- Guardrails: `test/share-core.test.mjs`, `test/share-privacy.test.mjs`,
  `skills/gantt-dashboard/scripts/lib/share-*.mjs`, `AGENTS.md`.

## 2026-12-19 — T50 Node Test Runtime Split

### Durable lessons

1. **Do not let Node's recursive test discovery cross runtime boundaries.**
   The local Skill supports Node.js 20+, while the Relay requires
   `node:sqlite` on Node.js 24+. `npm test` must explicitly target `test/`,
   and Relay tests must run separately through `npm run test:relay`.
2. **Match the CI matrix to the support contract.** Local tests run on Node.js
   20/22/24; Relay tests run on Node.js 24; the release workflow runs both
   suites before npm publish.
3. **Avoid provider-shaped fixtures in public repositories.** A fake string
   can still trigger secret scanning. Use clearly synthetic identifiers that
   do not match provider token formats.

### Where lessons live

- Test runtime split: `package.json`, `.github/workflows/test.yml`,
  `.github/workflows/publish.yml`, `AGENTS.md`.
- Contract: `SPEC.md` sections 3.15, 3.16, and acceptance 54/74/77/121.
- Ticket and release record: `docs/tickets/T50-node-test-runtime-split.md`,
  `docs/releases/v2.0.2.md`.

## 2026-12-19 — v2.0.3 Pain-First Bilingual README

### Durable lessons

1. **Lead with the user's uncertainty, not internal architecture.** The README
   opens with the question users actually face when an Agent is working:
   what is done, what remains, and when will it finish.
2. **Put privacy where users decide whether to try it.** Local-only tracking
   and end-to-end AES-256-GCM sharing belong in the opening promise, not only
   in a reference table at the bottom.
3. **Use GitHub-native controls.** GitHub strips README JavaScript, so command
   tabs are implemented as four native collapsible `<details>` panels with
   explicit tab labels; both language files keep identical structures.
4. **Show the product before the manual.** A full local dashboard preview and
   a concise when-to-use table answer “what is this?” before detailed install
   and workflow instructions.

### Where lessons live

- Product presentation: `README.md`, `README.zh-CN.md`.
- Release record: `docs/releases/v2.0.3.md`.
- Structural guardrails: `test/packaging.test.mjs` language and packaging tests.

## 2026-12-19 — v2.0.4 Concise README

### Durable lessons

1. **README should sell and orient; `SKILL.md` should specify.** Repeating the
   full CLI contract in the README increases scroll cost and hides the value
   proposition.
2. **Keep one canonical copy of each explanation.** Feature bullets, usage
   walkthroughs, Agent tables, and dashboard descriptions must not restate the
   same behavior in multiple sections.
3. **Preserve the decision surface while cutting detail.** Pain point, visual
   proof, privacy boundary, install choices, pricing, Agent support, command
   tabs, and license stay prominent; deep edge cases live one click away.
4. **Treat concision as a tested packaging property.** Language-tab parity,
   heading levels, code-fence counts, table counts, and required safety claims
   remain enforced after cutting copy.

### Where lessons live

- Presentation: `README.md`, `README.zh-CN.md`, and `docs/releases/v2.0.4.md`.
- Structural guards: `test/packaging.test.mjs`.

## 2026-12-19 — v2.0.5 Alipay Request Signature Fix

### Durable lessons

1. **Request signing and async-notification verification are different
   contracts.** Alipay OpenAPI requests sign all non-empty parameters except
   `sign`, including `sign_type=RSA2`; notification verification uses the
   V1 rule that removes both `sign` and `sign_type`.
2. **Use the provider's actual verification string when diagnosing.**
   The gateway error page exposed its generated canonical string; live
   `alipay.trade.query` comparison proved the repaired request signing without
   creating an order or moving money.
3. **Do not conflate merchant and platform public keys.** The production
   merchant private key derives the application public key configured in the
   Alipay console; `alipay-public.pem` is the separate platform key used to
   verify provider responses.

### Where lessons live

- Implementation: `relay/lib/payment-alipay.mjs`.
- Regression + live proof: `relay/test/payment-alipay.test.mjs`,
  `docs/releases/v2.0.5.md`.

## 2026-12-19 — v2.0.6 Raw Alipay Response Verification

### Durable lessons

1. **Verify provider signatures over the original bytes, not a re-encoded
   string.** Alipay can return GBK JSON even when the request declares UTF-8.
   Decode for parsing, but verify the exact response-node bytes.
2. **Parse the declared charset, then preserve raw bytes.** GBK multibyte
   sequences can contain bytes that resemble JSON syntax when scanned as
   ASCII; the raw-node extractor must skip those bytes.
3. **Production secrets must be stable across restarts.** Requiring
   `GANTT_BILLING_CODE_SECRET` in production prevents silent invalidation of
   verification codes, Owner sessions, and local connection codes.

### Where lessons live

- Implementation: `relay/lib/payment-alipay.mjs`,
  `relay/lib/runtime-config.mjs`.
- Regression coverage: `relay/test/payment-alipay.test.mjs`,
  `relay/test/runtime-config.test.mjs`.
- Deployment contract: `relay/deploy/README.md`,
  `relay/deploy/relay.env.example`, `SPEC.md`.
- Release: `docs/releases/v2.0.6.md`.

## 2026-12-19 — v2.0.7 Progressive Billing Disclosure

### Durable lessons

1. **Do not show payment controls before the account is eligible.** The
   billing page reveals plan selection and payment only after email
   verification, while keeping the verified email bound to the subscription.
2. **Mirror server eligibility in the interface.** Order creation already
   required a verified Owner session; hiding the payment section removes the
   misleading disabled state before verification.

### Where lessons live

- UI: `relay/assets/billing/index.html`,
  `relay/assets/billing/app.js`.
- Regression coverage: `browser-tests/relay-billing.spec.mjs`,
  `relay/test/server.test.mjs`.
- Release: `docs/releases/v2.0.7.md`.

## 2026-12-19 — v2.1.0 Automated Refund Queue

### Durable lessons

1. **Treat a refund request as an entitlement state transition.** Entering
   `refund_pending` must immediately exclude the order from entitlement
   recalculation so a queued refund cannot be used again while waiting.
2. **Bind abuse limits to the purchase email snapshot.** Using the mutable
   account email would let an email change reset the rolling 30-day limit.
3. **Retry by provider balance classification, not by generic failure.** The
   Alipay adapter must preserve `ACQ.SELLER_BALANCE_NOT_ENOUGH`; the worker
   queues and alerts, while other provider failures remain retryable.
4. **Keep refund tokens out of persistent plaintext.** Receipts carry the raw
   token; Relay stores only its HMAC hash and enforces token/order binding and
   seven-day expiry.

### Where lessons live

- Domain state: `relay/lib/billing-service.mjs`.
- Retry and alerting: `relay/lib/refund-automation.mjs`.
- Provider classification: `relay/lib/payment-alipay.mjs`.
- UI and email: `relay/assets/billing/refund.*`,
  `relay/lib/mail-service.mjs`.
- Regression: `relay/test/refund-automation.test.mjs`,
  `relay/test/server.test.mjs`, `browser-tests/relay-billing.spec.mjs`.
- Release: `docs/releases/v2.1.0.md`.

## 2026-12-19 — v2.1.1 Public Refund Page Redesign

### Durable lessons

1. **A public refund page is a trust surface, not an internal settings row.**
   Lead with the refund amount and order dates, keep the eligibility rules
   visible, and make the destructive confirmation action unmistakable.
2. **State transitions need both visual hierarchy and testable markers.**
   The page exposes stable `data-state` values for eligible, pending,
   manual-review, refunded, ineligible, and invalid states while keeping the
   existing API contract unchanged.
3. **Responsive public pages need layout assertions, not only screenshots.**
   Browser tests verify desktop ordering, mobile full-width confirmation, and
   no horizontal overflow at 1440, 1120, and 390 pixels.

### Where lessons live

- UI: `relay/assets/billing/refund.html`,
  `relay/assets/billing/refund.css`, `relay/assets/billing/refund.js`.
- Regression: `relay/test/server.test.mjs`,
  `browser-tests/relay-billing.spec.mjs`.
- Specification: `SPEC.md` and
  `docs/tickets/T52-refund-page-redesign.md`.
- Release: `docs/releases/v2.1.1.md`.

## 2026-12-19 — v2.1.2 Annual 365 Credits and Pricing Copy

### Durable lessons

1. **Keep plan duration and quota language aligned.** Annual duration and
   annual creation credits are now both 365, which removes an avoidable
   support question.
2. **Do not synthesize derived price estimates on the checkout surface.**
   Direct price and term are enough for comparison; monthly-equivalent copy
   adds noise and can drift from the real billing terms.
3. **Describe the free plan by its actual limits.** Use the explicit “no
   hosted-link quota” wording instead of listing hosted-related features in
   the free-plan cell.

### Where lessons live

- Plan configuration: `relay/lib/billing-plans.mjs`.
- Pricing surfaces: `relay/assets/site/pricing.html`,
  `relay/assets/site/index.html`, `relay/assets/billing/index.html`.
- Regression: `relay/test/billing-service.test.mjs`,
  `relay/test/server.test.mjs`, `browser-tests/relay-site.spec.mjs`,
  `browser-tests/relay-billing.spec.mjs`.
- Documentation: `README.md`, `README.zh-CN.md`, `SPEC.md`.
- Release: `docs/releases/v2.1.2.md`.

## 2026-12-19 — v2.1.3 Share Disclosure Modal

### Durable lessons

1. **Explain the hosting model before asking for a connection code.** The
   local dialog must say who creates a link, who pays, what is encrypted, and
   what account verification needs before the Owner leaves for the hosted
   account.
2. **Keep pricing discoverable without forcing another decision.** A native
   collapsed disclosure shows plan, quota, and refund terms while keeping the
   primary path focused on email verification and link creation.
3. **Keep the bridge explicit.** Email verification happens in the hosted
   account; the 16-character code only binds this computer to that account.
   Copy must not imply that the code is the share link or that email is sent
   to Relay by the local dashboard.

### Where lessons live

- UI: `skills/gantt-dashboard/assets/dashboard/share-dashboard.*`,
  `skills/gantt-dashboard/assets/dashboard/styles.css`.
- Localization: `skills/gantt-dashboard/assets/dashboard/i18n.js`.
- Regression: `browser-tests/share-dashboard.spec.mjs`.
- Specification: `SPEC.md` and
  `docs/tickets/T54-share-disclosure-modal.md`.
- Release: `docs/releases/v2.1.3.md`.

## 2026-12-19 — v2.2.0 Unified Billing and Local Quota

### Durable lessons

1. **Plans and billing are one decision surface.** Hiding plan choice behind
   email verification reverses the user's natural order: choose plan, verify
   billing email, then pay.
2. **Checkout should not require an extra confirmation link after payment
   creation.** Creating the provider order can navigate in the same tab;
   returning to `/billing/` makes the post-payment state visible.
3. **Quota belongs at the action point.** Remaining new-link credits and active
   links are most useful inside the local Share dialog, fetched through the
   stored verified Owner session and never rendered for viewers.

### Where lessons live

- Relay UI: `relay/assets/billing/index.html`, `relay/assets/billing/app.js`,
  `relay/assets/billing/styles.css`.
- Routing and provider return: `relay/lib/server.mjs`,
  `relay/lib/runtime-config.mjs`.
- Local quota flow: `skills/gantt-dashboard/scripts/lib/share-service.mjs`,
  `skills/gantt-dashboard/scripts/lib/share-relay-client.mjs`,
  `skills/gantt-dashboard/assets/dashboard/share-dashboard.*`.
- Regression: `relay/test/server.test.mjs`, `test/share-server.test.mjs`,
  `browser-tests/relay-billing.spec.mjs`,
  `browser-tests/relay-site.spec.mjs`,
  `browser-tests/share-dashboard.spec.mjs`.
- Specification: `SPEC.md`, `docs/tickets/T55-unified-billing-flow.md`,
  `docs/tickets/T56-share-quota-visibility.md`.
- Release: `docs/releases/v2.2.0.md`.

## 2026-12-19 — v2.3.0 Standalone Single Pass

### Durable lessons

1. **Do not overload an experience pass as a subscription add-on.** A CNY 0.99
   single purchase is a standalone 30-day, one-credit, one-active-link
   experience product. If an account already has an active subscription, the
   single pass is unavailable instead of silently extending the subscription.
2. **Derive the active-link cap from the active product.** Monthly and annual
   plans allow five links; a single-pass-only entitlement allows one. The cap
   belongs with the entitlement calculation, not a global constant.
3. **Separate life-cycle operations from paid creation/renewal.** Existing-link
   sync, passcode rotation, and revocation remain free. Creating or renewing a
   link requires an active subscription or active single-pass entitlement, and
   never consumes another creation credit on renewal.
4. **Four default surfaces share one offer.** `/billing/`, the public pricing
   strip, the local Share disclosure, and receipts/reminders must present the
   same CNY 0.99 / 30-day / 1-credit / 1-link terms.
5. **Normalize Relay error envelopes at the client boundary.** Relay returns
   `{ error, message }`; the local client accepts both `code` and `error` so
   domain failures such as `hosting_entitlement_required` reach the dashboard
   copy instead of becoming a generic `INVALID_INPUT`.

### Where lessons live

- Billing catalog and entitlement: `relay/lib/billing-plans.mjs`,
  `relay/lib/billing-service.mjs`, `relay/lib/server.mjs`.
- Billing and public UI: `relay/assets/billing/*`, `relay/assets/site/*`.
- Local Share disclosure: `skills/gantt-dashboard/assets/dashboard/share-dashboard.*`,
  `skills/gantt-dashboard/assets/dashboard/i18n.js`,
  `skills/gantt-dashboard/assets/dashboard/styles.css`.
- Regression: `relay/test/billing-service.test.mjs`,
  `relay/test/server.test.mjs`, `browser-tests/relay-billing.spec.mjs`,
  `browser-tests/relay-site.spec.mjs`, `browser-tests/share-dashboard.spec.mjs`.
- Specification and ticket: `SPEC.md`,
  `docs/tickets/T57-single-experience-pass.md`.
- Release: `docs/releases/v2.3.0.md`.

## 2026-12-19 — v2.4.0 Independent Experience Entitlement

### Durable lessons

1. **Subscription and trial-like products need separate entitlement rows.**
   Plan duration, credit cap, link cap, and credit usage must be projected per
   entitlement bucket; mixing them in one account row makes purchase order
   change the product semantics.
2. **A cap is not an additive quota.** Experience purchases add days, but the
   experience credit and active-link caps stay at one within a continuous
   cycle. A new cycle starts only after the prior experience cycle is fully
   expired.
3. **Use expiring credits first.** When both buckets are active, consuming
   experience credit before subscription credit reduces avoidable credit loss
   without changing the total link cap.
4. **Keep one runtime entitlement source.** Independent
   `account_entitlements` rows are canonical for authorization, quota, expiry,
   and reminders; aggregate account columns are retained only as a write-only
   v2.3 migration/rollback bridge.
5. **Put plan-to-bucket mapping in the catalog.** Each plan declares its
   entitlement bucket, so recalculation, migration, receipts, and future plans
   cannot drift into parallel hard-coded switches.

### Where lessons live

- Entitlement tables and migration: `relay/lib/billing-service.mjs`.
- Plan catalog and checkout descriptions: `relay/lib/billing-plans.mjs`,
  `relay/lib/payment-alipay.mjs`, `relay/lib/payment-wechat.mjs`.
- Billing/Share surfaces: `relay/assets/billing/*`,
  `relay/assets/site/*`, `skills/gantt-dashboard/assets/dashboard/i18n.js`.
- Regression: `relay/test/billing-service.test.mjs`,
  `relay/test/server.test.mjs`, `browser-tests/relay-billing.spec.mjs`,
  `browser-tests/relay-site.spec.mjs`,
  `browser-tests/share-dashboard.spec.mjs`.
- Specification and ticket: `SPEC.md`,
  `docs/tickets/T58-independent-experience-bucket.md`.
- Release: `docs/releases/v2.4.0.md`.

## 2026-12-19 — v2.4.1 Share Copy Alignment

### Durable lessons

1. **User-facing role terms must match the mental model.** Use “sharer” and
   “viewer” in the Share dialog instead of internal account terminology such
   as “Owner”.
2. **Keep localized headings and browser assertions synchronized.** Copy
   changes span the static HTML fallback, both i18n dictionaries, tests, and
   public documentation in the same release.

### Where lessons live

- Local Share dialog: `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`,
  `skills/gantt-dashboard/assets/dashboard/i18n.js`.
- Regression: `browser-tests/share-dashboard.spec.mjs`.
- Release: `docs/releases/v2.4.1.md`.

## 2026-12-19 — v2.4.2 Share Terminology Simplification

### Durable lessons

1. **Use the user's mental model on every current surface.** Share-facing copy
   uses “分享链接”, “分享邮箱”, and “云端”; internal `hosted` identifiers and
   Relay architecture names remain unchanged.
2. **Do not replace unrelated domain terms.** “托管链接” can describe local
   filesystem symlinks in installer documentation, so terminology updates must
   be scoped by product context instead of raw text substitution.

### Where lessons live

- Local Share UI: `skills/gantt-dashboard/assets/dashboard/i18n.js`,
  `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`.
- Share-facing billing and mail copy: `relay/assets/billing/*`,
  `relay/lib/mail-service.mjs`, `relay/lib/billing-service.mjs`.
- Regression: `browser-tests/share-dashboard.spec.mjs`,
  `relay/test/server.test.mjs`.
- Release: `docs/releases/v2.4.2.md`.

## 2026-12-20 — v2.5.0 Two-Page Share Dialog

### Durable lessons

1. **Separate the action path from reference information.** Link creation and
   existing links belong on page one; quota, plans, and sharing rules belong on
   page two. Collapsing secondary panels is weaker than removing them from the
   primary flow.
2. **Keep one primary action visible at a time.** Connection, goal selection,
   and preview stay in sequence; duplicated success notices are redundant when
   the connected state already explains the result.
3. **Translate the user’s terms across every active surface.** Role and product
   vocabulary must match in UI copy, CLI errors, mail, public pages, docs, and
   tests, while internal identifiers remain stable.
4. **Test the hierarchy, not just the DOM.** Browser coverage checks default
   page, keyboard tab switching, collapsed settings, settings summaries,
   responsive overflow, and the complete create/sync/revoke flow.

### Where lessons live

- Two-page Share UI: `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`,
  `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`,
  `skills/gantt-dashboard/assets/dashboard/styles.css`.
- Terminology: `skills/gantt-dashboard/assets/dashboard/i18n.js`,
  `relay/assets/*`, `relay/lib/mail-service.mjs`,
  `skills/gantt-dashboard/scripts/lib/*`.
- Regression: `browser-tests/share-dashboard.spec.mjs`,
  `relay/test/server.test.mjs`, `browser-tests/relay-*.spec.mjs`.
- Documentation: `README.md`, `README.zh-CN.md`, `SPEC.md`,
  `skills/gantt-dashboard/SKILL.md`.
- Release: `docs/releases/v2.5.0.md`.

## 2026-12-20 — v2.5.1 Share Disclosure Placement and Card Semantics

### Durable lessons

1. **Put pre-action information on the page where the action happens.** The
   “Before you create a share link” facts belong on **Create share**, not on the
   quota/plan reference page.
2. **Use visual emphasis only for behavior.** A blue primary card implied a
   clickable action even though the fact was static. Informational items should
   share equal weight and use neutral surfaces; only real controls get action
   styling.
3. **Use progressive disclosure for trust details.** A collapsed summary keeps
   the create flow compact while preserving access to all four facts and their
   exact wording.

### Where lessons live

- Share disclosure and two-page structure:
  `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`,
  `skills/gantt-dashboard/assets/dashboard/styles.css`.
- Regression: `browser-tests/share-dashboard.spec.mjs`.
- Documentation: `README.md`, `README.zh-CN.md`, `SPEC.md`,
  `skills/gantt-dashboard/SKILL.md`.
- Release: `docs/releases/v2.5.1.md`.

## 2026-12-20 — v2.6.0 Unified Public Product Surfaces

### Durable lessons

1. **Shared chrome belongs in shared CSS.** Homepage, billing, and refund
   headers drifted when each page owned different brand/nav CSS. A single
   `/shared/chrome.css` makes consistency structural instead of visual luck.
2. **Checkout pages should read in the order users think.** Progress rail,
   current entitlement, plan choice, email verification, payment, and links
   form one sequence. Long policy text belongs in folded disclosures, not
   competing columns.
3. **Special-purpose pages still belong to the product.** Refund needs its own
   amount/eligibility content, but not a separate brand system. Reuse the
   product shell, type scale, borders, buttons, and footer.
4. **Test cross-page design contracts.** Comparing computed header metrics and
   asserting section order catches regressions that page-local snapshots miss.

### Where lessons live

- Shared public chrome: `relay/assets/shared/chrome.css`,
  `relay/assets/site/index.html`, `relay/assets/billing/index.html`,
  `relay/assets/billing/refund.html`.
- Billing information architecture: `relay/assets/billing/styles.css`,
  `relay/assets/billing/app.js`.
- Regression: `relay/test/server.test.mjs`,
  `browser-tests/relay-site.spec.mjs`,
  `browser-tests/relay-billing.spec.mjs`.
- Documentation: `SPEC.md`, `README.md`, `README.zh-CN.md`, `relay/README.md`.
- Release: `docs/releases/v2.6.0.md`.

## 2026-12-20 — v2.6.1 Static Plan Cards

### Durable lessons

1. **Do not use selected-state styling on non-controls.** A blue card with a
   stronger border reads as a radio choice even when it is an `<article>` with
   no handler. Static information must share one neutral visual weight.
2. **Reference-only pricing still needs the complete catalog.** The share
   modal and public billing source both expose monthly, annual, and the
   independent seven-day experience pass; absent live copy is a deployment
   gap, not a missing source feature.
3. **Test affordance semantics.** Browser tests now assert equal computed
   backgrounds, borders, and non-pointer cursors for static plan cards.

### Where lessons live

- Share plan cards:
  `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`,
  `skills/gantt-dashboard/assets/dashboard/styles.css`.
- Regression: `browser-tests/share-dashboard.spec.mjs`.
- Billing experience pass: `relay/assets/billing/index.html`,
  `browser-tests/relay-site.spec.mjs`,
  `browser-tests/relay-billing.spec.mjs`.
- Release: `docs/releases/v2.6.1.md`.
- Verification: 228/228 local tests, 72/72 Relay tests, 23/23 browser tests,
  guarded FluentTalk acceptance, 62.0 MB idle RSS, 115.7 ms median
  `workflow inspect`, and a 73-file npm package.

## 2026-12-20 — v2.6.2 Account Entitlement Popover

### Durable lessons

1. **Keep account-level state next to account identity.** Current entitlement
   belongs in one top-right account popover shared by the homepage and billing
   page, not repeated as a large card inside the purchase flow.
2. **Hover is an enhancement, never the only route.** The same popover must open
   by keyboard focus and click/tap, close with Escape or outside interaction,
   and stay inside a 390 px viewport.
3. **Compress completed steps.** Once the sharing email is verified, the email
   section becomes one compact status row so plan and payment decisions remain
   the visual focus.
4. **Remove duplicate copy before adding new chrome.** The repeated meta chip,
   repeated plan quota sentence, and standalone entitlement card were removed
   while preserving pricing, quota, refund, and privacy disclosures.
5. **Lead with the free product path.** The homepage hero now exposes a free
   local-start CTA next to the paid sharing-plan CTA instead of sending every
   first-time visitor straight to billing.

### Where lessons live

- Shared account menu: `relay/assets/shared/account.js`,
  `relay/assets/shared/chrome.css`.
- Public surfaces: `relay/assets/site/site.js`,
  `relay/assets/billing/app.js`, `relay/assets/billing/index.html`,
  `relay/assets/billing/styles.css`.
- Regression: `relay/test/server.test.mjs`,
  `browser-tests/relay-billing.spec.mjs`.
- Release: `docs/releases/v2.6.2.md`.
- Verification: 228/228 local tests, 72/72 Relay tests, 24/24 browser tests,
  guarded FluentTalk acceptance, 61.9 MB idle RSS, 135.5 ms median
  `workflow inspect`, and a 73-file npm package.

## 2026-12-20 — v2.6.3 Business Homepage

### Durable lessons

1. **Lead with operational outcomes.** The homepage headline now states the
   result directly—progress and delivery dates visible in one view—instead of
   using a brand slogan.
2. **Collapse repeated product stories into reusable structures.** Three long
   explanatory sections became three value points, four capability cards, and
   one three-step workflow.
3. **Keep pricing concise but complete.** Each plan shows price, duration,
   credits, active-link limit, one short audience note, and one CTA; the shared
   free-tier disclosure remains below the cards.
4. **Remove decorative motion from a business landing page.** The homepage no
   longer initializes a scroll-reveal observer; task evidence selection and
   account entitlement remain the only interactive elements.
5. **Keep account operations with account identity.** Verified email, plan
   classification, connection code, logout, and created-link management belong
   in the shared top-right popover. The billing page keeps only plan → email →
   payment.
6. **A mutation invalidates earlier reads.** Link renew/revoke must force a
   fresh share-list request and discard older in-flight responses; otherwise a
   pre-mutation GET can reinsert a revoked row.
7. **Keep account projections bounded.** Plan labels are display-only, use an
   index-backed active-epoch query, and never run inside share authorization.
   Opening the popover refreshes once on the closed → open transition; child
   focus movement does not repeat the request.

### Where lessons live

- Homepage structure: `relay/assets/site/index.html`.
- Business visual system: `relay/assets/site/styles.css`.
- Interaction: `relay/assets/site/site.js`.
- Regression: `relay/test/server.test.mjs`,
  `browser-tests/relay-site.spec.mjs`,
  `browser-tests/relay-billing.spec.mjs`.
- Release: `docs/releases/v2.6.3.md`.
- Verification: 228/228 local tests, 72/72 Relay tests, 24/24 browser tests,
  guarded FluentTalk acceptance, 62.0 MB idle RSS, 123.1 ms median
  `workflow inspect`, and a 73-file npm package.

## 2026-12-20 — v2.6.4 Local Board Handshake

### Durable lessons

1. **Account popover owns identity and session, not connection actions.**
   Supersedes the v2.6.3 connection-code placement: verified email, plan,
   entitlement, created links, and logout stay in the header popover; local
   board connection belongs in the billing body where its task context is clear.
2. **Privacy must state the exact boundary.** The local-board module receives
   only board names plus loopback routing metadata. It visibly states that
   progress, status, timestamps, internal IDs, paths, tasks, logs, and source
   are never requested, and that the minimal handshake stays in the current
   browser tab and never reaches Relay storage.
3. **Prefer origin-checked browser handshakes to a resident helper.** The local
   dashboard posts names only to its exact Relay origin and only to the window
   it opened. The billing page accepts messages only from `window.opener`, a
   loopback origin, and a matching request ID with an allowlisted payload.
4. **Return through the loopback fragment.** The billing page opens the local
   dashboard with the one-time code and selected board name in the fragment;
   the local page consumes it on load or `hashchange`, clears it immediately,
   opens Share, and preselects the board.
5. **History rewrites must preserve unknown fragments.** Dashboard query and
   language updates now retain `window.location.hash`; otherwise the local
   connection command disappears before the Share module can consume it.
6. **Privacy promises need header and identifier audits.** A local-to-hosted
   flow must set `Referrer-Policy: no-referrer`, and projected labels must not
   silently fall back to internal IDs when a user-facing name is missing.

### Where lessons live

- Billing body and privacy disclosure: `relay/assets/billing/index.html`,
  `app.js`, `styles.css`.
- Account popover boundary: `relay/assets/shared/account.js`.
- Local handshake: `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`,
  `share-dashboard.html`, `i18n.js`, and `app.js`.
- Regression: `browser-tests/relay-billing.spec.mjs`,
  `browser-tests/share-dashboard.spec.mjs`, `relay/test/server.test.mjs`.
- Spec and ticket: `SPEC.md`, `docs/tickets/T59-local-board-handshake.md`.
- Release: `docs/releases/v2.6.4.md`.
- Verification: 228/228 local tests, 72/72 Relay tests, 26/26 browser tests,
  guarded FluentTalk acceptance, 61.1 MB idle RSS, 118.8 ms median
  `workflow inspect`, and a 73-file, 0.76 MB npm package.

## 2026-12-20 — v2.6.5 Local Share Dialog Copy Cleanup

### Durable lessons

1. **Remove labels that do not help the current decision.** The local Share
   connection card no longer repeats “Sharing email / Connect sharing email”;
   the privacy explanation and billing action carry the whole message.
2. **Do not teach a flow twice.** The three-step connection guide duplicated
   the visible billing link, manual fallback label, and in-page privacy text, so
   the module and its CSS were removed.
3. **Use action language in tabs and fallbacks.** The first tab is **Create
   link**, and the manual fallback is **Use a connection code to create a link**,
   matching what the user is trying to produce.

### Where lessons live

- Share dialog markup: `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`.
- Copy: `skills/gantt-dashboard/assets/dashboard/i18n.js`.
- Styling: `skills/gantt-dashboard/assets/dashboard/styles.css`.
- Regression: `browser-tests/share-dashboard.spec.mjs`.
- Release: `docs/releases/v2.6.5.md`.
- Verification: 228/228 local tests, 72/72 Relay tests, 26/26 browser tests,
  guarded FluentTalk acceptance, 61.1 MB idle RSS, 119.6 ms median
  `workflow inspect`, and a 73-file, 0.76 MB npm package.

## 2026-12-20 — v2.6.6 Local Email-Code Sign-In

### Durable lessons

1. **Put authentication where the user takes the action.** Creating a local
   share link should not require leaving the local dialog for billing first.
   Email-code sign-in now lives directly on **Create link**, while plans and
   quota remain in the billing account.
2. **Explain both local and cross-device paths together.** The sign-in module
   states that verification enables local link creation and that another
   computer can use a one-time connection code obtained from the signed-in
   account.
3. **Proxy authentication without exposing the long-lived session.** The local
   server completes Relay verification, extracts the HttpOnly session cookie,
   stores it only in local application data, and returns only connected
   identity to the browser.
4. **Keep one canonical commercial surface.** Removing the duplicate quota page
   from the Share dialog keeps link creation focused and leaves plans, quota,
   account status, and billing management on `seekskills.online/billing/`.
5. **Test recovery, not only success.** Browser coverage verifies invalid-code
   recovery, successful email-code sign-in, sign-out, manual connection-code
   fallback, and local-board handoff in one flow.
6. **Authenticate before exposing operational controls.** The **订阅额度**
   page shows no local boards, plans, or payment until email sign-in succeeds;
   an existing session enters directly.
7. **Order the signed-in page by daily use.** Local boards stay above
   plan/recharge. Each board exposes a credit-gated direct return plus a
   one-time-code return, while the account popover owns cross-device code
   generation and copy.
8. **Do not bypass local consent.** Billing can route back to a local board,
   but share creation still stops at the local disclosure preview and explicit
   confirmation.
9. **Remove repeated homepage narratives.** The homepage now has one primary
   install CTA, three outcome points, three workflow steps, static quota plans,
   and one shared subscription CTA; duplicate capability and final CTA sections
   were removed.

### Where lessons live

- Local email sign-in proxy and session boundary:
  `skills/gantt-dashboard/scripts/lib/share-relay-client.mjs`,
  `share-service.mjs`, `server.mjs`.
- Share dialog UI and copy:
  `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`,
  `share-dashboard.js`, `i18n.js`, `styles.css`.
- Regression:
  `test/share-server.test.mjs`,
  `browser-tests/share-dashboard.spec.mjs`,
  `relay/test/server.test.mjs`,
  `browser-tests/relay-billing.spec.mjs`,
  `browser-tests/relay-site.spec.mjs`.
- Public subscription-quota UI:
  `relay/assets/billing/index.html`, `app.js`, `styles.css`,
  `relay/assets/shared/account.js`, `chrome.css`,
  `relay/assets/site/index.html`, `styles.css`.
- Spec and tickets: `SPEC.md`,
  `docs/tickets/T60-local-email-code-sign-in.md`,
  `docs/tickets/T61-billing-login-first-dashboard.md`.
- Release: `docs/releases/v2.6.6.md`.
- Verification: 229 local tests (228 passed, 1 guarded skip), guarded
  FluentTalk acceptance passed, 72 Relay tests, 28 browser tests, 60.9 MB
  idle RSS, 117.9 ms median `workflow inspect`, and
  a 73-file, 0.76 MB npm package.

## 2026-12-20 — v2.6.7 Browser Email-Session Sync

### Durable lessons

1. **Reuse browser login without exposing its cookie.** The local Share panel
   cannot read `seekskills.online` cookies. A short-lived Relay popup checks
   the existing top-level browser session and returns only a one-time local
   connection code.
2. **Keep local routing metadata in the fragment.** The popup receives the
   exact loopback origin and random nonce through the URL fragment, so they do
   not enter HTTP request logs. It posts the code only to that exact origin.
3. **Keep long-lived secrets server-side.** The local server still exchanges
   the one-time code and stores the resulting 30-day session in local
   application data; browser output only sees connected state.
4. **Signed-out is not an error.** If the Relay popup has no browser session,
   it closes quietly and leaves the OTP form available. Popup blocking or
   network failure follows the same fallback.
5. **Prefer an existing page's hash mode over a new backend route.** The sync
   popup runs through `/billing/#gd-session-sync=1`, so production deployment
   updates static assets without a Relay service restart or database change.
6. **Open auth popups inside the click gesture.** Pre-open the popup before
   awaiting local overview data, then navigate it to Relay after the check.
   Deferring `window.open` until after an async request lets browser popup
   blockers reject an otherwise expected sync flow.
7. **Do not navigate a pre-opened popup with `location.replace`.** An
   `about:blank` popup inherits the loopback opener origin, so ordinary
   navigation can send that origin in `Referer`. Use a same-document anchor
   with `rel="noreferrer"` to keep loopback routing metadata in the fragment
   and out of HTTP headers while retaining the opener for the exact-origin
   reply.

### Where lessons live

- Local sync trigger and exact-origin message handling:
  `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`,
  `i18n.js`.
- Relay sync mode:
  `relay/assets/billing/app.js`, `styles.css`.
- Regression:
  `browser-tests/relay-billing.spec.mjs`,
  `browser-tests/share-dashboard.spec.mjs`.
- Spec and ticket: `SPEC.md`,
  `docs/tickets/T62-browser-session-sync.md`.
- Release: `docs/releases/v2.6.7.md`.
- Verification: 229 local tests (228 passed, 1 guarded skip), guarded
  FluentTalk acceptance passed, 72 Relay tests, 31 browser tests, 61.0 MB idle
  RSS, 117.1 ms median `workflow inspect`, a 73-file 0.76 MB npm package, and
  production static-asset smoke verification.

## 2026-12-20 — v2.6.8 Fifty Active Tasks

### Durable lessons

1. **Keep the concurrency limit in one domain constant.** `MAX_ACTIVE_TASKS`
   drives CLI validation, command mutations, plan merges, external-log
   rejection, snapshot status, and legacy warnings. Raise that constant once;
   never duplicate a new numeric limit into individual call sites.
2. **Separate task concurrency from unrelated fives.** The subscription still
   allows five active share links, and the billing handshake still displays at
   most five local board names. Only per-goal `in_progress` task concurrency
   changed to 50.
3. **Update tests at the boundary, not merely the happy path.** The suite now
   proves 50 active tasks succeed and that the 51st is rejected by
   `init --plan`, `update`, `add task`, `plan merge`, and log sync.

### Where lessons live

- Domain rule: `skills/gantt-dashboard/scripts/lib/planner.mjs`.
- Agent and user guidance: `skills/gantt-dashboard/scripts/lib/adapter.mjs`,
  `skills/gantt-dashboard/SKILL.md`, `README.md`, `README.zh-CN.md`.
- Specification: `SPEC.md`, `docs/tickets/T63-fifty-active-tasks.md`.
- Regression: `test/agent-onboarding.test.mjs`,
  `test/adapters.test.mjs`, `test/packaging.test.mjs`,
  `test/recipes-privacy.test.mjs`.
- Recipe: `recipes/fifty-parallel-tasks.md`,
  `recipes/assets/fifty-parallel-tasks.png`.
- Release: `docs/releases/v2.6.8.md`.
- Verification: 229 local tests (228 passed, 1 guarded skip), guarded
  FluentTalk acceptance passed, 72 Relay tests, 31 browser tests, 60.9 MB idle
  RSS, 126.0 ms median `workflow inspect`, and a 73-file 0.76 MB npm package.

## 2026-12-20 — v2.6.9 Latest Share Link per Goal

### Durable lessons

1. **Enforce latest-link ownership on Relay, not only in the browser.** Local
   state can guide migration hints, but another device or session must not
   bypass the one-active-link-per-goal invariant.
2. **Match goals with opaque stable bindings.** Derive a SHA-256 binding key
   from stable project identity plus goal id so Relay can compare links without
   receiving names, paths, scope, tasks, progress, or content.
3. **Revoke whole overlapping links.** A new multi-goal link supersedes every
   older active link that shares any selected goal. The old viewer link must
   fail closed as a complete link, not silently drop one goal.
4. **Check capacity after supersession, then release old reservations.** A
   replacement must work at the active-link cap; supersession releases slots
   but never refunds consumed creation credits.
5. **Keep account boundaries explicit.** Goal keys and local supersession hints
   are scoped by sharing-email account, so another customer cannot invalidate
   links by reusing the same goal id.

### Where lessons live

- Relay storage and atomic supersession: `relay/lib/share-store.mjs`,
  `relay/lib/server.mjs`.
- Capacity accounting: `relay/lib/billing-service.mjs`.
- Local opaque binding and sharer state: `share-snapshot.mjs`,
  `share-service.mjs`, `share-relay-client.mjs`.
- User disclosure: `share-dashboard.html`, `share-dashboard.js`, `i18n.js`.
- Specification and ticket: `SPEC.md`,
  `docs/tickets/T64-latest-share-per-goal.md`.
- Release: `docs/releases/v2.6.9.md`.
- Verification: 231 local tests (230 passed, 1 guarded skip), guarded
  FluentTalk acceptance passed, 73 Relay tests, 31 browser tests, 60.6 MB idle
  RSS, 119.7 ms median `workflow inspect`, and a 73-file 0.76 MB npm package.

## 2026-12-20 — v2.6.10 One Goal per Share Link

### Durable lessons

1. **Model quota in user concepts, not storage columns.** The existing
   `activeLinkLimit` field remains unchanged, but the product now explains it
   as active share targets: five targets with one link each. This avoids a
   migration while keeping pricing and UI copy truthful.
2. **Enforce the invariant at every boundary.** Local policy, Share radio UI,
   CLI parsing, and Relay binding validation all reject multiple goals per
   link. A UI-only restriction would not protect older clients or direct API
   calls.
3. **Keep legacy reads narrow.** Stored local records with multiple old goal
   ids remain deserializable to prevent upgrade corruption, while new links
   and sync previews use the single-goal rule. Legacy status and sync paths
   give a revoke-and-recreate action. Relay rejects new multi-key requests and
   continues to use opaque binding keys for supersession.
4. **Prove target isolation in the browser.** Updating an unrelated goal must
   not mark the shared goal as sync pending. The regression now checks this
   before updating the selected goal.
5. **Fix adjacent stale task-limit copy in the same documentation pass.** The
   Skill safety and troubleshooting text still said "sixth" instead of the
   51st active task; keeping task concurrency and share-target limits separate
   prevents future confusion.

### Where lessons live

- Domain validation: `skills/gantt-dashboard/scripts/lib/share-policy.mjs`.
- CLI compatibility: `skills/gantt-dashboard/scripts/lib/cli.mjs`.
- Share UI: `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`,
  `i18n.js`, `share-dashboard.html`.
- Relay validation: `relay/lib/share-store.mjs`, `relay/lib/server.mjs`.
- Public quota copy: `relay/assets/billing/index.html`,
  `relay/assets/site/index.html`, `relay/assets/shared/account.js`.
- Specification and ticket: `SPEC.md`,
  `docs/tickets/T65-one-goal-per-link.md`.
- Release: `docs/releases/v2.6.10.md`.
- Verification: 232 local tests (231 passed, 1 guarded skip), guarded
  FluentTalk acceptance passed, 73 Relay tests, 31 browser tests, 61.0 MB idle
  RSS, 120.5 ms median `workflow inspect`, and a 73-file 0.77 MB npm package.

## 2026-12-20 — v2.7.0 Quota Namespace and Local Bridge

### Durable lessons

1. **Strict CSP must name the loopback bridge explicitly.** The quota page's
   `connect-src 'self'` blocked the paired `http://127.0.0.1:4277` bridge even
   though CORS and Origin checks passed. Browser tests caught the gap only when
   the real page loaded; add the exact loopback origin and keep it narrow.
2. **An empty target list still needs a retry control.** Hiding refresh after a
   legitimate empty response traps a user after token rotation or later target
   changes. Keep retry visible for offline, unpaired, and empty states.
3. **Pairing state is independent from Relay sign-in.** A successful local
   pairing token should remain stored while the user signs out of the Relay;
   only `401`/`403` from the bridge clears it. Clearing on sign-out would force
   unnecessary re-pairing.
4. **Migration docs must distinguish current names from historical names.**
   Describe old `/billing/` paths as redirects or migration inputs, never as
   active surfaces; keep old database table names only in the migration
   adapter and migration tests.
5. **Account controls need a visual hierarchy, not more cards.** Put identity
   and quota first, make **Bills** the primary navigation, and collapse
   secondary one-time-code and created-link management by default.

### Where lessons live

- Quota namespace and redirects: `relay/lib/server.mjs`,
  `relay/lib/quota-service.mjs`, `relay/lib/quota-plans.mjs`.
- Local bridge and LRU: `skills/gantt-dashboard/scripts/lib/local-quota-bridge.mjs`,
  `skills/gantt-dashboard/scripts/lib/local-bridge-store.mjs`.
- Quota page and account UI: `relay/assets/quota/app.js`,
  `relay/assets/shared/account.js`, `relay/assets/shared/chrome.css`.
- Bills, refunds, and feedback: `relay/assets/quota/bills.*`,
  `relay/assets/quota/bill-refund.*`, `relay/assets/shared/feedback.js`.
- Regression and acceptance: `test/local-quota-bridge.test.mjs`,
  `browser-tests/relay-quota.spec.mjs`,
  `browser-tests/share-dashboard.spec.mjs`.
- Specification and tickets: `SPEC.md`, `docs/tickets/T66-*` through `T70-*`.
- Release: `docs/releases/v2.7.0.md`.
- Verification: 235 local tests (234 passed, 1 guarded skip), guarded
  FluentTalk acceptance passed, 76 Relay tests, 33 browser tests, 61.3 MB idle
  RSS, 119.6 ms median `workflow inspect`, and a 75-file 0.78 MB npm package.

## 2026-12-20 — v2.7.1 Default Quota-page Project Inclusion

### Durable lessons

1. **Do not turn an automatic local default into a consent checkbox.** The
   quota page already requires an explicit browser pairing with a one-time
   code. A second project-level checkbox created a redundant decision; active,
   confirmed goals should enroll automatically.
2. **Backfill legacy installs at the server boundary under the same lock.**
   Existing projects may have no project record in the bridge cache. The
   idempotent ensure step runs when the dashboard server starts, and its
   existence check plus write share one bridge-state lock so it cannot
   overwrite a concurrent CLI disable.
3. **Version state when absence changes meaning.** Schema version 2 stores an
   optional `enabled: false` override; schema 1 migrates through a narrow
   reader adapter. Older v2.7.0 readers reject schema 2 and fail closed instead
   of silently exposing a disabled project.
4. **Isolate tests from the user's live bridge port.** Share-panel browser
   tests that start their own server must pass `bridgePort: 0`; otherwise a
   developer's running dashboard on `4277` makes the test nondeterministic.
5. **Do not hide a real-project gate failure.** The guarded FluentTalk copy
   remained read-only but stopped at its existing failing-test evidence. Keep
   that result visible; the release code passed all deterministic suites and
   did not weaken the workflow gate.

### Where lessons live

- Default enrollment and explicit CLI override:
  `skills/gantt-dashboard/scripts/lib/local-bridge-store.mjs`,
  `skills/gantt-dashboard/scripts/lib/server.mjs`.
- Share dialog: `skills/gantt-dashboard/assets/dashboard/share-dashboard.*`,
  `skills/gantt-dashboard/assets/dashboard/i18n.js`.
- Regression coverage: `test/local-bridge-store.test.mjs`,
  `browser-tests/share-dashboard.spec.mjs`.
- Specification and ticket: `SPEC.md`,
  `docs/tickets/T71-default-quota-project.md`.
- Release: `docs/releases/v2.7.1.md`.
- Verification: 235 local tests (234 passed, 1 guarded skip), 76 Relay tests,
  33 browser tests, 26.4 MB idle RSS, 116.5 ms median `workflow inspect`, and
  a 75-file 0.78 MB npm package.

## 2026-12-20 — v2.7.2 Shared Local Bridge Reuse

### Durable lessons

1. **Port ownership is not bridge availability.** A second dashboard cannot
   bind fixed port `4277`, but the first dashboard's bridge is still the
   singleton that the browser must use. Treating the second process's
   `EADDRINUSE` as "bridge unavailable" broke reconnect when multiple
   dashboards were open.
2. **Verify shared services before reusing them.** A bounded loopback health
   probe must match the exact service marker and trusted Origin. Any unrelated
   process on `4277` still fails closed.
3. **Probe only on user intent and allow takeover.** Reconnect can probe the
   existing bridge or retry ownership if the old owner exited. No polling
   timer, resident daemon, or background network activity is added.
4. **Test the two-server shape directly.** The regression starts a primary
   bridge on an ephemeral port, starts a secondary dashboard with the same
   bridge port, requests a pairing code from the secondary, and exchanges it
   through the primary bridge.

### Where lessons live

- Loopback health probe: `skills/gantt-dashboard/scripts/lib/local-quota-bridge.mjs`.
- Shared bridge selection and takeover: `skills/gantt-dashboard/scripts/lib/server.mjs`.
- Regression coverage: `test/local-quota-bridge.test.mjs`,
  `test/share-server.test.mjs`.
- Specification and ticket: `SPEC.md`,
  `docs/tickets/T72-shared-local-bridge-reuse.md`.
- Release: `docs/releases/v2.7.2.md`.
- Verification: 236 local tests (235 passed, 1 guarded skip), 76 Relay tests,
  33 browser tests, 28.3 MB idle RSS, 113.0 ms median `workflow inspect`, and
  a 75-file 0.78 MB npm package.

## 2026-12-20 — v2.7.3 Simplified Share Dialog

### Durable lessons

1. **Remove duplicate surfaces without deleting the secret-retrieval path.**
   The local dialog no longer carries a quota card or sharer-management list,
   but creation still needs one compact result so the user can reveal and copy
   the new full link and passcode before leaving the page.
2. **Separate local secrets from cloud management.** The full share key must
   remain on the owner computer and in the URL fragment, so the quota page can
   manage lifecycle metadata but cannot become the key-recovery view. Keep a
   single local latest-link result and make Cloud link the management entry.
3. **Pre-open a popup before async pairing.** Requesting a pairing code is
   asynchronous. Opening a blank window during the click preserves browser
   user activation before the quota URL is known.
4. **Test the visual hierarchy, not only absence.** The regression checks
   disclosure → Cloud link → sign-in order, right alignment, removed DOM,
   masked latest-link controls, copy behavior, pairing, and three responsive
   widths.

### Where lessons live

- Share dialog assets:
  `skills/gantt-dashboard/assets/dashboard/share-dashboard.*`,
  `skills/gantt-dashboard/assets/dashboard/i18n.js`,
  `skills/gantt-dashboard/assets/dashboard/styles.css`.
- Browser guardrails: `browser-tests/share-dashboard.spec.mjs`.
- Specification and ticket: `SPEC.md`,
  `docs/tickets/T73-simplify-share-dialog.md`.
- Release: `docs/releases/v2.7.3.md`.
- Verification: 236 local tests (235 passed, 1 guarded skip), 76 Relay tests,
  33 browser tests, guarded FluentTalk acceptance passed, 30.1 MB idle RSS,
  113.0 ms median `workflow inspect`, and a 75-file 0.77 MB npm package.

## 2026-12-20 — v2.7.4 Browser CI Stability

### Durable lessons

1. **Do not make race tests depend on pointer hover.** In a slow Linux runner,
   scrolling a tall account popover can trigger pointer leave and close it
   before logout. Focus/click keeps ownership inside the menu and tests the
   same sign-out race without layout timing sensitivity.
2. **Assert transient notices immediately.** A six-second notification can
   expire before several slower DOM checks finish on CI. Poll for the notice
   directly after navigation/dialog open, then verify slower layout details.
3. **Keep failed public tags immutable.** After `v2.7.3` was pushed and its
   release pipeline failed, publish a follow-up patch (`v2.7.4`) rather than
   moving the public tag.

### Where lessons live

- Browser guardrails: `browser-tests/relay-quota.spec.mjs`,
  `browser-tests/share-dashboard.spec.mjs`.
- Ticket: `docs/tickets/T74-v2.7.4-ci-stability.md`.
- Release: `docs/releases/v2.7.4.md`.
- Verification: local/Relay/browser suites, guarded FluentTalk acceptance,
  GitHub Actions, GitHub Release, and npm `2.7.4`.

## 2026-12-20 — V3.0.0 Experience, Documentation, and Package Quality

### Durable lessons

1. **Fix information order before shrinking cards.** The first-viewport goal
   became stable only after KPI cards moved below tasks and workflow/quick
   actions moved after the board. CSS compression alone could not make the
   first task reliably visible.
2. **Test the rendered first task, not the first DOM match.** Collapsed stage
   descendants still have layout boxes in browser measurements. Visibility
   checks must exclude closed `<details>` ancestors and assert the complete row
   bottom against the viewport.
3. **Restore focus by stable identity after live replacement.** A live update
   can replace the task trigger before its dialog closes. Focus restoration
   must resolve the current node by task id and fall back to the task view tab.
4. **Measure the packed package, not just source totals.** Four unreferenced
   root WebP files accounted for nearly all safe package reduction. A test that
   invokes `npm pack --dry-run` with an isolated cache now locks the real
   0.60 MB / 1.80 MB budgets.
5. **Do not kill a user's fixed-port bridge to make a browser suite pass.**
   An active dashboard on `127.0.0.1:4277` owns real pairing state. Local
   verification excludes only those two fixed-port cases; clean CI verifies
   the complete browser suite.
6. **README entry and reference responsibilities differ.** First-time users
   need outcome, demo, install, and privacy; command and release detail belong
   in linked reference documents with bilingual mirror and link tests.

### Where lessons live

- Product and acceptance contract: `SPEC.md` section 10.
- Tickets: `docs/tickets/T75-local-dashboard-experience.md` through
  `docs/tickets/T78-code-and-package-slimming.md`.
- Rendered layout and focus guardrails: `browser-tests/dashboard.spec.mjs`.
- Package budget and stale-asset guardrails: `test/package-size.test.mjs`,
  `test/packaging.test.mjs`.
- Public-surface token guardrails: `test/v3-surfaces.test.mjs`.
- Bilingual entry points: `README.md`, `README.zh-CN.md`,
  `docs/reference/commands*.md`, `docs/reference/operations*.md`.
- Release record: `docs/releases/v3.0.0.md`.

## 2026-12-20 — v3.0.1 README Competitive Context

### Durable lessons

1. **Compare adjacent jobs, not just matching nouns.** No high-attention Agent
   Skill directly duplicated Gantt Dashboard's evidence-driven progress board.
   Comparing planning, PM, and execution Skills still makes the product's
   position clear when each comparison names the different job.
2. **State competitor strengths before your own advantages.** Credibility
   improves when the comparison explains what Superpowers, Addy Osmani, PM
   Skills, Alireza Rezvani, and CCPM genuinely do better.
3. **Keep popularity out of durable docs.** High attention is a selection
   criterion, but mutable star counts age quickly. Link official repositories
   and let readers inspect current signals.
4. **Name your own gaps in public.** Team permissions, external trackers,
   engineering orchestration breadth, ecosystem size, and forecast prerequisites
   are explicit limitations, not hidden footnotes.

### Where lessons live

- Bilingual comparison sections: `README.md`, `README.zh-CN.md`.
- Documentation guardrails: `test/packaging.test.mjs`.
- Ticket: `docs/tickets/T79-readme-competitive-context.md`.
- Release: `docs/releases/v3.0.1.md`.

## 2026-12-20 — v3.0.2 Self-Comparison Row

### Durable lessons

1. **A comparison table must make room for the product itself.** Columns named
   “where Gantt is behind” cannot cleanly hold a Gantt Dashboard row.
2. **Use product-agnostic comparison fields.** Primary strength, best-fit
   scenario, and limitation work for every row and preserve a fair tone.
3. **Order can express positioning.** Gantt Dashboard stays last, after the
   adjacent products being learned from, with its own strengths and limits
   shown in the same format.

### Where lessons live

- Bilingual tables: `README.md`, `README.zh-CN.md`.
- Guardrail: `test/packaging.test.mjs`.
- Ticket: `docs/tickets/T80-comparison-self-row.md`.
- Release: `docs/releases/v3.0.2.md`.

## 2026-12-27 — v3.0.3 Governance Release

### Durable lessons

1. **Policy wording can be part of a runnable contract.** Backup-policy edits
   must keep required runbook phrases or update the matching test in the same
   change.
2. **Re-measure release evidence after the version sync.** Test counts, RSS,
   inspection latency, package size, and README claims are versioned evidence.
3. **Do not stop a user's live dashboard to satisfy a fixed-port test.** Record
   the local conflict and use the clean CI runner for the full browser gate.

### Where lessons live

- Bilingual evidence: `README.md`, `README.zh-CN.md`.
- Evidence guardrail: `test/packaging.test.mjs`.
- Runbook contract: `relay/README.md`, `relay/test/deploy-config.test.mjs`.
- Ticket: `docs/tickets/T81-v3.0.3-release.md`.
- Release: `docs/releases/v3.0.3.md` and `docs/releases/v3.0.3-retro.md`.

## v3.0.4 — OIDC production delivery automation

- Real ECS deployments must wait for systemd activation, keep release directories traversable, and avoid symlink-sensitive Node entrypoint checks.
- Prefer a fixed Cloud Assistant command addressed only by service-generated InvokeId; keep release parameters in an OSS request object instead of shell substitution.
- Preserve real failure/compensation evidence and distinguish staging rehearsal from production cutover.

## v3.0.5 — production request bucket propagation

- Integrate deployment-helper fixes onto current `main` before releasing; an older worktree tip can carry stale test fixtures without changing the intended diff.
- Keep the allowlisted OSS release bucket attached to the InvokeId-addressed request through the fixed host entry.
- Treat the Node, Relay, documentation, and clean-runner browser gates as release evidence for this patch.

## 2026-12-27 — v3.1.0 Non-invasive Store and Self-Organization

- Lazy-load migration and dashboard decision modules so inactive organization
  code does not inflate the idle server RSS.
- Treat empty runtime directories as disposable, not ownership candidates;
  only strict store signatures or explicit ownership markers justify movement.
- Keep automatic legacy migration transactional with a recovery backup, and
  leave every ambiguous historical file to one explicit user review.
- Verify Git-green behavior in a real repository and keep explicit exports and
  `--project` installation outside organizer scope.

Where lessons live: `docs/adr/0003-non-invasive-tracking-store.md`,
`docs/tickets/T87-organization-dashboard-and-release.md`,
`docs/releases/v3.1.0.md`, `docs/releases/v3.1.0-retro.md`, and the bilingual
README evidence tables.

## 2026-12-27 — v3.1.1 v1 GOAL Migration Repair

- Preserve the source goal schema version when organization rewrites metadata;
  do not silently upgrade a v1 content hash reference.
- When migration changes an on-disk representation, add a repair check for
  stores already processed by the buggy version.
- Validate real legacy fixtures at the semantic level, not only file movement
  and hashes; `goalState.status` must stay confirmed.
- Preserve unresolved candidates across version rescans and re-detect residual
  entries in a partially migrated legacy directory.

Where lessons live: `docs/tickets/T88-v1-goal-migration.md`,
`docs/releases/v3.1.1.md`, `docs/releases/v3.1.1-retro.md`, and the
organization-migration regression tests.

## 2026-12-29 — v3.1.2 Preserve Dashboard URL Across Upgrade

- Stopping a live process is not enough during migration; preserve any URL
  already shown to the user and restart the upgraded dashboard on that port.
- Restart only healthy owned servers during normal use, after migration and
  report persistence complete; skip explicit stop/serve commands.
- Cover process lifecycle with a real child-server integration test, not only
  registry/state unit tests.

Where lessons live: `docs/tickets/T90-preserve-dashboard-port.md`,
`docs/releases/v3.1.2.md`, `docs/releases/v3.1.2-retro.md`, and
`test/organization-restart.test.mjs`.

## 2026-12-30 — v4.0.0 Two-Line Progress Wall

- Keep local active-goal capacity separate from sharing quotas and the local bridge LRU.
- Grandfather legacy over-limit goals and tasks without deleting data; block only new growth.
- Share one loopback snapshot/action API across PWA and harness adapters instead of duplicating state.

Where lessons live: `SPEC.md` section 11, `docs/releases/v4.0.0.md`, `docs/releases/v4.0.0-retro.md`, `test/v4-wall-limits.test.mjs`, and `test/v4-entry-shells.test.mjs`.

## 2026-12-30 — v4.0.1 Two-Line Layout and Wall Lifecycle

- Verify the rendered geometry, not only the snapshot `lines` field.
- Isolate browser tests from the real application-data wall registry.
- Treat long real project names and narrow side panels as first-class browser acceptance cases.

Where lessons live: `docs/releases/v4.0.1.md`, `docs/releases/v4.0.1-retro.md`, and `browser-tests/wall.spec.mjs`.

## 2026-12-30 — v4.0.2 Adapter Distribution Validation

- Validate packaged adapters with their real CLIs/runtimes: `code --install-extension`, full Chromium extension loading, and signed `.app` launch.
- Keep marketplace publication, Developer ID notarization, and cross-platform native overlays as explicit external rollout gates.

Where lessons live: `docs/releases/v4.0.2.md`, `docs/releases/v4.0.2-retro.md`, and `skills/gantt-dashboard/integrations/`.

## 2026-12-30 — v4.0.3 Empty Second Clothesline Visibility

- Treat empty line chrome as data-dependent UI; hide only the unused second rope while preserving the first rope as the wall frame.

Where lessons live: `docs/releases/v4.0.3.md`, `docs/releases/v4.0.3-retro.md`, and `browser-tests/wall.spec.mjs`.

## 2026-12-30 — v4.0.4 Preview Drawer Typography

- Design with real long confirmed goals, not only short synthetic titles; reserved display type only for short labels.

Where lessons live: `docs/releases/v4.0.4.md`, `docs/releases/v4.0.4-retro.md`, and `browser-tests/wall.spec.mjs`.

## 2026-12-30 — v4.0.5 Illustrated Garments and Rope Gravity

- Judge illustration by silhouette, material shading and detail, not just a coloured garment path.
- Model rope load and peg alignment physically; never fake hanging weight with a fixed curve.
- Persist deduplicated appearance so real goals do not repeat identical fabric types in the first six.

Where lessons live: `docs/releases/v4.0.5.md`, `docs/releases/v4.0.5-retro.md`, `skills/gantt-dashboard/assets/wall/index.html`, and `test/v4-wall-limits.test.mjs`.
