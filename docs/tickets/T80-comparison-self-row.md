# T80 — Add Gantt Dashboard to README comparison

## Scope

- Reframe the comparison table with neutral columns that apply to every
  product: primary strength, best-fit scenario, and limitation/tradeoff.
- Add **Gantt Dashboard** as the sixth and final product row.
- Include Gantt Dashboard's official GitHub link.
- Keep all five competitor entries and the explicit limitations list.
- Publish the documentation-only `3.0.2` release.

## Dependencies

- Released `v3.0.1`.

## Preserved behavior

- No runtime, CLI, dashboard, Relay, package dependency, or state change.
- No star counts are displayed.
- Existing competitor facts and Gantt Dashboard limitations remain visible.

## Affected modules

- `README.md`
- `README.zh-CN.md`
- `test/packaging.test.mjs`
- package and Skill version metadata
- release and Retro notes

## Acceptance tests

- English and Chinese comparison tables contain exactly six product rows.
- Gantt Dashboard is the final row in both languages.
- Its official GitHub URL appears in both tables.
- Neutral column headers and Gantt Dashboard's limitation remain explicit.
- README links, bilingual mirror, version evidence, local/Relay/browser, and
  release workflows pass.

## Risk

Door: two-way

Blast radius: public positioning and documentation only.

Rollback: revert this ticket and publish a follow-up documentation release.

Required approver: user requested Gantt Dashboard in the comparison and placed
last.
