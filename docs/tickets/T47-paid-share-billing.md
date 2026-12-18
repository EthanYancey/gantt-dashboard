# T47 — Paid Share Billing Providers (Deferred)

## Status

Deferred. Do not implement in V2.0.0.

Start this ticket only after the free read-only share flow is released and the
first paid-share product boundary is explicitly approved.

## Problem

Gantt Dashboard V2.0.0 provides free, local-first dashboard tracking and
opt-in read-only sharing. A future hosted commercial tier may charge for paid
share capabilities or be distributed through a marketplace that requires a
payment protocol.

Payment is a server-side commercial capability. It must not weaken the local
Skill's zero-network, zero-dependency, no-account default.

## Service boundary

Payment belongs only to the hosted Relay or a separate billing service. The
local Skill and third-party viewer must never store provider secrets, create
trusted payment state, or grant entitlements without server verification.

Provider-neutral domain rules must be independent from Alipay and WeChat Pay.
Provider adapters may implement different wire protocols, signatures, callback
payloads, and marketplace requirements behind the same order and entitlement
interfaces.

## Planned scope

1. Define the paid product and entitlement explicitly before choosing a
   provider flow. Examples include a paid share tier, longer retention, or a
   marketplace-paid invocation. Do not add billing without a concrete paid
   capability.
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

## Non-goals

- No payment code in the V2.0.0 local Skill package.
- No Alipay or WeChat secret, private key, certificate, or webhook secret in
  source control, browser code, project state, or Agent output.
- No subscription, invoicing, tax, or multi-currency accounting unless a
  separate product decision requires them.
- No account system or team collaboration bundled into this ticket.
- No automatic migration of existing free shares into paid entitlements.

## Dependencies

- Released V2.0.0 encrypted sharing.
- Approved paid product and pricing boundary.
- Approved provider merchant accounts and sandbox credentials.
- A separate production-test approval and cleanup plan.

## Acceptance tests

- Provider-neutral tests prove duplicate requests and callbacks fulfill one
  order and grant one entitlement.
- Alipay and WeChat adapters verify signatures and reject forged, stale,
  replayed, wrong-merchant, or wrong-amount notifications.
- No entitlement is granted from client-reported payment success.
- Fulfillment confirmation happens only after authoritative provider
  verification and persisted state transition.
- Provider outage, timeout, and ambiguous callback states are retryable,
  auditable, and never grant access speculatively.
- Refund/cancellation behavior follows the approved product rule and does not
  weaken free local tracking.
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
