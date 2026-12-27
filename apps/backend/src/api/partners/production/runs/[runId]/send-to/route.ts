/** GET|POST /partners/production/runs/:runId/send-to — where the maker sends the finished pieces: one of this store's own warehouses on JYT. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkRequest } from "../../../../../../lib/jyt-link"
import { assertStoreProducer, relayLink } from "../../../../../../lib/jyt-production-link"

const path = (req: AuthenticatedMedusaRequest) => `/link/production/runs/${encodeURIComponent(req.params.runId)}/send-to`

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => linkRequest(path(req)))
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  await relayLink(res, () => linkRequest(path(req), { body: req.body ?? {} }))
}
