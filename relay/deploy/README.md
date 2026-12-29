# Gantt Dashboard Relay deployment

This directory contains the server-side deployment shape and transactional
host automation for `https://seekskills.online`. Stable GitHub Releases are
delivered through the approval-gated OIDC path described below; the bootstrap
steps first cover a new host's one-time prerequisites.

1. Install Node.js 24 and Caddy.
2. Create the `gantt-relay` system user and `/var/lib/gantt-relay` with mode
   `0700`.
3. Install the application checkout at `/opt/gantt-dashboard`.
4. Copy `relay.env.example` to `/etc/gantt-relay/relay.env`, replace values,
   and keep the file readable only by the service account.
   Generate `GANTT_QUOTA_CODE_SECRET` once with 32 random bytes encoded as
   base64url and keep it stable; changing it invalidates pending verification
   codes, sharer sessions, and local connection codes.
   Set `GANTT_REFUND_ALERT_EMAIL` to the operator address that should receive
   balance-insufficient refund queue alerts. Keep it in the server-only
   environment file, not in the repository or browser bundle.
5. Put payment and email secrets in root-owned `0600` files or the
   environment; never in the repository or browser bundle.
6. Install `gantt-relay.service` under `/etc/systemd/system/`, then run
   `systemctl daemon-reload && systemctl enable --now gantt-relay`.
7. Install `Caddyfile` and reload Caddy after DNS points
   `seekskills.online` to the ECS address.
8. Verify `GET /api/health` returns `{"ok":true}`, unauthenticated
   `/api/quota/account` returns `401`, and viewer responses include strict
   security headers.
   `GET /` serves the product homepage. `/quota/` is the **订阅额度** page:
   email sign-in comes first; a signed-in session reads up to five active,
   confirmed local target names through the paired `127.0.0.1:4277` bridge
   above the plan/recharge section; the shared account popover links to
   `/quota/bills/` and keeps connection-code and created-link actions
   collapsed. `/quota/bills/` and the login-protected per-order refund route
   use the same verified email; email receipt refund links remain no-login.
   `/pricing/`, `/billing/`, and `/billing/refund/<token>` redirect to their
   `/quota/` equivalents. Every public footer exposes **产品意见** with
   `514614690@qq.com`. Every public page displays the approved ICP filing link
   for `seekskills.online`.
9. Do not write production test data yet. A production-chain test requires
   explicit human approval naming the target, exact synthetic payload, and
   cleanup verification.

Create a SQLite online-backup or quiesced staging snapshot, encrypt it, and copy
it to an independent physical disk or cloud failure domain with separate
credentials. A same-host `/var/backups` copy is not a recovery backup. Record a
restore into an isolated target before relying on it; no completed drill is
recorded in this repository yet. Application rollback never restores or
overwrites SQLite; database recovery needs a separately approved restore.

Before the v2.7.0 production restart, verify `/etc/gantt-relay/relay.env`
uses `GANTT_QUOTA_CODE_SECRET` and keep the backed-up database. SQLite startup
renames `billing_orders`, `billing_share_reservations`, and
`billing_reminder_deliveries` to their `quota_*` names inside a transaction;
dual old/new schemas fail closed. After restart, confirm `/quota/`,
`/quota/bills/`, `/quota/refund/<token>`, and `/api/quota/account` behave as
expected before handing the site to a human.

Operational checks:

- Monitor `/api/health`, systemd restarts, TLS renewal, free disk, and
  SQLite/WAL growth.
- Keep reverse-proxy request-body/cookie logging disabled so OTPs, payment
  payloads, and encrypted share traffic are not copied into logs.
- After any approved production test, remove the synthetic order/share rows
  and verify the share URL is unavailable, active-link counters are restored,
  and no synthetic artifact remains in the authoritative database.

## Automated production delivery

The accepted architecture and security boundaries are recorded in
[ADR-0002](../../docs/adr/0002-oidc-addressed-relay-delivery.md).

### Triggers and approval

