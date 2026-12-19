# T55 — Unified Billing and Checkout Flow

## Status

Implemented.

## Problem

The public plan page and Owner billing console were split. The billing console
hid plan selection until after email verification, forcing users to infer a
fragmented checkout sequence.

## Scope

- Make `/billing/` the single plan, email-verification, checkout, entitlement,
  and hosted-link management page.
- Show monthly and annual plan cards immediately.
- Selecting a plan advances the user to billing-email verification.
- Reveal payment controls only after the email address and verification code
  are confirmed.
- Submit the selected plan, redirect to Alipay checkout in the same tab, and
  return to `/billing/?payment=return` with pending or success entitlement
  status.
- Redirect legacy `/pricing/` routes to `/billing/` and remove the duplicate
  pricing-page source.
- Update Relay, browser, deployment, README, and Skill documentation.

## Preserved Behavior

- Email remains the subscription and receipt account.
- Payment entitlement, refund rules, quota totals, and provider contracts are
  unchanged.
- Third-party viewers remain free and need no account.
- No provider secret or Owner secret enters the browser or local Skill.

## Acceptance Tests

- `/billing/` shows plan cards before verification.
- Clicking a plan selects it, updates the step state, and focuses the email
  verification field.
- Payment remains hidden until email verification succeeds.
- Checkout creates the selected order, navigates to the provider URL, and
  returns to the unified page.
- `/pricing/` returns a permanent redirect to `/billing/`.
- Relay, browser, deploy-config, and responsive tests pass.

## Risk

- Door: two-way.
- Blast radius: public billing-page layout, route compatibility, and browser
  checkout navigation.
- Rollback: restore the prior `/pricing/` asset and billing-page script; no
  database migration is required.
- Required approver: repository owner for release.
- Verification evidence: Relay tests, browser tests, production build checks,
  GitHub Actions, and v2.2.0 release.
