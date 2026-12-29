# T87 — Organization review UI, documentation, and release

## Scope

- Add the one-time local dashboard organization review panel with per-candidate
  selection, accept, and reject actions.
- Add localhost-only `GET /api/organization` and
  `POST /api/organization/decide` endpoints with owner-header validation and
  project-lock concurrency protection.
- Keep candidate paths and decisions out of shared snapshots and exports.
- Update README/README.zh-CN, SPEC, SKILL, engineering rules, module map,
  ADRs, operations docs, release notes, and Retro.
- Bump to the next minor release, regenerate recipe/demo assets required by
  the UI change, run all gates, merge, tag, publish, and verify npm latest.

## Dependencies

- T86.

## Preserved behavior

- Shared/offline exports never expose local organization data.
- Explicit exports and project installation remain outside organizer scope.
- Package tradeoff: the packaged organizer and review UI raise the unpacked
  budget ceiling from 1.80 MB to 1.90 MB; no runtime dependency or resident
  process is added, and organization modules load lazily.
- Existing dashboard interactions and responsive widths remain intact.

## Affected modules

- `server.mjs`
- `assets/dashboard/index.html`, `app.js`, `i18n.js`, `styles.css`
- `test/*organization*`, server tests, `browser-tests/*`
- `README*`, `SPEC.md`, `skills/gantt-dashboard/SKILL.md`, docs, release files

## Acceptance tests

- `GET /api/organization` rejects non-loopback/cross-origin access and returns
  the stored report only to the local owner interface.
- `POST /api/organization/decide` requires the local owner header, validates
  candidate IDs and current files, serializes concurrent calls, and updates
  the report.
- Dashboard shows pending candidates once, offers per-item accept/reject,
  updates after decisions, remains keyboard accessible, and has no overflow at
  375 / 390 / 768 / 1120 / 1440 px.
- Offline HTML, PNG, PDF, PPTX, and shared encrypted viewer payloads contain no
  organization candidate path or decision data.
- `npm test`, Node 24 `npm run test:relay`, `npm run test:browser`,
  `node scripts/check-agent-docs.mjs`, Skill validation, packaging, version,
  GitHub Actions, tag/release, and npm Trusted Publishing checks pass.

## Risk

Door: one-way

Blast radius: local browser mutation endpoint, public docs/release metadata,
and historical file decisions.

Rollback: disable the endpoint and UI, revert the release commit, and retain
the organization report/backups so no accepted or rejected decision is lost.

Required approver: user approved dashboard plus Agent/CLI reporting, the
`Gantt Dashboard/` location, and the release-sync workflow.
