# T51 — Automated Refund Queue and Receipt Links

## Status

Implemented for the hosted Relay.

## Problem

Eligible paid users need a low-friction way to request a conditional full
refund without logging in, while the operator needs an automatic retry queue
and a clear alert when Alipay's merchant balance cannot cover pending refunds.

## Scope

- New paid receipts include a scoped refund link.
- Refund confirmation page displays the seven-day, zero-new-credit,
  zero-active-hosted-link, and rolling 30-day conditions.
- One successful refund per purchase email in a rolling 30-day window.
- One pending refund per email; requesting refund freezes the order's paid
  entitlement immediately.
- Insufficient Alipay balance queues the request, retries every 15 minutes for
  up to seven days, then leaves the reservation in manual review.
- Configured operator email receives total pending refund amount alerts,
  deduplicated for 24 hours unless the total increases or manual review is
  reached.
- Existing paid orders are not sent retroactive refund-link emails.

## Acceptance

- Relay tests cover token receipt, freezing, 30-day window, queue retry,
  manual review, alert total, alert cooldown, receipt content, and server APIs.
- Browser regression covers the refund page and confirmation flow.
- Production deployment requires the additive SQLite migration, the operator
  email environment variable, and a separately approved live refund test.

## Risk

- Door: one-way.
- Blast radius: hosted billing, refund state, transactional email, and operator
  alerting.
- Rollback: revert the release; additive database columns remain compatible.
- Required approver: repository owner before production deployment.
- Verification: `npm test`, `npm run test:relay`, `npm run test:browser`,
  production health, and a separately approved refund acceptance test.
