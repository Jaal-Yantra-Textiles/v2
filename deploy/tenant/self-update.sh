#!/usr/bin/env bash
# A dedicated store updates itself at night (#343). Runs ON the store's box, for
# one store, every hour (systemd/jyt-tenant-update@.timer); it does something
# only in the shop's own night hour, once a night.
#
#   self-update.sh <slug>              the timer's job
#   self-update.sh <slug> --now        the same, at any hour
#   self-update.sh <slug> --dry-run    say what it would do; changes nothing
#
# It takes a version only when ALL of this holds:
#   - it is what `store-stable-arm64` points at, newer than what runs here, and
#     signed by build-arm64.yml on main (cosign, by digest);
#   - it changes the database the safe way (never --execute-all-links);
#   - JYT says the SAME version has run on its main server for a full day and
#     still does. Asked again right before the switch, so a version pulled back
#     in between does not go out;
#   - the store is not pinned, and it did not fail here before.
# Then tenant.sh `update` does the work: backup, switch, /health, shop page, and
# back to the previous version when that does not work.
#
# How it ended goes to JYT over the store's own signed link: the partner reads
# it on the Dedicated server page, staff get a notification when it failed. A
# message that could not be sent is sent again every hour.
#
# Needs in the store's .env (nothing is assumed):
#   TENANT_TZ=Asia/Kolkata                 the shop's time zone
#   TENANT_STORE_PAGE=https://shop.example a page a buyer opens
#   TENANT_UPDATE_HOUR=3                   optional, default 3
set -euo pipefail

SLUG="${1:-}"; MODE="${2:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="${TENANT_ROOT:-/opt/tenants}"
TAG="${TENANT_UPDATE_TAG:-ghcr.io/jaal-yantra-textiles/v2:store-stable-arm64}"
SIGNER="https://github.com/Jaal-Yantra-Textiles/v2/.github/workflows/build-arm64.yml@refs/heads/main"
ISSUER="https://token.actions.githubusercontent.com"

[[ "$SLUG" =~ ^[a-z0-9][a-z0-9-]{1,30}$ ]] || { echo "usage: self-update.sh <slug> [--now|--dry-run]" >&2; exit 2; }
case "$MODE" in ""|--now|--dry-run|--ask) ;; *) echo "unknown option $MODE" >&2; exit 2 ;; esac
D="$ROOT/$SLUG"
cd "$D"
export TENANT_BOX=local TENANT_ROOT="$ROOT"

say() { echo "$(date -u +%FT%TZ) $SLUG: $*"; }
env_get() { sed -n "s/^$1=//p" .env | tail -1; }
image_env() { docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1" 2>/dev/null | sed -n "s/^$2=//p"; }

# jyt <path> [json]: one call over the store's link, signed with its own key.
# In a throwaway container of the image known to work, so it also works while
# the store itself is down.
jyt() {
  JYT_PATH="$1" JYT_BODY="${2:-}" docker run --rm --memory 512m --env-file secrets.env -e JYT_PATH -e JYT_BODY \
    ${TENANT_LINK_DOCKER_ARGS:-} --entrypoint node "$NOW" -e '
      const { JYT_PATH, JYT_BODY } = process.env
      const end = (code, text) => (code ? process.stderr : process.stdout).write(text + "\n", () => process.exit(code))
      setTimeout(() => end(1, "JYT did not answer in time"), 60000)
      require("./src/lib/jyt-link").linkRequest(JYT_PATH, JYT_BODY ? { body: JSON.parse(JYT_BODY) } : {})
        .then((r) => end(0, JSON.stringify(r)), (e) => end(1, String(e?.message ?? e)))'
}
allowed() { # allowed <commit>: prints the reason; fails unless JYT says yes
  local answer
  answer=$(jyt "/link/server/update?commit=$1") || { echo "no_answer"; return 1; }
  echo "$answer" | python3 -c 'import sys,json; a=json.load(sys.stdin); print(a.get("reason")); sys.exit(0 if a.get("allowed") is True else 1)'
}

NOW=$("$HERE/tenant.sh" running "$SLUG")
[ -n "$NOW" ] || { say "it has no app container; nothing to update" >&2; exit 1; }

# tenant.sh asks this way right before it switches.
if [ "$MODE" = --ask ]; then allowed "${3:?commit}" >/dev/null; exit; fi

REPORT="$D/update-report.json"
send_report() {
  [ -s "$REPORT" ] || return 0
  if jyt /link/server/update "$(cat "$REPORT")" >/dev/null; then rm -f "$REPORT"; else say "could not tell JYT yet; tried again in an hour" >&2; fi
}
quote() { [[ "$1" =~ ^[0-9a-f]{40}$ ]] && echo "\"$1\"" || echo null; }
from=$(image_env "$NOW" JYT_BUILD_COMMIT); to=""
report() { # report <result> <reason or ''> <db>
  [ "$MODE" != --dry-run ] || return 0
  (umask 077; printf '{"result":"%s","reason":%s,"from":%s,"to":%s,"db":"%s","at":"%s"}\n' \
    "$1" "$([ -n "$2" ] && echo "\"$2\"" || echo null)" "$(quote "$from")" "$(quote "$to")" "$3" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$REPORT")
  send_report
}
refuse() { say "NOT updated: $2" >&2; report stopped "$1" unchanged; exit 1; }

[ "$MODE" = --dry-run ] || send_report

