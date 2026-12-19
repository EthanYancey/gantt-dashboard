# T46 — V2.0.0 Deployment on ECS, Documentation, and Release

### Implementation progress

- Done: V2 package/Skill version `2.0.0`; bilingual README value/privacy and
  Verified evidence refresh; `relay/README.md`; expanded deployment runbook
  for TLS, backups/restore, monitoring, redaction, rollback, and production
  approval gates; local synthetic Relay/Owner/viewer/release tests and
  packaged Skill validation; canonical production host switched to the
  ICP-filed `https://seekskills.online`, with public home, plan/service, and
  billing routes plus the filing link on every public page. Measured on macOS
  arm64 + Node.js 26:
  60.6 MB idle server RSS, 119.0 ms median real-project read-only inspection,
  0.77 MB npm tarball / ~1.97 MB unpacked, 278 Node tests with one guarded
  private acceptance skipped by default (1/1 when enabled), and 15 browser
  regressions before the public storefront was added; the current storefront
  suite passes 18 browser tests.
- Pending: Alipay merchant credentials/configuration, GitHub `main`
  push/tag/Release, npm Trusted Publishing verification, and a separately
  approved synthetic production-chain write test with cleanup proof.
- Completed after the original V2.0.0 release: GitHub `main`, tag `v2.0.0`,
  GitHub Release, and npm Trusted Publishing passed. The Alipay web app
  (`2021007136605313`) was created, Computer Website Payment was approved and
  activated for merchant `2088702331414340`, and the merchant/app key files
  were deployed to ECS with `0600` permissions. The app was submitted for
  Alipay review; production-chain write testing remains separately gated.

## Scope

1. Add production deployment configs under `relay/deploy/`:
   Caddy HTTPS, systemd unit, SQLite path, environment template, backup and
   ciphertext purge runbook, health checks, and rollback steps.
2. Deploy to existing ECS at `101.201.208.170` and configure
   `seekskills.online` A record, HTTPS, security groups, and Node runtime.
3. Update `README.md`, `README.zh-CN.md`, `SKILL.md`, `SPEC.md`, and package/
   Skill versions to `2.0.0`.
4. Add production-readiness and release tests; run full Node/browser suites,
   Skill validation, and real Relay integration with synthetic project.
5. Release GitHub tag/Release `v2.0.0`, npm package, and verify Actions.
6. Production-chain write test requires separate explicit approval: exact
   domain, synthetic share payload, cleanup and verification.

## Non-goals

- No team roles or multi-person collaboration. Owner subscription billing and
  entitlements are required V2.0.0 scope under T47.
- No permanent share links or automatic sync/polling.
- No external managed database required for V2.0.0 MVP.

## Dependencies

- T42, T43, T44, T45, T47.
- User must confirm ECS/DNS access and approve production write/test payload
  before any production mutation.

## Affected modules

- New `relay/deploy/*`, `relay/README.md`
- `README.md`, `README.zh-CN.md`, `SPEC.md`, `SKILL.md`
- `package.json`, `package-lock.json`, `skills/gantt-dashboard/version.json`
- `.github/workflows/*` only if Relay tests require a separate job

## Acceptance tests

- Local Relay integration passes on clean Node runtime with synthetic data.
- Subscription entitlement gates new hosted link creation; monthly/annual
  five-active-link and 30/365 new-link quotas pass without metering existing
  link syncs, renewals, revocations, or passcode rotation.
- Full `npm test`, `npm run test:browser`, Skill validation, relay tests, and
  hardening tests pass before deploy.
- DNS resolves `seekskills.online` to ECS; HTTPS valid; security headers,
  rate limits, expiry/revoke/purge, and no-payload-logging verified.
- Production test uses synthetic goal/share with unique id, cleanup deletes
  authoritative DB rows, cache/static artifacts, and test share; no residue.
- README evidence version and package/Skill versions are `2.0.0`; Actions and
  npm release succeed or blocker is reported exactly.

## Risk

```text
Door: one-way
Blast radius: public ECS deployment, DNS, Relay data store, and npm v2 contract.
Rollback: stop/disable Relay systemd, remove DNS/service route, clean test rows,
  revert v2 commits or remain on local-only v1 behavior.
Required approver: user; separate explicit approval required before production
  deploy and before production-chain write test.
Verification evidence: pre-deploy gates, production smoke, cleanup proof,
  GitHub Actions, and fresh npm install.
```
