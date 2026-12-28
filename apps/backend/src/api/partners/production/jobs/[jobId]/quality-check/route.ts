/** POST /partners/production/jobs/:jobId/quality-check — pass or fail the maker's work on JYT; send a `reference_id` so a retry records one check. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkRequest } from "../../../../../../lib/jyt-link"
import { assertStoreProducer, relayLink } from "../../../../../../lib/jyt-production-link"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => linkRequest(`/link/production/jobs/${encodeURIComponent(req.params.jobId)}/quality-check`, { body: req.body ?? {} }), 200)
}
