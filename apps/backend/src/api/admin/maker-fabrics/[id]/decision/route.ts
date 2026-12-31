/**
 * @route POST /admin/maker-fabrics/:id/decision — verify a maker's own fabric, or say no
 * @scope admin
 *
 * Verified: the producer can choose it. Rejected: the maker reads the reason
 * and may offer again. Decided once.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { decideMakerFabric, listMakerFabrics } from "../../../../../lib/maker-fabric-offer"
import type { AdminDecideMakerFabricReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminDecideMakerFabricReq>, res: MedusaResponse) => {
  const { decision, reason } = req.validatedBody
  await decideMakerFabric(req.scope, { offer_id: req.params.id, decision, reason, user_id: req.auth_context.actor_id })
  const { fabric_offers } = await listMakerFabrics(req.scope, { id: req.params.id, limit: 1, offset: 0 })
  res.json({ fabric_offer: fabric_offers[0] })
}
