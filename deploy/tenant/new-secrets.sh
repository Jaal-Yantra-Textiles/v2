#!/usr/bin/env bash
# Prints a new tenant's secrets.env. Runs ON the box (tenant.sh pipes it over
# SSH), so the generated secrets never leave it. Also used by
# smoke-store.sh, so the image check boots a store the way `create` does.
#   new-secrets.sh <slug> <public-host>
set -euo pipefail
slug="$1"; host="$2"
cat <<EOF
JWT_SECRET=$(openssl rand -hex 32)
COOKIE_SECRET=$(openssl rand -hex 32)
# The encryption module (stored provider credentials) refuses to boot without
# it. Per tenant: rows encrypted with JYT's key cannot be read here, so copied
# secrets must be re-entered, never copied encrypted.
ENCRYPTION_KEY=$(openssl rand -base64 32)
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
