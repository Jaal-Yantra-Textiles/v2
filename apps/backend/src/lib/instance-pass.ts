/**
 * #343 — global sign-on for a partner's dedicated instance.
 *
 * JYT stays the only place a partner signs in. When a signed-in partner has a
 * dedicated instance, JYT hands out a one-minute PASS for it: an ES256 JWT
 * signed with a private key only JYT holds (`INSTANCE_PASS_PRIVATE_KEY`). The
 * instance checks it with the matching public key (`JYT_PASS_PUBLIC_KEY`) and
 * swaps it for its own ordinary partner token (POST /partners/sso/exchange).
 *
 * Why asymmetric: each instance holds only the public key, so an instance (or
 * whoever runs its box) can never mint a pass for JYT or for another instance.
 * `aud` names one instance, so a pass for one store is refused by every other.
 *
 * Which partner has which instance is JYT config for now
 * (`JYT_DEDICATED_INSTANCES`): approving a dedicated plan is a JYT decision
 * ("Request, JYT approves"), and the control plane that will own this list is
 * a later slice.
 */
import { randomUUID } from "node:crypto"
import jwt from "jsonwebtoken"

export const PASS_ISSUER = "jyt"
export const PASS_TTL_SECONDS = 60
const CLOCK_TOLERANCE_SECONDS = 30

export type DedicatedInstance = {
  partner_id: string
  /** The instance's own name for itself; the pass's `aud`. Usually its API host. */
  audience: string
  /** Where clients send the partner's shop calls, e.g. https://sila-api.jaalyantra.com */
  api_url: string
  /**
   * The instance's own storefront publishable key. Its presence is the switch
   * that moves the partner's STOREFRONT to the instance (the host lookup then
   * answers with this key and `api_url`). Absent: sign-on can be live while
   * the storefront still reads from JYT.
   */
  storefront_publishable_key?: string
  /**
   * Optional: only these shop addresses move to the instance (lowercase host
   * names, e.g. ["saransh.cicilabel.com"]). Lets one address be tried on the
   * instance while the partner's main domain still reads from JYT. Absent or
   * empty: every address of the partner moves.
   */
  storefront_hosts?: string[]
}

export type PassPartner = {
  id: string
  name: string
  handle?: string | null
  workspace_type?: string | null
}

export type PassAdmin = {
  email: string
  first_name?: string | null
  last_name?: string | null
  phone?: string | null
}

export type PassClaims = {
  iss: string
  aud: string
  sub: string
  jti: string
  exp: number
  iat: number
  partner: PassPartner
  admin: PassAdmin
}

/** A PEM pasted into one env line arrives with literal `\n`s. */
const pem = (value: string | undefined) => (value ? value.replace(/\\n/g, "\n").trim() : "")

/**
 * The registry, read on every call (as the profile is) so a test or a config
 * change needs no restart. A malformed entry is skipped, never guessed at.
 */
export function dedicatedInstances(): DedicatedInstance[] {
  const raw = process.env.JYT_DEDICATED_INSTANCES
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.filter(
    (e: any): e is DedicatedInstance =>
      !!e &&
      typeof e.partner_id === "string" &&
      typeof e.audience === "string" &&
      typeof e.api_url === "string" &&
      /^https?:\/\//.test(e.api_url)
  )
}

export function dedicatedInstanceFor(partnerId: string): DedicatedInstance | null {
  return dedicatedInstances().find((e) => e.partner_id === partnerId) ?? null
}

export function mintInstancePass(input: {
  instance: DedicatedInstance
  partner: PassPartner
  admin: PassAdmin
}): { pass: string; expires_in: number } {
  const key = pem(process.env.INSTANCE_PASS_PRIVATE_KEY)
  if (!key) {
    throw new Error("INSTANCE_PASS_PRIVATE_KEY is not set: JYT cannot sign instance passes")
  }
  const { instance, partner, admin } = input
  const pass = jwt.sign(
    {
      partner: {
        id: partner.id,
        name: partner.name,
        handle: partner.handle ?? null,
        workspace_type: partner.workspace_type ?? null,
      },
      admin: {
        email: admin.email,
        first_name: admin.first_name ?? null,
        last_name: admin.last_name ?? null,
        phone: admin.phone ?? null,
      },
    },
    key,
    {
      algorithm: "ES256",
      issuer: PASS_ISSUER,
      audience: instance.audience,
      subject: partner.id,
      jwtid: randomUUID(),
      expiresIn: PASS_TTL_SECONDS,
    }
  )
  return { pass, expires_in: PASS_TTL_SECONDS }
}

