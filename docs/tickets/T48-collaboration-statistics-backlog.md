# T48 — Post-V2.0.0 Multi-Person Collaboration and Contribution Statistics

## Status

Deferred until after the V2.0.0 read-only subscription-sharing release.

This ticket records a future product direction only. It must not add
collaboration surfaces to the V2.0.0 scope, local Skill runtime, or Relay API.

## Future problem

Teams may later need more than one person to contribute progress evidence to
the same confirmed goal while still keeping the simple outcome-first Gantt
Dashboard model.

The V2.0.0 product deliberately remains a read-only sharing system. It has no
multi-person contribution, comments, roles, or contributor statistics.

## Planned discovery before implementation

1. Define the collaboration boundary and whether contributions happen only on
   hosted goals while the local Owner remains authoritative.
2. Decide the identity model for invited collaborators and how identity maps
   to the existing Owner subscription.
3. Decide the maximum number of collaborators per Owner, goal, or share. Do
   not guess a limit before usage and coordination cost are measured.
4. Decide which future subscription tier includes collaboration, how seats or
   collaborator limits interact with monthly/annual plans, and whether existing
   read-only viewers remain free.
5. Define evidence rules so collaborator claims never mutate confirmed goals
   directly. Ambiguous or unverified contributions must remain suggestions.

## Future statistics boundary

Possible collaboration statistics include:

- progress updates accepted as evidence;
- stage/task contributions by collaborator;
- review and approval participation;
- last contribution and latest verified evidence time;
- unresolved suggestions waiting for Owner confirmation.

Do not add keystroke monitoring, screen time, online-presence tracking, or
private activity surveillance. Statistics must describe verified project work,
not monitor people.

## Non-goals

- No collaboration in V2.0.0.
- No public comments or chat in the first collaboration proposal.
- No access to local files, logs, prompts, or unshared goals.
- No automatic collaborator mutation of Owner-confirmed scope or acceptance
  criteria.
- No contributor statistics before an evidence and privacy boundary is
  approved.

## Acceptance gate before implementation

- Product boundary, identities, permissions, collaborator ceiling, retention,
  privacy disclosures, and subscription entitlement rules are approved.
- Evidence-gated mutation tests cover collaborators with conflicting,
  ambiguous, or forged contributions.
- Owner controls show exactly what collaborators can see and change.
- Viewer/read-only sharing remains free unless a later explicit product
  decision changes that rule.
- A separate security and privacy review approves the new hosted trust
  boundary before release.

## Risk

```text
Door: one-way
Blast radius: shared project authority, collaborator identity, evidence history, subscription entitlements, and privacy expectations.
Rollback: disable collaboration invitations and contribution ingestion; retain the Owner-local tracking and read-only sharing paths.
Required approver: user approval after a separate discovery and privacy review.
Verification evidence: permission tests, evidence-conflict tests, quota tests, audit evidence, and deletion/revocation proof.
```
