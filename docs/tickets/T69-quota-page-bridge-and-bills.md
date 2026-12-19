# T69 — Quota-page bridge UI and account bills/refund entry

## Scope

- Replace the opener-only `postMessage` local-board handshake with local
  bridge auto-load.
- Read `#gd-bridge-pair=<code>`, exchange it at the fixed bridge, clear the
  fragment, and store only loopback origin + token in browser `localStorage`.
- On direct `/quota/` visits, fetch `/api/quota/bridge/targets` with a bounded
  timeout after sign-in. Show offline/retry, empty, and re-pair states.
- Local Share panel adds project-level “在订阅额度页显示此项目” opt-in,
  pairing status, re-pair, and disconnect controls.
- **直接创建分享链接** calls authenticated bridge `open` and opens the target
  project with the selected goal and share confirmation fragment.
- Account popover adds **账单** link to `/quota/bills/`.
- Re-compose the account popover hierarchy: verified email + entitlement
  status; one compact plan/expiry block; two quota metrics; primary **账单**
  action; default-collapsed **跨设备连接码** and **已创建链接** disclosures;
  quiet logout footer. Remove redundant labels/cards and keep 390px layout,
  keyboard focus, and hover/click behavior accessible.
- Add `/quota/bills/` page listing verified email orders, statuses, refund
  eligibility, and reasons. Eligible orders open login-protected
  `/quota/bills/<orderId>/refund/` confirmation page.
- Email `/quota/refund/<token>` no-login flow remains unchanged and shares
  the same refund rule evaluator.
- Add a shared-footer **产品意见** entry on every public page. Clicking opens
  an accessible response dialog naming `514614690@qq.com`, with `mailto:` and
  copy-email actions, explicit copy success/failure feedback, Escape/backdrop
  close, focus return, and mobile layout.
- Add responsive, accessible, low-motion UI and browser tests for desktop and
  390px mobile.

## Non-goals

- No payment-provider or refund-rule change.
- No old `/billing/` page UI.

## Preserved behavior

- Sign-in remains required before local target list or plans are shown.
- Existing one-time login connection-code flow and email-code sign-in remain.
- No progress, tasks, paths, logs, or source cross to the quota page or Relay.
- Opening the product-feedback dialog makes no network request.

## Acceptance tests

- Pairing fragment is exchanged, removed from URL, stored only as local origin
  + token; old token rejected after re-pair.
- Direct page auto-load works while bridge runs. Offline retains token and
  shows retry; 401/403 clears token and shows re-pair state; empty shows an
  explicit empty state.
- Clicking create on a local target starts/reuses that project's dashboard,
  opens the chosen goal, and reaches local disclosure confirmation.
- Account popover has **账单**; bills page lists only the verified email's
  orders; eligible refund opens protected confirm page; ineligible shows
  reason; email token flow still works.
- Home, quota, bills, and refund footers show **产品意见**; the dialog exposes
  `514614690@qq.com`, `mailto:`, and copy behavior without network requests.
- Account popover shows the new primary/secondary hierarchy, has no duplicated
  plan labels, exposes **账单** prominently, and keeps one-time code and
  created links collapsed by default at desktop and mobile widths.
- No old postMessage local-board listener remains.
- Browser suite covers desktop/mobile, keyboard, focus, CSP, and no external
  requests beyond the approved quota API and loopback bridge.

## Dependencies

- T66 quota routes/APIs/bills backend.
- T67 project opt-in + LRU targets.
- T68 local bridge endpoints/pairing.

## Affected modules

- `relay/assets/quota/*`, `relay/assets/shared/account.js`, `relay/assets/site/*`
- `relay/lib/server.mjs`, `quota-service.mjs`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.*`, `i18n.js`,
  `server.mjs`, local bridge CLI/API
- `browser-tests/`

## Risk

Door: one-way

Blast radius: local pairing auth, quota-page target rendering, local dashboard
launch path, account bills and refund entry.

Rollback: remove bridge auto-load UI and bills route; keep local tracking and
existing email/server flow. Clear stored browser token and bridge auth state.

Required approver: user explicitly requested automatic local target loading,
account bills entry, and refund entry with improved UI.
