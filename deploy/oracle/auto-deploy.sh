#!/usr/bin/env bash
# The A1 box deploys ITSELF (#1085), blue/green since 2026-12-04.
#
# GitHub cannot reach the box: its security list admits SSH only from a few
# fixed addresses, and GitHub's runners use thousands of changing ones. So the
# box pulls instead. "Build ARM64 Image (Oracle A1)" pushes `latest-arm64` on
# every merge to main; jyt-auto-deploy.timer runs `auto-deploy.sh auto` every
# 2 minutes, and when that tag points at a NEW image it deploys it:
#
#   verify signature → migrate with the new image (old slot keeps serving) →
#   pause the worker → boot the new image in the IDLE slot → wait for /health →
#   switch `edge` to it (graceful: in-flight requests finish on the old slot) →
#   let the old slot drain → stop it → start the worker on the new image.
#
# If the new slot never gets healthy, edge is never switched: users keep the
# old version the whole time, the new slot is stopped, the worker restarts on
# the old image. No user-facing restart on a deploy, good or bad.
#
# ⚠️ Migrations are NOT rolled back. They run before the switch and stay if the
# new image fails — the same as before blue/green. Keep migrations additive so
# the old code keeps working on the new schema.
#
# Every outcome goes to the founder's phone (ntfy topic in /opt/jyt-ops/.env).
#
# 🔴 Nothing deploys unless its cosign signature verifies: signed keylessly by
# build-arm64.yml running on refs/heads/main of this repo. Whoever can push to
# GHCR could otherwise put any image on prod; with this, only a merge to main
# can. An image that fails verification is refused and reported, never run.
#
# Commands:
#   check               what is live and running; changes nothing
#   auto                the timer's job (above); a no-op when nothing is new
#   deploy <image-ref>  deploy one image by hand (same blue/green path)
#   rollback            put the image of the previous slot back (same path)
#
# 🔴 Does nothing unless /opt/jyt/LIVE exists (the box is prod), and nothing
# until /opt/jyt/ACTIVE_COLOR exists (the one-time cutover-blue-green.sh ran).
set -euo pipefail

JYT_DIR="${JYT_DIR:-/opt/jyt}"
OPS_ENV="${OPS_ENV:-/opt/jyt-ops/.env}"
cd "$JYT_DIR"
REPO="ghcr.io/jaal-yantra-textiles/v2"
TAG="${JYT_TAG:-$REPO:latest-arm64}"
LOG="$JYT_DIR/deploy.log"
ACTIVE_FILE="$JYT_DIR/ACTIVE_COLOR"
MIGRATE_CMD="${JYT_MIGRATE_CMD:-pnpm predeploy:force}"
# How long the old slot keeps serving after the switch, for requests already
# in flight (chat streams, MCP calls). Cloudflare cuts idle streams at 100 s.
DRAIN_SECONDS="${JYT_DRAIN_SECONDS:-90}"
HEALTH_TRIES="${JYT_HEALTH_TRIES:-48}"   # × 10 s = 8 min; Medusa needs 3-4
# Profiles always on besides the live slot.
read -r -a BASE_PROFILES <<< "${JYT_PROFILES:-worker tunnel}"

SIGNER="https://github.com/Jaal-Yantra-Textiles/v2/.github/workflows/build-arm64.yml@refs/heads/main"
ISSUER="https://token.actions.githubusercontent.com"

log() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }

notify() {
  local title="$1" body="$2" prio="${3:-3}" topic
  topic=$(sed -n 's/^NTFY_TOPIC=//p' "$OPS_ENV" 2>/dev/null || true)
  [ -n "$topic" ] || return 0
  curl -fsS -m 10 -o /dev/null -H "Title: $title" -H "Priority: $prio" \
    -H "Click: https://v3.jaalyantra.com/health" --data-raw "$body" "https://ntfy.sh/$topic" || true
}

upper() { echo "$1" | tr '[:lower:]' '[:upper:]'; }
other() { [ "$1" = blue ] && echo green || echo blue; }
active_color() { cat "$ACTIVE_FILE" 2>/dev/null || true; }

env_get() { sed -n "s/^$1=//p" .env 2>/dev/null || true; }
env_set() {
  # .env also holds POSTGRES_PASSWORD: touch only this one line.
  if grep -qE "^$1=" .env; then
    sed -i.bak "s|^$1=.*|$1=$2|" .env && rm -f .env.bak
  else
    printf '%s=%s\n' "$1" "$2" >> .env
  fi
}

# JYT_IMAGE = the LIVE image (the worker runs it; `check` reports it).
current_image() { env_get JYT_IMAGE; }
slot_image() { env_get "JYT_IMAGE_$(upper "$1")"; }

dc() { docker compose "$@"; }
all_profiles() {
  local p=() x
  for x in "${BASE_PROFILES[@]}"; do p+=(--profile "$x"); done
  p+=(--profile "$1")
  echo "${p[@]}"
}

slot_healthy() {
  dc --profile "$1" exec -T "app-$1" curl -fsS -m 5 http://127.0.0.1:9000/health >/dev/null 2>&1
}

