#!/usr/bin/env bash
# Captures the App Store screenshots for both personas.
#
# Prerequisites:
#   1. Build the demo variant (see build-demo.sh).
#   2. Install it on the target simulator.
#   3. Maestro on PATH (https://maestro.mobile.dev).
#
# Usage:
#   ./capture.sh [commerce|individual|all]
#
# Environment:
#   DEVICE  simulator UDID (default: the iPhone 16 Pro Max used for 6.9")
#   OUT     output root (default: ./appstore-6.9)
#   FLOWS   flow suffix, e.g. "-ipad" to run flows/<persona>-ipad.yaml
set -euo pipefail

cd "$(dirname "$0")"
DEVICE="${DEVICE:-9D533955-D4EA-45FE-8193-A2DC0A26A870}"
TARGET="${1:-all}"
OUT="${OUT:-$PWD/appstore-6.9}"
TMP="$(mktemp -d)"
FLOWS="${FLOWS:-}"

status_bar() {
  xcrun simctl status_bar "$DEVICE" override \
    --time "9:41" --batteryState charged --batteryLevel 100 \
    --wifiBars 3 --cellularBars 4
}

collect() {
  local persona="$1"
  local dest="$OUT/$persona"
  mkdir -p "$dest"
  rm -f "$dest"/*.png
  find "$TMP/$persona" -path "*/takeScreenshot/*.png" -name "[0-9]*" \
    -exec cp {} "$dest/" \;
  pad_1179 "$dest"
  ls -1 "$dest"
}

# The iOS 26 simulator for the 6.1" iPhone writes 1178×2556; App Store
# Connect only accepts 1179×2556. Repeat the last pixel column — same
# pixels, no resampling, no visible seam.
pad_1179() {
  local dir="$1" f w h
  command -v magick >/dev/null || return 0
  for f in "$dir"/*.png; do
    [[ -e "$f" ]] || continue
    w=$(sips -g pixelWidth "$f" | awk '/pixelWidth/{print $2}')
    h=$(sips -g pixelHeight "$f" | awk '/pixelHeight/{print $2}')
    if [[ "$w" == "1178" && "$h" == "2556" ]]; then
      magick "$f" \( +clone -crop 1x2556+1177+0 +repage \) +append "$f.tmp.png"
      mv "$f.tmp.png" "$f"
    fi
  done
}

# A failed step still leaves the screenshots taken so far in $TMP, which is
# worth keeping — otherwise one flaky scroll loses the whole run.
run_flow() {
  local persona="$1" flow="$2"
  if ! maestro --device "$DEVICE" test \
      --test-output-dir "$TMP/$persona" "$flow"; then
    echo "!! $persona flow did not complete; keeping partial captures" >&2
  fi
  local count
  count="$(collect "$persona" | wc -l | tr -d ' ')"
  echo "-- $persona: $count screenshots in $OUT/$persona"
}

status_bar
if [[ "$TARGET" == "commerce" || "$TARGET" == "all" ]]; then
  run_flow commerce "flows/commerce$FLOWS.yaml"
fi
if [[ "$TARGET" == "individual" || "$TARGET" == "all" ]]; then
  run_flow individual "flows/individual$FLOWS.yaml"
fi

rm -rf "$TMP"
