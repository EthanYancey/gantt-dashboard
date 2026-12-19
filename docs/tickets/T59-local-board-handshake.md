# T59 — Local task-goal boards handshake

## Scope

- Remove the connection-code action from the shared account popover.
- Add a body-level **Local task-goal boards** section to the billing page.
- Receive an origin-checked, tab-scoped list of up to five board names from the
  local Gantt Dashboard opener. No progress, status, timestamps, internal IDs,
  paths, tasks, logs, source, or project content may be sent.
- Keep the loopback origin only as tab-scoped routing metadata for one-click
  return.
- Show one card when one goal exists and a vertical list when several exist.
- Show a visible privacy disclosure stating that project data is limited to
  board names plus the loopback routing origin, and that both stay in the
  current browser tab, are not uploaded to the Relay, and are not written into
  billing storage.
- Serve local dashboard responses with `Referrer-Policy: no-referrer` so the
  loopback origin is not leaked when billing opens.
- Omit unnamed or legacy goals whose display title falls back to an internal
  registry ID.
- Generate a one-time code on the Relay and open the loopback dashboard with
  the code and selected goal in the URL fragment.
- Consume the fragment in the local dashboard, connect the sharing email, clear
  the fragment, open the Share dialog, and preselect the goal.
- Keep a manual connection-code fallback in the billing body.

## Dependencies

- Existing `POST /api/billing/connect-code` and local `/api/share/connect`.
- Existing shareable-goal projection from `listShareableGoals`.

## Affected modules

- `relay/assets/shared/account.js`
- `relay/assets/billing/index.html`, `app.js`, `styles.css`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`,
  `share-dashboard.js`, `i18n.js`, `styles.css`
- Billing and share-dashboard browser tests

## Acceptance tests

- Account popover has logout and created-link management, but no connection-code
  panel.
- Billing shows a locked local-board state before entitlement and a goal list
  after active entitlement.
- One-name and multi-name manifests render correctly; more than five names are
  rejected.
- Handshake rejects non-loopback origins, wrong `event.source`, wrong request
  IDs, malformed payloads, and any field outside the board-name allowlist.
- Handshake rejects manifests above five names and never emits fallback IDs.
- Clicking **Connect this board** sends a one-time code through the loopback
  fragment, and the local dashboard auto-connects and preselects the goal.
- Manual connection-code fallback still works.
- Web/PWA memory cost stays bounded; Relay stores no goal metadata.

## Risk

Door: one-way

Blast radius: local-dashboard → hosted-billing browser handshake and explicit
privacy guarantee; no billing, payment, or entitlement schema changes.

Rollback: remove the local-board body section and handshake listeners; the
collapsed manual connection-code fallback and existing `/api/billing/connect-*`
backend remain.

Required approver: user explicitly approved the design and privacy boundary
before implementation.

Verification evidence: 26 browser tests, 72 Relay tests, 229 local tests, and
manual desktop/mobile visual inspection.
