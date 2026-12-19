#!/usr/bin/env bash
# Fails if any capture is not one of the sizes App Store Connect accepts.
#
#   6.9"  : 1320 x 2868  (or 2868 x 1320)
#   6.3"  : 1206 x 2622  (or 2622 x 1206)
#   6.1"  : 1179 x 2556  (or 2556 x 1179)
#   iPad 13": 2064 x 2752 or 2048 x 2732 (or landscape)
#
# Usage: ./verify-sizes.sh [appstore-6.9 ...]
set -euo pipefail

cd "$(dirname "$0")"
ROOTS=("$@")
if [[ ${#ROOTS[@]} -eq 0 ]]; then
  ROOTS=(appstore-6.9)
fi

allowed() {
  case "$1x$2" in
    1320x2868|2868x1320|1206x2622|2622x1206|1179x2556|2556x1179|2064x2752|2752x2064|2048x2732|2732x2048) return 0 ;;
    *) return 1 ;;
  esac
}

bad=0
for root in "${ROOTS[@]}"; do
  [[ -d "$root" ]] || { echo "missing $root"; bad=1; continue; }
  while IFS= read -r f; do
    w=$(sips -g pixelWidth "$f" | awk '/pixelWidth/{print $2}')
    h=$(sips -g pixelHeight "$f" | awk '/pixelHeight/{print $2}')
    if allowed "$w" "$h"; then
      printf "ok   %s  %sx%s\n" "$f" "$w" "$h"
    else
      printf "BAD  %s  %sx%s\n" "$f" "$w" "$h"
      bad=1
    fi
  done < <(find "$root" -name "*.png" | sort)
done

exit "$bad"
