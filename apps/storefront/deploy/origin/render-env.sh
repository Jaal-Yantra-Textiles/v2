#!/usr/bin/env bash
# Write /opt/shop/.env and the tunnel credentials from SSM. The box's role can
# read only /jyt/sf-origin/*.
set -euo pipefail
cd /opt/shop
R=eu-central-1
get() { aws ssm get-parameter --region "$R" --with-decryption --name "/jyt/sf-origin/$1" --query Parameter.Value --output text; }
umask 077
{
  echo "MEDUSA_BACKEND_URL=https://v3.jaalyantra.com"
} > .env.new
# Keep the pinned image across re-renders.
grep -E '^SHOP_IMAGE=' .env 2>/dev/null >> .env.new || true
mv .env.new .env
get SHOP_TUNNEL_CREDENTIALS > tunnel-credentials.json
# cloudflared runs as a non-root user inside its container.
chmod 644 tunnel-credentials.json
echo "rendered .env ($(wc -l < .env) lines) and tunnel credentials"
