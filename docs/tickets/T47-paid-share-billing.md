# T47 — V2.0.0 Owner Subscription Billing

## Status

Required for the V2.0.0 commercial release.

The subscription boundary is provisionally approved. Provider credentials,
owner purchase identity, final pricing, refund policy, and production testing
still require separate approval before implementation.

## Problem

Gantt Dashboard local tracking and offline exports remain free. In V2.0.0,
the Owner needs an active monthly or annual subscription to publish a hosted
read-only project link. Third-party viewing remains free and requires no
account.

Payment is a server-side commercial capability. It must not weaken the local
Skill's zero-network, zero-dependency, no-account default.

## Approved provisional commercial boundary

- The Owner pays for hosted sharing; the third-party viewer pays nothing.
- Monthly and annual subscriptions both allow at most five active hosted share
  links.
- Monthly includes up to 30 new share-link creations per billing cycle.
- Annual includes up to 360 new share-link creations per billing cycle.
- Updating an existing share with `Sync to share` does not consume commercial
  quota. Ordinary accounting is governed only by transport abuse limits.
- Renewing, revoking, or rotating a passcode never consumes quota and must
  remain available even when the creation quota is exhausted.
- Revoking or expiring a link releases an active-link slot but does not refund
  a new-link creation already consumed in the billing cycle.
- Every hosted link retains the 7, 14, or 30-day expiry choice. No permanent
  link is introduced.
- When a subscription expires, the Owner cannot create or renew hosted links.
  Existing links remain readable only until their own link expiry.
- Multi-person collaboration, contributor statistics, and collaborator limits
  are post-V2.0.0 work and do not block the first V2.0.0 subscription launch.

## Service boundary

Payment belongs only to the hosted Relay or a separate billing service. The
local Skill and third-party viewer must never store provider secrets, create
trusted payment state, or grant entitlements without server verification.

Provider-neutral domain rules must be independent from Alipay and WeChat Pay.
Provider adapters may implement different wire protocols, signatures, callback
payloads, and marketplace requirements behind the same order and entitlement
interfaces.

## Planned scope

1. Add a provider-neutral subscription and entitlement contract for monthly
   and annual plans, including the active-link and new-link quotas above.
2. Add a provider-neutral order state machine covering creation, pending,
   paid, fulfilled, expired, cancelled, refunded, and reconciliation states.
3. Add idempotency keys and durable order persistence for client retries,
   duplicate callbacks, provider retries, and concurrent verification.
4. Integrate Alipay, including any required SkillHub protocol:
   - `402` payment challenge and bill delivery;
   - credential-bearing retry;
   - signed payment verification and callback validation;
   - fulfillment confirmation only after authoritative verification;
   - durable order storage, replay protection, and idempotency.
5. Integrate WeChat Pay through the same provider-neutral order and
   entitlement contract, including signature verification, callbacks,
   idempotent fulfillment, reconciliation, and refund handling.
6. Add entitlement issuance and revocation only from verified server state.
   Share access must continue to enforce expiry, revocation, passcode
   rotation, and encrypted snapshot rules independently of payment.
7. Add operational controls: provider secret management outside the
   repository, webhook replay protection, audit events without sensitive
   payloads, retry/backoff, provider reconciliation, and manual recovery.
8. Add user-visible paid-state errors and recovery without exposing provider
   internals. A payment failure must never mutate local project tracking.
9. Add billing UI in the hosted Owner surface only. The local dashboard may
   display non-sensitive subscription and quota status, but no payment secret
   or provider credential may enter project state or Agent output.
10. Enforce limits atomically on Relay so concurrent create requests cannot
    exceed five active links or the billing-cycle creation allowance.

## Non-goals

- No payment code in the V2.0.0 local Skill package.
- No Alipay or WeChat secret, private key, certificate, or webhook secret in
  source control, browser code, project state, or Agent output.
- No tax, invoice, coupon, or multi-currency accounting unless a separate
  product decision requires them.
- No multi-person collaboration, contributor statistics, or collaborator
  limits in this ticket.
- No automatic migration of existing free shares into paid entitlements.

## Dependencies

- Released V2.0.0 encrypted sharing.
- Approved final prices and Owner purchase-identity/recovery design.
- Approved provider merchant accounts and sandbox credentials.
- A separate production-test approval and cleanup plan.

## Acceptance tests

- Provider-neutral tests prove duplicate requests and callbacks fulfill one
  order and grant one entitlement.
- Entitlement tests enforce five active links and 30/360 new-link quotas under
  concurrent requests without changing existing-link sync behavior.
- Renewal, revocation, and passcode rotation still work when creation quota is
  exhausted.
- Alipay and WeChat adapters verify signatures and reject forged, stale,
  replayed, wrong-merchant, or wrong-amount notifications.
- No entitlement is granted from client-reported payment success.
- Fulfillment confirmation happens only after authoritative provider
  verification and persisted state transition.
- Provider outage, timeout, and ambiguous callback states are retryable,
  auditable, and never grant access speculatively.
- Refund/cancellation behavior follows the approved product rule and does not
  weaken free local tracking.
- Subscription expiry blocks new-link creation and renewal while existing
  links remain available only until their own configured expiry.
- Local Skill operation and offline exports remain unchanged when billing is
  unavailable.

## Risk

```text
Door: one-way
Blast radius: payment state, entitlements, provider credentials, refunds, and user trust.
Rollback: disable paid product creation and provider adapters; keep free local tracking and read-only sharing intact; reconcile existing paid orders before removing entitlements.
Required approver: user approval for product, pricing, provider accounts, and production testing.
Verification evidence: provider sandbox tests, hostile callback tests, idempotency tests, reconciliation evidence, and production cleanup proof.
```
