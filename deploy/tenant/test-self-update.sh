#!/usr/bin/env bash
# Tries self-update.sh and tenant.sh `update` for real on this machine's docker:
# a small stand-in store image (same start command as ours), a real Postgres, a
# local registry and a stand-in JYT. Touches no box and nothing outside docker
# and a temporary folder; removes only what it made. About 5 minutes.
#
#   ./test-self-update.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
W="$(mktemp -d)"; ID="u$$"; REG="jyt-selfupdate-reg-$$"; RP=$((20000 + $$ % 10000)); JP=$((RP + 1))
REPO="localhost:$RP/store"; MADE_NET=""; JPID=""
export TENANT_BOX=local TENANT_ROOT="$W/root" TENANT_IMAGE_DEFAULT="$REPO:stable" TENANT_UPDATE_TAG="$REPO:stable"
export TENANT_WAIT_TRIES=20 TENANT_WAIT_SECONDS=2 TENANT_SHOP_WAIT=1 TENANT_MIN_FREE_KB=1000
export TENANT_LINK_DOCKER_ARGS="--add-host=host.docker.internal:host-gateway -e JYT_URL=http://host.docker.internal:$JP"
export PATH="$W/bin:$PATH"
D="$TENANT_ROOT/$ID"
cleanup() {
  code=$?
  [ -z "$JPID" ] || kill "$JPID" 2>/dev/null || true
  [ ! -d "$D" ] || (cd "$D" && TENANT_SLUG="$ID" docker compose -p "jyt-t-$ID" down -v >/dev/null 2>&1) || true
  docker rm -f "$REG" >/dev/null 2>&1 || true
  docker image ls --format '{{.ID}}' "$REPO" | sort -u | xargs docker image rm -f >/dev/null 2>&1 || true
  [ -z "$MADE_NET" ] || docker network rm jyt-tenants >/dev/null 2>&1 || true
  chmod -R u+w "$W"; rm -rf "$W"
  exit $code
}
trap cleanup EXIT

mkdir -p "$W/bin" "$W/img/src/lib" "$TENANT_ROOT"
printf '#!/bin/sh\necho "$*" >> %s/cosign.log\ntest -e %s/signed\n' "$W" "$W" > "$W/bin/cosign"; chmod +x "$W/bin/cosign"

# ── The stand-in store ───────────────────────────────────────────────────────
cat > "$W/img/Dockerfile" <<'EOF'
FROM node:22-alpine
RUN apk add --no-cache curl postgresql-client
WORKDIR /app/.medusa/server
COPY . .
RUN mv pnpm /usr/local/bin/pnpm && chmod +x /usr/local/bin/pnpm
ARG C T MODE SQL START
ENV JYT_BUILD_COMMIT=$C JYT_BUILD_TIME=$T MODE=$MODE SQL=$SQL
CMD ["sh", "-c", "if [ \"${RUN_MIGRATIONS_ON_BOOT}\" = \"1\" ]; then if [ \"${JYT_INSTANCE_PROFILE}\" = \"store\" ]; then pnpm predeploy || exit 1; else pnpm predeploy:force; fi; fi; node server.js"]
EOF
cp "$W/img/Dockerfile" "$W/unsafe.Dockerfile"; sed -i.bak 's/then pnpm predeploy ||/then pnpm predeploy:force ||/' "$W/unsafe.Dockerfile"
cat > "$W/img/pnpm" <<'EOF'
#!/bin/sh
[ "$1" = predeploy ] || { echo "UNSAFE $*"; exit 9; }
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<SQL
create table if not exists mikro_orm_migrations (name text);
create table if not exists api_key (token text, type text, revoked_at timestamptz, deleted_at timestamptz, created_at timestamptz default now());
create table if not exists product (id text primary key, title text not null, extra text);
insert into api_key (token, type) select 'pk_invented1', 'publishable' where not exists (select 1 from api_key);
$SQL
SQL
EOF
cat > "$W/img/server.js" <<'EOF'
const { execFileSync } = require("child_process")
if (process.env.MODE === "crash") process.exit(1)
require("http").createServer((q, r) => {
  if (q.url === "/health") return r.end("OK")
  try {
    if (q.url.startsWith("/store/products")) {
      if (q.headers["x-publishable-api-key"] !== "pk_invented1") { r.statusCode = 400; return r.end() }
      const t = execFileSync("psql", [process.env.DATABASE_URL, "-qAtc", "select title from product limit 1"], { stdio: "pipe" }).toString().trim()
      return r.end(JSON.stringify({ products: t ? [{ id: t }] : [] }))
    }
    if (process.env.MODE === "nopage") throw 0
    r.end("<html>shop</html>")
  } catch { r.statusCode = 500; r.end("broken") }
}).listen(9000)
EOF
cat > "$W/img/src/lib/jyt-link.js" <<'EOF'
exports.linkRequest = async (path, init = {}) => {
  const r = await fetch(process.env.JYT_URL + path, init.body ? { method: "POST", body: JSON.stringify(init.body) } : {})
  if (!r.ok) throw new Error("JYT answered " + r.status)
  return r.json()
}
EOF
# ── The stand-in JYT: says what is in `answers` (last line stays), keeps reports ──
cat > "$W/jyt.py" <<'EOF'
import http.server, os, sys
W, P = sys.argv[1], int(sys.argv[2])
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def out(self, code, body):
        self.send_response(code); self.end_headers(); self.wfile.write(body.encode())
    def do_GET(self):
        open(W + "/asked", "a").write(self.path + "\n")
        lines = open(W + "/answers").read().split()
        if len(lines) > 1: open(W + "/answers", "w").write("\n".join(lines[1:]))
        r = lines[0]
        if r == "down": return self.out(502, "x")
        self.out(200, '{"allowed":%s,"reason":"%s"}' % ("true" if r == "ok" else "false", r))
    def do_POST(self):
        body = self.rfile.read(int(self.headers["content-length"])).decode()
        if os.path.exists(W + "/deaf"): return self.out(502, "x")
        open(W + "/reports", "a").write(body + "\n"); self.out(200, "{}")
