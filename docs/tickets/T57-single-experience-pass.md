# T57 — Standalone 30-Day Experience Pass

## Status

Implemented in v2.3.0.

## Problem

The proposed CNY 0.99 single purchase was modeled as a subscription add-on.
That made the product model harder to explain and prevented a user without a
subscription from trying hosted sharing. The single purchase must be a
standalone 30-day experience pass, not an add-on that silently extends a
subscription.

## Scope

- Replace the `credit_pack` billing plan with `single`.
- Single pass terms: CNY 0.99, 30 days of hosting entitlement, one new-link
  creation credit, and at most one active hosted link.
- A user without an active subscription can buy the single pass.
- A user with an active monthly or annual subscription cannot buy the single
  pass as an add-on.
- A single-pass account can still upgrade to monthly or annual; the upgrade
  follows the existing term and credit stacking rules.
- Existing-link sync, passcode rotation, and revocation remain free. Renewal
  remains free while an active subscription or single-pass entitlement covers
  the account, and never consumes a new-link credit.
- Update billing and site pricing surfaces, local Share disclosure, email
  receipts, reminders, refund copy, tests, README files, SPEC, and release
  metadata.

## Preserved Behavior

- Local tracking, live dashboards, exports, and viewer access remain free.
- Email verification still precedes order creation.
- Existing monthly and annual prices, terms, quotas, and five-link limits do
  not change.
- Payment verification, idempotent fulfillment, refund rules, E2E encryption,
  and local Owner-session boundaries do not change.
- Single-link limit is derived from the active entitlement; no client-side
  trust is introduced.

## Acceptance Tests

- A verified account with no subscription can create a `single` order for
  CNY 0.99 with `days: 30`, `credits: 1`, and a one-link entitlement.
- Paying the order sets a 30-day entitlement, one credit, and a maximum of one
  active hosted link.
- A second active link is rejected; freeing the slot allows the remaining
  credit to be used.
- An active monthly or annual account cannot create a `single` order.
- A single-pass account can upgrade to a subscription.
- A `single` receipt contains the correct plan label, amount, term, and credit.
- Pricing and local Share surfaces show CNY 0.99, 30 days, one credit, and one
  active link in both languages where applicable.
- Local, Relay, browser, packaging, and release checks pass.

## Risk

- Door: one-way.
- Blast radius: billing plan catalog, entitlement derivation, hosted-link
  creation/renewal checks, billing UI, receipts, and public pricing copy.
- Rollback: disable the `single` plan in the catalog and UI; already issued
  orders must remain auditable, so database rows are retained rather than
  deleted.
- Required approver: repository owner for release.
- Verification evidence: 229 local tests (228 passed, 1 guarded acceptance
  skipped by default), guarded FluentTalk acceptance run passed, 65 Relay
  tests, 22 browser tests, packaging checks, and release v2.3.0.
