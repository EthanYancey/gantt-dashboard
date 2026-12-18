# T42 — V2.0.0 Share Policy, Sanitizer, E2E Envelope, Store, and Consent

## Scope

Implement pure V2.0.0 share foundations:

1. Share policy constants: Relay origin, expiry choices/default, presets,
   passcode alphabet/normalization, eligible goal statuses, field disclosure.
2. Allowlist-based `ShareSnapshotV1` builder for one or multiple confirmed/
   completed goals from the same project tracking dashboard.
3. Canonical JSON hash and local preview/consent token binding.
4. AAD-bound AES-256-GCM envelope using a random 256-bit key.
5. Case-insensitive 4-character `A-Z0-9` passcode generation and KDF verifier.
6. Local Owner share state under platform app data (not project/repo), strict
   permissions, atomic writes, and lost-state warning metadata.

## Non-goals

- No Relay HTTP server, viewer page, local dashboard panel, or CLI wiring.
- No multi-person collaboration, accounts, billing, or cross-project merge.
- No automatic upload, polling, SSE/WebSocket, or permanent links.

## Dependencies

- `SPEC.md` section 3.23 and acceptance criteria 109-119.
- Existing goal registry, workspace snapshot, forecast, and store helpers.

## Affected modules

- `SPEC.md`, `AGENTS.md`
- New `skills/gantt-dashboard/scripts/lib/share-policy.mjs`
- New `skills/gantt-dashboard/scripts/lib/share-snapshot.mjs`
- New `skills/gantt-dashboard/scripts/lib/share-crypto.mjs`
- New `skills/gantt-dashboard/scripts/lib/share-store.mjs`
- New `skills/gantt-dashboard/scripts/lib/share-consent.mjs`
- New `test/share-core.test.mjs`, `test/share-privacy.test.mjs`

## Acceptance tests

- Only active/completed goals with confirmed goal authority are eligible.
- Standard preset includes scope/acceptance/stages/tasks/dates/ETA/evidence
  summary; minimal excludes them. Both exclude notes, blockers, owners,
  dependencies, raw evidence, command output, paths, sources, logs, and
  unselected goals.
- Snapshot hash is deterministic and changes with scope/content.
- Encryption uses a random 32-byte key, emits no plaintext, binds AAD to share
  metadata, and fails closed on tamper/wrong key.
- Node encryption output decrypts with WebCrypto-compatible algorithm; safe
  tamper tests cover tag, AAD, ciphertext, and key errors.
- Passcode is 4 chars `[A-Z0-9]`, normalized case-insensitively, derives a
  salted verifier, and rotation invalidates the previous verifier.
- Expiry defaults to 14 days; only 7/14/30 allowed; renew/revoke rules tested.
- Owner state path is outside the project, uses 0600 on POSIX, and never stores
  secrets in repo state or Agent-facing output.
- Consent token expires, is bound to preview hash, and cannot be reused after
  scope/expiry/password choice changes.

## Risk

```text
Door: one-way
Blast radius: new E2E share contract, local secret storage, and privacy boundary.
Rollback: remove new modules/tests and revert SPEC/AGENTS exception; v1 runtime untouched.
Required approver: user confirmed V2 scope and privacy gates.
Verification evidence: focused tests, privacy canary tests, and v1 regression suite.
```
