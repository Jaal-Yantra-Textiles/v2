/** POST /partners/production/sync — read every job's status from JYT now (the 10-minute job does the same). */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { assertStoreProducer, relayLink, syncProductionJobs } from "../../../../lib/jyt-production-link"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => syncProductionJobs(req.scope))
}
