# cicilabel.com (main store), self-hosted next to the shared storefront origin
# on the Frankfurt box (jyt#2636 pattern). Build from the REPO ROOT:
#
#   docker build -f apps/storefront/Dockerfile --platform linux/arm64 \
#     --build-arg GIT_SHA=$(git rev-parse HEAD) -t storefront-main .
#
# apps/storefront/Dockerfile.dockerignore keeps the context to this app plus
# the workspace manifests pnpm needs.

FROM node:22-alpine AS deps
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@10.30.2 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/storefront/package.json apps/storefront/package.json
RUN pnpm install --frozen-lockfile --filter @jyt/storefront... --ignore-scripts

FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@10.30.2 --activate
COPY --from=deps /repo ./
COPY apps/storefront apps/storefront
# Public values are inlined into the client bundle at build time.
ARG NEXT_PUBLIC_MEDUSA_BACKEND_URL=https://v3.jaalyantra.com
ARG NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_BASE_URL=https://cicilabel.com
ARG NEXT_PUBLIC_STRIPE_KEY
# JYT's Australian Stripe account (pp_stripe_stripe-au, the /au default)
ARG NEXT_PUBLIC_STRIPE_AU_KEY
ARG NEXT_PUBLIC_AWS_S3
ARG NEXT_PUBLIC_DEFAULT_REGION
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
ENV NEXT_PUBLIC_MEDUSA_BACKEND_URL=$NEXT_PUBLIC_MEDUSA_BACKEND_URL \
    NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=$NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY \
    NEXT_PUBLIC_BASE_URL=$NEXT_PUBLIC_BASE_URL \
    NEXT_PUBLIC_STRIPE_KEY=$NEXT_PUBLIC_STRIPE_KEY \
    NEXT_PUBLIC_STRIPE_AU_KEY=$NEXT_PUBLIC_STRIPE_AU_KEY \
    NEXT_PUBLIC_AWS_S3=$NEXT_PUBLIC_AWS_S3 \
    NEXT_PUBLIC_DEFAULT_REGION=$NEXT_PUBLIC_DEFAULT_REGION \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo/apps/storefront
RUN pnpm build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=8001 \
    HOSTNAME=0.0.0.0
ARG GIT_SHA=unknown
ENV GIT_SHA=$GIT_SHA
RUN addgroup -S app && adduser -S app -G app
# Standalone output mirrors the monorepo layout (outputFileTracingRoot).
COPY --from=build --chown=app:app /repo/apps/storefront/.next/standalone ./
COPY --from=build --chown=app:app /repo/apps/storefront/.next/static ./apps/storefront/.next/static
COPY --from=build --chown=app:app /repo/apps/storefront/public ./apps/storefront/public
USER app
EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8001/api/health >/dev/null || exit 1
CMD ["node", "apps/storefront/server.js"]
