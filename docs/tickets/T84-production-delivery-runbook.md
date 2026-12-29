# T84 — Production Relay delivery runbook and ADR

Scope: make the repository-owned Relay operations documentation match the
implemented OIDC-addressed production delivery, transactional host entry,
compatible rollback boundary, emergency SSH, and credential-retirement gates.

Acceptance: deployment README no longer claims manual-only delivery or
stop-service rollback; ADR index links ADR-0002; module map lists deployment
credential and host-state paths; English and Chinese operations references
describe the same boundary; documentation route, Node, and Relay gates pass.
