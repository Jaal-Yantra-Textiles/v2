#!/usr/bin/env bash
# Does this image work as a dedicated store? Starts it the way tenant.sh does
# (same compose file, same secrets template) with an EMPTY Postgres and Valkey,
# checks what a shop needs, then starts it a second time on the now filled
# database. Exit 0 = yes. Always removes what it started.
#
#   smoke-store.sh <image> [expected-commit]
#
# Used by .github/workflows/build-arm64.yml before an image is tagged
# `store-stable-arm64`. Needs docker, curl, python3, openssl. Touches no real
# service: every key in it is a placeholder.
set -euo pipefail

IMAGE="${1:?usage: smoke-store.sh <image> [expected-commit]}"
COMMIT="${2:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SLUG="smoke$$"
PROJECT="jyt-t-$SLUG"
PORT="${SMOKE_PORT:-9199}"
B="http://127.0.0.1:$PORT"
DIR="$(mktemp -d)"
MADE_NET=""

export TENANT_SLUG="$SLUG"
dc() { (cd "$DIR" && docker compose -p "$PROJECT" "$@"); }
say() { echo "── $(date -u +%H:%M:%S) $*"; }
fail() { echo "SMOKE FAILED: $*" >&2; exit 1; }
cleanup() {
  code=$?
  [ $code -eq 0 ] || { echo "last app log lines:" >&2; dc logs --tail 120 app >&2 || true; }
  dc down -v --remove-orphans >/dev/null 2>&1 || true
  [ -z "$MADE_NET" ] || docker network rm jyt-tenants >/dev/null 2>&1 || true
  rm -rf "$DIR"
  exit $code
}
trap cleanup EXIT

umask 077
cp "$HERE/compose.yml" "$DIR/compose.yml"
printf 'TENANT_SLUG=%s\nTENANT_PORT=%s\nPOSTGRES_PASSWORD=%s\nJYT_IMAGE=%s\n' "$SLUG" "$PORT" "$(openssl rand -hex 16)" "$IMAGE" > "$DIR/.env"
bash "$HERE/new-secrets.sh" "$SLUG" store.example.test > "$DIR/secrets.env"
docker network inspect jyt-tenants >/dev/null 2>&1 || { docker network create jyt-tenants >/dev/null; MADE_NET=1; }

wait_health() { # wait_health <tries of 5 s>
  local i id
  for i in $(seq 1 "$1"); do
    curl -fsS -m 5 "$B/health" >/dev/null 2>&1 && return 0
    id=$(dc ps -aq app)
    # `restart: unless-stopped` hides a crash loop as "starting": stop at the third.
    [ "$(docker inspect -f '{{.RestartCount}}' "$id" 2>/dev/null || echo 0)" -lt 3 ] || fail "the app keeps crashing"
    sleep 5
  done
  return 1
}

# call <method> <path> <json or ''> [curl args]: the body on 2xx, fail otherwise.
call() {
  local method="$1" path="$2" body="$3" out code; shift 3
  out=$(curl -sS -m 60 -w '\n%{http_code}' -X "$method" "$B$path" -H 'content-type: application/json' ${body:+-d "$body"} "$@") \
    || fail "$method $path: no answer"
  code="${out##*$'\n'}"
  [[ "$code" == 2* ]] || fail "$method $path answered $code: $(echo "${out%$'\n'*}" | head -c 400)"
  echo "${out%$'\n'*}"
}
pick() { python3 -c "import sys,json; print(json.load(sys.stdin)$1)"; }
psql() { dc exec -T postgres psql -U medusa -d medusa -v ON_ERROR_STOP=1 -qAt -c "$1"; }

say "first start on an empty database"
dc up -d
wait_health 180 || fail "not healthy after 15 minutes"

if [ -n "$COMMIT" ]; then
  got=$(dc exec -T app printenv JYT_BUILD_COMMIT || true)
  [ "$got" = "$COMMIT" ] || fail "the image says it was built from '$got', expected '$COMMIT'"
fi

