# Dedicated partner instances ("tenants")

Issue #343. A partner on the dedicated plan gets their own copy of the JYT
backend: same image as prod, their own Postgres, their own Valkey, nothing
shared with JYT prod or with another tenant. Their shop's catalogue, orders,
customers and payments live there. Making things through JYT (makers,
estimates, fabric, payouts, billing) stays on shared JYT, through the JYT link
(next slice).

## The box
`jyt-tenants` on the Kind Health AWS account (credits; CLI profile
`kindhealth`), Mumbai `ap-south-1`: EC2 `i-0052533188d8761e9`, t4g.medium
(2 vCPU Graviton / 4 GB), 30 GB encrypted gp3, Ubuntu 24.04 arm64, Docker 29 +
Compose 2.40 (Ubuntu `docker-compose-v2`, same recipe as prod). Key pair
`jyt-tenants`. One store fits (measured: app ~1.05 GB, Postgres ~160 MB,
Valkey ~16 MB).

The public IP is ephemeral (no Elastic IP yet): read it before use with
`aws --profile kindhealth --region ap-south-1 ec2 describe-instances
--instance-ids i-0052533188d8761e9 --query 'Reservations[0].Instances[0].PublicIpAddress'`.
SSH is allowed only from the founder's /32 on security group
`sg-0b5c1ed5cd838f150`; when that address changes, update the rule.

(Mumbai, not Sydney, because the stores sell in India: the Sydney box was
removed on 2026-12-24. The first box, on the second Oracle account, was also
removed that day: the
free Ampere allowance was halved to 2 OCPU / 12 GB per account and prod's
mirror already uses it.)

## Files
- `compose.yml`: one tenant. One app container in `shared` mode (web + jobs
  in one process: never a second worker running jobs twice), Postgres
  (pgvector, as prod) and Valkey. Memory caps: 2 GB + 768 MB + 192 MB.
  Measured idle: ~850 MB in total.
- `tenant.sh`: everything else, run from a laptop over SSH.
- `new-secrets.sh`: writes a new store's `secrets.env` (run on the box by `create`).
- `smoke-store.sh <image> [commit]`: does this image work as a store? Starts it
  twice with an empty Postgres and Valkey, checks products, cart, customer
  sign-in, and that the second start deletes nothing. Needs only docker.
- `promote-store-image.sh <image@digest> <tag>`: puts a tag on that exact digest.

## Which image a store runs
There is one image for JYT and for every store. `JYT_INSTANCE_PROFILE=store`
makes it start as a store (`apps/backend/src/lib/instance-modules.ts` lists what
is then left out). On each push to main, `build-arm64.yml`:
1. builds, pushes and signs the image: `latest-arm64`, JYT's own server uses it;
2. in a separate job, runs `smoke-store.sh` on that digest. Only if it passes is
   the digest also tagged **`store-stable-arm64`**, which `create` and `update`
   use. If it fails, stores stay on the last good one and JYT is not affected.

A newer push cancels a check that is still running; that commit is then never
tagged and the next one is tried.

The build commit and time are in the image (`JYT_BUILD_COMMIT`,
`JYT_BUILD_TIME`). The server reports them to JYT over the link, and the
partner reads them in Settings → Dedicated server. Somebody runs `update`, or the
store does it itself at night where that is switched on (below).

## Commands
```bash
export TENANT_BOX=ubuntu@<public ip>   # required: no default
./tenant.sh box-init                                  # once per box
./tenant.sh create <slug> <public-host>               # files, secrets, start, wait healthy
./tenant.sh seed   <slug> <admin-email>               # admin login + publishable key
./tenant.sh status [slug]
./tenant.sh update <slug> [image]                     # backup, new image, back to the old one if it is not healthy
./tenant.sh pause  <slug>   /  resume <slug>
./tenant.sh backup <slug>                             # pg_dump into the tenant's backups/
./tenant.sh destroy <slug> --yes                      # backup, remove containers + volumes, archive dir
```
`update`, step by step: pull, dump the database into `backups/` (and check the
dump is complete), write the running digest to `previous-image`, start the new
digest, wait until healthy, then ask the shop for its products and open
`TENANT_STORE_PAGE` (when set in `.env`). Not working: it starts the previous
digest again and exits non-zero. The database is never rolled back by itself,
because orders may have come in since. It compares the tables before and after
(`schema-diff.py`) and says which it is: nothing changed, only additions (the
previous version runs on those), or **going back is not safe by itself**. The
dump is there for that case. It cannot see a migration that rewrites data
without changing a table. It refuses when the image is pinned in a
`compose.override.yml`: remove the pin first.

