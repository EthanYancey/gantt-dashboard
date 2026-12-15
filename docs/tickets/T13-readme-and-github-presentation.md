# T13 — README and GitHub Presentation Refresh

## Scope

- Restructure README with a clear hero/tagline, visual example, installation,
  usage, dashboard explanation, agent integration, privacy boundaries, exports,
  development, and MIT license sections, inspired by the presentation style of
  `nick-vels/skills` without copying its content or branding.
- Add an original project wordmark/asset and current dashboard screenshots
  derived from example data.
- Keep all runtime assets local and preserve the MIT license with the project's
  own copyright.
- Update package/repository-facing metadata files as appropriate.

## Dependencies

- T11
- T12

## Affected Modules

- `README.md`
- `LICENSE`
- `package.json`
- `assets/` README images
- `examples/`

## Acceptance Tests

- README renders clear visual hierarchy and current screenshots.
- Installation, quick start, natural-language agent onboarding, plan merging,
  concurrency, events, exports, privacy, and limitations are documented.
- No external runtime assets or copied reference branding appear.
- MIT license remains valid and attributed to YanCeyMichael.
- Screenshots/references resolve from the public repository.
- Packaging tests and full `npm test` pass.

## Risk

```text
Door: two-way
Blast radius: public README, images, package metadata
Rollback: revert ticket commit; runtime unchanged
Required approver: two-axis review
```
