# T52 — Public Refund Page Redesign

## Status

Implemented.

## Problem

The refund link in a paid receipt opens a public browser page, but the current
layout reads like an internal settings form. It does not make the refund
amount, eligibility, irreversible confirmation, or current processing state
clear enough for a payer who has no Owner session or product context.

## Scope

- Redesign the public page at `/billing/refund/<token>` using the existing
  Gantt Dashboard white/blue visual language.
- Present a concise trust header, refund amount summary, eligibility
  conditions, current status, explicit confirmation action, and invalid-link
  recovery state.
- Support desktop and mobile layouts without horizontal overflow.
- Preserve all existing refund API requests, response handling, token
  validation, state transitions, security headers, and no-login behavior.
- Keep runtime assets local and dependency-free.
- Extend Relay and browser regression coverage for the public page states.

## Dependencies

- T51 automated refund queue and receipt links.

## Affected Modules

- `relay/assets/billing/refund.html`
- `relay/assets/billing/refund.css`
- `relay/assets/billing/refund.js`
- `relay/lib/server.mjs` only if asset delivery verification requires it
- `relay/test/server.test.mjs`
- `browser-tests/relay-billing.spec.mjs`
- `SPEC.md`, release notes, README evidence, and version metadata

## Preserved Behavior

- The page remains public and requires no login.
- The token remains scoped to one order and is never exposed outside the page
  URL.
- Refund confirmation still requires the explicit `x-gd-refund-confirm: 1`
  request header.
- Eligibility rules, entitlement freezing, Alipay refund handling, retry
  queueing, operator email alerts, and rolling 30-day limits do not change.
- Existing Owner billing and payment flows do not change.

## Acceptance Tests

- Eligible, refunded, pending/manual-review, ineligible, loading, and invalid
  link states render the correct status content.
- Desktop and mobile browser tests show no horizontal overflow and preserve
  visible conditions and confirmation controls.
- The confirmation action keeps its disabled/loading state and completes the
  existing refund flow.
- Public page, CSS, and JS routes return successful same-origin responses
  under the existing CSP.
- Existing `npm test`, `npm run test:relay`, and `npm run test:browser` suites
  pass.

## Risk

- Door: two-way.
- Blast radius: public refund-page presentation and browser interaction only.
- Rollback: revert the T52 commit; refund APIs and persisted data remain
  compatible.
- Required approver: repository owner for the production release.
- Verification evidence: unit tests, Relay tests, browser tests, production
  asset checks, and recorded release artifacts.