wait_slot_healthy() {
  local i
  for i in $(seq 1 "$HEALTH_TRIES"); do
    slot_healthy "$1" && return 0
    # A slot that died is not going to become healthy: stop waiting.
    if [ "$i" -gt 3 ] && [ -z "$(dc --profile "$1" ps -q --status running "app-$1" 2>/dev/null)" ]; then
      return 1
    fi
    sleep 10
  done
  return 1
}

edge_healthy() {
  local i
  for i in 1 2 3 4 5 6; do
    curl -fsS -m 5 http://127.0.0.1:9000/health >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

# Point edge at a slot. A reload is graceful; a failed reload changes nothing.
switch_edge() {
  local color="$1"
  sed "s/app-blue:9000/app-$color:9000/; s/app-green:9000/app-$color:9000/" \
    edge/active.caddy > edge/active.caddy.next
  cat edge/active.caddy.next > edge/active.caddy   # same inode: the bind mount sees it
  rm -f edge/active.caddy.next
  dc exec -T edge caddy reload --config /etc/caddy/Caddyfile >>"$LOG" 2>&1
}

edge_target() { sed -n 's/.*reverse_proxy app-\([a-z]*\):9000.*/\1/p' edge/active.caddy 2>/dev/null | head -1; }

start_worker() { dc --profile worker up -d --no-deps worker >>"$LOG" 2>&1 || true; }

running_digest() {
  local id img digest color
  color="$(active_color)"
  [ -n "$color" ] || return 0
  id=$(dc --profile "$color" ps -q "app-$color" 2>/dev/null) || true
  [ -n "$id" ] || return 0
  img=$(docker inspect --format '{{.Image}}' "$id" 2>/dev/null) || true
  [ -n "$img" ] || return 0
  digest=$(docker image inspect --format '{{if .RepoDigests}}{{index .RepoDigests 0}}{{end}}' "$img" 2>/dev/null) || true
  echo "${digest:-$img}"
}

verify_signature() {
  command -v cosign >/dev/null || { log "cosign is not installed — refusing $1"; return 1; }
  cosign verify --certificate-identity "$SIGNER" --certificate-oidc-issuer "$ISSUER" "$1" >/dev/null 2>>"$LOG"
}

do_deploy() {
  local new="$1" live idle old
  if ! verify_signature "$new"; then
    # build-arm64.yml pushes latest-arm64 and signs it a few seconds LATER,
    # so a tick can land in between and see an unsigned image (2026-11-26).
    # Return 2 so `auto` retries it next tick instead of blacklisting it,
    # and only alert once per digest.
    log "signature check FAILED for $new — not deployed (will retry)"
    if [ "$(cat "$JYT_DIR/deploy.unsigned" 2>/dev/null || true)" != "$new" ]; then
      echo "$new" > "$JYT_DIR/deploy.unsigned"
      notify "Deploy waiting: unsigned image" "${new##*@} is not signed (yet) by build-arm64.yml on main. Retrying every tick; nothing changed. See $LOG" 3
    fi
    return 2
  fi
  rm -f "$JYT_DIR/deploy.unsigned"

  live="$(active_color)"
  idle="$(other "$live")"
  old="$(current_image)"
  # What the idle slot held before — the `rollback` target. A failed deploy
  # must put THIS back, not the live image, or it erases the way back
  # (caught in the rehearsal: rollback re-deployed the live version).
  prev_idle="$(slot_image "$idle")"
  [ -n "$old" ] || old="$(running_digest)"
  log "deploying $new into $idle (live: $live on ${old:-unknown})"

  # 1. Migrate with the NEW image while the live slot keeps serving. Medusa
  #    gives the migration's first `SELECT 1` only 10 s; on this 2-core box the
  #    one-off container loads the whole app beside the live server (2026-11-26).
  if ! env "JYT_IMAGE_$(upper "$idle")=$new" docker compose --profile "$idle" run --rm -T --no-deps \
      -e MEDUSA_DB_MIGRATION_CONNECTION_TIMEOUT=60000 \
      "app-$idle" $MIGRATE_CMD >>"$LOG" 2>&1; then
    log "migration FAILED on $new — live slot $live untouched"
    notify "Deploy failed: migration" "Migrations failed for ${new##*@}. Users are still on the old version. See $LOG" 5
    return 1
  fi

  # 2. Boot the new image in the idle slot. The worker pauses meanwhile: two
  #    full app processes plus the worker would not fit in this box's memory
  #    beside Postgres, and its jobs only wait a few minutes.
  env_set "JYT_IMAGE_$(upper "$idle")" "$new"
  dc --profile worker stop worker >>"$LOG" 2>&1 || true
  dc --profile "$idle" up -d --no-deps --force-recreate "app-$idle" >>"$LOG" 2>&1

  if ! wait_slot_healthy "$idle"; then
    log "NOT healthy in $idle on $new — users stayed on $live; stopping $idle"
    dc --profile "$idle" logs --tail 80 "app-$idle" >>"$LOG" 2>&1 || true
    dc --profile "$idle" stop "app-$idle" >>"$LOG" 2>&1 || true
    [ -n "$prev_idle" ] && env_set "JYT_IMAGE_$(upper "$idle")" "$prev_idle"
    start_worker
    notify "Deploy failed (users unaffected)" "${new##*@} never got healthy, so traffic was never switched. Still serving the previous version. See $LOG" 4
    return 1
  fi

  # 3. Switch. If edge cannot serve through the new slot, switch straight back.
  if ! switch_edge "$idle" || ! edge_healthy; then
    log "edge could not serve through $idle — switching back to $live"
    switch_edge "$live" || true
    dc --profile "$idle" stop "app-$idle" >>"$LOG" 2>&1 || true
    [ -n "$prev_idle" ] && env_set "JYT_IMAGE_$(upper "$idle")" "$prev_idle"
    start_worker
    if edge_healthy; then
      notify "Deploy failed at switch (users unaffected)" "Edge could not serve ${new##*@}; switched back. See $LOG" 5
    else
      notify "PROD DOWN" "Switch to ${new##*@} failed AND switching back did not answer /health. Look now." 5
    fi
    return 1
  fi
  echo "$idle" > "$ACTIVE_FILE"
  env_set JYT_IMAGE "$new"
  log "switched: $idle serves $new"

  # 4. Drain and retire the old slot; the worker comes back on the new image.
  sleep "$DRAIN_SECONDS"
  dc --profile "$live" stop "app-$live" >>"$LOG" 2>&1 || true
  start_worker
  # Edge + tunnel are long-lived; this is a no-op unless one had died.
  dc $(all_profiles "$idle") up -d --no-deps edge >>"$LOG" 2>&1 || true

  log "healthy on $new ($idle)"
  notify "Deployed" "Prod is on ${new##*@} ($idle) and healthy. No restart for users." 2
  docker image prune -f >/dev/null 2>&1 || true
  return 0
}

CMD="${1:-}"
case "$CMD" in
  check)
    color="$(active_color)"
    echo "live:     $([ -f LIVE ] && echo yes || echo no)"
    echo "slot:     ${color:-NOT CUT OVER (run cutover-blue-green.sh)}"
    echo "edge →    $(edge_target)"
    echo "pinned:   $(current_image)"
    echo "blue:     $(slot_image blue)"
    echo "green:    $(slot_image green)"
    echo "running:  $(running_digest)"
    echo "cosign:   $(command -v cosign >/dev/null && cosign version 2>/dev/null | sed -n 's/^GitVersion:[[:space:]]*//p' || echo missing)"
    docker compose --profile blue --profile green "${BASE_PROFILES[@]/#/--profile=}" ps --format '{{.Service}} {{.Status}}' 2>/dev/null \
      || docker compose ps --format '{{.Service}} {{.Status}}'
    ;;
  auto|deploy|rollback)
    [ -f LIVE ] || { [ "$CMD" = auto ] && exit 0; echo "refusing: $JYT_DIR/LIVE is absent — the box is not prod yet" >&2; exit 3; }
    if [ -z "$(active_color)" ]; then
      [ "$CMD" = auto ] && { log "not on blue/green yet — run cutover-blue-green.sh; nothing deployed"; exit 0; }
      echo "refusing: $ACTIVE_FILE is absent — run cutover-blue-green.sh first" >&2; exit 3
    fi
    exec 9>"$JYT_DIR/deploy.lock"
    flock -n 9 || { [ "$CMD" = auto ] && exit 0; echo "another deploy is running" >&2; exit 4; }

    if [ "$CMD" = rollback ]; then
      prev="$(slot_image "$(other "$(active_color)")")"
      [ -n "$prev" ] || { echo "no previous image recorded for the idle slot" >&2; exit 2; }
      do_deploy "$prev"
      exit $?
    fi

    if [ "$CMD" = deploy ]; then
      [ -n "${2:-}" ] || { echo "usage: deploy <image-ref>" >&2; exit 2; }
      docker pull -q "$2" >/dev/null
      do_deploy "$(docker image inspect --format '{{index .RepoDigests 0}}' "$2")"
      exit $?
    fi

    docker pull -q "$TAG" >/dev/null 2>&1 || exit 0   # registry blip: try next tick
    latest=$(docker image inspect --format '{{index .RepoDigests 0}}' "$TAG")
    pinned=$(current_image)
    [ -n "$pinned" ] || pinned=$(running_digest)
    [ "$latest" = "$pinned" ] && exit 0
    # A failed image is not retried every 2 minutes: it waits for a newer build.
    [ "$latest" = "$(cat "$JYT_DIR/deploy.failed" 2>/dev/null || true)" ] && exit 0
    # A signature failure (rc 2) is retried next tick; anything else waits
    # for a newer build (or a manual `rm /opt/jyt/deploy.failed`).
    rc=0; do_deploy "$latest" || rc=$?
    case $rc in
      0) rm -f "$JYT_DIR/deploy.failed" ;;
      2) exit 1 ;;
      *) echo "$latest" > "$JYT_DIR/deploy.failed"; exit 1 ;;
    esac
    ;;
  *)
    echo "usage: check | auto | deploy <image-ref> | rollback" >&2
    exit 2
    ;;
esac
