import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listPartnerAsks, PARTNER_ASK_KINDS, type PartnerAskKind } from "../../../lib/partner-asks"
import { getPartnerFromAuthContext } from "../helpers"

/**
 * #3041 slice 2 — GET /partners/asks: everything waiting on the signed-in
 * partner, most urgent first. Read live; a row goes away once the partner acts.
 *
 * Query: `kinds` (optional, comma-separated) to read only some kinds.
 * Response: `{ asks, count, partial }`; `partial` names kinds that failed to
 * read this time, so the list may be short.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner?.id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const raw = typeof req.query.kinds === "string" ? req.query.kinds : ""
  const asked = raw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean)
  const unknown = asked.filter((k) => !PARTNER_ASK_KINDS.includes(k as PartnerAskKind))
  if (unknown.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Unknown kind(s): ${unknown.join(", ")}. Known: ${PARTNER_ASK_KINDS.join(", ")}`
    )
  }
  const result = await listPartnerAsks(req.scope, partner.id, { kinds: asked as PartnerAskKind[] })
  res.json(result)
}
