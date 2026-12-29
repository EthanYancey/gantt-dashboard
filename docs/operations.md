# Operations policy

The runtime operations reference remains
`docs/reference/operations.md`. This file records the repository-wide safety
defaults that apply to production work.

## Production secrets

- Keep payment, email, quota, and Relay secrets outside local `.env` files and
  source control. Production reads them from service-only root-owned `0600`
  files or platform-injected runtime secrets.
- npm publishing uses GitHub OIDC. Never add `NPM_TOKEN`,
  `NODE_AUTH_TOKEN`, OTPs, or long-lived npm credentials.

## Relay production delivery

- Relay production releases use the approval-gated GitHub Actions OIDC path in
  [the Relay deployment runbook](../relay/deploy/README.md), not a stored SSH
  deploy key or Alibaba AccessKey. Architecture and rejected alternatives are
  recorded in [ADR-0002](adr/0002-oidc-addressed-relay-delivery.md).
- GitHub's environment-scoped role receives short-lived STS credentials,
  uploads immutable artifacts to private OSS, and invokes only the fixed Cloud
  Assistant command on the target ECS using the service-generated InvokeId.
  The normal delivery, compensation, and workflow rollback path never uses SSH.
- The root-owned host entry accepts only `databaseChange=none`, verifies that
  SQLite schema is unchanged, reloads Relay/Caddy, and requires health before
  committing state. Manual workflow rollback switches compatible application
  releases only; SQLite restore or migration needs a separate explicit change.
- Keep the independent human emergency key outside Git, GitHub, CI, and
  deployment buckets. Temporary single-IP SSH rules must be removed after the
  bounded check. Legacy deployment keys remain until the observed OIDC path and
  emergency access satisfy the retirement gate.

## Backup and restore

- The Relay database is authoritative production state. A backup on the same
  host disk is not sufficient; retain an independent copy on a separate
  physical disk or cloud failure domain with isolated credentials.
- Relay SQLite restore drill: not completed. Before relying on the database
  backup for recovery, restore it into an isolated target and record the
  evidence here.

## Credential restore drill

- Completed 2026-12-27: the encrypted Alipay merchant private-key backup was
  restored to a temporary `0600` file. The restored SHA-256 and public-key
  fingerprint matched the source, and the temporary plaintext was deleted.
- Production fingerprint verification matched the local credential before the
  redundant project-workspace plaintext copy was removed. The production key
  remains only at its service-owned `0600` path, and no Relay restart or
  payment operation occurred during verification.
- The temporary SSH `/32` rule used for verification was deleted and the
  original `203.75.191.239/32` rule was left unchanged.

## Production-change gate

Before a production write, publish, migration, refund, share test, or cleanup,
obtain explicit approval for target, payload, and cleanup. Verify removal from
SQLite, the viewer URL, caches, and derived records.
