/** GET /partners/production — #3062 slice 4 (store): the production jobs this store runs on JYT, as its last sync saw them. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { assertStoreProducer, listProductionMirror } from "../../../lib/jyt-production-link"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  const jobs = await listProductionMirror(req.scope)
  res.json({ jobs, count: jobs.length })
}