- Publishing a non-prerelease GitHub Release runs `.github/workflows/deploy-relay.yml`.
  Its build job runs Node, Relay, browser, and artifact generation gates on the
  release tag before the deployment job can request cloud credentials.
- The deployment job uses the protected `production` Environment. Production
  approval is a separate human gate; a release is not deployed merely because
  its tag or npm package exists.
- Manual rollback uses `workflow_dispatch` with `environment=production`,
  `operation=rollback`, and the exact 64-character `release_id` recorded by the
  host. `operation=deploy` re-enters the same host transaction only for an
  artifact already present in the private release bucket.
- Deployment concurrency does not cancel an in-flight run. The workflow keeps
  `id-token: write` only in the protected deployment job.

### Credential and request path

1. GitHub Actions requests an OIDC token whose audience and immutable subject
   bind to `production` or `staging`.
2. Alibaba Cloud STS exchanges that token for a short-lived RAM role session.
   No long-lived Alibaba AccessKey or GitHub SSH deploy key is stored for the
   delivery workflow.
3. The job uploads the immutable manifest and archive to the private,
   versioned OSS release prefix, invokes only the allowlisted fixed Cloud
   Assistant command on the target ECS, then uploads a request object addressed
   by the service-generated InvokeId.
4. The fixed command passes only `{{ACS::InvokeId}}` to the root-owned request
   wrapper. Untrusted release IDs and operations stay in the OSS JSON object;
   they are never interpolated into shell. GitHub roles do not receive
   `RunCommand` or permission to create or modify commands.
5. The ECS instance role reads only the staging/production release prefixes
   from the Beijing internal OSS endpoint. The host verifies manifest and
   archive SHA-256 values, extracts without following embedded links, and
   invokes the fixed root-owned `gantt-deploy` entry.

### Transaction, compensation, and rollback

- The host entry uses `/var/lib/gantt-deploy` for an exclusive lock,
  content-addressed metadata, `state.json`, and the temporary transaction
  journal. `/opt/gantt-dashboard` is a real directory; previous releases stay
  under `/opt/gantt-dashboard-releases` for compatible rollback.
- It records the SQLite schema fingerprint before switching, reloads Relay and
  Caddy, waits for both services and HTTP health, then proves the schema is
  unchanged before committing state. The deployment entry never writes SQLite.
- A health, reload, or verification failure restores the previous real
  directory and re-verifies it. If compensation verification fails, the
  journal remains and deployment fails closed for manual recovery.
- Manual rollback is limited to the recorded schema-compatible lineage. It
  switches application code/config and reloads services; it does not restore,
  migrate, or overwrite SQLite.
- The current entry accepts only manifest `databaseChange=none` and matching
  managed systemd/Caddy files. A managed-config or schema migration requires a
  separately reviewed change and cannot be smuggled through a routine release.

### Emergency access and retirement gate

- Normal releases, compensation, and workflow rollback do not use SSH or a
  long-lived cloud key. Human SSH remains available only as an emergency path
  with a separate Ed25519 key stored outside the repository and CI.
- A temporary single-IP `/32` SSH rule may be added only with explicit approval
  for a bounded verification window and must be removed immediately afterward;
  never open SSH to `0.0.0.0/0` for convenience.
- Legacy deployment keys and obsolete fixed commands stay available during the
  observation period. Retirement requires at least two production OIDC
  releases, one approved manual rollback and roll-forward, stable observation,
  verified emergency access, and explicit approval. The legacy public key is
  removed from ECS only after the new path proves independent of it.

### Read-only acceptance checks

After an approved deployment, check workflow JSON for `result=deployed`,
`invokeId`, `releaseId`, and `exitCode=0`; confirm public `/api/health` returns
HTTP 200 `{"ok":true}` and `/` returns 200. On the host, confirm
`gantt-relay` and `caddy` are active, `state.json.current` matches the deployed
release, and no unresolved transaction journal remains. Never print secret
values while checking deployment state.
