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
 *   - `JYT_LINK_PARTNER_ID` names the partner this instance belongs to, the
 *     token is that partner's, and the login is one of its active admins.
 *
 * A short list stays closed even then (`CLOSED_TO_PARTNERS`).
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules, generateJwtToken } from "@medusajs/framework/utils"
import { verify } from "jsonwebtoken"

import { activeAdminForLogin } from "./partner-admin-match"
import { isNetworkRoute, isStoreInstance, NOT_ON_THIS_STORE } from "./instance-profile"

/** Admin API folders a partner never reaches through the pass-through. */
export const CLOSED_TO_PARTNERS: readonly string[] = [
  "users", // who can sign in to this instance
  "invites",
  "api-keys/secret", // secret keys only: `isClosedToPartners`, `toAdminPath`, and the proxy's look-up by id
  "workflows-executions",
  "jyt-link",
  "access", // roles and assignments: nothing checks them on a store yet, so nothing may write them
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
  const [root, folder, id] = path.toLowerCase().split("?")[0].split("/").filter(Boolean)
  if (root !== "admin" || !folder) return false
  if (folder === "api-keys") {
    // Publishable keys are the point. Secret keys are a second way in.
    if (id) return false // the proxy looks this key up and refuses a secret one
    const type = (body as { type?: unknown } | undefined)?.type
    return method.toUpperCase() !== "GET" && type !== "publishable"
  }
  return CLOSED_TO_PARTNERS.includes(folder)
}

/** Only so that a page's first calls, sent together, make one user and not one each. */
const makingUser = new Map<string, Promise<string>>()

/**
 * The signed-in admin and their user on this instance. Read on every call and
 * never remembered, so a switched-off admin is out at once.
 */
async function signedInAdmin(
  req: MedusaRequest,
  claims: { actor_id: string; auth_identity_id?: string }
): Promise<{ adminId: string; userId: string } | null> {
  if (claims.actor_id !== process.env.JYT_LINK_PARTNER_ID) return null
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "status", "admins.id", "admins.email", "admins.phone", "admins.first_name", "admins.last_name", "admins.is_active"],
    filters: { id: claims.actor_id },
  })
  const partner = data?.[0]
  if (!partner || partner.status === "inactive") return null
  const admin: any = await activeAdminForLogin(req.scope, claims.auth_identity_id, partner.admins)
  if (!admin?.email) return null

  const users: any = req.scope.resolve(Modules.USER)
  const email = String(admin.email).toLowerCase()
  const [existing] = await users.listUsers({ email })
  if (existing) return { adminId: admin.id, userId: existing.id }
  let making = makingUser.get(admin.id)
  if (!making) {
    making = users
      .createUsers({
        email,
        first_name: admin.first_name ?? null,
        last_name: admin.last_name ?? null,
        metadata: { partner_admin_id: admin.id },
      })
      .then((u: any) => u.id as string)
      .finally(() => makingUser.delete(admin.id)) as Promise<string>
    makingUser.set(admin.id, making)
  }
  return { adminId: admin.id, userId: await making }
}

/** `/partners/admin-api/products?x=1` -> `/admin/products?x=1`. */
export const PARTNER_ADMIN_API_PREFIX = "/partners/admin-api"

export function toAdminPath(url: string, method = "GET"): string | null {
  if (!url.startsWith(PARTNER_ADMIN_API_PREFIX)) return null
  const rest = url.slice(PARTNER_ADMIN_API_PREFIX.length)
  if (rest !== "" && !rest.startsWith("/") && !rest.startsWith("?")) return null
  // Resolve `.` and `..` (also written %2e) here, the way fetch would later:
  // otherwise `/admin/./users` passes the closed-folder check and is then
  // forwarded as `/admin/users`.
  const resolved = new URL("http://local/admin" + rest)
  const path = resolved.pathname.replace(/\/{2,}/g, "/")
  if (path !== "/admin" && !path.startsWith("/admin/")) return null
  // Secret keys stay out of the list too, whatever type was asked for.
  if (method.toUpperCase() === "GET" && /^\/admin\/api-keys\/?$/i.test(path)) {
    for (const k of [...resolved.searchParams.keys()]) if (/^type\b/i.test(k)) resolved.searchParams.delete(k)
    resolved.searchParams.set("type", "publishable")
  }
  return path + resolved.search
}

/** PURE: the key a path is about (`/admin/api-keys/<id>/…`), or null. */
export function apiKeyIdOf(adminPath: string): string | null {
  const id = /^\/admin\/api-keys\/([^/?]+)/i.exec(adminPath)?.[1]
  if (!id) return null
  try {
    return decodeURIComponent(id)
  } catch {
    return id
  }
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
  const adminPath = toAdminPath(req.originalUrl || req.url, req.method)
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
    const signedIn = await signedInAdmin(req, claims)
    if (!signedIn) return unauthorized()
    const { adminId, userId } = signedIn

    // One key by id: what it IS decides, never what the request says it is.
    const keyId = apiKeyIdOf(adminPath)
    if (keyId) {
      const [key] = await (req.scope.resolve(Modules.API_KEY) as any).listApiKeys({ id: [keyId] })
      if (key?.type !== "publishable") {
        res.status(404).json({ type: "not_found", message: "Not found" })
        return
      }
    }

    const token = generateJwtToken(
      {
        actor_id: userId,
        actor_type: "user",
        auth_identity_id: claims.auth_identity_id ?? "",
        app_metadata: { user_id: userId, via_partner_admin_id: adminId },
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
