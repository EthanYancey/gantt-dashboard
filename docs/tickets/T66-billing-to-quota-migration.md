# T66 — Migrate the billing namespace to quota

## Scope

- Rename current active public routes, APIs, assets, modules, tests, current
  documentation, deployment examples, email links, and refund links to
  `quota`.
- Keep 301 redirects for `/billing/`, `/pricing/`, and
  `/billing/refund/<token>`.
- Remove old `/api/billing/*` routes.
- Rename `billing_orders` to `quota_orders` and replace its named indexes
  with `idx_quota_orders_*` through an idempotent startup migration.
- Replace `GANTT_BILLING_CODE_SECRET` with `GANTT_QUOTA_CODE_SECRET`.
- Rename active modules to `quota-service.mjs` and `quota-plans.mjs`.
- Keep historical release notes and closed tickets unchanged.

## Non-goals

- No bridge service or LRU target behavior in this ticket.
- No pricing, credit, entitlement, refund-rule, or Alipay behavior change.
- No historical-document rewrite.

## Preserved behavior

- Prices, plan terms, credits, refund eligibility, payment flows, auth,
  email verification, and encrypted snapshots are unchanged.
- Existing paid rows and entitlements survive migration exactly once.
- The account popover, site navigation, and receipt-linked refund experience
  remain usable during route migration.

## Acceptance tests

- `/quota/` returns the quota page; `/billing/`, `/pricing/`, and legacy refund
  URLs return 301 to the matching `/quota/` URL.
- `/api/quota/*` serves the existing account, verification, order, refund, and
  connect-code endpoints. No `/api/billing/*` route is registered.
- A temporary SQLite database with `billing_orders` migrates to
  `quota_orders`, preserves rows, creates new index names, and is idempotent.
  Ambiguous dual-table state fails closed.
- Production config examples require `GANTT_QUOTA_CODE_SECRET`.
- Current active code/docs/tests contain no `/billing/`, `/api/billing`,
  `relay/assets/billing`, or old module/env names.
- Full local, Relay, and browser suites pass with updated paths.

## Dependencies

- None.

## Affected modules

- `relay/lib/server.mjs`, `quota-service.mjs`, `quota-plans.mjs`,
  `mail-service.mjs`, `runtime-config.mjs`, `payment-*.mjs`
- `relay/assets/quota/`, `relay/assets/site/`, `relay/assets/shared/account.js`
- `skills/gantt-dashboard/scripts/lib/share-relay-client.mjs`
- `relay/deploy/`, current README/SPEC/SKILL docs, tests

## Risk

Door: one-way

Blast radius: public URLs, APIs, payment-account state, stored orders, and
deployment environment.

Rollback: restore the pre-migration SQLite backup and previous application and
environment configuration. Simple code revert alone is insufficient after the
table rename.

Required approver: user explicitly requested full migration to `quota` and
approved data changes.
