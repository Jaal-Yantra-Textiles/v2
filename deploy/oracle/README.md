# Medusa on OCI Ampere A1

Moves the two ECS services (deploy/aws/copilot) to the Always Free A1 box:
`jyt-backend-mirror`, 2 OCPU / 12 GB / 48 GB disk, Frankfurt, `130.61.141.163`.

| AWS today | Here |
|---|---|
| ECS `medusa-server` (0.5 vCPU / 4 GB, 1-2 tasks) | `server` container, `mem_limit: 4g` |
| ECS `medusa-worker` (0.5 vCPU / 2 GB) | `worker` container, `mem_limit: 2g` (profile `worker`) |
| ElastiCache Valkey `cache.t4g.micro` | `valkey` container (AOF on) |
| ALB + ACM | `cloudflared` tunnel (profile `tunnel`), no inbound ports |
| ECR image (amd64) | GHCR `latest-arm64`, built by `.github/workflows/build-arm64.yml` |
| SSM / Secrets Manager at task start | `secrets.env`, rendered from SSM by `render-env.sh` |
| RDS `db.t4g.micro`, us-east-1, private | `postgres` container (pgvector image), on the box |

## Files
- `compose.yml`: the stack. The worker and tunnel are opt-in profiles, so a plain
  `up` can never start a second worker or take traffic by accident.
- `render-env.sh`: on a laptop with AWS credentials, reads every `/jyt/prod/*`
  parameter the ECS server manifest lists and copies them to `/opt/jyt/secrets.env`
  (mode 600) on the box. The box never holds AWS keys.
- `deploy.sh`: copies `compose.yml`, pulls the image, recreates, and waits for `/health`.
  On first run it also creates `/opt/jyt/.env` with a random Postgres password.
- `copy-prod-db.sh`: copies the prod RDS database into the box's Postgres (see below).
- `setup-backup-bucket.sh`, `install-backup.sh`, `verify-backup.sh`, `backup/`: nightly backups.
- `ops/`, `deploy-ops.sh`, `logs.sh`: logs, uptime checks and metrics.

## One-time box setup
```bash
ssh ubuntu@130.61.141.163 'sudo apt-get update && sudo apt-get install -y docker-compose-v2 && docker compose version'
```
Compose must be at least 2.30 (for `env_file: format: raw`).

## Database: Postgres on the box (decided 2026-11-23)
Prod RDS is in **us-east-1** and private. From Frankfurt every query would cross the
Atlantic (~90 ms), and Medusa makes dozens per request. A Frankfurt RDS would cost money.
So the database moves onto the box:
- **Image:** `pgvector/pgvector`, because Mastra keeps its memory and RAG vectors in
  the same database. `pg_trgm` and `unaccent` (used by Medusa) ship with it.
- **Size:** 561 MB restored. RDS reports more because it counts its own WAL and
  system files.

**Copying the data:** `copy-prod-db.sh`
1. A one-off Fargate task inside the VPC runs `pg_dump`. It is read-only and does
   not block prod writes.
2. The dump goes to the private, encrypted `task-jyt-dbsnap-…` bucket via
   pre-signed URLs, so neither the task nor the box holds AWS keys.
3. It is restored with `--clean`, and the dump is deleted from the bucket and the box.

