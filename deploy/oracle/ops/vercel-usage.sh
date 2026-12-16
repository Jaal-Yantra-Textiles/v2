#!/usr/bin/env bash
# Daily Vercel Hobby usage check (systemd jyt-vercel-usage.timer, jyt#2636).
# Sends the founder's ntfy topic a message when any Hobby meter is at 70% or
# on pace to run out; silent otherwise. Needs in /opt/jyt-ops/.env:
#   VERCEL_TOKEN=…        a Vercel token (read access to the team is enough)
#   VERCEL_SCOPE=…        team slug, e.g. saranshforgpay-9215s-projects
#   VERCEL_HOBBY_SINCE=…  first Hobby day, YYYY-MM-DD (default 2026-12-15)
# Usage is read for whole days (Vercel counts in Los Angeles days), from the
# later of VERCEL_HOBBY_SINCE and 30 days ago, up to yesterday.
set -uo pipefail
ENV=/opt/jyt-ops/.env
get() { sed -n "s/^$1=//p" "$ENV" 2>/dev/null; }
TOKEN=$(get VERCEL_TOKEN); SCOPE=$(get VERCEL_SCOPE); TOPIC=$(get NTFY_TOPIC)
SINCE_MIN=$(get VERCEL_HOBBY_SINCE); SINCE_MIN=${SINCE_MIN:-2026-12-15}
[ -n "$TOKEN" ] && [ -n "$SCOPE" ] || { echo "no VERCEL_TOKEN/VERCEL_SCOPE in $ENV"; exit 0; }

UNTIL=$(TZ=America/Los_Angeles date -d yesterday +%F)
SINCE=$(TZ=America/Los_Angeles date -d "29 days ago" +%F)
[[ "$SINCE_MIN" > "$SINCE" ]] && SINCE=$SINCE_MIN
[[ "$SINCE" > "$UNTIL" ]] && { echo "no full Hobby day yet"; exit 0; }
DAYS=$(( ( $(date -d "$UNTIL" +%s) - $(date -d "$SINCE" +%s) ) / 86400 + 1 ))

notify() {
  [ -n "$TOPIC" ] || return 0
  curl -fsS -m 15 -o /dev/null -H "Title: $1" -H "Priority: $2" -H "Tags: warning" \
    -H "Click: https://vercel.com/dashboard/usage" --data-raw "$3" "https://ntfy.sh/$TOPIC" || true
}

out=$(docker run --rm -e VERCEL_TOKEN="$TOKEN" -v /opt/jyt-ops/vercel-usage.mjs:/check.mjs:ro node:22-alpine \
  sh -c "npx -y vercel@67.0.0 billing usage --scope '$SCOPE' --since '$SINCE' --until '$UNTIL' --json > /tmp/u.json 2>/tmp/err \
    || { tail -3 /tmp/err; exit 2; }; node /check.mjs /tmp/u.json $DAYS" 2>&1)
rc=$?
if [ $rc -ne 0 ]; then
  echo "usage check failed: $out"
  notify "Vercel usage check failed" default "The daily Vercel Hobby usage check could not read usage: ${out:0:300}"
  exit 0
fi
if [ -n "$out" ]; then
  echo "$out"
  notify "Vercel Hobby limit warning" high "$out"
else
  echo "Vercel Hobby usage OK ($SINCE..$UNTIL, $DAYS day(s))"
fi
