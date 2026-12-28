/** POST /partners/production/estimate-requests/:requestId/withdraw — take back an accepted, unpaid estimate. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkRequest } from "../../../../../../lib/jyt-link"
import { assertStoreProducer, relayLink } from "../../../../../../lib/jyt-production-link"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => linkRequest(`/link/production/estimate-requests/${encodeURIComponent(req.params.requestId)}/withdraw`, { body: req.body ?? {} }), 200)
}