One update at a time: `.updating` in the tenant's directory marks a running one.
An update that was cut off leaves it, and every later one stops until somebody
has looked and removed it (`rmdir`).

## Nightly updates (off until switched on, store by store)
`self-update.sh <slug>` runs on the box every hour and does something once a
night, in the shop's own time zone. It takes `store-stable-arm64` only when its
signature is right, the store is not pinned, and JYT answers that the **same**
version has run on its main server for a full day and still does. It asks again
after the backup, right before the switch, so a version pulled back from the
main server does not go out. Then it runs `tenant.sh update`. A version that
failed on a store is not tried there again.

The full day is counted per version: each deploy of the main server starts it
over. With a deploy every day, no version reaches a full day and stores wait.

The result goes to JYT over the store's link: the partner sees "Last update" on
the Dedicated server page, staff get a notification when it failed.

To switch it on for one store, on its box, by hand:
1. Install `cosign`, and copy `tenant.sh`, `self-update.sh`, `schema.sql`,
   `schema-diff.py` and `compose.yml` to `/opt/tenants/.tools/`. Replace files
   with `mv`, never write into one that may be running.
2. In `/opt/tenants/<slug>/.env`: `TENANT_TZ=Asia/Kolkata`,
   `TENANT_STORE_PAGE=https://<a page buyers open>`, and `TENANT_UPDATE_HOUR`
   if 3 at night does not suit. `RUN_MIGRATIONS_ON_BOOT` must be 1.
3. `/opt/tenants/.tools/self-update.sh <slug> --dry-run` and read what it says.
4. Copy `systemd/*` to `/etc/systemd/system/`, `systemctl daemon-reload`, then
   `systemctl enable --now jyt-tenant-update@<slug>.timer`.

Off again: `systemctl disable --now jyt-tenant-update@<slug>.timer`.
`./test-self-update.sh` tries all of it on this machine with throwaway
containers (stand-in store, stand-in JYT, stand-in cosign).

Links: a store always starts with the SAFE link command (`pnpm predeploy`).
Never run `--execute-all-links` / `predeploy:force` on a store: it deletes the
link tables of every module the store leaves out. Images built before this
change still did that on boot, so keep `RUN_MIGRATIONS_ON_BOOT=0` for those.

