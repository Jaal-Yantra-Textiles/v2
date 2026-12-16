#!/usr/bin/env bash
# Copy deploy/oracle/ops to /opt/jyt-ops on the box and (re)start it.
# Usage: deploy/oracle/deploy-ops.sh [ubuntu@130.61.141.163] [metrics]
#   add `metrics` once BESZEL_KEY/BESZEL_TOKEN are in /opt/jyt-ops/.env
set -euo pipefail
HOST="${1:-ubuntu@130.61.141.163}"; shift || true
DIR="$(cd "$(dirname "$0")" && pwd)"
PROFILES=""
for p in "$@"; do PROFILES="$PROFILES --profile $p"; done

ssh "$HOST" 'sudo install -d -o ubuntu -g ubuntu -m 750 /opt/jyt-ops'
scp -q "$DIR/ops/compose.yml" "$DIR/ops/loki.yml" "$DIR/ops/config.alloy" "$DIR/ops/gatus.yml" "$DIR/ops/hc-ping.sh" "$DIR/ops/vercel-usage.sh" "$DIR/ops/vercel-usage.mjs" "$HOST:/opt/jyt-ops/"
# First deploy only: the token pg-backup.sh uses to push its heartbeat.
ssh "$HOST" 'test -f /opt/jyt-ops/.env || (umask 077 && printf "GATUS_BACKUP_TOKEN=%s\n" "$(openssl rand -hex 24)" > /opt/jyt-ops/.env && echo "created /opt/jyt-ops/.env")'
# First deploy only: an unguessable ntfy.sh topic (on ntfy.sh, knowing the name = access).
ssh "$HOST" 'grep -q "^NTFY_TOPIC=" /opt/jyt-ops/.env || (printf "NTFY_TOPIC=jyt-alerts-%s\n" "$(openssl rand -hex 12)" >> /opt/jyt-ops/.env && echo "added NTFY_TOPIC")'
ssh "$HOST" "cd /opt/jyt-ops && docker compose $PROFILES pull -q && docker compose $PROFILES up -d --remove-orphans && docker compose $PROFILES ps --format 'table {{.Service}}\t{{.Status}}'"

# Outside dead-man switch (healthchecks.io). Needs HC_PING_URL=… in /opt/jyt-ops/.env.
scp -q "$DIR/ops/jyt-hc-ping.service" "$DIR/ops/jyt-hc-ping.timer" "$HOST:/tmp/"
ssh "$HOST" 'set -e; chmod 700 /opt/jyt-ops/hc-ping.sh
  sudo install -m 644 /tmp/jyt-hc-ping.service /tmp/jyt-hc-ping.timer /etc/systemd/system/
  rm -f /tmp/jyt-hc-ping.service /tmp/jyt-hc-ping.timer
  sudo systemctl daemon-reload && sudo systemctl enable --now jyt-hc-ping.timer
  grep -q "^HC_PING_URL=" /opt/jyt-ops/.env || echo "note: no HC_PING_URL in /opt/jyt-ops/.env, outside ping is off"'

# Daily Vercel Hobby usage check (jyt#2636). Needs VERCEL_TOKEN=… and
# VERCEL_SCOPE=… in /opt/jyt-ops/.env; silent until a meter needs attention.
scp -q "$DIR/ops/jyt-vercel-usage.service" "$DIR/ops/jyt-vercel-usage.timer" "$HOST:/tmp/"
ssh "$HOST" 'set -e; chmod 700 /opt/jyt-ops/vercel-usage.sh
  sudo install -m 644 /tmp/jyt-vercel-usage.service /tmp/jyt-vercel-usage.timer /etc/systemd/system/
  rm -f /tmp/jyt-vercel-usage.service /tmp/jyt-vercel-usage.timer
  sudo systemctl daemon-reload && sudo systemctl enable --now jyt-vercel-usage.timer
  grep -q "^VERCEL_TOKEN=" /opt/jyt-ops/.env || echo "note: no VERCEL_TOKEN in /opt/jyt-ops/.env, Vercel usage check is off"'
