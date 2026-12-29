#!/bin/bash
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$HERE/build/Gantt Wall.app}"
SCRATCH="${TMPDIR:-/tmp}/gantt-wall-companion-swift-build"

swift build --package-path "$HERE" --scratch-path "$SCRATCH" -c release
BIN="$SCRATCH/release/GanttWallCompanion"
rm -rf "$OUT"
mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
cp "$BIN" "$OUT/Contents/MacOS/GanttWallCompanion"
chmod +x "$OUT/Contents/MacOS/GanttWallCompanion"
cat > "$OUT/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
  <key>CFBundleDisplayName</key><string>Gantt 进展墙</string>
  <key>CFBundleExecutable</key><string>GanttWallCompanion</string>
  <key>CFBundleIdentifier</key><string>com.ganttdashboard.wallcompanion</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>Gantt Wall</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>4.0.4</string>
  <key>CFBundleVersion</key><string>4.0.4</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
PLIST
if command -v codesign >/dev/null 2>&1; then
  codesign --force --deep --sign - "$OUT" >/dev/null
  codesign --verify --deep --strict "$OUT"
fi
printf '%s\n' "$OUT"
