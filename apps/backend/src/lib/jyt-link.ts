/**
 * #343 — the JYT link: a partner's dedicated instance asks JYT to do the work
 * that needs JYT's own keys (couriers now, PayU next). JYT's master carrier and
 * PayU keys are never copied to an instance.
 *
 * Auth is the reverse of the sign-on pass (`instance-pass.ts`):
 *   - each instance has its OWN ES256 key pair, made on its box;
 *   - JYT's registry entry for it (`JYT_DEDICATED_INSTANCES`) carries the
 *     public half as `instance_public_key`;
 *   - per request the instance signs a short JWT:
 *       iss = its audience, aud = "jyt-link", sub = its partner id,
 *       exp ≤ 60 s after iat, a fresh jti.
 *   - JYT checks it against THAT entry's key only, refuses a jti it has
 *     already seen, and scopes everything the request does to the entry's
 *     partner id.
 * Removing the entry (or its key) cuts the instance off at the next request.
 *
 * #3062 — the token can also carry `bh`, a fingerprint of the request body.
 * Without it the token proves WHO is asking but not WHAT they asked: anyone
 * holding a fresh token could swap the body. Routes that move money or goods
 * (`/link/maker-orders`) mount `requireSignedLinkBody` and refuse a request
 * whose body does not match. Older routes accept a token without it, so an
 * instance on older code keeps working.
 *
 * Env on the instance: JYT_LINK_PRIVATE_KEY, JYT_LINK_PARTNER_ID,
 * JYT_INSTANCE_AUDIENCE (shared with sign-on), JYT_LINK_URL (optional).
 */
import { createHash, randomUUID } from "node:crypto"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import jwt from "jsonwebtoken"

import { dedicatedInstances, type DedicatedInstance } from "./instance-pass"
import { isStoreInstance } from "./instance-profile"

export const LINK_AUDIENCE = "jyt-link"
export const LINK_TTL_SECONDS = 60
const CLOCK_TOLERANCE_SECONDS = 30
export const DEFAULT_LINK_URL = "https://v3.jaalyantra.com"

const pem = (value: string | undefined) => (value ? value.replace(/\\n/g, "\n").trim() : "")

export type LinkInstance = DedicatedInstance & { instance_public_key: string }

/** Registry entries that may use the link: those that carry a public key. */
export function linkInstances(): LinkInstance[] {
  return dedicatedInstances().filter(
    (e: any): e is LinkInstance =>
      typeof e.instance_public_key === "string" && e.instance_public_key.includes("BEGIN")
  )
}

export type LinkCaller = {
  partner_id: string
  audience: string
  api_url: string
}

export type LinkVerifyResult =
  | { ok: true; caller: LinkCaller; jti: string; exp: number; body_hash: string | null }
  | { ok: false; status: 401; message: string }

const refuse = (message: string): LinkVerifyResult => ({ ok: false, status: 401, message })

/**
 * JYT side: is this a link token one registered instance signed, for the
 * link, fresh, unused, and about its own partner?
 */
export function verifyLinkToken(token: string): LinkVerifyResult {
  if (typeof token !== "string" || !token) return refuse("Missing link token")

  // Which instance says it signed it? Only to pick the key: nothing in the
  // unverified payload is trusted beyond that.
  const decoded: any = jwt.decode(token, { complete: true })
  const iss = decoded?.payload?.iss
  if (typeof iss !== "string" || !iss) return refuse("Link token names no instance")
  if (decoded?.header?.alg !== "ES256") return refuse("Link token is not ES256")

  const matches = linkInstances().filter((e) => e.audience === iss)
  // Two entries with one audience would let either key speak for both: refuse.
  if (matches.length !== 1) return refuse("This instance is not linked to JYT")
  const instance = matches[0]

  let claims: any
  try {
    claims = jwt.verify(token, pem(instance.instance_public_key), {
      algorithms: ["ES256"],
      audience: LINK_AUDIENCE,
      issuer: instance.audience,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
    })
  } catch (e: any) {
    return refuse(e?.name === "TokenExpiredError" ? "Link token expired" : "Link token is not valid")
  }

  if (typeof claims?.jti !== "string" || !claims.jti) return refuse("Link token has no jti")
  if (typeof claims?.iat !== "number" || typeof claims?.exp !== "number") {
    return refuse("Link token has no lifetime")
  }
  // Short-lived only: a token minted to last an hour is refused even if fresh.
  if (claims.exp - claims.iat > LINK_TTL_SECONDS) return refuse("Link token lives too long")
  if (claims.sub !== instance.partner_id) {
    return refuse("Link token speaks for another partner")
  }
  if (!consumeLinkJti(`${instance.audience}:${claims.jti}`, claims.exp)) {
    return refuse("Link token was already used")
  }
  return {
    ok: true,
    jti: claims.jti,
    exp: claims.exp,
    body_hash: typeof claims.bh === "string" && claims.bh ? claims.bh : null,
    caller: {
      partner_id: instance.partner_id,
      audience: instance.audience,
      api_url: instance.api_url.replace(/\/+$/, ""),
    },
  }
}

