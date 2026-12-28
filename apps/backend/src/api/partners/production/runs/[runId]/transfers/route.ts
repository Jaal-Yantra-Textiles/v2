/** GET /partners/production/runs/:runId/transfers — the maker's shipments of the finished pieces. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkRequest } from "../../../../../../lib/jyt-link"
import { assertStoreProducer, relayLink } from "../../../../../../lib/jyt-production-link"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => linkRequest(`/link/production/runs/${encodeURIComponent(req.params.runId)}/transfers`), 200)
}
