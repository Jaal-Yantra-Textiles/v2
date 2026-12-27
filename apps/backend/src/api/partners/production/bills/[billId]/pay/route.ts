/** POST /partners/production/bills/:billId/pay — pay a maker-job bill: a house store is charged to its JYT ledger, any other store gets the PayU link. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkRequest } from "../../../../../../lib/jyt-link"
import { assertStoreProducer, relayLink } from "../../../../../../lib/jyt-production-link"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => linkRequest(`/link/production/bills/${encodeURIComponent(req.params.billId)}/pay`, { body: req.body ?? {} }), 200)
}