# ── Is it time? ──────────────────────────────────────────────────────────────
tz=$(env_get TENANT_TZ); hour=$(env_get TENANT_UPDATE_HOUR); hour="${hour:-3}"
# `date` reads an unknown zone as UTC without a word.
[[ "$tz" =~ ^[A-Za-z0-9_+/-]+$ ]] && [ -f "/usr/share/zoneinfo/$tz" ] || { say "TENANT_TZ is not set to a time zone in $D/.env" >&2; exit 2; }
[[ "$hour" =~ ^([0-9]|1[0-9]|2[0-3])$ ]] || { say "TENANT_UPDATE_HOUR must be 0-23" >&2; exit 2; }
if [ -z "$MODE" ]; then
  [ "$((10#$(TZ="$tz" date +%H)))" = "$hour" ] || exit 0
  tonight=$(TZ="$tz" date +%F)
  [ "$(cat update-night 2>/dev/null || true)" != "$tonight" ] || exit 0
  echo "$tonight" > update-night
fi

# No pipe here: with pipefail, a missing second file would read as "not pinned".
if grep -Eqs '^[[:space:]]*image:' compose.override.y*ml docker-compose.override.y*ml; then
  say "pinned to an image in its compose.override.yml; skipped"; exit 0
fi

# ── Is there a version to take? ──────────────────────────────────────────────
command -v cosign >/dev/null || refuse settings "cosign is not installed"
[ -n "$(env_get TENANT_STORE_PAGE)" ] || refuse settings "TENANT_STORE_PAGE is not set in $D/.env"
app=$(docker ps -aq --filter "label=com.docker.compose.project=jyt-t-$SLUG" --filter label=com.docker.compose.service=app | head -1)
running_env=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$app")
for want in JYT_INSTANCE_PROFILE=store RUN_MIGRATIONS_ON_BOOT=1; do
  grep -qx "$want" <<< "$running_env" || refuse settings "the store does not run with $want"
done

# A full disk stops the database too.
free=$(df -Pk "$D" | awk 'NR==2 {print $4}')
[ "$free" -ge "${TENANT_MIN_FREE_KB:-6000000}" ] || refuse disk "less than 6 GB free on the disk"
# Under its own digest first: when the tag moves on, docker may forget it.
docker pull -q "$NOW" >/dev/null || refuse image "the version to go back to could not be kept"
docker pull -q "$TAG" >/dev/null || refuse image "could not pull $TAG"
NEXT=$(docker image inspect -f '{{if .RepoDigests}}{{index .RepoDigests 0}}{{end}}' "$TAG")
[[ "$NEXT" =~ @sha256:[0-9a-f]{64}$ ]] || refuse image "$TAG has no digest"
if [ "$NEXT" = "$NOW" ]; then say "already on the newest version"; exit 0; fi
if [ "$NEXT" = "$(cat failed-image 2>/dev/null || true)" ]; then say "this version failed here before; waiting for a newer one"; exit 0; fi
to=$(image_env "$NEXT" JYT_BUILD_COMMIT)
cosign verify --certificate-identity "$SIGNER" --certificate-oidc-issuer "$ISSUER" "$NEXT" >/dev/null 2>&1 \
  || refuse signature "the signature of $NEXT could not be checked"
[[ "$to" =~ ^[0-9a-f]{40}$ ]] || refuse image "$NEXT does not say which commit it is"
built=$(image_env "$NEXT" JYT_BUILD_TIME); mine=$(image_env "$NOW" JYT_BUILD_TIME)
if [ -n "$mine" ] && [[ ! "$built" > "$mine" ]]; then say "the checked version is not newer than this one; skipped"; exit 0; fi
# The image's own start command decides how the database is changed.
boot=$(docker image inspect -f '{{json .Config.Cmd}}' "$NEXT")
[[ "$boot" == *JYT_INSTANCE_PROFILE* && "$boot" == *"then pnpm predeploy ||"* ]] || refuse image "$NEXT would not change the database the safe way"

if ! why=$(allowed "$to"); then say "waiting: JYT says ${why:-nothing} about ${to:0:7}"; exit 0; fi

if [ "$MODE" = --dry-run ]; then
  say "would update from ${from:0:7} to ${to:0:7} ($NEXT)"; exit 0
fi

# ── Do it ────────────────────────────────────────────────────────────────────
say "updating from ${from:0:7} to ${to:0:7}"
rc=0
TENANT_UNATTENDED=1 TENANT_LAST_CHECK="'$HERE/self-update.sh' '$SLUG' --ask '$to'" "$HERE/tenant.sh" update "$SLUG" "$NEXT" || rc=$?
[ "$rc" != 75 ] || { say "somebody is updating it right now; left alone"; exit 0; }
result=$(sed -n 's/^result=//p' last-update 2>/dev/null || true)
reason=$(sed -n 's/^reason=//p' last-update 2>/dev/null || true)
db=$(sed -n 's/^db=//p' last-update 2>/dev/null || true)
case "$result" in
  updated)
    rm -f failed-image; report updated "" "$db"; say "updated"
    # Each version is over 1 GB: keep this one and the one before.
    docker image ls --digests --format '{{.Repository}}@{{.Digest}}' "${TAG%:*}" | sort -u | while read -r old; do
      [ "$old" = "$NEXT" ] || [ "$old" = "$NOW" ] || docker image rm "$old" >/dev/null 2>&1 || true
    done ;;
  same)    say "already on it" ;;
  went_back|down) echo "$NEXT" > failed-image; report "$result" "$reason" "$db"; exit 1 ;;
  stopped)
    if [ "$reason" = another_update ]; then report unclear another_update not_known; else report stopped "$reason" "$db"; fi
    exit 1 ;;
  # It ended without saying how: nothing is claimed about the store.
  *) report unclear unknown not_known; exit 1 ;;
esac
