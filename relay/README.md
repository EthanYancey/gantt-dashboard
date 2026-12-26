# Gantt Dashboard Relay

The optional sharing Relay serves encrypted read-only progress shares at
`https://seekskills.online`. Local tracking, exports, and previews do not
require it.

The same Relay serves the public product homepage at `/`; `/quota/` is the
**订阅额度** page for email sign-in, local-target bridge actions, quota plans,
checkout, payment disclosure, and refund policy. `/quota/bills/` lists the
verified email's orders and opens the login-protected per-order refund page;
email receipts retain the no-login `/quota/refund/<token>` route.
`/pricing/` redirects to `/quota/`. These public pages are static and make no
external request. Legacy `/billing/` and `/billing/refund/<token>` routes
return 301 to their `/quota/` equivalents. The homepage, quota console, bills,
and refund pages share `/shared/chrome.css` so the brand header, navigation, footer,
typography, and product spacing stay identical across all public surfaces.
The homepage and quota console also share `/shared/account.js` for the
top-right account menu; signed-in users open one account popover by hover,
keyboard focus, or click/tap. It carries a one-time connection-code generator
and copy control, plan classification, verified email, entitlement, a primary
**账单** link, logout, and default-collapsed one-time-code and created-link
disclosures. After sign-in, the quota body places the local-target list above
the plan/recharge section. The list comes only from the paired loopback bridge
at `127.0.0.1:4277`: the Relay never receives or stores target names, progress,
paths, tasks, logs, or source. Each local target card exposes a credit-gated
direct-create action and a one-time-code action. Signed-out visitors verify
the sharing email before targets, plans, or payment are revealed.
The same `/quota/` page has a hash-only session-sync mode for the local Share
panel. A short-lived popup receives the loopback origin and random nonce in
the fragment, uses the existing browser email session, and posts back only a
one-time connection code to that exact origin. Signed-out popups close without
creating a session; no project data is exchanged.
The homepage uses a concise business layout: outcome hero, three value points,
three-step workflow, three static quota plans, and one subscription CTA.
Every public footer also exposes **产品意见**, opening an accessible local
dialog with `514614690@qq.com`, `mailto:`, and copy feedback; it makes no
network request.

## Boundary

- The local sharer dashboard prepares an allowlisted snapshot, encrypts it with
  AES-256-GCM, and keeps the 256-bit content key on the sharer computer and in
  the viewer URL fragment. The Relay stores ciphertext and routing metadata,
  never plaintext snapshots, content keys, or passcodes.
- Creating a new share link requires quota entitlement. Renewal, sync,
  passcode rotation, and revocation for an existing active, unrevoked link
  remain free and never return `402`. Viewer access is free and requires no
  email.
- One share link represents exactly one goal; that goal may contain many tasks.
  Current clients send exactly one opaque SHA-256 goal binding key per new
  share; Relay stores at most one and rejects requests containing multiple
  keys while legacy clients may omit the binding field. Creating a new link
  for the same sharing email and goal supersedes that goal's older active
  link, makes the older viewer link unavailable, and releases its active-link
  slot without refunding consumed creation credits.
- The Relay binds `127.0.0.1` behind Caddy HTTPS. It sets `no-store`, strict
  CSP, `nosniff`, frame denial, and `noindex`; request bodies are size bounded.
- Password-protected shares use PBKDF2 verifiers, constant-time comparison,
  path-scoped `HttpOnly; Secure; SameSite=Strict` unlock cookies, and retry
  limiting.
- Production writes fail closed. Revocation clears ciphertext and unlock
  sessions; expiry purges rows and releases active-link capacity.
- Local quota-page pairing uses an exact `https://seekskills.online` Origin,
  one-time code exchange, a single hashed device token, and authenticated
  `/api/quota/bridge/targets` and `/api/quota/bridge/open` calls. The local
  dashboard enrolls active confirmed goals automatically before the bridge
  starts; only opaque target ids and display names leave the bridge. When one
  dashboard owns port `4277`, other local dashboards probe and reuse that
  singleton for pairing instead of reporting their own bind conflict.

## Runtime

Requirements: Node.js 24+ and `node:sqlite`, Caddy, systemd, SQLite backup
tooling, loopback-only bind, and restrictive file permissions.

```bash
GANTT_RELAY_DB="$PWD/.tmp/relay.sqlite" \
GANTT_RELAY_HOST=127.0.0.1 \
GANTT_RELAY_PORT=8787 \
node relay/bin/relay.mjs
```

Run Relay tests on Node.js 24+:

```bash
npm run test:relay
```

Production configuration is documented in
[`deploy/README.md`](deploy/README.md). Secrets belong in service-only
environment variables or `0600` key files outside the repository.

Payment adapters in V2.0.0:

- Alipay page checkout, notification, payment query, refund, and refund query
  use RSA2 signing and verified seller/app/amount bindings.
- WeChat Pay API v3 code remains in the repository for a later release, but
  it is not exposed in the V2.0.0 quota UI, not configured in production,
  and not part of V2.0.0 acceptance.

Email adapters:

- Resend and Aliyun DirectMail send verification, receipt, renewal, expiry,
  security, and refund-queue alert notices through a durable SQLite queue with
  retry/backoff.
- Paid receipts contain a scoped seven-day refund link. Eligible refunds queue
  and freeze paid benefits when the provider balance is insufficient, retry
  every 15 minutes for up to seven days, and email the configured operator
  address with the total pending refund amount.

Application logging is intentionally minimal: the production entrypoint writes
only the loopback listen address or a startup error. Do not enable reverse
proxy access logs that capture request bodies, cookies, OTPs, payment payloads,
or share fragment links.

## Operations

Health:

```bash
curl -fsS http://127.0.0.1:8787/api/health
# {"ok":true}
```

Monitor process state, `GET /api/health`, Caddy certificate expiry, disk space,
and SQLite/WAL growth. Alert on repeated service restarts or failed health
checks without logging request payloads.

Create a consistent SQLite snapshot for local staging, for example:

```bash
sqlite3 /var/lib/gantt-relay/relay.sqlite \
  ".backup '/var/backups/gantt-relay/relay-$(date +%Y%m%dT%H%M%S).sqlite'"
```

Encrypt the staging snapshot and copy it to an independent physical disk or
cloud failure domain with separate credentials. The same-host
`/var/backups` path above is only temporary and does not satisfy the backup
policy. Test restore into an isolated target and record the evidence before
relying on it; no completed drill is recorded in this repository yet. A
quiesced copy after stopping the service is also acceptable as the staging
source. Never edit the live database manually.

Rollback:

1. Stop `gantt-relay.service` and disable/remove the Caddy route.
2. Keep the database and encrypted backups for investigation; do not publish
   replacement data over them.
3. Revert to the last verified release commit or service configuration.
4. Verify `/api/health` or confirm the host is offline.
5. Remove any explicitly approved synthetic test share by authoritative
   sharing email/share identity and verify both the database and viewer URL show no
   residue.

Production deployment, publishing, and production-chain write tests require
separate explicit human approval naming the target, exact synthetic input, and
cleanup verification.
