#!/usr/bin/env bash
# Builds and installs the demo-screenshot variant on the 6.9" simulator.
#
# The demo fixture layer (JYTPartner/DemoFixtures.swift) only compiles with
# the DEMO_SCREENSHOTS flag, so a normal Debug/Release build has no fixtures.
set -euo pipefail

cd "$(dirname "$0")/.."
DEVICE="${DEVICE:-9D533955-D4EA-45FE-8193-A2DC0A26A870}"
DERIVED="${DERIVED:-/tmp/jyt-demo-dd}"

xcodebuild -project JYTPartner.xcodeproj -scheme JYTPartner \
  -sdk iphonesimulator -configuration Debug \
  -destination "id=$DEVICE" \
  CODE_SIGNING_ALLOWED=NO \
  SWIFT_ACTIVE_COMPILATION_CONDITIONS="DEBUG DEMO_SCREENSHOTS" \
  -derivedDataPath "$DERIVED" build

xcrun simctl boot "$DEVICE" 2>/dev/null || true
xcrun simctl bootstatus "$DEVICE" -b
xcrun simctl install "$DEVICE" "$DERIVED/Build/Products/Debug-iphonesimulator/JYTPartner.app"
