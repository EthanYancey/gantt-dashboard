# T61 — Billing login-first board dashboard

## Scope

- Change `/billing/` to a login-first flow:
  - Signed-in sharing email goes directly to the billing dashboard.
  - Signed-out visitors see email verification before boards or plans.
- After sign-in, render sections in this order:
  1. local task-goal board list (at most five valid names);
  2. plans and recharge/payment controls.
- Each local board card exposes two actions:
  - **直接创建分享链接** when the signed-in email has at least one new-link
    credit. This returns to the local board and opens its share-creation flow;
    it does not bypass Gantt Dashboard's local disclosure confirmation.
  - **用一次性连接码创建分享链接** using the existing one-time code exchange.
- Add a personal-module one-time connection-code generator with copy control
  for projects on another computer.
- Remove the duplicate one-time-code generator from the billing body.
- Do not request local board names before email sign-in succeeds.

## Preserved behavior

- The billing page receives only up to five board names plus the loopback
  routing origin through the origin-checked browser handshake.
- No progress, status, timestamps, task IDs, paths, logs, or source cross the
  browser handshake or enter Relay storage.
- Encrypted share creation, exact local disclosure confirmation, billing,
  entitlement, Alipay checkout, refunds, links, and viewer behavior remain
  unchanged.
- No new resident process or runtime dependency is introduced.

## Acceptance criteria

- Signed-out `/billing/` shows email login and keeps boards, plans, and payment
  hidden.
- A valid email-code session hides login and immediately shows boards above
  plans without an extra navigation step.
- Local board names are requested only after sign-in.
- Signed-in users with zero local names still see an empty board state and the
  plans module below it.
- Each received board card has two buttons. The direct action is disabled when
  there are no new-link credits; the one-time-code action remains available.
- **直接创建分享链接** opens the local board with a non-secret share-action
  fragment and opens the Share dialog without auto-creating or auto-uploading.
- **用一次性连接码创建分享链接** keeps the existing one-time code flow and
  preselects the board.
- The account popover exposes **生成一次性连接码**, shows the code and expiry,
  and supports copying. Logout clears the visible code.
- Logout returns to email login and hides boards, plans, and payment.
- Desktop 1440/1120 and mobile 390 px layouts have no horizontal overflow.

## Dependencies

- Existing Relay `/api/billing/connect-code` endpoint.
- Existing local board-name handshake in `relay/assets/billing/app.js` and
  `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`.

## Affected modules

- `relay/assets/billing/index.html`, `app.js`, `styles.css`
- `relay/assets/shared/account.js`, `chrome.css`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`
- `relay/test/server.test.mjs`
- `browser-tests/relay-billing.spec.mjs`

## Risk

Door: one-way

Blast radius: public billing entry flow, email-session presentation, account
popover, and loopback share handoff.

Rollback: restore the previous billing markup/scripts and local handshake
handler. Relay APIs, payment records, account sessions, and share records are
unchanged.

Required approver: user explicitly requested the login-first order, board
actions, plans below boards, and personal-module connection code in the
current request.

Verification evidence: Relay tests, browser tests, responsive inspection,
production build/static checks, GitHub release, npm publication, and production
billing-page smoke check.
