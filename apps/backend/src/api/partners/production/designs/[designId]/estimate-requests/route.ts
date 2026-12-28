/** GET /partners/production/designs/:designId/estimate-requests — the requests for a design and each maker's answer, from JYT. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkRequest } from "../../../../../../lib/jyt-link"
import { assertStoreProducer, relayLink } from "../../../../../../lib/jyt-production-link"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => linkRequest(`/link/production/designs/${encodeURIComponent(req.params.designId)}/estimate-requests`), 200)
}
