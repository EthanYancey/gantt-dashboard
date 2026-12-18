# T45 — V2.0.0 Owner Share Dashboard UI and Read-only Viewer Integration

### Implementation progress

- Done: Owner **Share** dialog in the live dashboard; hosted account connection
  via one-time code from the billing page; confirmed/completed goal
  multi-select; Standard/Minimal, 7/14/30-day expiry default 14, optional
  passcode; exact included/excluded confirmation view; local-data-loss and
  no-auto-sync warnings; masked/reveal link and passcode cards; copy controls;
  pending-sync indicator; manual sync preview/confirmation; renew; revoke;
  passcode rotation; retry publish; connection/disconnection; EN/ZH copy.
  Viewer now has EN/ZH switching, read-only header, last-updated and
  last-refreshed timestamps, manual-only refresh, goal switcher, Standard
  scope/out-of-scope/acceptance/stages/groups/tasks, Minimal omission rules,
  and fail-closed missing-key/wrong-key/tamper/revoked states. Browser tests
  cover desktop/tablet/mobile overflow, no polling/SSE/WebSocket, copy/reveal,
  lifecycle actions, private-field canaries, and password/error states.
- Pending: final V2 documentation/screenshot sweep and release/deploy in T46.

## Scope

1. Add Owner local Gantt Dashboard share panel:
   goal multi-select, standard/minimal preset, 7/14/30 expiry default 14,
   optional 4-char passcode, masked/reveal, create confirmation, copy link,
   sync pending indicator, manual sync, renew, revoke, rotate passcode, and
   local-data-loss warning.
2. Add pre-share confirmation view showing exact included/excluded fields and
   destination `https://gantt.tryagainplz.com`.
3. Add read-only viewer UI states: password gate, decrypt error, expired/
   revoked/unavailable, goal switcher, read-only header, last updated/refreshed
   timestamps, and manual Refresh.
4. Ensure viewer has no edit controls and no automatic network polling.
5. Add bilingual EN/ZH copy and browser regression tests.

## Non-goals

- No multi-person editing/comments.
- No cross-project merge.
- No change to v1 progress/Gantt interactions.

## Dependencies

- T43, T44.

## Affected modules

- `skills/gantt-dashboard/assets/dashboard/index.html`, `app.js`, `i18n.js`,
  `styles.css`
- `relay/public/` viewer assets
- `browser-tests/`, `test/*dashboard*`, `test/*share*`
- README/recipe/demo generators if UI screenshots change

## Acceptance tests

- Owner panel requires explicit confirmation and shows exact disclosure;
  passcode starts masked and reveal toggle works.
- Two-goal share shows a simple switcher; minimal hides scope/acceptance/tasks;
  standard shows progress bars but never private fields.
- Viewer loads on open and refresh only; network trace proves zero polling/SSE/
  WebSocket; manual Refresh fetches latest snapshot.
- Password gate blocks content until correct passcode; rotation/revoke/expiry
  invalidates viewer session; wrong key/tamper shows safe error.
- 1440/1120/390 px responsive browser tests pass; no mutation controls exist
  in viewer.

## Risk

```text
Door: one-way
Blast radius: Owner share UI, viewer presentation, passcode/session UX.
Rollback: remove share panel/viewer changes; v1 dashboard behavior preserved.
Required approver: user approved visual sharing/password/privacy behavior.
Verification evidence: browser suite plus CLI/Relay contract tests and privacy canaries.
```
