# T47 — V2.0.0 Owner Subscription Billing

## Status

Required for the V2.0.0 commercial release.

The subscription boundary is provisionally approved. Provider credentials,
merchant-account verification, email-delivery infrastructure, and production
testing still require separate approval before implementation.

V2.0.0 public payment scope is Alipay only. The WeChat Pay adapter and tests
remain dormant in the repository for a later release but are not exposed in
the billing UI, not configured in production, and not part of V2.0.0
acceptance.

### Implementation progress

- Done: SQLite-backed Owner email verification and sessions, account-global
  entitlement ledger, pending orders, idempotent verified payment/refund
  ingestion, stacked monthly/annual terms, five-active-link and 30/365
  creation quotas, lapsed-credit expiry, seven-day conditional refunds,
  verified email change, and restrictive database permissions.
- Done after the original slice: explicit logout/session revoke, 30-day portal
  sessions, renewal/expiry mail scheduling, Alipay payment and refund query
  reconciliation workers, one-time local account connection codes, hosted
  billing/entitlement/shares UI, and browser-tested Alipay checkout. The
  original WeChat adapter and QR tests remain as dormant future-version code.
- Pending: provider production credentials/configuration, merchant-account
  and email-domain verification, and production deployment. Basic
  verified-email, order, account, visually reviewed hosted billing page, and
  webhook routes are complete. T43 also contains the Alipay RSA2 adapter and
  dormant WeChat Pay API v3 code; only Alipay is exposed and acceptance-tested
  for V2.0.0.

## Problem

Gantt Dashboard local tracking and offline exports remain free. In V2.0.0,
the Owner needs an active monthly or annual subscription to publish a hosted
read-only project link. Third-party viewing remains free and requires no
account.

Payment is a server-side commercial capability. It must not weaken the local
Skill's zero-network, zero-dependency, no-account default.

## Approved provisional commercial boundary

- The Owner pays for hosted sharing; the third-party viewer pays nothing.
- V2.0.0 provides no free real-time-share trial. Local tracking, local export,
  and the local share preview remain free.
- The subscription purchase surface appears only after the Owner has generated
  a local share preview and explicitly chooses to publish a hosted live link.
  It never appears for installation, local viewing, export, existing-link
  sync, renewal, revocation, passcode rotation, or third-party reading.
- The Owner completes email verification and payment on
  `seekskills.online`. Email, one-time codes, payment credentials, and
  provider responses never pass through the Agent conversation or CLI input.
- Email must be verified before a subscription order can be created. The
  verified email receives receipts, plan/quota details, expiry and renewal
  reminders, and security notices. Marketing email is disabled by default.
- The Owner can change email after verifying both old and new addresses.
  Subscription term, remaining quota, orders, and refund eligibility stay with
  the account; the old address receives a security notice.
- There is no login-device cap in V2.0.0. A new device still requires email
  verification. Subscription, active-link, and creation quotas are
  account-global; content keys remain local.
- V2.0.0 sells 30-day monthly and 365-day annual terms manually. Automatic
  renewal and automatic provider debit are not supported.
- Initial server-configured prices are CNY 19 monthly and CNY 128 annual.
  Existing orders and terms retain the purchase-time price.
- Every paid order starts from the later of payment time or current expiry and
  adds its purchased days. Its 30 or 365 new-link credits are added
  immediately and can accumulate until account expiry. Unused credits expire
  with the subscription. Switching monthly to annual does not forfeit
  remaining days and has no proration credit or automatic refund.
- A self-service full refund is allowed for seven days after payment only when
  no new-link credit has been consumed and no active hosted link exists.
  After paid capability is used, automatic refunds stop; duplicate or abnormal
  charges use manual review. The exact rule, rule version, timestamp,
  verified email, and order are recorded only after the user confirms it
  before payment.
- V2.0.0 sends electronic receipts and entitlement statements by email. It does
  not offer automated tax invoicing.
- Monthly and annual subscriptions both allow at most five active hosted share
  links.
