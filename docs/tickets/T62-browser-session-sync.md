# T62 — Browser email-session sync into local dashboard

## Scope

- When the local Share dialog opens and no local sharing-email session exists,
  open a short-lived Relay popup to check the browser's existing Relay login.
- The popup URL carries only the loopback origin and a random nonce in the URL
  fragment. The HTTP request contains neither project data nor the loopback
  origin.
- If the browser is signed in, the popup requests the existing one-time local
  connection code and posts it only to the exact loopback opener origin.
- The local dashboard exchanges that code server-side for its existing local
  session. The long-lived Relay session never enters browser output.
- If the browser is signed out, the popup closes without an error and the
  existing email verification-code form remains available.
- Use a dedicated mode of the existing `/billing/` page so no new Relay server
  route or service restart is required.

## Preserved behavior

- The popup may open only from a Share-panel action or direct-share return.
- Local tracking, dashboard rendering, exports, and project storage remain
  local and offline-capable.
- The popup exchanges no project content, progress, paths, tasks, logs, or
  source.
- Existing OTP sign-in, one-time-code fallback, board handoff, and share
  confirmation behavior remain available.
- Session tokens stay in server-side local application data.

## Acceptance criteria

- A browser already signed in at the Relay causes the local Share panel to
  become connected without a second verification code.
- A signed-out browser closes the popup and leaves the OTP form usable.
- A blocked or failed popup falls back quietly to OTP sign-in.
- Relay accepts only loopback origins and posts the one-time code only to that
  exact origin.
- Browser tests cover both the real Relay sync popup and local-dashboard
  automatic connection.
- Existing share creation, OTP, manual code, privacy, and responsive tests
  still pass.

## Dependencies

- Existing Relay `/api/billing/account` and `/api/billing/connect-code`.
- Existing local `/api/share/connect`.

## Affected modules

- `relay/assets/billing/app.js`, `styles.css`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`, `i18n.js`
- `browser-tests/relay-billing.spec.mjs`
- `browser-tests/share-dashboard.spec.mjs`

## Risk

Door: one-way

Blast radius: local Share-panel authentication speed-up and the public billing
page's hash-triggered sync mode.

Rollback: remove the popup invocation from the local Share panel and remove the
hash-triggered mode from billing `app.js`. Existing OTP and share APIs remain
compatible.

Required approver: user explicitly requested automatic reuse of an existing
browser email login after local dashboard refresh.

Verification evidence: relay and local browser tests, full local/Relay/browser
suites, responsive checks, package verification, GitHub Release, npm publish,
and production static-asset deployment.
