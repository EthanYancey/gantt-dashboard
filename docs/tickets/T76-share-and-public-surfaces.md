# T76 — V3 sharing and public surfaces

## Scope

- Apply the restrained evidence-workbench visual language to the local Share
  dialog, share confirmation, encrypted viewer, public home, subscription
  quota, bills, and refund pages.
- Improve heading hierarchy, section grouping, responsive density, buttons,
  labels, focus treatment, and reusable public chrome.
- Keep business order, endpoints, payloads, state, legal/privacy disclosures,
  and payment/account behavior unchanged.
- Extend browser coverage for the changed surfaces and shared chrome.

## Dependencies

- T75 visual principles and tokens.

## Preserved behavior

- Login-first quota flow, target selection, plan choice, checkout, payment
  disclosure, existing-link management entry, browser-session sync, bills,
  refund eligibility, and feedback remain.
- Every share still requires local disclosure and confirmation.
- Encryption, key placement, passcode handling, expiry, revoke, purge, local
  bridge pairing, and strict target allowlists remain unchanged.
- Viewer passcode/unavailable/decrypted states and language switch remain.

## Affected modules

- `skills/gantt-dashboard/assets/dashboard/share-dashboard.*`
- `skills/gantt-dashboard/assets/dashboard/share-confirm.*`
- `relay/assets/shared/*`
- `relay/assets/site/*`
- `relay/assets/quota/**`
- `relay/assets/viewer/*`
- sharing, quota, account, viewer, and responsive browser tests

## Acceptance tests

- Local, Relay, and browser suites pass.
- Changed surfaces have no page-level horizontal overflow at 375, 390, 768,
  1120, or 1440px.
- Interactive controls have accessible names and visible focus; dialogs close
  with Escape and restore focus.
- Type, control-size, status-with-text, contrast, and reduced-motion rules
  hold on the changed surfaces.
- Authentication, target selection, creation, confirmation, passcode unlock,
  checkout, bills, refund, feedback, and logout browser flows retain their
  order and behavior.
- Security and privacy copy remains materially equivalent and does not make a
  stronger cryptographic claim.

## Risk

Door: two-way

Blast radius: presentation and responsive layout across sharing and public
pages. Any change to authorization, payment, account, or crypto behavior stops
the ticket and requires a new risk classification.

Rollback: revert this ticket; routes, payloads, and stored data are unchanged.

Required approver: user approved full-chain structural V3 experience work.
