import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { PARTNER_MODULE } from "../../modules/partner"
import {
  ACTIVITY_WINDOW_MS,
  clientKindFromHeaders,
  matchAdminForIdentity,
  partnerSignInFromResponse,
  shouldRecordActivity,
  type PartnerClientKind,
} from "./index"

/**
 * The database half of "last seen" (rules and reasons: `./index`).
 *
 * 🔴 Nothing here may fail or slow a partner's request. Both middlewares do
 * their work AFTER the answer has gone out, and every error is swallowed with
 * a warning: a missed timestamp is a smaller problem than a failed request.
 */

type Seen = { partnerId: string; authIdentityId: string }

type PresenceAdmin = {
  id: string
  email?: string | null
  phone?: string | null
  last_login?: Date | string | null
  last_active_at?: Date | string | null
  last_active_client?: string | null
}

/** The partner login behind a sign-in identity, or null (no person to record). */
export const resolvePartnerAdmin = async (
  container: any,
  { partnerId, authIdentityId }: Seen
): Promise<PresenceAdmin | null> => {
  const authModule: any = container.resolve(Modules.AUTH)
  const providerIdentities = await authModule.listProviderIdentities(
    { auth_identity_id: authIdentityId },
    { select: ["id", "provider", "entity_id"] }
  )
  const partnerService: any = container.resolve(PARTNER_MODULE)
  const admins: PresenceAdmin[] = await partnerService.listPartnerAdmins(
    { partner_id: partnerId },
    { select: ["id", "email", "phone", "last_login", "last_active_at", "last_active_client"], take: 200 }
  )
  return matchAdminForIdentity(admins, providerIdentities)
}

/** A sign-in happened: stamp that login's `last_login`. Not throttled (rare). */
export const recordPartnerSignIn = async (
  container: any,
  seen: Seen,
  now: Date = new Date()
): Promise<"written" | "no-admin"> => {
  const admin = await resolvePartnerAdmin(container, seen)
  if (!admin) return "no-admin"
  const partnerService: any = container.resolve(PARTNER_MODULE)
  await partnerService.updatePartnerAdmins({ id: admin.id, last_login: now })
  return "written"
}

/**
 * That login used the partner API: stamp `last_active_at`, unless what is
 * stored is younger than the window. The stored value is read first, so two
 * servers (or a restart) still write at most once per window.
 */
export const recordPartnerActivity = async (
  container: any,
  seen: Seen & { client?: PartnerClientKind | null },
  now: Date = new Date(),
  windowMs: number = ACTIVITY_WINDOW_MS
): Promise<"written" | "fresh" | "no-admin"> => {
  const admin = await resolvePartnerAdmin(container, seen)
  if (!admin) return "no-admin"
  if (!shouldRecordActivity(admin.last_active_at, now, windowMs)) return "fresh"
  const partnerService: any = container.resolve(PARTNER_MODULE)
  await partnerService.updatePartnerAdmins({
    id: admin.id,
    last_active_at: now,
    // Unknown client: keep what was there rather than blank a known answer.
    ...(seen.client ? { last_active_client: seen.client } : {}),
  })
  return "written"
}

/**
 * Per-process memory of "this login was looked at recently", so a request
 * inside the window costs no database read at all. The database compare in
 * `recordPartnerActivity` is what holds across processes.
 */
const recentlyChecked = new Map<string, number>()
const MAX_REMEMBERED = 5000

/** Tests only. */
export const __resetPartnerPresenceMemory = () => recentlyChecked.clear()

const warn = (container: any, what: string, e: unknown) => {
  try {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`[partner-presence] ${what} not recorded: ${(e as any)?.message ?? e}`)
  } catch {
    /* a logger that cannot be resolved must not throw either */
  }
}

/**
 * On every `/partners/*` request: once the answer has been sent, note that
 * this login used the app.
 *
 * Runs ahead of each route's own `authenticate`, so it only hooks the end of
 * the response; by then `req.auth_context` says who (if anyone) was let in.
 * A request that was refused has no `auth_context` and records nothing.
 *
 * Not counted: a connected app's OAuth token (ChatGPT / Claude using the
 * account is not the partner looking at their phone).
 */
export const trackPartnerActivity = (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  res.on("finish", () => {
    try {
      const ctx = (req as any).auth_context
      if (!ctx || ctx.actor_type !== "partner" || ctx.mcp_oauth) return
      const partnerId = ctx.actor_id
      const authIdentityId = ctx.auth_identity_id
      if (!partnerId || !authIdentityId) return

      const nowMs = Date.now()
      const last = recentlyChecked.get(authIdentityId)
      if (last !== undefined && nowMs - last < ACTIVITY_WINDOW_MS) return
      if (recentlyChecked.size >= MAX_REMEMBERED) recentlyChecked.clear()
      recentlyChecked.set(authIdentityId, nowMs)

      const client = clientKindFromHeaders(req.headers as any)
      void recordPartnerActivity(req.scope, { partnerId, authIdentityId, client }, new Date(nowMs)).catch(
        (e) => {
          // Let the next request try again instead of waiting out the window.
          recentlyChecked.delete(authIdentityId)
          warn(req.scope, "activity", e)
        }
      )
    } catch (e) {
      warn(req.scope, "activity", e)
    }
  })
  return next()
}

/**
 * On the doors that sign a partner in: read the answer on its way out and, if
 * it is a real sign-in (`partnerSignInFromResponse`), stamp `last_login`.
 * The answer itself is passed through untouched and is not delayed.
 */
export const recordPartnerSignInFromResponse = (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const json = res.json.bind(res)
  ;(res as any).json = (body: any) => {
    try {
      if (res.statusCode < 400) {
        const signIn = partnerSignInFromResponse(body)
        if (signIn) {
          void recordPartnerSignIn(req.scope, signIn).catch((e) => warn(req.scope, "sign-in", e))
        }
      }
    } catch (e) {
      warn(req.scope, "sign-in", e)
    }
    return json(body)
  }
  return next()
}
