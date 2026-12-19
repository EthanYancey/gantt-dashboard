# T56 — Local Share Quota Visibility

## Status

Implemented.

## Problem

The local Share dialog showed active-link count, but not remaining new-link
credits or subscription expiry. Owners had to leave the local flow to inspect
the hosted billing page before deciding whether to create a link.

## Scope

- Read the hosted account entitlement through the stored local Owner session
  whenever the connected Share dialog refreshes.
- Show remaining new-link credits, active links `x / 5`, and subscription
  expiry in the local Share dialog.
- Keep the quota card hidden for unconnected devices and viewer pages.
- Surface reconnect/unavailable state without blocking local goal selection or
  the existing disclosure flow.
- Add bilingual copy, responsive styles, local server tests, and browser
  coverage.

## Preserved Behavior

- Only verified local Owner sessions can request quota.
- Viewer links remain read-only and never receive Owner session state.
- Opening the Share dialog does not upload snapshots or create links.
- Existing link creation, sync, renewal, rotation, and revocation contracts
  remain unchanged.

## Acceptance Tests

- Connected Share overview includes normalized entitlement fields.
- Disconnected overview returns no entitlement.
- Connected browser flow renders remaining credits, active links, expiry, and
  localized labels.
- Third-party viewer pages do not render quota UI.
- Local and browser regression suites pass.

## Risk

- Door: two-way.
- Blast radius: local Share dialog and one authenticated Relay read.
- Rollback: remove the quota section and `getAccount` method; no stored data
  migration is required.
- Required approver: repository owner for release.
- Verification evidence: local tests, browser tests, Relay tests, GitHub
  Actions, and v2.2.0 release.