say "staff side: login, key, region, product"
PW="Smoke-$(openssl rand -hex 12)"
dc exec -T app npx medusa user -e smoke@example.test -p "$PW" >/dev/null 2>&1 || fail "could not make the admin user"
T=$(call POST /auth/user/emailpass "{\"email\":\"smoke@example.test\",\"password\":\"$PW\"}" | pick '["token"]')
A=(-H "authorization: Bearer $T")
SC=$(call GET '/admin/sales-channels?limit=1' '' "${A[@]}" | pick '["sales_channels"][0]["id"]')
read -r KID KEY < <(call POST /admin/api-keys '{"title":"smoke","type":"publishable"}' "${A[@]}" | python3 -c 'import sys,json;k=json.load(sys.stdin)["api_key"];print(k["id"],k["token"])')
call POST "/admin/api-keys/$KID/sales-channels" "{\"add\":[\"$SC\"]}" "${A[@]}" >/dev/null
REGION=$(call POST /admin/regions '{"name":"Smoke","currency_code":"inr","countries":["in"]}' "${A[@]}" | pick '["region"]["id"]')
PRODUCT=$(call POST /admin/products "{\"title\":\"Smoke scarf\",\"status\":\"published\",\"options\":[{\"title\":\"Size\",\"values\":[\"One\"]}],\"variants\":[{\"title\":\"One\",\"options\":{\"Size\":\"One\"},\"manage_inventory\":false,\"prices\":[{\"amount\":500,\"currency_code\":\"inr\"}]}],\"sales_channels\":[{\"id\":\"$SC\"}]}" "${A[@]}")
PID=$(echo "$PRODUCT" | pick '["product"]["id"]'); VID=$(echo "$PRODUCT" | pick '["product"]["variants"][0]["id"]')

S=(-H "x-publishable-api-key: $KEY")
check_shop() {
  call GET "/store/products?region_id=$REGION&fields=id,*variants.calculated_price" '' "${S[@]}" \
    | python3 -c "import sys,json; p=[x for x in json.load(sys.stdin)['products'] if x['id']=='$PID']; assert p, 'product missing'; assert float(p[0]['variants'][0]['calculated_price']['calculated_amount'])==500, 'wrong price'" \
    || fail "the shop does not list the product at its price"
  local cart total
  cart=$(call POST /store/carts "{\"region_id\":\"$REGION\"}" "${S[@]}" | pick '["cart"]["id"]')
  total=$(call POST "/store/carts/$cart/line-items" "{\"variant_id\":\"$VID\",\"quantity\":2}" "${S[@]}" | pick '["cart"]["item_subtotal"]')
  python3 -c "import sys; sys.exit(0 if float('$total')==1000 else 1)" || fail "2 × 500 in the cart came to $total"
  local ct me
  ct=$(call POST /auth/customer/emailpass "{\"email\":\"buyer@example.test\",\"password\":\"$PW\"}" | pick '["token"]')
  me=$(call GET /store/customers/me '' "${S[@]}" -H "authorization: Bearer $ct" | pick '["customer"]["email"]')
  [ "$me" = buyer@example.test ] || fail "the customer signed in as '$me'"
}

say "shop side: products, cart, customer sign-in"
RT=$(call POST /auth/customer/emailpass/register "{\"email\":\"buyer@example.test\",\"password\":\"$PW\"}" | pick '["token"]')
call POST /store/customers '{"email":"buyer@example.test"}' "${S[@]}" -H "authorization: Bearer $RT" >/dev/null
check_shop

say "it is a store, not JYT"
[ "$(curl -s -m 20 -o /dev/null -w '%{http_code}' "$B/admin/designs" "${A[@]}")" = 404 ] || fail "/admin/designs is open on a store"
[ "$(psql "select count(*) from information_schema.tables where table_name='production_runs'")" = 0 ] || fail "maker tables were created on a store"

# A link table whose modules this image does not load, as an older store has.
# `--execute-all-links` deletes it; the safe command must not.
say "second start on the filled database"
psql "create table smoke_old_link (id text); insert into smoke_old_link values ('kept');
  insert into link_module_migrations (table_name, link_descriptor) values ('smoke_old_link', '{\"fromModule\":\"smoke_a\",\"toModule\":\"smoke_b\"}')" >/dev/null
dc up -d --force-recreate --no-deps app
sleep 3
wait_health 120 || fail "not healthy on the second start"
[ "$(psql "select id from smoke_old_link" 2>/dev/null)" = kept ] || fail "the second start deleted a link table it does not know: not the safe link command"
check_shop

say "SMOKE OK: $IMAGE"
