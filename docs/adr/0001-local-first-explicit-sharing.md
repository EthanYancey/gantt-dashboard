# ADR-0001: Local-first progress with explicit encrypted sharing

- Status: Accepted
- Date: 2026-12-26

## Context

Project plans, logs, task state, and progress evidence are private by default.
The dashboard still needs an optional way to share a read-only view and support
paid quotas and refunds.

## Decision

Keep normal scoring, rendering, exports, and storage local on
`127.0.0.1`. Any Relay communication requires an explicit user action, uses an
allowlisted and E2E-encrypted snapshot for sharing, and keeps the share key in
the URL fragment or local Owner store.

## Rejected alternatives

- Default cloud synchronization, because it expands the privacy and failure
  boundary without user intent.
- Sending raw project logs or goal content to match shares, because
  domain-separated binding keys are sufficient.
- Plaintext fallback when encryption is unavailable, because it breaks the
  user-trust guarantee.

## Consequences

The local browser/CLI runtime remains dependency-free and offline-first. Relay
code is isolated under `relay/` and owns authentication, billing, quotas,
scheduled work, and SQLite storage only for explicitly enabled online features.
