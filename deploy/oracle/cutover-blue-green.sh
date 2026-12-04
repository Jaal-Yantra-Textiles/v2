#!/usr/bin/env bash
# ONE-TIME, on the box: move from the single `server` container to blue/green.
#
#   1. pause auto-deploy (takes the deploy lock for the whole run)
#   2. boot the image that is live NOW in slot `blue` (beside the old server,
#      which keeps serving; the worker pauses for memory)
#   3. wait for blue's /health
#   4. replace the old `server` with `edge` (Caddy, alias `server`, port 9000):
#      the ONLY user-visible gap, a few seconds while port 9000 changes hands
#   5. check /health through edge and on the public hostname; restart the
#      tunnel if it still points at the old container
#   6. write ACTIVE_COLOR=blue — from now on auto-deploy.sh is blue/green
#
# Prereqs: deploy.sh has copied the new compose.yml, edge/ and auto-deploy.sh.
# Undo (before step 4 nothing user-facing changed): `docker compose --profile
# blue stop app-blue`, restore the previous compose.yml, `docker compose
# --profile worker --profile tunnel up -d --remove-orphans`.
set -euo pipefail

JYT_DIR="${JYT_DIR:-/opt/jyt}"
cd "$JYT_DIR"
PUBLIC_HEALTH="${JYT_PUBLIC_HEALTH:-https://v3.jaalyantra.com/health}"
read -r -a BASE <<< "${JYT_PROFILES:-worker tunnel}"
PROFILES=(); for p in "${BASE[@]}"; do PROFILES+=(--profile "$p"); done

say() { echo "$(date -u +%FT%TZ) cutover: $*" | tee -a deploy.log; }
die() { say "STOP: $*"; exit 1; }

[ -f LIVE ] || die "$JYT_DIR/LIVE is absent — not prod"
[ ! -f ACTIVE_COLOR ] || die "already on blue/green (ACTIVE_COLOR=$(cat ACTIVE_COLOR))"
[ -f edge/Caddyfile ] || die "edge/Caddyfile missing — run deploy.sh from the laptop first"
grep -q "app-blue:" compose.yml || die "compose.yml is the old one — run deploy.sh first"

exec 9>deploy.lock
flock -n 9 || die "a deploy is running; try again in a few minutes"

old_id=$(docker ps -q --filter "label=com.docker.compose.project=${COMPOSE_PROJECT_NAME:-jyt}" --filter label=com.docker.compose.service=server | head -1)
[ -n "$old_id" ] || die "no running old 'server' container found"
img=$(sed -n 's/^JYT_IMAGE=//p' .env)
if [ -z "$img" ]; then
  img=$(docker image inspect --format '{{if .RepoDigests}}{{index .RepoDigests 0}}{{end}}' "$(docker inspect --format '{{.Image}}' "$old_id")")
fi
[ -n "$img" ] || die "cannot tell which image is live"
say "live image: $img"

if grep -qE '^JYT_IMAGE_BLUE=' .env; then
  sed -i.bak "s|^JYT_IMAGE_BLUE=.*|JYT_IMAGE_BLUE=$img|" .env && rm -f .env.bak
else
  printf 'JYT_IMAGE_BLUE=%s\n' "$img" >> .env
fi
grep -qE '^JYT_IMAGE=' .env || printf 'JYT_IMAGE=%s\n' "$img" >> .env
[ -f edge/active.caddy ] || cp edge/active.caddy.example edge/active.caddy
grep -q "app-blue:9000" edge/active.caddy || die "edge/active.caddy does not point at app-blue"

# Pull edge now, so the swap below is not waiting on a download.
docker compose pull -q edge
say "pausing worker, booting blue beside the old server"
docker compose --profile worker stop worker || true
docker compose --profile blue up -d --no-deps app-blue

ok=""
for _ in $(seq 1 48); do
  if docker compose --profile blue exec -T app-blue curl -fsS -m 5 http://127.0.0.1:9000/health >/dev/null 2>&1; then ok=1; break; fi
  sleep 10
done
if [ -z "$ok" ]; then
  say "blue never got healthy — undoing; the old server never stopped serving"
  docker compose --profile blue logs --tail 60 app-blue | tee -a deploy.log || true
  docker compose --profile blue stop app-blue || true
  docker compose --profile worker up -d --no-deps worker || true
  exit 1
fi
say "blue healthy; swapping old server → edge (seconds of gap)"

# --remove-orphans removes the old `server` (no longer in compose.yml), which
# frees 127.0.0.1:9000 and the name `server` for edge.
docker compose --profile blue "${PROFILES[@]}" up -d --no-deps --remove-orphans edge

for _ in $(seq 1 15); do
  curl -fsS -m 5 http://127.0.0.1:9000/health >/dev/null 2>&1 && break
  sleep 2
done
curl -fsS -m 5 http://127.0.0.1:9000/health >/dev/null || die "edge does not answer /health on 127.0.0.1:9000 — look at 'docker compose logs edge'"

echo blue > ACTIVE_COLOR
docker compose --profile worker up -d --no-deps worker

if ! curl -fsS -m 10 "$PUBLIC_HEALTH" >/dev/null 2>&1; then
  say "public /health failing — restarting the tunnel so it re-resolves 'server'"
  docker compose --profile tunnel up -d --no-deps --force-recreate cloudflared
  sleep 15
fi
curl -fsS -m 10 "$PUBLIC_HEALTH" >/dev/null && say "DONE: blue/green live, public /health OK" \
  || say "edge OK locally but public /health still failing — check cloudflared logs"
