/**
 * @route GET /partners/designs/:designId/cost-plan — what ONE piece costs: the
 *   fabric for it and the maker's price (founder 2026-12-30). `pieces` works it
 *   out for another number of pieces; `makers` is a comma list of response ids
 *   to count instead of the cheapest.
 * @scope partner (design OWNER). A maker is refused: it holds every maker's price.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readPieceCostPlan } from "../../../../../lib/read-piece-cost-plan"
import { assertPartnerOwnsDesign } from "../../helpers"

const MAX_PIECES = 100000

export const GET = async (
  req: AuthenticatedMedusaRequest & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const { pieces: asked, makers } = req.query as Record<string, string | undefined>
  const pieces = asked === undefined || asked === "" ? null : Number(asked)
  if (pieces !== null && !(Number.isInteger(pieces) && pieces >= 1 && pieces <= MAX_PIECES)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `pieces must be a whole number from 1 to ${MAX_PIECES}`)
  }
  res.json({
    cost_plan: await readPieceCostPlan(req.scope, {
      producer_partner_id: partner.id,
      design_id: design.id,
      pieces,
      maker_response_ids: typeof makers === "string" ? makers.split(",").filter(Boolean) : [],
    }),
  })
}
