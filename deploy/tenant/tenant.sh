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
#   update  <slug> [image]         pull + recreate + wait healthy (short downtime)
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
ROOT=/opt/tenants
IMAGE_DEFAULT="ghcr.io/jaal-yantra-textiles/v2:latest-arm64"

die() { echo "tenant.sh: $*" >&2; exit 1; }
remote() { ssh -o BatchMode=yes "$BOX" "$@"; }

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
  for _ in $(seq 1 72); do
    if remote "curl -fsS -m 5 http://127.0.0.1:$port/health" >/dev/null 2>&1; then
      echo "healthy"; return 0
    fi
    sleep 10
  done
  echo "not healthy: TENANT_BOX=$BOX $0 status $slug; logs: ssh $BOX 'cd $ROOT/$slug && docker compose -p jyt-t-$slug logs --tail 100 app'" >&2
  return 1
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
    scp -q "$HERE/compose.yml" "$BOX:$ROOT/$slug/compose.yml"
    # Secrets are generated ON the box and never leave it.
    remote "cd $ROOT/$slug && umask 077 && {
      printf 'TENANT_SLUG=%s\nTENANT_PORT=%s\nPOSTGRES_PASSWORD=%s\nJYT_IMAGE=%s\n' '$slug' '$port' \"\$(openssl rand -hex 24)\" '$IMAGE_DEFAULT' > .env
      cat > secrets.env <<EOF
JWT_SECRET=\$(openssl rand -hex 32)
COOKIE_SECRET=\$(openssl rand -hex 32)
# The encryption module (stored provider credentials) refuses to boot without
# it. Per tenant: rows encrypted with JYT's key cannot be read here, so copied
# secrets must be re-entered, never copied encrypted.
ENCRYPTION_KEY=\$(openssl rand -base64 32)
MEDUSA_BACKEND_URL=https://$host
STORE_CORS=https://$host
ADMIN_CORS=https://$host
AUTH_CORS=https://$host
# The partner portal and phone apps call this instance's shop routes straight
# from partner.jaalyantra.com (#343 sign-on). Without it every shop screen is
# refused by CORS. Add the partner's own portal host here if they get one.
PARTNER_CORS=https://partner.jaalyantra.com,https://$host
# The shop's own addresses, comma separated (shop.example,www.shop.example):
# where buyers may come back to after Google or Facebook sign-in. Empty = none.
STOREFRONT_HOSTS=
# Placeholders so the prod config boots. Uploads and Stripe do not work until
# the tenant's own keys replace these (then: tenant.sh update $slug).
STRIPE_API_KEY=sk_test_placeholder_tenant_$slug
S3_FILE_URL=https://$host/static
S3_ACCESS_KEY_ID=placeholder
S3_SECRET_ACCESS_KEY=placeholder
S3_REGION=auto
S3_BUCKET=placeholder
S3_ENDPOINT=https://invalid.example
# Every upload goes under this folder of the bucket (#343), so the tenant's
# key can be limited to it. See README "File storage".
S3_PREFIX=tenants/$slug/
# The three email providers refuse to boot without a key and a sender (they are
# not behind an env switch in medusa-config.prod.ts). Placeholders = no mail
# goes out until the tenant's own sender is set.
RESEND_API_KEY=re_placeholder_tenant_$slug
RESEND_FROM_EMAIL=noreply@$host
MAILJET_API_KEY=placeholder
MAILJET_SECRET_KEY=placeholder
MAILJET_FROM_EMAIL=noreply@$host
MAILEROO_API_KEY=placeholder
MAILEROO_FROM_EMAIL=noreply@$host
EOF
    }"
    echo "created $ROOT/$slug (port $port, host $host)"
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
    slug="${1:-}"; image="${2:-}"; check_slug "$slug"
    if [ -n "$image" ]; then remote "cd $ROOT/$slug && sed -i 's|^JYT_IMAGE=.*|JYT_IMAGE=$image|' .env"; fi
    scp -q "$HERE/compose.yml" "$BOX:$ROOT/$slug/compose.yml"
    dc "$slug" "pull -q app"
    dc "$slug" "up -d"
    wait_healthy "$slug"
    ;;

  pause)  slug="${1:-}"; check_slug "$slug"; dc "$slug" "stop"; echo "paused $slug (data kept)";;
  resume) slug="${1:-}"; check_slug "$slug"; dc "$slug" "start"; wait_healthy "$slug";;

  backup)
    slug="${1:-}"; check_slug "$slug"
    ts=$(date -u +%Y%m%dT%H%M%SZ)
    dc "$slug" "exec -T postgres pg_dump -U medusa -d medusa -Fc > $ROOT/$slug/backups/$ts.dump"
    remote "ls -la $ROOT/$slug/backups/$ts.dump"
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
