/**
 * #343 — options for Medusa's `file-s3` provider, read from env.
 *
 * Both medusa-config homes (medusa-config.prod.ts, which the Dockerfile copies
 * over medusa-config.ts, and the commented block in medusa-config.ts) call
 * this, so the two cannot drift.
 *
 * `S3_PREFIX` (optional) puts every uploaded key under one folder of the
 * bucket, e.g. `tenants/sila/`. A partner's dedicated instance sets it so it
 * can run on an access key that is only allowed inside that folder (see
 * deploy/tenant/README.md, "File storage"). Unset or blank = no prefix, which
 * is JYT prod today: keys land at the bucket root exactly as before.
 *
 * Keep this file free of imports: medusa-config loads it at boot.
 */

/**
 * Turn a free-form prefix into what file-s3 expects: no leading slash, no
 * empty or dot segments, exactly one trailing slash. Blank = "".
 *
 * file-s3 builds keys as `${prefix}${name}-${ulid}${ext}`, so a prefix
 * without the trailing slash would glue onto the file name ("tenants/silaphoto-…")
 * and fall outside a `tenants/sila/*` policy.
 */
export function normalizeS3Prefix(raw: string | undefined | null): string {
  if (raw == null) return ""
  const segments = String(raw)
    .trim()
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
  if (segments.some((s) => s === "." || s === "..")) {
    throw new Error(
      `S3_PREFIX must not contain "." or ".." segments (got "${raw}")`
    )
  }
  return segments.length ? `${segments.join("/")}/` : ""
}

export type S3FileProviderOptions = {
  file_url?: string
  access_key_id?: string
  secret_access_key?: string
  region?: string
  bucket?: string
  endpoint?: string
  prefix?: string
}

/**
 * The `options` block for `@medusajs/medusa/file-s3`. `prefix` is left out
 * entirely when blank, so JYT prod's provider options are unchanged.
 */
export function s3FileProviderOptions(
  env: Record<string, string | undefined> = process.env
): S3FileProviderOptions {
  const prefix = normalizeS3Prefix(env.S3_PREFIX)
  return {
    file_url: env.S3_FILE_URL,
    access_key_id: env.S3_ACCESS_KEY_ID,
    secret_access_key: env.S3_SECRET_ACCESS_KEY,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    endpoint: env.S3_ENDPOINT,
    ...(prefix ? { prefix } : {}),
  }
}
