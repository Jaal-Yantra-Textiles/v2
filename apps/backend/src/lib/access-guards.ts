/**
 * Access that must stop AT ONCE, not when a token runs out.
 *
 * A signed token is accepted on its signature for the rest of its life. Two
 * things must cut that short:
 *   - a partner's owner switches a team member's login off (`is_active`);
 *   - staff suspend a staff user (`user.metadata.suspended`).
 *
 * The pieces here are mounted from `api/middlewares.ts`. The lookups and rules
 * live in `lib/partner-actor.ts`.
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import jwt from "jsonwebtoken"

import {
  isSwitchedOff,
  LOGIN_SWITCHED_OFF_CODE,
  LOGIN_SWITCHED_OFF_MESSAGE,
  partnerActorForRequest,
  resolvePartnerActor,
  type PartnerActor,
} from "./partner-actor"

export const STAFF_SUSPENDED_CODE = "staff_suspended"
export const STAFF_SUSPENDED_MESSAGE = "This staff account is suspended."
const CANNOT_CHECK_MESSAGE =
  "Could not check that this sign-in is still allowed; refusing the request rather than assuming it is. Retry shortly."

type PartnerClaims = { actor_type?: string; actor_id?: string; auth_identity_id?: string }

/**
 * Refuse a partner request whose login has been switched off.
 *
 * `claims` are the already-verified session or bearer claims (the caller
 * verifies them: this runs ahead of each route's own `authenticate`). A
 * request with no partner claims is left for `authenticate` to judge.
 *
 * 🔴 Fails closed: if the team cannot be read the request is refused (503).
 */
export const refuseSwitchedOffPartnerLogin = async (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
  claims: PartnerClaims | null | undefined
) => {
  if (!claims || claims.actor_type !== "partner" || !claims.actor_id || !claims.auth_identity_id) {
    return next()
  }
  let actor
  try {
    actor = await partnerActorForRequest(req, claims)
  } catch {
    return res.status(503).json({ message: CANNOT_CHECK_MESSAGE })
  }
  if (isSwitchedOff(actor)) {
    return res.status(401).json({ message: LOGIN_SWITCHED_OFF_MESSAGE, code: LOGIN_SWITCHED_OFF_CODE })
  }
  logPartnerWrite(req, res, actor)
  return next()
}

/**
 * One log line per partner WRITE, naming the team member who made it (their
 * id, never their name or email). Most partner records have no field for a
 * person, so until they do this line is what says who pressed the button.
 * After the answer has gone out; never fails or slows the request.
 */
const logPartnerWrite = (req: MedusaRequest, res: MedusaResponse, actor: PartnerActor | null) => {
  const method = (req.method || "GET").toUpperCase()
  if (!actor || method === "GET" || method === "HEAD" || method === "OPTIONS") return
  res.on("finish", () => {
    try {
      // Refused before `authenticate` let it in: nothing was written.
      if (!(req as any).auth_context?.actor_id) return
      const path = (req.originalUrl || "").split("?")[0]
      req.scope
        .resolve(ContainerRegistrationKeys.LOGGER)
        .info(
          `[partner-write] partner=${actor.partner_id} by=${actor.admin?.id ?? "unmatched-login"} ` +
            `${method} ${path} -> ${res.statusCode}`
        )
    } catch {
      /* a log line must never break a request */
    }
  })
}

/**
 * On the doors that hand a partner a token (password, phone PIN, the two-step
 * code, token renewal): read the answer on its way out and, if the token is
 * for a switched-off login, refuse instead.
 *
 * 403, not 401: at a sign-in form every client reads 401 as "wrong password"
 * (both phone apps replace the message with their own). A 403's message is
 * shown as it is, so the person reads why. Inside a session the refusal is
 * 401, which is what makes a client end the session.
 *
 * After the password check on purpose: asking "is this email switched off?"
 * before it would tell a stranger which emails have an account.
 * The token was minted by this server a moment ago, so it is decoded, not
 * verified.
 */
export const refuseSwitchedOffSignIn = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
  const json = res.json.bind(res)
  ;(res as any).json = (body: any) => {
    const token = body && typeof body === "object" && typeof body.token === "string" ? body.token : null
    if (!token || res.statusCode >= 400) return json(body)
    let claims: any = null
    try {
      claims = jwt.decode(token)
    } catch {
      claims = null
    }
    if (
      !claims ||
      typeof claims !== "object" ||
      claims.actor_type !== "partner" ||
      !claims.actor_id ||
      !claims.auth_identity_id
    ) {
      return json(body)
    }
    void resolvePartnerActor(req.scope, {
      partnerId: claims.actor_id,
      authIdentityId: claims.auth_identity_id,
    }).then(
      (actor) => {
        if (isSwitchedOff(actor)) {
          res.status(403)
          json({ message: LOGIN_SWITCHED_OFF_MESSAGE, code: LOGIN_SWITCHED_OFF_CODE })
        } else {
          json(body)
        }
      },
      () => {
        res.status(503)
        json({ message: CANNOT_CHECK_MESSAGE })
      }
    )
    return res
  }
  return next()
}

/**
 * Is this staff user suspended? Only a signed-in USER is asked about: an API
 * key is its own credential (see the PR notes), and other actors are not
 * staff. A user row that cannot be found is left alone here.
 */
export const staffIsSuspended = async (
  container: any,
  auth: { actor_type?: string | null; actor_id?: string | null } | null | undefined
): Promise<boolean> => {
  if (!auth || auth.actor_type !== "user" || !auth.actor_id) return false
  const userModule: any = container.resolve(Modules.USER)
  const [user] = await userModule.listUsers({ id: auth.actor_id }, { select: ["id", "metadata"], take: 1 })
  return !!user && user.metadata?.suspended === true
}

/**
 * Every `/admin/*` request: a suspended staff user is refused, whatever
 * session or token they still hold. Runs after the framework's own
 * `authenticate`, so `req.auth_context` says who is asking. One primary-key
 * read per signed-in staff request.
 *
 * 🔴 Fails closed (503) when the user cannot be read.
 */
export const enforceStaffNotSuspended = async (
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const auth = (req as any).auth_context
  if (!auth || auth.actor_type !== "user" || !auth.actor_id) return next()
  let suspended: boolean
  try {
    suspended = await staffIsSuspended(req.scope, auth)
  } catch {
    return res.status(503).json({ message: CANNOT_CHECK_MESSAGE })
  }
  if (suspended) {
    return res.status(401).json({ message: STAFF_SUSPENDED_MESSAGE, code: STAFF_SUSPENDED_CODE })
  }
  return next()
}