Each tenant is compose project `jyt-t-<slug>` in `/opt/tenants/<slug>`:
- `.env` (port, Postgres password, image)
- `secrets.env` (raw)
- `admin.txt` (the seeded admin's password: it is never printed)
- `backups/`

All are mode 600 / dir 700.

## What a new tenant has, and what it does not
- **Store profile** (`JYT_INSTANCE_PROFILE=store`): the JYT network's jobs, event handlers, routes, modules and links are left out. A brand-new store has no maker tables at all; one made earlier keeps the ones it has, empty.
- **Secrets generated on the box:** JWT, cookie, encryption key, Postgres password.
- **Placeholders, so the prod config boots:** Stripe, S3 (until the tenant's storage key is added: see File storage), and the three email providers (Resend, Mailjet, Maileroo refuse to boot without a key). With these:
  - uploads do not work
  - Stripe does not work
  - no email goes out

  The tenant's own keys replace them, then run `update`.
- **Not reachable from the internet yet:** the box tunnel and the per-tenant hostname come with the JYT link slice. Health checks run over SSH on `127.0.0.1:<TENANT_PORT>`.
- **Encryption key per tenant:** rows encrypted with JYT's key cannot be read here. Provider secrets are re-entered, never copied encrypted.

## File storage
A tenant never gets JYT's own S3 key. It writes into JYT's bucket, but only
inside its own folder `tenants/<slug>/`, with a key that can do nothing else.

- `S3_PREFIX` (new, optional): every key the file module writes starts with it
  (`src/lib/file-storage-config.ts`, used by `medusa-config.prod.ts`). `create`
  writes `S3_PREFIX=tenants/<slug>/` into the tenant's `secrets.env`. Blank or
  unset = keys at the bucket root, which is JYT prod today (prod sets nothing).
- A missing slash is added (`tenants/sila` → `tenants/sila/`); `.` / `..`
  segments refuse to boot.

### Give a tenant its own storage key (run by hand, once per tenant)
Nothing in `tenant.sh` calls AWS. Run this from a laptop with the AWS profile
that owns JYT's upload bucket. The key goes straight from AWS into the
tenant's `secrets.env` on the box: it is never printed or saved on the laptop.

```bash
SLUG=sila
BUCKET=<JYT upload bucket, the S3_BUCKET of prod>
export AWS_PROFILE=<profile of the account that owns BUCKET>
export TENANT_BOX=ubuntu@<box ip>

aws iam create-user --user-name "jyt-tenant-$SLUG"

aws iam put-user-policy --user-name "jyt-tenant-$SLUG" --policy-name tenant-files \
  --policy-document "$(cat <<JSON
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "OwnFolderObjects",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:PutObjectAcl", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::$BUCKET/tenants/$SLUG/*"
    },
    {
      "Sid": "ListOwnFolderOnly",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::$BUCKET",
      "Condition": { "StringLike": { "s3:prefix": ["tenants/$SLUG/", "tenants/$SLUG/*"] } }
    }
  ]
}
JSON
)"

# Key: AWS -> pipe -> box. Old S3 key lines are replaced, not duplicated.
aws iam create-access-key --user-name "jyt-tenant-$SLUG" \
  --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text \
| ssh "$TENANT_BOX" "cd /opt/tenants/$SLUG && umask 077 && read -r id secret &&
    sed -i -e '/^S3_ACCESS_KEY_ID=/d' -e '/^S3_SECRET_ACCESS_KEY=/d' secrets.env &&
    printf 'S3_ACCESS_KEY_ID=%s\nS3_SECRET_ACCESS_KEY=%s\n' \"\$id\" \"\$secret\" >> secrets.env &&
    echo key written"
```
Then, on the box, set the bucket's real `S3_BUCKET`, `S3_REGION`,
`S3_ENDPOINT` and `S3_FILE_URL` (same values as prod; they are not secret)
in `secrets.env`, check `S3_PREFIX=tenants/<slug>/` is there, and run
`./tenant.sh update <slug>`.

Notes:
- `s3:PutObjectAcl` is there because Medusa's file-s3 sends an ACL with every
  upload unless the bucket enforces owner ACLs.
- `S3_FILE_URL` is the public base URL; a file's link is
  `S3_FILE_URL/tenants/<slug>/<name>`, so public reads work the same way they
  do for prod.
- Removing a tenant: `aws iam delete-access-key`, `delete-user-policy`,
  `delete-user` for `jyt-tenant-<slug>`. Its files stay under
  `tenants/<slug>/` until deleted.
- If JYT's bucket is on Cloudflare R2 rather than AWS S3, IAM does not apply:
  an R2 token can be limited to a bucket, not a folder, so give the tenant its
  own bucket instead. (Not checked which one prod uses.)

### The partner's own storage (not built yet)
A partner who wants files in their own bucket cannot be switched per upload
today: Medusa's file module has one provider per process and calls it with only
the file (name, type, content, access), no request or partner. Delete and
download get only the file key, so a provider could not even tell which bucket
an old file is in. (PayU can switch per partner because a payment session
carries a `context`; the file module has nothing like it.)

Path when it is needed: a dedicated instance serves one partner, so its storage
is chosen at boot. The partner's storage row (External Platforms, category
`storage`) is read by the deploy tooling and written into that tenant's
`S3_*` variables; switching is `tenant.sh update` (a restart).

## The JYT link (couriers)
An instance holds no carrier keys. It asks JYT (`/link/shipping/*` on
`JYT_LINK_URL`) and JYT books on its own carrier accounts, from the
partner's own pickup location on JYT, and records the booking against the
partner (`link_shipment`, read by the monthly partner bill). Each request is
a one-minute ES256 token the instance signs with its OWN key
(`src/lib/jyt-link.ts`).

Set up, once per tenant:
1. On the tenant box, make the key pair there. The private key never leaves
   the box and is never printed:
   ```bash
   cd /opt/tenants/<slug> && umask 077
   openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt -out link.key
   openssl ec -in link.key -pubout -out link.pub
   printf 'JYT_LINK_PRIVATE_KEY=%s\n' "$(awk 'BEGIN{ORS="\\n"}{print}' link.key)" >> secrets.env
   shred -u link.key
   cat link.pub          # public: safe to copy
   ```
2. On the tenant's `secrets.env`, also set `JYT_LINK_PARTNER_ID=<partner id on JYT>`,
   `JYT_INSTANCE_AUDIENCE=<the registry audience>` (already there if sign-on is on),
   and optionally `JYT_LINK_URL` (default `https://v3.jaalyantra.com`),
   `JYT_LINK_CARRIER` (default `shiprocket`), `JYT_LINK_RATE_CARRIERS`.
   Then `./tenant.sh update <slug>`.
3. On JYT, add `instance_public_key` (the PEM, `\n` for newlines) to the
   partner's `JYT_DEDICATED_INSTANCES` entry, and redeploy/restart JYT.
4. On the instance admin, add a shipping option on the `jyt-link_jyt-link`
   provider (option "Courier through JYT", calculated price).
5. On JYT, the partner needs a ship-from stock location with a full address
   (phone + pincode) linked to their store's sales channel.

Cut an instance off: remove its `instance_public_key` (or the whole entry).
Tracking: the instance polls JYT hourly (`jobs/poll-jyt-link-tracking.ts`).

## PayU (the partner's own account)
An instance has no JYT PayU account (PR #3057): every payment goes to the
partner's own PayU merchant account, added in the partner portal (Settings →
Payment Config). The buyer's return to the store confirms a payment. So that a
buyer who pays and closes the page still gets an order, the partner sets this
webhook for successful payments in **their own PayU dashboard** (its webhook settings; we have not checked the exact menu name):

```
https://<the instance's api_url>/webhooks/payu/partner
```

(A partner store on shared JYT uses the same path on JYT's API host:
`https://v3.jaalyantra.com/webhooks/payu/partner`.)

The webhook finds the partner's row by PayU's merchant key, checks the hash
with that row's salt, asks PayU's `verify_payment`, then completes the cart
the same way the buyer's return does. It is safe to receive twice.

If the webhook is not set, the `reconcile-pending-payu-payments` job (every
10 min) asks PayU about each PayU checkout still open 15 min to 48 h after it
started and places the paid ones, so the order lands up to ~25 min late.

## The JYT link (PayU), the alternative to the partner's own account
Use this only for a partner who does NOT add their own PayU account on the
instance (section above). Both can be registered; the region decides which
provider buyers see.

The instance holds no PayU key or salt. Its payment provider
`pp_jyt-link-payu_jyt-link-payu` asks JYT (`/link/payu/session|verify|refund`).
JYT uses the partner's own active PayU config if they have one, else JYT's
merchant, and records each txnid against the partner (`link_payment`).
Nothing is marked paid on the instance until JYT has asked PayU
(`verify_payment`) and the answer is for that very session.

Set up, after the courier steps above (same key, same token):
1. Tenant `secrets.env`: `JYT_PASS_PUBLIC_KEY` (already there if sign-on is on),
   `JYT_LINK_PAYU_SURL` / `JYT_LINK_PAYU_FURL`: where PayU sends the buyer back.
   They must be on the instance's `api_url` origin or on an origin listed in
   the registry entry's `storefront_origins` (HTTPS only); JYT refuses others.
2. On JYT: add `"storefront_origins": ["https://<their shop host>"]` to the
   registry entry if the return URL is on the storefront.
3. On the instance admin: enable `pp_jyt-link-payu_jyt-link-payu` on the region.
4. PayU webhook: JYT's merchant already posts to JYT `/webhooks/payu/link`,
   which now routes link txnids to the instance (`POST <api_url>/hooks/jyt-link/payu`,
   signed with JYT's pass key). For a partner on their OWN PayU account, set
   that account's webhook to the same JYT URL, or rely on the verify that runs
   when the buyer returns.
5. PayU may refuse a form posted from a website not registered on the
   merchant account: add the instance storefront's domain to the merchant's
   websites (JYT's, and the partner's own if they use it). Not verified.

## Known quirks
- A fresh tenant's `GET /store/products` answers `products: []` with
  `count: 4`: JYT's store products count is wrong on an empty catalogue
  (seen 2026-12-24 on the demo tenant; not investigated).
- First boot runs every migration: about 5-10 minutes before `/health`.

## Tested 2026-12-24 on the box (demo tenant `demo`)
- create (after the email and encryption placeholders were added)
- seed
- store API with the key: 200; without it: 400
- status
- backup (1.8 MB)
- pause (no answer) / resume (healthy)
- update

`destroy` was NOT run.

## Google and Facebook sign-in for buyers

Only the partner's own Google or Facebook app works here. JYT's apps and keys
are never copied to an instance, so there is no button until the partner adds
theirs under Settings > Providers.

1. In `secrets.env`, set `STOREFRONT_HOSTS` to the shop's addresses, comma
   separated (`shop.example,www.shop.example`), then `tenant.sh update <slug>`.
   Buyers can come back to these addresses only.
2. The partner adds this return address to their own app:
   `https://<public-host>/social-sign-in/callback` (from `MEDUSA_BACKEND_URL`).
   Facebook also needs the data deletion address
   `https://<public-host>/social-sign-in/facebook/data-deletion`.
