# Repository Rules

## Architecture

- `skills/gantt-dashboard/` must remain self-contained and portable to
  `~/.agents/skills`, `~/.codex/skills`, and `~/.claude/skills`.
- Runtime code uses Node.js 20+ and no npm runtime dependencies. Browser
  libraries are pinned and vendored with their licenses under
  `assets/dashboard/vendor/`.
- Keep domain logic in `scripts/lib/` pure and testable. The CLI/workspace layer
  orchestrates; the browser layer owns only presentation and local exports.

## Branding

- Write the user-facing product and Skill display name as **Gantt Dashboard**.
- Use `gantt-dashboard` for the Skill folder, package name, repository slug,
  installed link name, adapter marker, and invocation slug.
- Keep `<projectHome>/Gantt Dashboard/` as the self-ignored tracking data
  directory. New writes never target `.gantt-dashboard/`; legacy migration is
  handled only by the strict organization module.

## Safety and privacy

- Keep runtime local by default: bind `127.0.0.1`, make no external requests,
  and do not add CDN assets or telemetry. Allowed outbound paths are:
  an explicit user-initiated email verification-code request to the configured
  Relay that sends only the email address and verification code; an explicit
  Share-panel session-sync popup to the configured Relay that exchanges only a
  one-time local connection code and no project data; and an
  explicit Owner-approved encrypted snapshot sync to the configured Relay
  while sharing is active. Email sign-in never sends project data.
- Shared snapshots use an allowlist, are E2E encrypted, and keep the key only
  in the URL fragment and local Owner store. No plaintext fallback. Agent
  output must never contain the share key, passcode, or complete secret link.
- Share supersession may send only domain-separated SHA-256 project-goal
  binding keys and validated local share-id hints. Never send goal names,
  paths, scope, tasks, progress, logs, or source content for matching.
- Progress mutations are evidence-gated. Ambiguous or unmatched agent items
  belong in `suggestions.json`, never directly in task state.
- Never commit real project logs, private state, or FluentTalk data. Public
  examples must stay synthetic.
- `install.sh` must preflight every destination before creating links and must
  only remove symlinks owned by the current checkout.

## Tests and documentation

- Run `npm test` (dependency-free local Skill suite on Node.js 20+). Run
  `npm run test:relay` separately on Node.js 24+ because Relay quota uses
  `node:sqlite`, which is unavailable on Node.js 20. Server tests bind
  ephemeral localhost ports.
- Add behavior tests under `test/` for every domain, CLI, server, or export
  change.
- DOM, event-listener, SSE, responsive, or offline-HTML interaction changes
  must also pass `npm run test:browser`. Playwright is development/CI-only and
  must never enter the published runtime package.
- When the dashboard UI changes, regenerate the six synthetic recipe
  screenshots with `npm run generate:recipes`. Keep `recipes/` and the
  generator out of the npm tarball.
- When UI, goal trajectory, or public discovery content changes, regenerate
  the deterministic two-goal `demo/index.html` with `npm run generate:demo`.
  Keep the demo synthetic; keep `demo/` and its generator out of the npm
  tarball.
- README dashboard previews stay local WebP assets, total at most 400,000
  bytes, and never use remote image URLs. Skill icons live once under
  `skills/gantt-dashboard/assets/`; do not ship duplicate root copies.
- Keep `README.md` all English except the top `简体中文` language-tab label. Mirror
  every README content change in the complete Chinese `README.zh-CN.md`; both
  files start with the two-way English/简体中文 language bar, and both README
  language variants stay within the npm package-size budget.
- `.github/workflows/test.yml` and `.github/workflows/publish.yml` must keep
  the browser regression gate; the npm publish job must depend on it and must
  be the only job with `id-token: write`.
- When the CLI, state schema, or user-facing dashboard changes, update
  `SPEC.md`, `README.md`, and `skills/gantt-dashboard/SKILL.md`.

## Iteration quality gates

Every feature and optimization must make the common path better on all three
axes, not trade one away silently:

- **User experience:** add at most one decision to an ambiguous action; keep
  unambiguous work zero-extra-step; make state, next action, and recovery
  visible; never switch goals, delete history, or change scope silently.
- **Performance:** keep the local runtime on demand and bounded; avoid new
  resident processes, hot-path full-history scans, duplicate polling, and
  cross-goal blocking. Inactive or archived goals must not consume recurring
  work.
- **Maintenance cost:** keep one canonical source for each catalog, rule, or
  projection; keep domain logic pure; preserve legacy compatibility through a
  narrow adapter; and prefer derived state over duplicated stored state.

When a tradeoff cannot satisfy all three, document the affected user or
engineering consequence and the reason in `SPEC.md` and the active ticket.

## GitHub release synchronization

This repository has a mandatory release-sync exception: every functional,
UI/UX, export, packaging, or documentation update must finish by updating the
GitHub project, not just the local checkout.

- Before declaring work complete, update the affected README examples,
  synthetic screenshots/assets, `SPEC.md`, `SKILL.md`, and package version.
- Commit and push `main`.
- Create/push the matching version tag and publish the GitHub Release with
  concise notes describing the change.
- Publishing a stable GitHub Release tagged `vX.Y.Z` must trigger
  `.github/workflows/publish.yml`, which verifies tag/package/Skill version
  equality, runs `npm test`, `npm run test:relay`, and
  `npm run test:browser`, and publishes npm through Trusted Publishing (OIDC).
- Never add `NPM_TOKEN`, `NODE_AUTH_TOKEN`, OTPs, or long-lived npm credentials
  to this repository's publish workflow.
- Verify GitHub Actions for the final pushed commit and report the result.
- If GitHub authentication or network access is unavailable, report the exact
  blocker and pending commits/tag/release; never silently leave GitHub stale.

## Verified evidence synchronization

The README `Verified evidence` table is a release-gated claim, not static
marketing copy.

- Every version bump must update `Verified in vX.Y.Z` to match `package.json`.
- Re-measure and refresh test counts, idle server RSS, real-project inspection
  latency, responsive widths, export coverage, harness coverage, and local
  real-project acceptance for the release.
- Keep public examples synthetic or anonymized; do not expose private project
  names, paths, logs, or progress in the table.
- `test/packaging.test.mjs` must fail when the README evidence version drifts
  from `package.json`.

