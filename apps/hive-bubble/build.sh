#!/usr/bin/env bash
# Builds the Hive bubble into ~/Applications/Hive Bubble.app (a menu-bar-less accessory app).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$HOME/Applications/Hive Bubble.app"
mkdir -p "$APP/Contents/MacOS"
swiftc -O -parse-as-library "$HERE/main.swift" -o "$APP/Contents/MacOS/HiveBubble"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Hive Bubble</string>
  <key>CFBundleIdentifier</key><string>com.dylan.hive-bubble</string>
  <key>CFBundleExecutable</key><string>HiveBubble</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSUIElement</key><true/>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
</dict></plist>
PLIST
codesign --force --sign - "$APP" >/dev/null 2>&1 || true
echo "built: $APP"
