# T53 — Annual 365 Credits and Pricing Copy

## Status

Implemented.

## Problem

Annual billing promised 365 days but granted 360 credits. The annual plan also
showed a derived monthly estimate that added noise, and the free-plan copy
listed hosted-related benefits ambiguously.

## Scope

- Change the annual plan from 360 to 365 new hosted-link credits.
- Apply 365 credits directly to new annual purchases and renewals; the user
  confirmed there are no historical annual orders to migrate.
- Remove the derived monthly-equivalent annual price copy and its token.
- Replace free-plan descriptions with: no hosted-link quota; local tracking,
  live dashboard, and HTML/PNG/PDF/PPTX exports only.
- Update billing, storefront, README, SPEC, Skill, tests, and release docs.

## Preserved Behavior

- Monthly price and 30-credit allocation remain unchanged.
- Annual price remains CNY 128 and term remains 365 days.
- Active-link limit, refund rules, Alipay checkout, and entitlement storage
  remain unchanged.
- Third-party viewers still do not need an account.

## Acceptance Tests

- Annual plan constant and entitlement totals use 365 credits.
- Billing and storefront pages render 365 credits and contain no derived
  monthly estimate.
- Free-plan copy matches the requested wording across current product
  surfaces and README variants.
- Relay, browser, local, packaging, and Skill validation suites pass.

## Risk

- Door: two-way.
- Blast radius: annual credit grant and customer-facing pricing copy.
- Rollback: revert the release; no database migration is required because
  there are no historical annual orders.
- Required approver: repository owner for production release.
- Verification evidence: Relay tests, browser tests, rendered page checks,
  production asset checks, GitHub Actions, and npm release.
