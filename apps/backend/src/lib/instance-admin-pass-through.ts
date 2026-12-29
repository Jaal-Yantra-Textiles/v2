/**
 * #3063: on a partner's dedicated instance, the partner's own login
 * is accepted on the admin API.
 *
 * A dedicated instance has one tenant, so there is nobody to separate the
 * partner from: publishable keys, sales channels, regions, price lists and the
 * rest of Medusa's admin API are theirs. Instead of one partner route per admin
 * route, this turns a valid partner token into a one-minute admin token for a
 * user on this instance with the same email, and lets Medusa's own admin
 * authentication carry on from there.
 *
 * It answers on `/partners/admin-api/<the admin path>` and forwards to this
 * server's own admin API (`partnerAdminApiProxy` below says why).
 *
 * Three switches must all be on, or it does nothing:
 *   - the store profile (`JYT_INSTANCE_PROFILE=store`). Never on JYT itself:
 *     there the same pass-through would hand one partner every other
 *     partner's data.
 *   - `JYT_STORE_PARTNER_ADMIN_API=true`.
 *   - `JYT_LINK_PARTNER_ID` names the partner this instance belongs to, and
 *     the token's partner admin belongs to that partner.
 *
 * A short list stays closed even then (`CLOSED_TO_PARTNERS`).
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { verify } from "jsonwebtoken"

import { isNetworkRoute, isStoreInstance, NOT_ON_THIS_STORE } from "./instance-profile"

/** Admin API folders a partner never reaches through the pass-through. */
export const CLOSED_TO_PARTNERS: readonly string[] = [
  "users", // who can sign in to this instance
  "invites",
  "api-keys/secret", // see `isClosedToPartners`: secret keys only
  "workflows-executions",
  "jyt-link",
]

const ADMIN_TOKEN_SECONDS = 60

export function partnerAdminApiOn(): boolean {
  return (
    isStoreInstance() &&
    process.env.JYT_STORE_PARTNER_ADMIN_API === "true" &&
    !!process.env.JYT_LINK_PARTNER_ID
  )
}

/** Pure: is this admin path closed to a partner? */
export function isClosedToPartners(path: string, method: string, body?: unknown): boolean {
  // Express matches routes whatever the letter case, so compare lower-case.
  const [root, folder] = path.toLowerCase().split("?")[0].split("/").filter(Boolean)
  if (root !== "admin" || !folder) return false
  if (folder === "api-keys") {
    // Publishable keys are the point. Secret keys are a second way in.
    const type = (body as { type?: unknown } | undefined)?.type
    return method.toUpperCase() !== "GET" && type !== "publishable"
  }
  return CLOSED_TO_PARTNERS.includes(folder)
}

const userIdByAdminId = new Map<string, string>()

async function userFor(req: MedusaRequest, partnerAdminId: string): Promise<string | null> {
  const cached = userIdByAdminId.get(partnerAdminId)
  if (cached) return cached

  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partner_admin",
    fields: ["id", "email", "first_name", "last_name", "partner_id"],
    filters: { id: partnerAdminId },
  })
  const admin = data?.[0]
  if (!admin?.email || admin.partner_id !== process.env.JYT_LINK_PARTNER_ID) return null

  const users: any = req.scope.resolve(Modules.USER)
  const email = String(admin.email).toLowerCase()
  const [existing] = await users.listUsers({ email })
  const user =
    existing ??
    (await users.createUsers({
      email,
      first_name: admin.first_name ?? null,
      last_name: admin.last_name ?? null,
      metadata: { partner_admin_id: partnerAdminId },
    }))
  userIdByAdminId.set(partnerAdminId, user.id)
  return user.id
}

/** `/partners/admin-api/products?x=1` -> `/admin/products?x=1`. */
export const PARTNER_ADMIN_API_PREFIX = "/partners/admin-api"

export function toAdminPath(url: string): string | null {
  if (!url.startsWith(PARTNER_ADMIN_API_PREFIX)) return null
  const rest = url.slice(PARTNER_ADMIN_API_PREFIX.length)
  if (rest !== "" && !rest.startsWith("/") && !rest.startsWith("?")) return null
  // Resolve `.` and `..` (also written %2e) here, the way fetch would later:
  // otherwise `/admin/./users` passes the closed-folder check and is then
  // forwarded as `/admin/users`.
  const resolved = new URL("http://local/admin" + rest)
  const path = resolved.pathname.replace(/\/{2,}/g, "/")
  if (path !== "/admin" && !path.startsWith("/admin/")) return null
  return path + resolved.search
}

function loopbackBase(): string {
  return (
    process.env.ADMIN_MCP_LOOPBACK_URL || `http://127.0.0.1:${process.env.PORT || 9000}`
  ).replace(/\/+$/, "")
}

/**
 * Global middleware for `/partners/admin-api*`. Answers the request itself:
 * checks the partner token, then calls this server's own admin API with a
 * one-minute admin token and hands the answer back.
 *
 * Why a forward and not a swap on `/admin*`: Medusa's admin authentication
 * runs before any middleware of ours on `/admin*` (tried 2026-12-26: every
 * call answered 401), so the partner token never reaches us there.
 */
export async function partnerAdminApiProxy(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  if (!partnerAdminApiOn()) {
    res.status(404).json({ type: "not_found", message: "Not found" })
    return
  }
  const adminPath = toAdminPath(req.originalUrl || req.url)
  if (!adminPath) {
    res.status(404).json({ type: "not_found", message: "Not found" })
    return
  }

  const unauthorized = () => {
    res.status(401).json({ message: "Unauthorized" })
  }
  const header = req.headers.authorization
  if (typeof header !== "string" || !header.toLowerCase().startsWith("bearer ")) {
    return unauthorized()
  }

  const config: any = req.scope.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  const http = config.projectConfig.http
  let claims: any
  try {
    claims = verify(
      header.slice(7).trim(),
      http.jwtPublicKey ?? http.jwtSecret,
      http.jwtVerifyOptions ?? http.jwtOptions
    )
  } catch {
    return unauthorized()
  }
  if (claims?.actor_type !== "partner" || !claims.actor_id) return unauthorized()

  if (isNetworkRoute(adminPath.toLowerCase())) {
    res.status(404).json({ type: "not_found", message: NOT_ON_THIS_STORE })
    return
  }
  if (isClosedToPartners(adminPath, req.method, req.body)) {
    res
      .status(403)
      .json({ type: "not_allowed", message: "This part of the store is managed by JYT." })
    return
  }

  try {
    const userId = await userFor(req, claims.actor_id)
    if (!userId) return unauthorized()

    const token = generateJwtToken(
      {
        actor_id: userId,
        actor_type: "user",
        auth_identity_id: claims.auth_identity_id ?? "",
        app_metadata: { user_id: userId, via_partner_admin_id: claims.actor_id },
        user_metadata: {},
      },
      { secret: http.jwtSecret, expiresIn: ADMIN_TOKEN_SECONDS, jwtOptions: http.jwtOptions }
    )
    const hasBody = !["GET", "HEAD"].includes(req.method.toUpperCase())
    const body =
      hasBody && req.body && typeof req.body === "object" && Object.keys(req.body as object).length
        ? JSON.stringify(req.body)
        : undefined
    const answer = await fetch(loopbackBase() + adminPath, {
      method: req.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body,
    })
    const text = await answer.text()
    res.status(answer.status)
    const type = answer.headers.get("content-type")
    if (type) res.setHeader("content-type", type)
    res.send(text)
  } catch (e) {
    next(e)
  }
}

export function __resetPartnerAdminUsers() {
  userIdByAdminId.clear()
}
