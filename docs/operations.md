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

## Backup and restore

- The Relay database is authoritative production state. A backup on the same
  host disk is not sufficient; retain an independent copy on a separate
  physical disk or cloud failure domain with isolated credentials.
- No completed restore drill is recorded at migration time. Before relying on
  backups for recovery, perform and record a restore into an isolated target.

## Production-change gate

Before a production write, publish, migration, refund, share test, or cleanup,
obtain explicit approval for target, payload, and cleanup. Verify removal from
SQLite, the viewer URL, caches, and derived records.
