# Gantt Dashboard Scenario Recipes

Six copyable starting points for using **Gantt Dashboard** with an Agent. Every
recipe shows the input, the expected confirmation sequence, the resulting live
dashboard, and a verification path. All screenshots use synthetic data.

> Repository-only teaching assets. The `recipes/` folder is excluded from the
> published npm package.

## Choose a scenario

| Scenario | Use it when | Recipe |
|---|---|---|
| **Coding project** | You want goal-aligned tracking with a five-step coding workflow | [Coding project](coding-project.md) |
| **Non-code goal** | The outcome is research, writing, operations, or another non-code result | [Non-code goal](non-code-goal.md) |
| **Multi-folder project** | The outcome spans several folders or repositories | [Multi-folder project](multi-folder-project.md) |
| **Mid-project adoption** | Work is already underway and you want to start tracking now | [Mid-project adoption](mid-project-adoption.md) |
| **Goal change** | The confirmed outcome or scope must change during delivery | [Goal change](goal-change.md) |
| **Five parallel tasks** | Several independent tracks need to run at once | [Five parallel tasks](five-parallel-tasks.md) |

## Regenerate the screenshots

```bash
npm ci --ignore-scripts
npx playwright install chromium
npm run generate:recipes
```

The generator creates temporary synthetic projects on `127.0.0.1`, renders
the real dashboard, and writes `1440 × 1000` PNGs to `recipes/assets/`.

## Shared safety behavior

- The Agent proposes goal, scope, and acceptance candidates, then waits for
  confirmation one stage at a time.
- Task-tree changes use a separate preview and confirmation.
- Only explicit evidence updates task status or progress; ambiguous items stay
  in `suggestions.json`.
- Normal tracking writes only under `<home>/.gantt-dashboard/`.
- No recipe reads or modifies source documents beyond the confirmed workflow.

See the root [Privacy & permissions](../README.md#privacy--permissions) card
for the complete read/write/network/uninstall/rollback contract.
