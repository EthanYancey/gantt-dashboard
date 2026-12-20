# T77 — V3 bilingual action-first README

## Scope

- Rewrite and reorganize `README.md` and `README.zh-CN.md` as action-first
  product entry documents of approximately 180–220 lines each.
- Keep mirrored section order, claims, links, pricing, privacy statements, and
  compact verified evidence.
- Move full command, maintenance, release, and architecture references into
  linked documents under `docs/`.
- Update packaging/documentation tests so version evidence, bilingual parity,
  local preview assets, and links stay synchronized.

## Dependencies

- Approved README direction: action-first entry plus linked detailed docs.
- Final feature names and UI behavior from T75 and T76.

## Preserved behavior

- The product promise, pricing, installation paths, supported harnesses,
  privacy boundaries, sharing limits, export support, and verification numbers
  remain factual.
- README remains English except the top language label; the Chinese variant is
  a complete mirror.
- Preview images remain local WebP assets and no remote README images are
  introduced.

## Affected modules

- `README.md`
- `README.zh-CN.md`
- linked `docs/` references
- README, packaging, evidence-version, and link tests
- README preview media if regeneration changes it

## Acceptance tests

- Both README files stay within approximately 180–220 lines and contain the
  same heading order and corresponding links.
- “Try it in 60 seconds,” install, core workflow, sharing/pricing, privacy,
  and verification evidence appear before detailed reference material.
- Every moved command/reference has a reachable destination under `docs/` or
  an existing canonical source.
- README verified-evidence version equals `package.json`; version drift fails
  a test.
- Relative links resolve and no private project data or remote preview image
  is present.
- Local suite and packaging tests pass.

## Risk

Door: two-way

Blast radius: public-facing documentation and npm/GitHub entry experience.

Rollback: restore prior README and linked-doc commits.

Required approver: user approved README restructuring.
