/**
 * POST /partners/production/estimate-requests — #3062 slice 4 (store): ask
 * makers on JYT to price a design (one stage). The store remembers the job
 * (and the buyer `order_id`, if given; never sent to JYT) so its sync can
 * follow it. Send a `reference_id` so a retry sends one request.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { assertStoreProducer, relayLink, sendProductionRequest } from "../../../../lib/jyt-production-link"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => sendProductionRequest(req.scope, (req.body ?? {}) as any), 201)
}
