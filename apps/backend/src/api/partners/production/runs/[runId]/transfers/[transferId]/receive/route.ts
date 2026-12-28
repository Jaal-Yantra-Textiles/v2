/** POST /partners/production/runs/:runId/transfers/:transferId/receive — the pieces reached this store's warehouse (a repeat returns the first receipt). */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkRequest } from "../../../../../../../../lib/jyt-link"
import { assertStoreProducer, relayLink } from "../../../../../../../../lib/jyt-production-link"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => linkRequest(`/link/production/runs/${encodeURIComponent(req.params.runId)}/transfers/${encodeURIComponent(req.params.transferId)}/receive`, { body: req.body ?? {} }), 200)
}
