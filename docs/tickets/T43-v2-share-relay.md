# T43 — V2.0.0 MIT Relay Service and Encrypted Viewer

## Scope

1. Add `relay/` MIT service in the same repository.
2. Implement owner-authenticated create/update/renew/revoke/passcode-rotation
   endpoints using storage under Relay control (SQLite).
3. Store only metadata, owner-token hash, passcode verifier, and ciphertext.
4. Implement manual GET snapshot, password unlock with rate limiting and
   browser-session cookie, and strict expiry/revocation/purge behavior.
5. Provide static read-only viewer that reads `#k`, decrypts AES-GCM locally,
   switches selected goals, and refreshes only on user action.
6. Add security headers, noindex, CSP, body limits, constant-time token checks,
   no payload logs, and hostile-input tests.
7. Add Relay-focused test suite and local server launch instructions.

### Implementation progress

- Done: JSON request limit and security headers, verified-email account and
  HttpOnly Owner session routes, authenticated order creation through an
  injected provider adapter, account entitlement route, and provider webhook
  verification delegated before idempotent payment activation. Alipay RSA2
  page-checkout/notification adapter and WeChat Pay API v3 Native checkout,
  platform-signature verification, and resource decryption remain in the
  repository as dormant code for a later release.
  Alipay notifications also bind the configured merchant `seller_id`; WeChat
  responses and notifications bind the configured platform-key serial and a
  five-minute callback timestamp window. A responsive hosted billing page
  covers email verification, account entitlement, plan selection, price and
  refund disclosure, terms confirmation, and provider checkout launch. The
  billing screen follows the `achromatic-ledger` app direction with a 48px
  top bar, two-column settings layout, flat surfaces, ink primary action, and
  one blue data hue; design-taste lint and browser inspection pass at
  1440/768/390 with 0 FAIL and 0 WARN. The dormant WeChat Native adapter can
  still return a QR payload internally, but V2.0.0 removes the public WeChat
  option, QR renderer, and vendored QR dependency from the Relay UI.
  Billing mail templates cover verification codes and email-change notices;
  injected Resend and Aliyun DirectMail transports are implemented, with
  Aliyun RPC signing verified against the official signature vector. A
  SQLite-backed durable queue persists each message before delivery, claims
  due work safely, retries failures with exponential backoff, and records
  provider IDs and terminal counts without storing provider error bodies.
  Relay can enqueue billing mail through that queue, the billing service emits
  one receipt per first verified payment, and a non-overlapping worker drains
  due batches. Owner-authenticated encrypted share create/update persists the
  ciphertext envelope, consumes one creation credit only for a new share, and
  leaves quota unchanged on subsequent sync updates. Renewal extends expiry
  without quota, revocation clears ciphertext and releases the active-link
  slot, and passcode rotation increments its version. The public snapshot
  route returns only ciphertext metadata/envelope for an active unprotected
  share and fails closed for revoked, expired, cleared, or password-protected
  shares. Password-protected shares use constant-time verifier comparison,
  Path-scoped HttpOnly unlock cookies, version-bound server sessions, and
  invalidate those sessions on passcode rotation or revocation. Repeated
  wrong passcode attempts are limited to five per ten-minute window, then
  blocked for fifteen minutes with HTTP 429 and Retry-After. The read-only
  `/s/:shareId` viewer reads `#k`, decrypts AES-GCM locally with WebCrypto,
  renders goal progress/ETA/scope/stages/tasks, supports goal switching and
  manual refresh, and contains no polling or Owner controls. Browser E2E
  covers both unprotected decrypt and password-protected wrong/correct
  passcode flows. Expired share rows are purged on share access; their stored
  ciphertext and unlock sessions are deleted and their account-global active
  link reservations are released.
  Owner self-refund orchestration is exposed at
  `POST /api/billing/orders/:orderId/refund`: eligibility is checked before a
  provider refund, processing responses remain `refund_pending`, and only a
  verified succeeded result revokes subscription entitlement. WeChat Pay API
  v3 refund signing, signed-response verification, `PROCESSING`, and
  `SUCCESS` mapping are implemented. Alipay `alipay.trade.refund` RSA2
  request signing plus synchronous response-node signature, order, and amount
  verification are implemented.
  Renewal reminders are scheduled once per term inside the seven-day window,
  claimed idempotently in SQLite, and enqueued through the durable mail queue.
  Post-expiry notices are similarly queued once for accounts that expired
  within the last seven days, while entitlement remains inactive.
  Pending payment orders expire after 30 minutes during order maintenance, but
  a late provider-verified successful payment can still recover the order and
  grant the purchased entitlement instead of taking funds without a term.
  Deployment skeleton adds a loopback Caddy reverse proxy, hardened non-root
  systemd unit, environment template without embedded secrets, SQLite data
  path, backup/restore/rollback guidance, and a config regression test.
  `relay/bin/relay.mjs` now loads production environment configuration,
  reads payment key files, assembles payment adapters, optionally starts the
  durable mail queue/worker, binds only the configured loopback address, and
  shuts down services cleanly on SIGINT/SIGTERM.
  The unauthenticated `/api/health` route returns only `{ "ok": true }` with
  no paths, configuration, or secrets for deployment verification.
  Authenticated `GET /api/shares` returns only active share management
  metadata for the current account (preset, expiry, password flag/version,
  timestamps), never ciphertext, content keys, or passcode verifiers.
  Payment reconciliation scans recent pending/expired orders, queries the
  order provider, and records only provider-confirmed success through the
  normal idempotent payment path.
  WeChat Pay API v3 `queryPayment` implements signed GET lookup, signed
  response/serial verification, merchant/order/amount checks, and transaction
  state mapping. Alipay `queryPayment` implements `alipay.trade.query` RSA2
  request signing, synchronous response-node verification, order/status
  checks, and amount mapping. A reconciliation worker runs the provider query
  path on a timer, skips overlapping batches, unrefs its timer, and is wired
  into production shutdown. Refund reconciliation scans recent
  `refund_pending` orders, queries the provider, and completes entitlement
  revocation only after confirmed success. WeChat Pay API v3 `queryRefund`
  adds signed GET lookup, signed response/serial verification,
  refund/order/amount checks, and `SUCCESS`/pending state mapping. Refund
  reconciliation runs on its own non-overlapping timer worker and is
  started/stopped by the production entrypoint. Owner portal sessions expire
  after 30 days and expired tokens are rejected. Explicit logout revokes the
  server session, clears the cookie with `Max-Age=0`, and returns the billing
  page to email verification; browser E2E covers it. The billing page lists
  active hosted-share metadata for the authenticated Owner and supports
  30-day renewal and immediate revocation without exposing keys, passcodes,
  or ciphertext.
