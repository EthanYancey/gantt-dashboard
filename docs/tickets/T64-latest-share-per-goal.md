# T64 — Keep only the newest active share link per goal

## Scope

- Within one sharing-email account, creating a new share link supersedes every
  older active link that contains any goal also selected by the new link.
- Revoke the entire overlapping older link, release its active-link slot, and
  preserve consumed creation credits.
- Store opaque SHA-256 goal binding keys on Relay; never send goal names,
  paths, tasks, progress, or content for matching.
- Mark superseded local sharer records revoked and disclose the rule in the
  Share confirmation UI.
- Validate locally known legacy share ids as optional supersession hints.

## Non-goals

- No cross-account invalidation.
- No change to monthly, annual, or experience-pass link limits.
- No automatic revival of links revoked by supersession on rollback.
- No aggregation across different projects or sharing emails.

## Preserved behavior

- Sync, renew, passcode rotation, revoke, and viewer access remain unchanged.
- Existing links belonging to another sharing email are untouched.
- Supersession still consumes the new link's creation credit.
- Encrypted snapshots remain end-to-end encrypted.

## Acceptance criteria

- Two new links from one account sharing any goal key leave only the newer link
  active; the older viewer link returns unavailable.
- A multi-goal new link revokes older links overlapping any selected goal.
- Creating a replacement while already at five active links succeeds and keeps
  active links at five.
- Another sharing-email account may use the same goal key without affecting the
  first account.
- Relay rejects malformed goal keys and ignores cross-account local hints.
- Local sharer state marks superseded records revoked.
- Share confirmation shows the supersession disclosure before creation.

## Dependencies

- Relay share store, billing reservation service, local share snapshot/service,
  and Share confirmation UI.

## Affected modules

- `skills/gantt-dashboard/scripts/lib/share-snapshot.mjs`
- `skills/gantt-dashboard/scripts/lib/share-service.mjs`
- `skills/gantt-dashboard/scripts/lib/share-relay-client.mjs`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.html`
- `skills/gantt-dashboard/assets/dashboard/share-dashboard.js`
- `skills/gantt-dashboard/assets/dashboard/i18n.js`
- `relay/lib/share-store.mjs`
- `relay/lib/billing-service.mjs`
- `relay/lib/server.mjs`
- `test/share-core.test.mjs`, `test/share-cli.test.mjs`,
  `relay/test/server.test.mjs`, `browser-tests/share-dashboard.spec.mjs`

## Risk

Door: one-way

Blast radius: active share links, viewer availability, active-link capacity,
and Relay share metadata.

Rollback: deploy the previous release and ignore the additive
`share_goal_bindings` table. Superseded links remain revoked and are not
restored automatically.

Required approver: user explicitly requested that creating another link for
the same goal automatically invalidate older links.
