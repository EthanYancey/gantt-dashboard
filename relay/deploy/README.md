# Gantt Dashboard Relay deployment

This directory contains the server-side deployment shape for
`https://seekskills.online`. Nothing here deploys automatically.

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
recorded in this repository yet. Rollback: stop Caddy/service, remove the
domain route, and keep local tracking and exports on the installed local
release usable.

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
