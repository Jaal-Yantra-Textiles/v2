/**
 * Is a URL one of OUR stored files? (#3131)
 *
 * A partner files an upload into their media library by sending the address
 * the upload routes returned. That address then lands on designs and product
 * images, so it must be a file in our own storage — never `javascript:`,
 * `data:`, a server path, or a page somewhere else.
 *
 * Our storage, from the same env the upload routes use:
 *   - `S3_FILE_URL` — the public base the upload routes return (CDN / R2);
 *   - `S3_ENDPOINT` + `S3_BUCKET` — path-style custom endpoints;
 *   - `https://<bucket>.s3.<region>.amazonaws.com` — plain AWS;
 *   - the backend's own `/static/` — Medusa's local file provider (dev);
 *   - `PARTNER_MEDIA_URL_BASES` — extra bases, comma-separated.
 *
 * https only, except plain http on localhost (local dev).
 */

const trimSlash = (s: string) => s.replace(/\/+$/, "")

/** PURE: the URL prefixes that are our storage, from env. */
export function ownStorageBases(env: Record<string, string | undefined> = process.env): string[] {
  const bases = new Set<string>()
  const add = (b?: string | null) => {
    const v = String(b ?? "").trim()
    if (v) bases.add(trimSlash(v) + "/")
  }
  add(env.S3_FILE_URL)
  const bucket = env.S3_BUCKET || env.AWS_S3_BUCKET
  const endpoint = env.S3_ENDPOINT || env.AWS_S3_ENDPOINT
  if (bucket && endpoint) add(`${trimSlash(endpoint)}/${bucket}`)
  if (bucket) add(`https://${bucket}.s3.${env.AWS_REGION || env.S3_REGION || "us-east-1"}.amazonaws.com`)
  const backend = env.MEDUSA_BACKEND_URL || env.BACKEND_URL || "http://localhost:9000"
  add(`${trimSlash(backend)}/static`)
  for (const b of String(env.PARTNER_MEDIA_URL_BASES ?? "").split(",")) add(b)
  return Array.from(bases)
}

const isLocalHost = (h: string) => h === "localhost" || h === "127.0.0.1" || h === "[::1]"

/** PURE: true when `raw` is an https (or local http) URL under one of `bases`. */
export function isOwnStorageUrl(raw: unknown, bases: string[] = ownStorageBases()): boolean {
  if (typeof raw !== "string" || !raw.trim()) return false
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return false
  }
  if (url.username || url.password) return false
  if (!(url.protocol === "https:" || (url.protocol === "http:" && isLocalHost(url.hostname)))) return false
  // Cloudflare's resize form of one of our files —
  // `https://<our host>/cdn-cgi/image/<options>/<our path>` — is our file too
  // (store themes made by staff and the AI use it). Drop that segment and
  // check what is left.
  const resized = url.pathname.match(/^\/cdn-cgi\/image\/[^/]+(\/.*)$/)
  if (resized) {
    try {
      url = new URL(url.origin + resized[1] + url.search)
    } catch {
      return false
    }
  }
  // Compare the normalised form, so "/../" or an encoded host cannot slip past a prefix.
  const href = url.href
  return bases.some((b) => {
    let base: URL
    try {
      base = new URL(b)
    } catch {
      return false
    }
    return base.origin === url.origin && href.startsWith(base.href) && href.length > base.href.length
  })
}