- Done: browser E2E covers verified-email login, plan switching, terms gating,
  order creation, and checkout launch with the full existing browser suite.
- Pending: provider production configuration, active provider order/refund
  query and reconciliation, and
  production launch configuration.

## Non-goals

- No auto polling, SSE, WebSocket, timers, or background refresh.
- No provider access to plaintext snapshots.
- No owner cloud account, billing, team roles, comments, or cross-project
  portfolio.

## Dependencies

- T42 share protocol/crypto contracts.
- T47 subscription entitlement and billing-provider contracts for paid hosted
  link creation and quota enforcement.
- `SPEC.md` section 3.23.

## Affected modules

- New `relay/` application, server, storage, viewer HTML/CSS/JS, tests.
- `package.json` scripts for Relay test/start if needed.
- `test/packaging.test.mjs` exclusion/approval checks.

## Acceptance tests

- Owner auth required for create/update/renew/revoke/rotate; wrong/revoked token
  denied.
- Viewer cannot get ciphertext before correct passcode for protected shares.
- Wrong passcode is generic, does not leak content, and is rate-limited.
- Correct passcode sets session-only unlock; manual refresh keeps session;
  rotation/revoke/expiry invalidates.
- Ciphertext, metadata, expiry, and purge lifecycle verified; no plaintext or
  secrets in logs/DB.
- Viewer decrypts with fragment key, switches goals, shows timestamps/manual
  refresh, has no mutation controls, and fails closed on bad key/tamper.
- Relay rejects oversized/malformed/traversal inputs and sets CSP/no-store/
  noindex headers.

## Risk

```text
Door: one-way
Blast radius: public Relay API, encryption gateway, and third-party viewer.
Rollback: stop Relay and revert new relay tree; existing local dashboards unaffected.
Required approver: user approved MIT React Relay and E2E sharing.
Verification evidence: Relay security tests, browser E2E, canary privacy tests, and CI.
```