/**
 * One use per token. In memory, like the sign-on pass: a token lives at most
 * 60 s (+30 s skew). If JYT ever runs two web processes behind one host, a
 * replay could land on the other one inside that window; move this to the
 * Redis cache then.
 */
const usedJtis = new Map<string, number>()

export function consumeLinkJti(key: string, expSeconds: number): boolean {
  const now = Date.now()
  for (const [id, until] of usedJtis) {
    if (until < now) usedJtis.delete(id)
  }
  if (usedJtis.has(key)) return false
  usedJtis.set(key, (expSeconds + CLOCK_TOLERANCE_SECONDS) * 1000)
  return true
}

/** Tests only. */
export function __resetLinkJtis() {
  usedJtis.clear()
}

/** Who is calling, set by `requireJytLink`. Never read partner ids from the body. */
export function linkCaller(req: MedusaRequest): LinkCaller {
  const caller = (req as any).jyt_link as LinkCaller | undefined
  if (!caller?.partner_id) throw new Error("JYT link caller missing: route mounted without requireJytLink")
  return caller
}

/**
 * Middleware for `/link*` on JYT. Not under /partners or /admin, so neither
 * the partner CORS/auth chain nor the admin session applies: a server calls
 * this with a bearer link token and no Origin. On a store instance the link
 * does not exist (an instance never serves another instance).
 */
export function requireJytLink(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (isStoreInstance()) {
    res.status(404).json({ type: "not_found", message: "Not found" })
    return
  }
  const header = String(req.headers?.authorization ?? "")
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : ""
  const result = verifyLinkToken(token)
  if (!result.ok) {
    res.status(result.status).json({ type: "unauthorized", message: result.message })
    return
  }
  ;(req as any).jyt_link = result.caller
  ;(req as any).jyt_link_body_hash = result.body_hash
  next()
}

/** Keys sorted at every level, so both sides hash the same text whatever order the keys were written in. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as object).sort()) out[key] = canonical((value as any)[key])
    return out
  }
  return value
}

/** PURE — the fingerprint of a JSON body. `undefined` fields are dropped first, as JSON would on the wire. */
export function linkBodyHash(body: unknown): string {
  const wire = body === undefined ? null : JSON.parse(JSON.stringify(body))
  return createHash("sha256").update(JSON.stringify(canonical(wire))).digest("base64url")
}

/**
 * After `requireJytLink`, on routes where the body decides money or goods:
 * the token must carry the body's fingerprint and it must match what arrived.
 * Reads `req.body` (what was parsed off the wire), never the validated copy,
 * which a schema may have trimmed.
 */
export function requireSignedLinkBody(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const claimed = (req as any).jyt_link_body_hash as string | null | undefined
  if (!claimed || claimed !== linkBodyHash((req as any).body)) {
    res.status(401).json({ type: "unauthorized", message: "Link token does not match this request" })
    return
  }
  next()
}

// ─── Instance side ──────────────────────────────────────────────────────────

export function isLinkConfigured(): boolean {
  return !!(
    pem(process.env.JYT_LINK_PRIVATE_KEY) &&
    process.env.JYT_INSTANCE_AUDIENCE &&
    process.env.JYT_LINK_PARTNER_ID
  )
}

export function linkBaseUrl(): string {
  return (process.env.JYT_LINK_URL || DEFAULT_LINK_URL).replace(/\/+$/, "")
}

/** A fresh one-minute token for one request. With a body, the token is bound to it (`bh`). */
export function signLinkToken(body?: unknown): string {
  const key = pem(process.env.JYT_LINK_PRIVATE_KEY)
  const audience = process.env.JYT_INSTANCE_AUDIENCE
  const partnerId = process.env.JYT_LINK_PARTNER_ID
  if (!key || !audience || !partnerId) {
    throw new Error(
      "JYT link is not set up on this store (JYT_LINK_PRIVATE_KEY, JYT_INSTANCE_AUDIENCE, JYT_LINK_PARTNER_ID)"
    )
  }
  return jwt.sign(body === undefined ? {} : { bh: linkBodyHash(body) }, key, {
    algorithm: "ES256",
    issuer: audience,
    audience: LINK_AUDIENCE,
    subject: partnerId,
    jwtid: randomUUID(),
    expiresIn: LINK_TTL_SECONDS,
  })
}

export class JytLinkError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message)
    this.name = "JytLinkError"
  }
}

type FetchLike = (url: string, init: any) => Promise<{ ok: boolean; status: number; json(): Promise<any>; text(): Promise<string> }>

/** Instance → JYT call. Signs a new token every time (each jti is single use). */
export async function linkRequest<T = any>(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown } = {},
  fetchImpl: FetchLike = (globalThis.fetch as any)
): Promise<T> {
  const url = `${linkBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`
  const res = await fetchImpl(url, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: {
      authorization: `Bearer ${signLinkToken(init.body)}`,
      "content-type": "application/json",
      accept: "application/json",
      "user-agent": "jyt-link/1",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  let data: any = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  if (!res.ok) {
    throw new JytLinkError(res.status, data?.message || `JYT link answered ${res.status}`, data)
  }
  return data as T
}