The first run (2026-11-23) produced a 103 MB dump with 618 tables. It restored with no
errors, and its 154 non-draft orders and newest order (#5019) matched the prod API.

## Backups (nightly, to S3)
RDS took snapshots for us; on the box that is our job.
- **Where:** `s3://jyt-oracle-pg-backups/pg/` in eu-central-1 (same region as the box),
  private, encrypted, versioned. Kept 35 days.
- **How:** `jyt-pg-backup.timer` runs `/opt/jyt/pg-backup.sh` daily at 21:00 UTC
  (02:30 IST). It streams `pg_dump -Fc` straight to S3; nothing is written to disk.
- **Box key:** the IAM user `jyt-oracle-backup` may only **PutObject** into that bucket.
  It cannot list, read or delete, and versioning keeps anything overwritten, so a
  compromised box cannot wipe the backups.
- **Alarm:** every run pushes its result to Gatus (`a1_pg-backup`). A failed run, or
  no run for 26 h, shows as a failure.

Setup, once, from a laptop with admin AWS credentials:
```bash
deploy/oracle/setup-backup-bucket.sh   # bucket + put-only user; key goes straight to /opt/jyt/backup.env
deploy/oracle/install-backup.sh        # timer + one backup now
deploy/oracle/verify-backup.sh         # restores the newest backup into a scratch DB, compares counts
```
Run `verify-backup.sh` monthly. A backup nobody has restored is not a backup.

Restore for real: download the dump (presigned URL from a laptop), then
`docker compose cp` it into the postgres container and `pg_restore --clean --if-exists`,
as `copy-prod-db.sh` does.

## Logs, uptime and metrics (`ops/`)
A separate compose project (`jyt-ops`, in `/opt/jyt-ops`), so redeploying Medusa never
restarts monitoring. Everything binds to 127.0.0.1. About 110 MB RAM in use.

| Tool | Replaces | What |
|---|---|---|
| Loki 3.6 + Alloy | CloudWatch Logs | every container + the systemd journal, kept 14 days |
| `logs.sh` (logcli) | `aws logs tail` | query from a laptop through an SSH tunnel |
| Gatus | ALB health checks + alarms | server, admin, postgres, valkey, public `/health` + TLS expiry, backup heartbeat |
| Beszel (profile `metrics`) | Container Insights | CPU / memory / disk history per container |

```bash
deploy/oracle/deploy-ops.sh                       # (re)deploy
brew install logcli                               # once
deploy/oracle/logs.sh server                      # last hour of the Medusa server
deploy/oracle/logs.sh server -f                   # follow
deploy/oracle/logs.sh worker --since 6h --grep 'payu|error'
deploy/oracle/logs.sh unit jyt-pg-backup.service --since 48h
deploy/oracle/logs.sh query '{project="jyt"} |= "order_"' --since 24h
ssh -L 8080:127.0.0.1:8080 ubuntu@130.61.141.163  # Gatus dashboard on localhost:8080
```
**Alerts → phone (ntfy):** Gatus posts to an unguessable topic on ntfy.sh after 3 failed
checks in a row (the backup heartbeat alerts on the first failure) and again when it recovers.
Get the topic with `ssh ubuntu@130.61.141.163 'grep NTFY_TOPIC /opt/jyt-ops/.env'`, then
subscribe in the ntfy app (iOS/Android, server `ntfy.sh`). Anyone with the topic name can
read the alerts, so share it only with people on call.

**Outside dead-man switch:** `jyt-hc-ping.timer` pings healthchecks.io (`HC_PING_URL` in
`/opt/jyt-ops/.env`) every 5 min while `/health` answers, and `/fail` when it does not.
If the box dies the pings stop and healthchecks.io alerts the same ntfy topic.

Beszel one-time setup: `deploy-ops.sh ubuntu@… metrics` starts the hub with an agent
that has no key yet. Open it via `ssh -L 8090:127.0.0.1:8090 …`, create the admin user,
"Add system" (host `127.0.0.1`, port `45876`), copy the key and token into
`/opt/jyt-ops/.env` as `BESZEL_KEY=` / `BESZEL_TOKEN=`, then run `deploy-ops.sh … metrics` again.
Later these UIs can go on the Cloudflare tunnel behind Cloudflare Access.

## Cutover runbook
Rehearsal (safe while AWS serves prod):
1. Run `render-env.sh`, then `deploy.sh`. This starts Postgres, Valkey and the server
   only, with nothing exposed publicly.
2. Run `copy-prod-db.sh` for a fresh copy. Then smoke-test through an SSH port-forward
   (`ssh -L 9000:127.0.0.1:9000 ubuntu@…`): `/health`, admin login, `GET /store/products`.

⚠️ The admin UI on `a1.jaalyantra.com/app` cannot log in: the admin bundle has
`MEDUSA_BACKEND_URL=https://v3.jaalyantra.com` baked in at build time, so it calls AWS
and CORS blocks it. Test the box's admin through the API instead (Basic auth with
`/jyt/prod/ADMIN_OPENAPI_CATALOG_TOKEN`). Never add `a1` to `ADMIN_CORS`. After cutover
`v3` *is* the box, so the baked URL becomes correct with no rebuild.

Cutover (a maintenance window: writes must stop while the data moves):
1. Tunnel `jyt-a1` already exists (created 2026-11-23 with `cloudflared tunnel login`,
   credentials at `/opt/jyt/tunnel-credentials.json`) and serves the test hostname
   `a1.jaalyantra.com`. Uncomment the `v3.jaalyantra.com` ingress in `cloudflared.yml`.
