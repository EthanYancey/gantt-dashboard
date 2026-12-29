# Gantt Wall for VS Code and Cursor

This folder is a dependency-free VS Code extension package. Run `gantt-dashboard wall ensure --no-open` first, then package or load this folder as a local extension in VS Code, Cursor, or another compatible IDE. It contributes the `Gantt: Open Progress Wall` command and a `进展墙` Activity Bar view. If the loopback wall is not running, the extension starts `wall serve --no-open` on the configured port.

The embedded view loads the same `http://127.0.0.1:4317/wall` renderer; it does not duplicate wall state or actions.