http.server.ThreadingHTTPServer(("0.0.0.0", P), H).serve_forever()
EOF
python3 "$W/jyt.py" "$W" "$JP" & JPID=$!
docker network inspect jyt-tenants >/dev/null 2>&1 || { docker network create jyt-tenants >/dev/null; MADE_NET=1; }
docker run -d --name "$REG" -p "127.0.0.1:$RP:5000" registry:2 >/dev/null
until curl -fs "http://127.0.0.1:$RP/v2/" >/dev/null; do sleep 1; done

commit() { printf "$1%.0s" $(seq 1 40); }
publish() { # publish <digit> <mode> <sql> [dockerfile]: a new `stable` image, later than any before
  docker build -q -f "${4:-$W/img/Dockerfile}" -t "$REPO:stable" --build-arg "C=$(commit "$1")" --build-arg "T=2026-12-2${5:-$1}T00:00:00Z" \
    --build-arg "MODE=$2" --build-arg "SQL=$3" "$W/img" >/dev/null
  docker push -q "$REPO:stable" >/dev/null
}
FAILED=0
ok() { echo "  ok    $1"; }
bad() { echo "  WRONG $1" >&2; FAILED=1; }
is() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1: got '$2', expected '$3'"; fi; }
has() { if grep -q -- "$3" <<< "$2"; then ok "$1"; else bad "$1: no '$3' in: $2"; fi; }
running() { docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$("$HERE/tenant.sh" running "$ID")" | sed -n 's/^JYT_BUILD_COMMIT=\(.\).*/\1/p'; }
night() { : > "$W/reports"; : > "$W/asked"; OUT=$("$HERE/self-update.sh" "$ID" "$@" 2>&1) && RC=0 || RC=$?; REP=$(cat "$W/reports"); }
sql() { (cd "$D" && TENANT_SLUG="$ID" docker compose -p "jyt-t-$ID" exec -T postgres psql -U medusa -d medusa -qAtc "$1"); }

echo "a store on version 1"
publish 1 ok ""
"$HERE/tenant.sh" create "$ID" store.example.test >/dev/null
sql "insert into product values ('p1', 'Scarf', 'x')"
port=$(sed -n 's/^TENANT_PORT=//p' "$D/.env")
touch "$W/signed"; echo ok > "$W/answers"

echo "settings"
night --now; is "no time zone: refuses" "$RC" 2
echo "TENANT_TZ=Mars/Olympus" >> "$D/.env"; night --now; is "a made-up time zone: refuses" "$RC" 2
sed -i.bak '/^TENANT_TZ/d' "$D/.env"; rm -f "$D/.env.bak"; echo "TENANT_TZ=Asia/Kolkata" >> "$D/.env"
night --now; has "no shop page: told" "$REP" '"reason":"settings"'
echo "TENANT_STORE_PAGE=http://127.0.0.1:$port/shop" >> "$D/.env"
night --now; has "nothing newer" "$OUT" "already on the newest"

echo "when it must not"
publish 2 ok ""
night --dry-run; has "dry run says it would" "$OUT" "would update from 1111111 to 2222222"; is "and changes nothing" "$(running)$REP" 1
for a in not_a_day_yet main_runs_another not_known down; do
  echo "$a" > "$W/answers"; night --now; is "JYT: $a" "$RC$(running)$REP" 01
done
echo ok > "$W/answers"
printf 'services:\n  app:\n    image: x\n' > "$D/compose.override.yml"
night --now; has "pinned" "$OUT" pinned; is "pinned: not even asked" "$(cat "$W/asked")$REP" ""
rm "$D/compose.override.yml"
rm "$W/signed"; night --now; has "signature" "$REP" '"reason":"signature"'; is "signature: still on 1" "$(running)" 1; touch "$W/signed"
has "cosign was given a digest and main's workflow" "$(cat "$W/cosign.log")" "build-arm64.yml@refs/heads/main.*@sha256:"
chmod 500 "$D/backups"; night --now; has "backup failed" "$REP" '"reason":"backup"'; is "backup: still on 1" "$(running)" 1; chmod 700 "$D/backups"
printf 'ok\nmain_runs_another\n' > "$W/answers"; night --now
has "pulled back during the backup" "$REP" '"result":"stopped","reason":"pulled_back"'; is "pulled back: still on 1" "$(running)" 1; echo ok > "$W/answers"
sql "alter table product rename title to t"; night --now; has "shop broken before" "$REP" '"reason":"shop_not_working"'; sql "alter table product rename t to title"
mkdir "$D/.updating"; night --now; is "another update running: left alone" "$RC$(running)$REP" 01
touch -t 202601010000 "$D/.updating"; night --now; has "one that never finished: staff look" "$REP" '"result":"unclear","reason":"another_update"'; rmdir "$D/.updating"
publish 3 ok "" "$W/unsafe.Dockerfile"; night --now; has "unsafe link command" "$REP" '"reason":"image"'; is "unsafe: still on 1" "$(running)" 1

echo "once a night, at the shop's hour"
publish 2 ok "alter table product add column if not exists colour text;"
here=$((10#$(TZ=Asia/Kolkata date +%H)))
echo "TENANT_UPDATE_HOUR=$(((here + 5) % 24))" >> "$D/.env"; night; is "another hour: nothing" "$RC$(running)$OUT" 01
sed -i.bak '/^TENANT_UPDATE_HOUR/d' "$D/.env"; rm -f "$D/.env.bak"; echo "TENANT_UPDATE_HOUR=$here" >> "$D/.env"
echo not_a_day_yet > "$W/answers"; night; has "its hour" "$OUT" waiting
echo ok > "$W/answers"; night; is "not twice in one night" "$RC$(running)$OUT" 01
rm "$D/update-night"; touch "$W/deaf"; night
is "updated" "$RC$(running)" 02; has "JYT cannot hear: kept" "$OUT" "could not tell JYT yet"
rm "$W/deaf"; night; has "and told the next hour" "$REP" '"result":"updated"'; [ ! -e "$D/update-report.json" ] && ok "once" || bad "kept"
is "the shop's data is there" "$(sql 'select title from product')" Scarf
[ "$(stat -c %a "$D/.env" 2>/dev/null || stat -f %Lp "$D/.env")" = 600 ] && ok ".env is private" || bad ".env is readable"

echo "when the new version does not work"
publish 1 ok "" "$W/img/Dockerfile" 0; night --now; has "never an older one" "$OUT" "not newer"
publish 4 crash ""; night --now
has "does not start" "$REP" '"result":"went_back","reason":"not_healthy".*"db":"unchanged"'; is "back on 2" "$(running)" 2
night --now; has "not tried again" "$OUT" "failed here before"
publish 5 nopage "create table if not exists more (id text); insert into mikro_orm_migrations values ('m5');"; night --now
has "the shop page is broken" "$REP" '"result":"went_back","reason":"shop_page".*"db":"added"'; is "back on 2" "$(running)" 2
publish 6 crash "alter table product drop column if exists extra;"; night --now
has "it changed the database" "$REP" '"result":"went_back".*"db":"changed"'; has "says it is not safe" "$OUT" "NOT SAFE"; has "names what" "$OUT" "product.extra is gone"
is "back on 2" "$(running)" 2
publish 7 crash "alter table product drop column if exists title;"; night --now
has "the previous version cannot run either" "$REP" '"result":"down".*"db":"changed"'
[ -s "$(ls -t "$D"/backups/*.dump | head -1)" ] && ok "a backup is there" || bad "no backup"
[ ! -e "$D/.updating" ] && ok "no lock left" || bad "lock left"

[ "$FAILED" = 0 ] && echo "SELF-UPDATE OK" || { echo "SELF-UPDATE WRONG" >&2; exit 1; }
