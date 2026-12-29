#!/usr/bin/env bash
# Dedicated partner instances on the jyt-tenants box (#343). Run from a laptop
# that can SSH to the box, like deploy/oracle/deploy.sh.
#
#   TENANT_BOX=ubuntu@<box ip> ./tenant.sh <command> [args]
#
#   box-init                       one time: /opt/tenants + the shared network
#   create  <slug> <public-host>   new tenant: files, secrets, start, wait healthy
#   seed    <slug> <admin-email>   admin login + publishable key (prints the key;
#                                  the admin password is written ON THE BOX only)
#   status  [slug]                 containers, health, memory
#   update  <slug> [image]         back up, move to the newest image checked for
#                                  stores (or the one named), wait healthy, open
#                                  the shop; not working = back to the previous
#                                  image. self-update.sh runs this at night
#   running <slug>                 the exact image it runs now
#   pause   <slug> / resume <slug> stop / start the containers (data kept)
#   backup  <slug>                 pg_dump to /opt/tenants/<slug>/backups/
#   destroy <slug> --yes           backup, then remove containers AND volumes;
#                                  the directory (with the backup) is archived
#
# A slug is the tenant's short name: lowercase letters, digits and dashes.
# Each tenant is the compose project `jyt-t-<slug>` in /opt/tenants/<slug>.
set -euo pipefail

BOX="${TENANT_BOX:?set TENANT_BOX=ubuntu@<box ip> (see README: the IP is not fixed)}"
HERE="$(cd "$(dirname "$0")" && pwd)"
# TENANT_BOX=local + TENANT_ROOT=<dir> run everything on this machine's docker
# instead of over SSH: only for trying the script with throwaway containers.
ROOT="${TENANT_ROOT:-/opt/tenants}"
# Tagged by build-arm64.yml only after that exact image ran as a store
# (smoke-store.sh). `latest-arm64` is JYT's own and may not have been tried.
IMAGE_DEFAULT="${TENANT_IMAGE_DEFAULT:-ghcr.io/jaal-yantra-textiles/v2:store-stable-arm64}"
WAIT_TRIES="${TENANT_WAIT_TRIES:-72}" # × TENANT_WAIT_SECONDS (10)

die() { echo "tenant.sh: $*" >&2; exit 1; }
if [ "$BOX" = local ]; then
  remote() { bash -c "$*"; }
  send() { cp "$1" "$2"; }
else
  remote() { ssh -o BatchMode=yes "$BOX" "$@"; }
  send() { scp -q "$1" "$BOX:$2"; }
fi

check_slug() {
  [[ "${1:-}" =~ ^[a-z0-9][a-z0-9-]{1,30}$ ]] || die "slug must be 2-31 chars of a-z, 0-9, '-' (got '${1:-}')"
}

dc() { # dc <slug> <compose args...>: compose for one tenant, on the box
  local slug="$1"; shift
  remote "cd $ROOT/$slug && TENANT_SLUG=$slug docker compose -p jyt-t-$slug $*"
}

wait_healthy() {
  local slug="$1" port
  port=$(remote "grep '^TENANT_PORT=' $ROOT/$slug/.env | cut -d= -f2")
  echo "waiting for /health on 127.0.0.1:$port (first boot runs every migration; up to ~12 min)…"
  for _ in $(seq 1 "$WAIT_TRIES"); do
    if remote "curl -fsS -m 5 http://127.0.0.1:$port/health" >/dev/null 2>&1; then
      echo "healthy"; return 0
    fi
    sleep "${TENANT_WAIT_SECONDS:-10}"
  done
  echo "not healthy: TENANT_BOX=$BOX $0 status $slug; logs: ssh $BOX 'cd $ROOT/$slug && docker compose -p jyt-t-$slug logs --tail 100 app'" >&2
  return 1
}

# set_image <slug> <ref>: the image the tenant's compose file runs.
set_image() {
  remote "cd $ROOT/$1 && umask 077 && { grep -v '^JYT_IMAGE=' .env; echo 'JYT_IMAGE=$2'; } > .env.new && mv .env.new .env"
}

