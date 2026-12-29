# macOS companion overlay

This dependency-free SwiftPM executable uses the native `NSPanel` pattern from Tendedero: a borderless, nonactivating floating WebView that joins all Spaces and stays above the active agent window. Start `gantt-dashboard wall ensure --no-open`, then build and run:

```bash
swift build -c release
.build/release/GanttWallCompanion
```

The menu bar shirt toggles the overlay, reloads the wall, or quits. The overlay loads the same loopback wall and action API; it is an independent process, not an injected Codex child window. Signing and notarization are required for distribution.
