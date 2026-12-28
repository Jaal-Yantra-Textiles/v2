/** GET /partners/production/makers — #3062 slice 4 (store): makers on JYT this store may hire. Same filters as JYT's maker search. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkRequest } from "../../../../lib/jyt-link"
import { assertStoreProducer, relayLink } from "../../../../lib/jyt-production-link"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(req.query ?? {})) {
    if (v !== undefined && v !== null && typeof v !== "object") qs.set(k, String(v))
  }
  await relayLink(res, () => linkRequest(`/link/production/makers${qs.size ? `?${qs}` : ""}`))
}
