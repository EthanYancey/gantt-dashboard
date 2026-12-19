# T60 — Local email-code sign-in

## Scope

- Replace the local Share dialog's billing-connection prompt with an email-code
  sign-in module on the **Create link** page.
- Tell the sharer that email sign-in enables link creation and sharing.
- Tell the sharer that a project on another computer can use a one-time
  connection code obtained from the signed-in account.
- Proxy the existing Relay email verification request and verification calls
  through the loopback server.
- Store the returned Relay session token only in the local application data
  store. Never return it to the browser or Agent-facing output.
- Remove the local **Plans & quota** page and its duplicate plan/quota UI.
- Link to `https://seekskills.online/billing/` for post-sign-in plans, quota,
  and account management.
- Keep the manual one-time connection-code path as a collapsed fallback.

## Preserved behavior

- Existing Relay email verification endpoints, billing, entitlement checks,
  encrypted share creation, sync, renewal, passcode rotation, revoke, and
  viewer behavior remain unchanged.
- Local-owner origin and request-marker checks remain required for all share
  API calls.
- No project files, progress, task data, logs, paths, or source are uploaded
  during sign-in.
- The local runtime remains on-demand with no new resident process or runtime
  dependency.

## Acceptance criteria

- The Share dialog has one **Create link** page with no **Plans & quota** tab,
  plan cards, or quota card.
- The sign-in module shows email input, **Send code**, verification-code input,
  and **Verify and sign in** after a code is requested.
- English and Simplified Chinese copy explains local link creation and the
  one-time connection-code path for another computer.
- Requesting a code calls local `POST /api/share/email/request`; verification
  calls local `POST /api/share/email/verify`.
- Successful verification stores the Relay session locally, hides the sign-in
  module, and reveals share creation without exposing the session token.
- Invalid email and invalid verification code failures show recoverable
  messages.
- The billing link resolves to `https://seekskills.online/billing/`.
- Existing browser coverage for manual connection, share lifecycle, local
  board handoff, responsive layout, and privacy still passes.

## Dependencies

- Existing Relay `POST /api/billing/email/request` and
  `POST /api/billing/email/verify` routes and `gd_owner_session` cookie.
- Existing local share store and loopback request-protection layer.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/share-relay-client.mjs`
- `skills/gantt-dashboard/scripts/lib/share-service.mjs`
- `skills/gantt-dashboard/scripts/lib/server.mjs`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`
- `skills/gantt-dashboard/assets/dashboard/i18n.js`
- `skills/gantt-dashboard/assets/dashboard/styles.css`
- `test/share-server.test.mjs`
- `browser-tests/share-dashboard.spec.mjs`

## Risk

Door: one-way

Blast radius: local-to-Relay email authentication boundary, local session
storage, and the Share dialog's primary entry path.

Rollback: restore the previous Share dialog and remove the two local email
proxy routes. Existing Relay email verification, connection-code exchange, and
all share records remain compatible.

Required approver: user explicitly requested direct verification-code sign-in,
removal of the local quota page, and release in the current request.

Verification evidence: local server tests, browser tests, two-axis review,
responsive inspection, regenerated synthetic assets, GitHub release, and npm
publication.
