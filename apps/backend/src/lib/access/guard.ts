/**
 * The one guard for `/admin/*`.
 *
 * `ACCESS_ENFORCE`:
 *   off   → does nothing at all (the rollback switch: no read, no record).
 *   watch → the default. Refuses only the two locks (Company & investors;
 *           changing roles, scopes, keys and connected apps), and records what
 *           each person's TRIAL role would have refused.
 *   on    → the person's role decides every route.
 *
 * On a partner's dedicated store instance it does nothing yet: the partner's
 * own login acts as an admin user there, and partner roles are a later phase.
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { accessMode } from "./areas"
import { decideAccess, refusalMessage } from "./decide"
import {
  accessService,
  accessSubjectFromRequest,
  fullAccessHolderIds,
  fullAccessHolderNames,
  loadSubjectRights,
} from "./rights"
import { adminRelativePath, lockFor, placeAdminRoute, routeShape } from "./route-areas"
import { isStoreInstance } from "../instance-profile"
import { LAST_FULL_ACCESS_MESSAGE } from "../../modules/access/service"

export const ACCESS_REFUSED_CODE = "access_refused"

/** `DELETE users/:id` and `POST users/:id/suspend` take a person's sign-in away. */
const removesUser = (method: string, rel: string): string | null => {
  const verb = method.toUpperCase()
  const m = verb === "DELETE" ? /^users\/([^/]+)$/.exec(rel) : verb === "POST" ? /^users\/([^/]+)\/suspend$/.exec(rel) : null
  return m && m[1] !== "me" ? m[1] : null
}

export const enforceAccess = async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
  const mode = accessMode()
  if (mode === "off" || isStoreInstance()) return next()

  const method = (req.method || "GET").toUpperCase()
  const rel = adminRelativePath(req.originalUrl || req.url || "")
  if (rel === null) return next()
  const place = placeAdminRoute(method, rel)
  if (place.kind === "open") return next()

  const subject = accessSubjectFromRequest(req)
  // Not signed in as staff or a key: Medusa's own authentication answers.
  if (!subject) return next()

  const service = accessService(req.scope)
  if (!service) return next()

  const lock = lockFor(method, rel)
  try {
    // The last person with Full access cannot be deleted or suspended.
    const target = removesUser(method, rel)
    if (target) {
      const holders = await fullAccessHolderIds(req.scope, service)
      // The path was lower-cased (Express matches any letter case): compare ids the same way.
      const realId = holders.find((h) => h.toLowerCase() === target)
      if (realId && holders.length === 1 && holders[0] === realId) {
        return res.status(403).json({ type: "not_allowed", code: ACCESS_REFUSED_CODE, message: LAST_FULL_ACCESS_MESSAGE })
      }
    }

    const rights = await loadSubjectRights(req.scope, service, subject)
    const verdict = decideAccess({ mode, method, rel, real: rights.real, trial: rights.trial })

    if (verdict.record) {
      // Never holds the request up, and a failed record never fails the request.
      service
        .recordRefusal({
          subject,
          role_id: verdict.judged_role_id,
          method,
          route: routeShape(rel),
          area: place.kind === "area" ? place.area : "unmapped",
          level_needed: place.kind === "area" ? place.level : "full_access",
          blocked: verdict.refuse,
        })
        .catch(() => undefined)
    }
    if (!verdict.refuse) return next()

    const names = await fullAccessHolderNames(req.scope, service).catch(() => [] as string[])
    return res.status(403).json({
      type: "not_allowed",
      code: ACCESS_REFUSED_CODE,
      message: refusalMessage(place, verdict.lock, names),
      area: place.kind === "area" ? place.area : null,
      level_needed: place.kind === "area" ? place.level : "full_access",
      ask: names,
    })
  } catch {
    // A lock, or full enforcement, that cannot read the role must not grant
    // it. In watch mode an ordinary route only wanted to record: let it pass.
    if (mode === "on" || lock) {
      return res.status(503).json({
        type: "unexpected_state",
        message: "Could not check your access just now. Nothing was changed. Try again in a moment.",
      })
    }
    return next()
  }
}
