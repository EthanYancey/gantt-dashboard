# ADR-0002: OIDC-addressed Relay production delivery

- Status: Accepted
- Date: 2026-12-29

## Context

Relay releases previously depended on a long-lived local SSH deploy key and
manual host action. That path exposed a durable credential on the operator
machine, lacked an approval-gated artifact identity, and made rollback behavior
depend on the operator. Relay uses one ECS host and one authoritative SQLite
database; a routine application release must not rewrite that database.

## Decision

Deliver production Relay artifacts through GitHub Actions OIDC to an
environment-scoped Alibaba Cloud RAM role and short-lived STS credentials. The
job uploads a content-addressed manifest and archive to a private, versioned
OSS bucket, then invokes one allowlisted fixed Cloud Assistant command on the
target ECS instance. The command takes only the service-generated InvokeId; the
operation and release ID live in an OSS request object and never enter a shell
command line.

The ECS instance role reads only the staging/production release prefixes from
the internal OSS endpoint. A root-owned fixed host entry downloads and verifies
the artifact, takes an exclusive lock, checks schema compatibility, switches a
real application directory, reloads systemd and Caddy, requires HTTP health,
and commits rollback lineage only after proving SQLite schema is unchanged.
Verification failure automatically compensates to the previous release; an
unverifiable compensation fails closed with its transaction journal.

Manual rollback uses the protected workflow and recorded schema-compatible
lineage. It switches application code/config only and never restores or
overwrites SQLite. Routine releases accept only `databaseChange=none` and
matching managed systemd/Caddy files; migrations require a separate reviewed
change. A separate human emergency Ed25519 key stays outside the repository and
CI. Legacy deployment keys are retired only after repeated OIDC release,
approved rollback/roll-forward, stable observation, verified emergency access,
and explicit approval.

## Rejected alternatives

- Storing a long-lived RAM AccessKey or SSH deploy key in GitHub, because a
  stolen secret remains valid beyond one approved release.
- Passing operation/release parameters through Cloud Assistant command
  arguments, because shell interpolation creates an injection boundary.
- Allowing `RunCommand` or arbitrary CommandId invocation from the GitHub role,
  because it broadens deploy access to arbitrary root execution.
- Switching via a symlink that changes Node's main-module path, because the
  Relay entrypoint must remain directly executable.
- Automatically restoring SQLite during an application rollback, because
  database state can contain newer authoritative writes and is not reversible
  by code rollback.
- Closing SSH completely before proving an independent human emergency path,
  because a broken OIDC/Cloud Assistant control plane needs manual recovery.

## Consequences

Production changes have an auditable chain from release commit to artifact
hash, short-lived STS session, InvokeId, host transaction, and public health.
The workflow cannot deploy before protected-environment approval, and a broken
release normally restores the prior runtime without touching the database.
Deployment artifacts remain immutable and rollback depends on retained
compatible release directories and recorded lineage.

Operational cost includes maintaining cloud roles/policies, private buckets,
fixed command configuration, host entry code, and a separate emergency key.
Schema or managed-config changes require explicit migration handling rather
than a routine release. Final retirement of legacy keys is intentionally slow
and evidence-gated.