# running_image <slug>: what the app container runs now, as name@sha256:… (a tag
# can move; a digest cannot). Empty when there is no container.
running_image() {
  remote "id=\$(docker ps -aq --filter label=com.docker.compose.project=jyt-t-$1 --filter label=com.docker.compose.service=app | head -1)
    test -n \"\$id\" || exit 0
    img=\$(docker inspect -f '{{.Image}}' \"\$id\")
    docker image inspect -f '{{if .RepoDigests}}{{index .RepoDigests 0}}{{else}}{{.Id}}{{end}}' \"\$img\""
}

# pin <ref>: the same image by its digest, pulled under that name. Docker may
# forget an image whose tag moved on, and then there is nothing to go back to.
pin() {
  local d
  d=$(remote "docker image inspect -f '{{if .RepoDigests}}{{index .RepoDigests 0}}{{end}}' $1") || return 1
  [ -n "$d" ] || { echo "$1"; return 0; }
  remote "docker pull -q $d" >/dev/null || return 1
  echo "$d"
}

# backup_db <slug>: prints the path of a dump that was read back and lists tables.
# Written to a .part file first, so a dump cut short never looks like a backup.
backup_db() {
  local slug="$1" f
  f="$ROOT/$slug/backups/$(date -u +%Y%m%dT%H%M%SZ).dump"
  dc "$slug" "exec -T postgres pg_dump -U medusa -d medusa -Fc > $f.part" || return 1
  dc "$slug" "exec -T postgres pg_restore -l < $f.part | grep -c 'TABLE DATA' >/dev/null" || return 1
  remote "mv $f.part $f" || return 1
  echo "$f"
}

# shop_check <slug>: does the shop answer a buyer? Prints how many products the
# store API lists (0 or 1), and opens TENANT_STORE_PAGE from .env when it is set.
shop_check() {
  local slug="$1" port key page n
  port=$(remote "sed -n 's/^TENANT_PORT=//p' $ROOT/$slug/.env")
  key=$(dc "$slug" "exec -T postgres psql -U medusa -d medusa -qAt -c \"select token from api_key where type = 'publishable' and revoked_at is null and deleted_at is null order by created_at limit 1\"") || return 1
  if [[ "$key" =~ ^pk_[A-Za-z0-9]+$ ]]; then
    n=$(remote "curl -fsS -m 30 -H 'x-publishable-api-key: $key' 'http://127.0.0.1:$port/store/products?limit=1&fields=id'" \
      | python3 -c 'import sys,json; print(len(json.load(sys.stdin)["products"]))') || { echo "the store API does not list products" >&2; return 1; }
  else
    n=0
  fi
  page=$(remote "sed -n 's/^TENANT_STORE_PAGE=//p' $ROOT/$slug/.env")
  if [ -n "$page" ]; then
    [[ "$page" =~ ^https?://[A-Za-z0-9./:_-]+$ ]] || { echo "TENANT_STORE_PAGE is not a web address" >&2; return 1; }
    remote "curl -fsSL -m 60 -A 'Mozilla/5.0 (compatible; jyt-tenant-update/1)' '$page' | grep -qi '<html'" 2>/dev/null \
      || { echo "$page did not open" >&2; return 1; }
  fi
  echo "$n"
}

# shop_works <slug> <products before>: tried for a minute, the first page is slow.
shop_works() {
  local n
  for _ in 1 2 3 4 5 6; do
    if n=$(shop_check "$1") && [ "$n" -ge "$2" ]; then return 0; fi
    sleep "${TENANT_SHOP_WAIT:-10}"
  done
  return 1
}

db_shape() { dc "$1" "exec -T postgres psql -U medusa -d medusa -v ON_ERROR_STOP=1 -qAt" < "$HERE/schema.sql"; }

# One update at a time. The mark is removed only when an update ended properly:
# one that was cut off (power, a kill) leaves it, and somebody has to look.
LOCK_OLD_MIN=120
finish() { # finish <slug> <result> <reason or ''> <db> <words>
  remote "cd $ROOT/$1 && printf 'result=%s\nreason=%s\ndb=%s\n' '$2' '$3' '$4' > last-update && rmdir .updating"
  [ -z "${WORK:-}" ] || rm -rf "$WORK"
  if [ "$2" = updated ] || [ "$2" = same ]; then echo "$5"; exit 0; fi
  die "$5"
}

cmd="${1:-}"; shift || true
case "$cmd" in
  box-init)
    remote "sudo mkdir -p $ROOT && sudo chown \$(id -u):\$(id -g) $ROOT && chmod 750 $ROOT && (docker network inspect jyt-tenants >/dev/null 2>&1 || docker network create jyt-tenants >/dev/null) && echo ok: $ROOT + network jyt-tenants"
    ;;

  create)
    slug="${1:-}"; host="${2:-}"; check_slug "$slug"
    [[ "$host" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || die "public host required, e.g. sila-api.jaalyantra.com"
    remote "test ! -e $ROOT/$slug" || die "$ROOT/$slug already exists"
    # Next free loopback port from 9101 up.
    port=$(remote "used=\$(cat $ROOT/*/.env 2>/dev/null | sed -n 's/^TENANT_PORT=//p'); p=9101; while echo \"\$used\" | grep -qx \$p; do p=\$((p+1)); done; echo \$p")
    remote "mkdir -p $ROOT/$slug/backups && chmod 700 $ROOT/$slug"
    send "$HERE/compose.yml" "$ROOT/$slug/compose.yml"
    remote "cd $ROOT/$slug && umask 077 && {
      printf 'TENANT_SLUG=%s\nTENANT_PORT=%s\nPOSTGRES_PASSWORD=%s\nJYT_IMAGE=%s\n' '$slug' '$port' \"\$(openssl rand -hex 24)\" '$IMAGE_DEFAULT' > .env
    }"
    # Secrets are generated ON the box and never leave it.
    remote "cd $ROOT/$slug && umask 077 && bash -s -- '$slug' '$host' > secrets.env" < "$HERE/new-secrets.sh"
    echo "created $ROOT/$slug (port $port, host $host)"
    remote "docker pull -q $IMAGE_DEFAULT" >/dev/null
    set_image "$slug" "$(pin "$IMAGE_DEFAULT")"
    dc "$slug" "pull -q"
    dc "$slug" "up -d"
    wait_healthy "$slug"
    ;;

  seed)
    slug="${1:-}"; email="${2:-}"; check_slug "$slug"
    [[ "$email" == *@* ]] || die "admin email required"
    port=$(remote "grep '^TENANT_PORT=' $ROOT/$slug/.env | cut -d= -f2")
    # Password generated and kept on the box (mode 600); never printed here.
    remote "cd $ROOT/$slug && umask 077 && test -f admin.txt || printf 'email=%s\npassword=%s\n' '$email' \"\$(openssl rand -base64 18 | tr -d '/+=')\" > admin.txt"
    remote "cd $ROOT/$slug && . ./admin.txt && TENANT_SLUG=$slug docker compose -p jyt-t-$slug exec -T app npx medusa user -e \"\$email\" -p \"\$password\"" >/dev/null 2>&1 \
      || echo "(admin user may already exist; continuing)"
    remote "cd $ROOT/$slug && . ./admin.txt && B=http://127.0.0.1:$port &&
      T=\$(curl -fsS \$B/auth/user/emailpass -H 'content-type: application/json' -d \"{\\\"email\\\":\\\"\$email\\\",\\\"password\\\":\\\"\$password\\\"}\" | python3 -c 'import sys,json;print(json.load(sys.stdin)[\"token\"])') &&
      SC=\$(curl -fsS \"\$B/admin/sales-channels?limit=1\" -H \"authorization: Bearer \$T\" | python3 -c 'import sys,json;print(json.load(sys.stdin)[\"sales_channels\"][0][\"id\"])') &&
      K=\$(curl -fsS \$B/admin/api-keys -H \"authorization: Bearer \$T\" -H 'content-type: application/json' -d '{\"title\":\"storefront\",\"type\":\"publishable\"}' | python3 -c 'import sys,json;k=json.load(sys.stdin)[\"api_key\"];print(k[\"id\"],k[\"token\"])') &&
      set -- \$K &&
      curl -fsS \$B/admin/api-keys/\$1/sales-channels -H \"authorization: Bearer \$T\" -H 'content-type: application/json' -d \"{\\\"add\\\":[\\\"\$SC\\\"]}\" >/dev/null &&
      echo \"sales channel: \$SC\" && echo \"publishable key: \$2\" && echo \"admin login: \$email (password in $ROOT/$slug/admin.txt on the box)\""
    ;;

  status)
    slug="${1:-}"
    if [ -n "$slug" ]; then check_slug "$slug"; dc "$slug" "ps --format 'table {{.Service}}\t{{.State}}\t{{.Status}}'"; fi
    remote "docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}' | (read h; echo \"\$h\"; grep '^jyt-t-' | sort); echo; free -h | sed -n 1,2p"
    ;;

  update)
    slug="${1:-}"; image="${2:-$IMAGE_DEFAULT}"; check_slug "$slug"
    [[ "$image" =~ ^[A-Za-z0-9./:@_-]+$ ]] || die "not an image name: $image"
    remote "test -f $ROOT/$slug/.env" || die "no tenant $slug on $BOX"
    # An override file that names an image wins over JYT_IMAGE, so this update
    # would back up, restart and change nothing. Someone pinned it: stop.
    if remote "cd $ROOT/$slug && cat compose.override.y*ml docker-compose.override.y*ml 2>/dev/null | grep -Eq '^[[:space:]]*image:'"; then
      die "$slug is pinned to an image in its compose.override.yml; remove that line first"
    fi

    prev=$(running_image "$slug")
    [ -n "$prev" ] || die "$slug has no app container to go back to; use resume, or up by hand"
    if ! remote "mkdir $ROOT/$slug/.updating 2>/dev/null"; then
      [ -n "$(remote "find $ROOT/$slug/.updating -maxdepth 0 -mmin +$LOCK_OLD_MIN")" ] || { echo "$slug is being updated right now" >&2; exit 75; }
      remote "printf 'result=stopped\nreason=another_update\ndb=not_known\n' > $ROOT/$slug/last-update"
      die "an earlier update of $slug never finished. Look at it, then: rmdir $ROOT/$slug/.updating"
    fi
    remote "rm -f $ROOT/$slug/last-update"
    stop() { finish "$slug" stopped "$1" unchanged "$2; nothing changed"; }
    WORK=$(mktemp -d)
    echo "now:    $prev"

    pin "$prev" >/dev/null || stop image "the image to go back to could not be kept"
    remote "docker pull -q $image" >/dev/null || stop image "could not pull $image"
    next=$(pin "$image") || stop image "could not pull $image by its digest"
    echo "next:   $next"
    [ "$next" != "$prev" ] || finish "$slug" same "" unchanged "$slug already runs this image; nothing to do"

    if ! products=$(shop_check "$slug"); then
      # By hand this may be the very reason to update. At night nobody is there to judge.
      [ -z "${TENANT_UNATTENDED:-}" ] || stop shop_not_working "the shop does not work properly as it is"
      echo "warning: the shop does not work properly as it is; only /health is checked after" >&2
      products=""
    fi

    dump=$(backup_db "$slug") || stop backup "backup failed"
    echo "backup: $dump"
    db_shape "$slug" > "$WORK/before" || stop backup "could not read the database's tables"

    # The last word before anything changes, e.g. "has JYT pulled this version back?"
    if [ -n "${TENANT_LAST_CHECK:-}" ]; then
      bash -c "$TENANT_LAST_CHECK" || stop pulled_back "the last check said no"
    fi

    # Kept on the box so a person can go back by hand later too.
    remote "cd $ROOT/$slug && cp -p compose.yml compose.yml.previous && echo '$prev' > previous-image"
    # At night the compose file stays: this box's copy may be older than the one in use.
    [ -n "${TENANT_UNATTENDED:-}" ] || send "$HERE/compose.yml" "$ROOT/$slug/compose.yml"
    set_image "$slug" "$next"
    reason=not_healthy
    if dc "$slug" "up -d" && wait_healthy "$slug"; then
      reason=shop_page
      if [ -z "$products" ] || shop_works "$slug" "$products"; then
        finish "$slug" updated "" unchanged "updated $slug"
      fi
    fi

    echo "the new image does not work ($reason); going back to $prev" >&2
    dc "$slug" "logs --tail 40 app" >&2 || true
    db=not_known
    if db_shape "$slug" > "$WORK/after"; then
      db=$(python3 "$HERE/schema-diff.py" "$WORK/before" "$WORK/after") || db=not_known
    fi
    case "$db" in
      unchanged) say="The database was not changed." ;;
      added)     say="The new version only added to the database; the previous version runs on that." ;;
      changed)   say="GOING BACK IS NOT SAFE BY ITSELF: the new version changed the database in a way the previous version may not expect (listed above). Check the shop's orders now." ;;
      *)         say="It could not be read what the new version changed in the database: check the shop now." ;;
    esac
    say="$say The copy from before is $dump"
    remote "cd $ROOT/$slug && cp -p compose.yml.previous compose.yml"
    set_image "$slug" "$prev"
    # RUN_MIGRATIONS_ON_BOOT stays as the previous compose file had it. The
    # database is never put back by itself: orders may have come in since.
    if dc "$slug" "up -d" && wait_healthy "$slug" && { [ -z "$products" ] || shop_works "$slug" "$products"; }; then
      finish "$slug" went_back "$reason" "$db" "update failed; $slug is back on its previous image. $say"
    fi
    finish "$slug" down "$reason" "$db" "update failed AND the previous image does not work either. $say"
    ;;

  running) slug="${1:-}"; check_slug "$slug"; running_image "$slug";;

  pause)  slug="${1:-}"; check_slug "$slug"; dc "$slug" "stop"; echo "paused $slug (data kept)";;
  resume) slug="${1:-}"; check_slug "$slug"; dc "$slug" "start"; wait_healthy "$slug";;

  backup)
    slug="${1:-}"; check_slug "$slug"
    dump=$(backup_db "$slug") || die "backup failed"
    remote "ls -la $dump"
    ;;

  destroy)
    slug="${1:-}"; check_slug "$slug"
    [ "${2:-}" = "--yes" ] || die "destroy removes $slug's containers AND database; rerun with --yes"
    "$0" backup "$slug"
    dc "$slug" "down -v"
    remote "mkdir -p $ROOT/.archived && mv $ROOT/$slug $ROOT/.archived/$slug-\$(date -u +%Y%m%dT%H%M%SZ) && echo archived"
    ;;

  *) sed -n 2,23p "$0"; exit 1;;
esac