export type VerifyResult =
  | { ok: true; claims: PassClaims; message?: undefined }
  | { ok: false; message: string; claims?: undefined }

/** On the instance: is this a pass JYT signed, for us, still fresh, and whole? */
export function verifyInstancePass(token: string): VerifyResult {
  const key = pem(process.env.JYT_PASS_PUBLIC_KEY)
  const audience = process.env.JYT_INSTANCE_AUDIENCE
  if (!key || !audience) {
    return { ok: false, message: "Sign-on through JYT is not set up on this store" }
  }
  let claims: any
  try {
    claims = jwt.verify(token, key, {
      algorithms: ["ES256"],
      issuer: PASS_ISSUER,
      audience,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
    })
  } catch (e: any) {
    return {
      ok: false,
      message:
        e?.name === "TokenExpiredError"
          ? "This sign-in link has expired. Open your store from JYT again."
          : "This sign-in link is not valid for this store.",
    }
  }
  if (
    typeof claims?.sub !== "string" ||
    typeof claims?.jti !== "string" ||
    claims?.partner?.id !== claims.sub ||
    typeof claims?.partner?.name !== "string" ||
    typeof claims?.admin?.email !== "string" ||
    !claims.admin.email.includes("@")
  ) {
    return { ok: false, message: "This sign-in link is not valid for this store." }
  }
  return { ok: true, claims: claims as PassClaims }
}

/**
 * One use per pass. In memory: a store instance runs ONE process (compose
 * `MEDUSA_WORKER_MODE: shared`), and a pass lives 60 s, so a restart in
 * between can at most re-admit the same person inside that minute.
 */
const usedPasses = new Map<string, number>()

export function consumePass(jti: string, expSeconds: number): boolean {
  const now = Date.now()
  for (const [id, until] of usedPasses) {
    if (until < now) usedPasses.delete(id)
  }
  if (usedPasses.has(jti)) return false
  usedPasses.set(jti, (expSeconds + CLOCK_TOLERANCE_SECONDS) * 1000)
  return true
}

/** Tests only. */
export function __resetUsedPasses() {
  usedPasses.clear()
}

/**
 * The host lookup's answer for a partner whose storefront has moved to their
 * own instance: that instance's key and backend. JYT's store, region and
 * sales-channel ids would be wrong there, so they are blanked, never sent.
 * Unchanged for every other partner.
 */
/** "Sila.You:443." → "sila.you" */
const normalizeHost = (value: unknown): string =>
  typeof value === "string"
    ? value.trim().toLowerCase().replace(/\.+$/, "").replace(/:\d+$/, "").replace(/\.+$/, "")
    : ""

/**
 * PURE: does this request's address move to the instance?
 * `host` comes from the host lookup; `handle` from the subdomain lookup
 * (`<handle>.<shop domain>`), which only knows the handle.
 */
export function storefrontHostMoves(
  instance: Pick<DedicatedInstance, "storefront_hosts">,
  at: { host?: string | null; handle?: string | null } = {}
): boolean {
  const list = Array.isArray(instance.storefront_hosts)
    ? instance.storefront_hosts.map(normalizeHost).filter(Boolean)
    : []
  if (!list.length) return true
  const host = normalizeHost(at.host)
  if (host) return list.includes(host)
  const handle = normalizeHost(at.handle)
  if (handle) return list.some((h) => h.startsWith(`${handle}.`))
  return false
}

export function applyDedicatedStorefront<
  T extends { publishable_key: string | null; sales_channel_id?: string | null; store?: any }
>(
  partnerId: string,
  resolved: T,
  at: { host?: string | null; handle?: string | null } = {}
): T & { backend_url?: string } {
  const instance = dedicatedInstanceFor(partnerId)
  const key = instance?.storefront_publishable_key
  if (!instance || typeof key !== "string" || !key.startsWith("pk_")) return resolved
  if (!storefrontHostMoves(instance, at)) return resolved
  return {
    ...resolved,
    publishable_key: key,
    backend_url: instance.api_url.replace(/\/+$/, ""),
    sales_channel_id: null,
    store: resolved.store
      ? { ...resolved.store, id: null, default_region_id: null }
      : resolved.store,
  }
}
