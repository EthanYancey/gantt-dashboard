# T58 — Independent Experience Entitlement Bucket

## Status

Implemented in v2.4.0.

## Problem

The CNY 0.99 experience pass is still calculated inside the subscription
entitlement. That blocks active subscribers, mixes subscription and experience
days and credits, and makes repeated experience purchases add credits and
entitlement duration to the wrong lifecycle.

## Scope

- Split hosted-link entitlement into two independent projections:
  `subscription` and `experience`.
- Monthly and annual orders stack only with subscription orders.
- Single experience orders stack only with experience orders.
- Change the experience plan to **7 days, one experience credit, one active
  experience link**.
- Allow any verified Owner to purchase the experience pass, including an
  account with an active subscription.
- Multiple experience purchases during one continuous experience cycle:
  - add 7 days each;
  - keep the total experience credit cap at one;
  - keep the experience active-link limit at one;
  - do not replenish an experience credit that was already consumed.
- When the experience entitlement has fully expired, a new experience purchase
  starts a new 7-day experience cycle with the one credit reset to unused.
- Consume the expiring experience credit before subscription credits when both
  are active.
- Expose aggregate and per-bucket entitlement fields so UI and tests do not
  infer billing rules from link limits.
- Update receipts, billing UI, public pricing, local Share disclosure,
  migration, tests, README files, SPEC, SKILL, and release metadata.

## Preserved Behavior

- Monthly and annual prices, days, credits, and five-link limit do not change.
- Local tracking, dashboard, exports, and viewer access remain free.
- New-link creation requires active entitlement. Existing active, unrevoked
  links can still be renewed, synced, passcode-rotated, and revoked for free
  without returning `402`.
- Renewal consumes no creation credit and needs no active entitlement.
- Refund, payment idempotency, email verification, encryption, and verification
  code contracts do not change.

## Acceptance Tests

- Active monthly/annual accounts can create and pay for a `single` order.
- Single order is CNY 0.99, 7 days, one credit, and one active-link cap.
- Subscription and experience expiry dates are calculated independently.
- Buying an experience pass during an active subscription does not change
  subscription expiry, credits, or five-link cap.
- Buying a subscription during an active experience pass does not change
  experience expiry or its one-link cap.
- Two experience purchases in one active cycle add 14 days total, leave the
  experience credit cap at one, and leave the experience link cap at one.
- After the experience credit is consumed, another experience purchase extends
  days but does not replenish the credit.
- After experience expiry, a new purchase resets the credit to one for a new
  seven-day cycle.
- Credit consumption uses experience first, then subscription.
- Database migration converts existing v2.3.0 subscription and experience
  orders into independent entitlement rows. Single-bucket accounts preserve
  active state; dual-bucket legacy orders retain each bucket's purchased days
  and credits but are recalculated under the new independent rules.
- `account_entitlements` is the sole runtime source of truth. The old
  aggregate columns on `accounts` are retained only as a write-only v2.3
  migration/rollback bridge; authorization, expiry, quota, and reminder
  queries read the independent rows.
- Billing UI and local Share disclosure show 7 days / 1 credit / 1 active link
  and allow subscribers to select the experience pass.
- Local, Relay, browser, packaging, and release checks pass.

## Risk

- Door: one-way.
- Blast radius: billing schema migration, entitlement calculation, credit
  consumption, hosted-link creation, receipts, and all pricing surfaces.
- Rollback: keep `billing_orders` and both entitlement rows; roll back code
  only after disabling the experience plan in the catalog. Existing order
  rows remain auditable.
- Required approver: repository owner for release.
- Verification evidence: 229 local tests (228 passed, 1 guarded acceptance
  skipped by default), guarded FluentTalk acceptance, 71 Relay tests, 22
  browser tests, packaging checks, and release v2.4.0.
