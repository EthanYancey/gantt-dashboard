# T54 — Share Disclosure Modal

## Status

Implemented.

## Problem

The local Share dialog did not explain the hosting model before an Owner
started the connection flow. Owners had to discover the share link, encryption
model, payer, quota rules, and email verification path across separate pages.

## Scope

- Add four always-visible facts to the local Share dialog:
  - publishing creates one share link and uses one new-link credit;
  - snapshots are end-to-end encrypted before upload;
  - the sharer pays and viewing is free;
  - one billing email plus verification is the account path.
- Add a collapsed plan-and-quota disclosure directly below those facts.
- Add a three-step sharing-email flow: verify email, copy the one-time local
  connection code, then return to the local dialog to create the link.
- Keep the existing sharing-email and 16-character connection-code bridge.
- Keep all disclosure and quota copy bilingual in English and Chinese.
- Add browser coverage for the facts, collapsed pricing, localization, and
  responsive overflow.

## Preserved Behavior

- Sharing email verification, Alipay checkout, and one-time connection
  codes remain sharing-email responsibilities.
- No snapshot is uploaded by opening the dialog or connecting the sharing email.
- Local disclosure preview, explicit confirmation, end-to-end encryption,
  passcode protection, expiry, renew, revoke, and sync behavior are unchanged.
- Viewers remain free and need no account.

## Acceptance Tests

- The Share dialog shows four trust facts and three ordered steps in both
  languages.
- The pricing disclosure is collapsed by default and reveals CNY 19 monthly
  and CNY 128 annual pricing, 5 active links, and 30/365 creation credits.
- Browser regression passes at 1440, 1120, and 390 px with no horizontal
  overflow.
- Full local, Relay, browser, packaging, and release-sync suites pass.

## Risk

- Door: two-way.
- Blast radius: local Share dialog copy, disclosure layout, and browser
  regression assertions.
- Rollback: revert the UI commit and release; no backend or data migration.
- Required approver: repository owner for release.
- Verification evidence: browser test, full test suites, npm pack,
  GitHub Actions, and release v2.1.3.