- Monthly includes up to 30 new share-link creations per billing cycle.
- Annual includes up to 365 new share-link creations per billing cycle.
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
   and annual plans, including the account-global active-link and new-link
   quotas above.
2. Add a provider-neutral order state machine covering creation, pending,
   paid, fulfilled, expired, cancelled, refunded, and reconciliation states.
3. Add passwordless Owner account onboarding at the hosted portal with
   pre-payment email verification, short-lived one-time codes, rate limits,
   server-side sessions, verified-email change, and receipt delivery.
4. Add idempotency keys and durable order persistence for client retries,
   duplicate callbacks, provider retries, and concurrent verification.
5. Integrate direct Alipay checkout on the hosted billing page.
6. Keep the existing WeChat Pay adapter dormant for a later release; V2.0.0
   does not expose or configure it.
7. Add a SkillHub payment adapter only if the marketplace explicitly requires
   it. If required, the adapter must preserve:
   - `402` payment challenge and bill delivery;
   - credential-bearing retry;
   - signed payment verification and callback validation;
   - fulfillment confirmation only after authoritative verification;
   - durable order storage, replay protection, and idempotency.
8. Add entitlement issuance and revocation only from verified server state.
   Share access must continue to enforce expiry, revocation, passcode
   rotation, and encrypted snapshot rules independently of payment.
9. Add the seven-day conditional self-service refund workflow and provider
   refund reconciliation without restoring consumed credits.
10. Add operational controls: provider secret management outside the
   repository, webhook replay protection, audit events without sensitive
   payloads, retry/backoff, provider reconciliation, and manual recovery.
11. Add user-visible paid-state errors and recovery without exposing provider
   internals. A payment failure must never mutate local project tracking.
12. Add billing UI in the hosted Owner surface only. The local dashboard may
   display non-sensitive subscription and quota status, but no payment secret
   or provider credential may enter project state or Agent output.
13. Enforce limits atomically on Relay so concurrent create requests cannot
    exceed five active links or the billing-cycle creation allowance.

## Non-goals

- No payment code in the V2.0.0 local Skill package.
- No Alipay or WeChat secret, private key, certificate, or webhook secret in
  source control, browser code, project state, or Agent output.
- No tax, invoice, coupon, or multi-currency accounting unless a separate
  product decision requires them.
- No free real-time-share trial, automatic renewal, or automatic provider
  debit in V2.0.0.
- No login-device cap or device-management list in V2.0.0.
- No multi-person collaboration, contributor statistics, or collaborator
  limits in this ticket.
- No automatic migration of existing free shares into paid entitlements.

## Dependencies

- Released V2.0.0 encrypted sharing.
- Approved provider merchant accounts and sandbox credentials.
- Approved transactional-email sender domain and provider credentials.
- A separate production-test approval and cleanup plan.

## Acceptance tests

- Provider-neutral tests prove duplicate requests and callbacks fulfill one
  order and grant one entitlement.
- No hosted link can be created or renewed without an active entitlement;
  local tracking, local preview, local export, and third-party viewing remain
  free.
- Entitlement tests enforce five active links and 30/365 new-link quotas under
  concurrent requests without changing existing-link sync behavior.
- Early renewal stacks days and credits from the later of payment time or
  current expiry. Expired unused credits do not return after later renewal.
- Renewal, revocation, and passcode rotation still work when creation quota is
  exhausted.
- Email verification is mandatory before order creation; verification codes,
  receipts, quota statements, expiry reminders, and email-change notices are
  sent to the verified address.
- Seven-day refund succeeds only with zero consumed new-link credits and zero
  active hosted links; payment cannot start until the payment page records
  the user's confirmation of its terms and refund rule.
- No free-trial entitlement is created. New devices are not device-capped,
  but require email verification and see account-global quotas.
- The V2.0.0 Alipay adapter verifies signatures and rejects forged, stale,
  replayed, wrong-merchant, or wrong-amount notifications. The dormant
  WeChat adapter keeps its internal tests for the later release.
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
