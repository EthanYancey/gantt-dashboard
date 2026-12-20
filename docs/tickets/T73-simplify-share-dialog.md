# T73 — Simplify the Share dialog and move quota entry to Cloud link

## Scope

- Keep the four-fact disclosure as the first Share-dialog surface.
- Add one right-aligned **Cloud link** button directly below the disclosure
  and above email sign-in.
- Make **Cloud link** the single quota and existing-link management entry by
  opening `https://seekskills.online/quota/` with a one-time bridge pairing
  code.
- Remove the local quota-page project card, paired/re-pair/disconnect
  controls, logged-in **Plans and quota** link, signed-out footer duplicate,
  active-link counter, and sharer-management list.
- Keep one compact latest-link result after creation so a sharer can still
  retrieve the full secret link and optional passcode. It stays masked by
  default and exposes only local reveal/copy actions.

## Non-goals

- No Relay API, quota calculation, payment, auth, bridge protocol, encryption,
  share-record schema, CLI lifecycle, or datastore change.
- No re-introduction of a local link-management list.
- No automatic upgrade, background daemon, or new network request.

## Preserved behavior

- Active, confirmed goals remain automatically enrolled in the five-target
  loopback bridge.
- The bridge still exposes only opaque ids and display names.
- Existing pairing, login, preview, confirmation, encryption, supersession,
  expiry, renew, revoke, and passcode APIs remain compatible.
- Snapshots are still encrypted before upload; the full key remains local and
  in the URL fragment only.

## Acceptance tests

- The Share dialog has the disclosure, right-aligned Cloud link, then sign-in
  in vertical order.
- Removed selectors (`#share-bridge-section`, `#share-links-view`,
  `#share-portal-link-connected`, `#share-links-count`, share-link cards) do
  not exist.
- Cloud link opens the quota page with a one-time `gd-bridge-pair` fragment
  and the existing bridge accepts the code.
- Logged-in state shows email, a quiet **Sign out** action, and no separate
  **Plans and quota** entry.
- Link creation shows the compact latest-link result; link and passcode are
  masked by default, reveal/copy work locally, and the old management list
  stays absent.
- 1440 / 1120 / 390 px dialogs have no horizontal overflow.

## Dependencies

- T68, T69, T71, T72.

## Affected modules

- `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`
- `skills/gantt-dashboard/assets/dashboard/i18n.js`
- `skills/gantt-dashboard/assets/dashboard/styles.css`
- `browser-tests/share-dashboard.spec.mjs`
- release documentation and synthetic assets

## Risk

Door: two-way

Blast radius: local Share dialog DOM, copy, styling, and browser regression
coverage. Backend pairing, share storage, encryption, quota, and CLI contracts
are unchanged.

Rollback: restore the v2.7.2 Share dialog assets; existing share records and
APIs remain compatible.

Required approver: user requested the duplicate-surface removal and Cloud link
entry.

Verification evidence: `npm test`, `npm run test:relay`,
`npm run test:browser`, `npm pack --dry-run`, generated demo and recipe assets,
GitHub Actions, Release, and npm propagation.