2. Scale **both** ECS services to 0. From here prod is down.
3. Run `copy-prod-db.sh` for the final copy. Prod has nothing writing to it now.
4. Run `deploy.sh ubuntu@… worker tunnel`, then `touch /opt/jyt/LIVE` on the box and
   `gh variable set PROD_TARGET --body oracle` (AWS deploys stop, box deploys start).
   Then point `v3.jaalyantra.com` at the tunnel:
   `cloudflared tunnel route dns --overwrite-dns jyt-a1 v3.jaalyantra.com`
   (replaces the CNAME to the ALB; note the old target first for rollback).
   Never run this stack's worker while an AWS worker is alive: two workers on separate
   Redis instances run every scheduled job twice.
5. Rollback, before the box takes real writes: point DNS back at the ALB and scale ECS up.
   **After the box takes writes, rollback needs a reverse copy (box → RDS), or those
   orders are lost.**

## Automatic deploy (after cutover)
The box deploys itself. GitHub cannot SSH in (the security list admits port 22
only from a few fixed addresses), so `jyt-auto-deploy.timer` runs
`/opt/jyt/auto-deploy.sh auto` every 2 minutes. When `latest-arm64` (pushed by
"Build ARM64 Image (Oracle A1)" on each merge) points at a new image it: pulls it →
runs `pnpm predeploy:force` with it while the live slot serves → boots it in the
**idle** slot → waits for `/health` → switches `edge` to it → drains the old slot
(90 s) → stops it. Every outcome goes to ntfy. A failed image is not retried; the
next build is.

### Blue/green (2026-12-04)
Two app slots, `app-blue` and `app-green`; exactly one serves. `edge` (Caddy) owns
the name `server` and `127.0.0.1:9000`, so cloudflared, Gatus, hc-ping and
`deploy.sh` did not change. The live slot is in `/opt/jyt/ACTIVE_COLOR` and in
`edge/active.caddy`; each slot's image is `JYT_IMAGE_BLUE` / `JYT_IMAGE_GREEN` in
`/opt/jyt/.env` (`JYT_IMAGE` = the live one, which the worker runs).

- A deploy causes **no restart for users**. A new image that never gets healthy is
  never switched to; users stay on the old one the whole time.
- The **worker pauses** while the new slot boots (two app processes + worker do not
  fit beside Postgres in 12 GB). Jobs wait a few minutes; nothing is lost.
- **Migrations are not undone** by a failed deploy or a rollback (same as before).
  Keep them additive so the previous code still runs on the new schema.
- `edge` passes `X-Forwarded-For` through unchanged; analytics routes store it whole.

**One-time cutover** (from the single `server` container): run `deploy.sh` from the
laptop (copies the files; on a live box it no longer recreates anything), then
`ssh ubuntu@130.61.141.163 /opt/jyt/cutover-blue-green.sh`. It boots the live image
in `blue` beside the old server, waits for health, then swaps the old server for
`edge` — a gap of about a second while port 9000 changes hands. Until it has run,
`auto` logs "not on blue/green yet" and deploys nothing.

Rehearsed 2026-12-04 on a laptop with stand-in images under a traffic probe
(5 req/s): cutover 2 failed requests in one second; normal deploy, never-healthy
image, failed migration, unsigned image and rollback all 0 failed requests.

**Signed images only.** `build-arm64.yml` signs each image's digest with cosign,
keyless (GitHub OIDC; no key to leak; logged in Sigstore's transparency log).
`auto-deploy.sh` runs `cosign verify` for identity
`…/.github/workflows/build-arm64.yml@refs/heads/main` before it migrates anything,
so an image pushed to GHCR any other way (a leaked token, a hand push, a build
from another branch) is refused and reported, never run. `deploy.sh` installs the
pinned cosign binary on the box.

- `auto-deploy.sh check` — what is pinned and running; changes nothing.
- `auto-deploy.sh deploy ghcr.io/jaal-yantra-textiles/v2:sha-<commit>-arm64` — deploy
  one build by hand (same blue/green path).
- `auto-deploy.sh rollback` — put the idle slot's image (the previous version) back,
  same blue/green path.
- Log: `/opt/jyt/deploy.log`.

Two locks, both set in the cutover window after ECS is at 0:
- `/opt/jyt/LIVE` on the box. Without it `auto` does nothing.
- repo variable `PROD_TARGET=oracle` (`gh variable set PROD_TARGET --body oracle`),
  which makes "Deploy to AWS ECS" skip every job, so a merge can never scale ECS
  back up beside the box or migrate the abandoned RDS.

## Not covered yet
- Database migrations: `RUN_MIGRATIONS_ON_BOOT` stays off. After cutover they have to
  run on the box (`docker compose --profile blue run --rm app-blue pnpm predeploy:force`), since the
  Fargate migration task can no longer reach the database.
