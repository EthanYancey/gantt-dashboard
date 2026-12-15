# Examples

The demo project is synthetic and safe to commit or inspect.

Initialize it from the repository root:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs init \
  --home examples/demo-project --no-logs
```

Then start the dashboard:

```bash
node skills/gantt-diagram-dashboard/scripts/gantt-dashboard.mjs serve \
  --home examples/demo-project --no-open
```

The generated `.gantt-dashboard/` directory is intentionally untracked in the
example so each checkout starts fresh.
