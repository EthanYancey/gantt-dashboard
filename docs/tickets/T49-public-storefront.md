# T49 — Public Storefront for Alipay Review

## Status

Implemented for V2.0.0. The storefront stays inside the optional Relay so the
local Skill remains zero-network and zero-dependency.

## Problem

Alipay Computer Website Payment review requires real public pages for the home
page, product/service page, and payment page. Redirecting `/` directly to the
billing console did not provide a product overview or an independently
browsable service and refund description.

## User-visible behavior

- `/` serves an indexable product overview with one live interface example:
  selecting a task updates the visible evidence.
- `/pricing/` explains monthly and annual plans, quotas, refund terms, email
  receipts, and the Alipay-only first phase.
- `/billing/` remains the Owner checkout and account-management surface.
  `?plan=monthly` and `?plan=annual` preselect a plan.
- Every public page displays `皖ICP备2026041999号-1` and links to
  `https://beian.miit.gov.cn/`.
- Marketing pages are indexable; billing and read-only viewer pages remain
  `noindex`.
- WeChat Pay is absent from public UI and copy in V2.0.0.

## Architecture and data flow

- Static HTML/CSS/JS lives under `relay/assets/site/` and is served by the
  existing Relay process. No framework, runtime dependency, CDN, analytics, or
  external request is added.
- `relay/lib/server.mjs` maps `/`, `/pricing/`, `/site/styles.css`, and
  `/site/site.js` to static files with the existing strict CSP.
- `relay/lib/billing-plans.mjs` is the canonical source for prices, plan days,
  new-link credits, and the active-link limit. The Relay injects those values
  into storefront and billing HTML at response time so static copy cannot
  drift from billing enforcement.
- The home-page interaction is local DOM state only. Pricing and plan links are
  static links to `/billing/`; no payment or entitlement state is created
  before the existing verified checkout flow.
- The examples are synthetic product data and are not read from the user's
  machine.

## Non-goals

- No new framework, CMS, account system, CDN, telemetry, blog, or payment
  provider.
- No WeChat Pay UI or production configuration in V2.0.0.
- No free hosted sharing or automatic renewal.

## Acceptance criteria

- Node tests cover public routes, ICP links, plan content, Alipay-only copy,
  and absence of WeChat UI.
- Browser tests cover the live evidence interaction, deep-link plan selection,
  no external requests, and horizontal overflow at 390px.
- `lint.mjs` reports 0 FAIL/0 WARN for storefront and billing source.
- `inspect.mjs` reports 0 FAIL at 1440/768/390 for `/`, `/pricing/`, and
  `/billing/`.
- Production verification checks HTTPS, `/api/health`, root 200, billing 200,
  and unauthenticated account API 401.

## Risk

```text
Door: one-way
Blast radius: public marketing copy, Alipay review pages, and checkout entry.
Rollback: deploy the previous `/opt/gantt-dashboard` backup and restore root
  routing without changing local tracking or encrypted share records.
Required approver: user; payment/provider changes remain separately gated.
Verification evidence: Node/browser suites, design inspect, production health,
  and public route checks.
```
