# macOS companion overlay

This dependency-free SwiftPM executable uses the native `NSPanel` pattern from Tendedero: a borderless, nonactivating floating WebView that joins all Spaces and stays above the active agent window. Start `gantt-dashboard wall ensure --no-open`, then build and run:

```bash
swift build -c release
.build/release/GanttWallCompanion
```

To build a proper menu-bar `.app` bundle with ad-hoc signing:

```bash
scripts/build-app.sh "$PWD/Gantt Wall.app"
```

The menu bar shirt toggles the overlay, reloads the wall, or quits. The overlay loads the same loopback wall and action API; it is an independent process, not an injected Codex child window. Ad-hoc signing is suitable for local verification; Developer ID signing and notarization are required for distribution.
