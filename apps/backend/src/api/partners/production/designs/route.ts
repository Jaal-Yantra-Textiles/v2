/** POST /partners/production/designs — #3062 slice 4 (store): a design on JYT, owned by this store. Forwarded over the link; send a `reference_id` so a retry makes one design. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkRequest } from "../../../../lib/jyt-link"
import { assertStoreProducer, relayLink } from "../../../../lib/jyt-production-link"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => linkRequest("/link/production/designs", { body: req.body ?? {} }), 201)
}
