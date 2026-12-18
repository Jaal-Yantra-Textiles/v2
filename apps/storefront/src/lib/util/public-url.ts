import { getBaseURL } from "./env"

type HeaderReader = { get(name: string): string | null }

/**
 * An absolute URL on the host the BUYER is on, for route-handler redirects.
 *
 * ⚠️ Never `new URL(path, request.url)` here. Since the main store left Vercel
 * (#2636) it runs as a standalone Next server bound to HOSTNAME=0.0.0.0,
 * PORT=8001, and `request.url` in a route handler carries THAT address. Every
 * redirect built from it sent buyers to `https://0.0.0.0:8001/...`: the
 * abandoned-cart / quote link, the PayU return after paying, BTCPay's return.
 *
 * The Cloudflare tunnel delivers the public hostname (cicilabel.com, www.,
 * shop.) in `host`, so use that. A bind address or a missing host falls back
 * to the configured site address (NEXT_PUBLIC_BASE_URL).
 */
export function publicUrl(path: string, h: HeaderReader): URL {
  return new URL(path, publicOrigin(h))
}

export function publicOrigin(h: HeaderReader): string {
  const host = (h.get("host") || "").split(",")[0].trim().toLowerCase()
  if (!host || /^(0\.0\.0\.0|\[::\]|::)(:\d+)?$/.test(host)) {
    return new URL(getBaseURL()).origin
  }
  const isLocal = /^(localhost|127\.0\.0\.1)(:|$)/.test(host)
  return isLocal ? `http://${host}` : `https://${host.replace(/:\d+$/, "")}`
}
