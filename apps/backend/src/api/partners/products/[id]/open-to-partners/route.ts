import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"

import { isProductOpenToPartners, setProductOpenToPartners } from "../../../../../lib/partner-trade"
import { assertProductOwnership } from "../../lib/assert-product-ownership"

/**
 * #2935 — may OTHER partners buy this product (as material for their own
 * production)? The owner decides, per product. Off by default.
 *
 * GET  → { product_id, open_to_partners }
 * POST { open_to_partners: boolean } → set it
 *
 * When on, the product's stock shows in other partners' supplier catalog
 * (Buy materials) and can go on a purchase; when off it never does, even if
 * its id is posted directly. Raw materials need no switch.
 */
const Body = z.object({ open_to_partners: z.boolean() })

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await assertProductOwnership(req, req.params.id)
  res.json({
    product_id: req.params.id,
    open_to_partners: await isProductOpenToPartners(req.scope, partner.id, req.params.id),
  })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await assertProductOwnership(req, req.params.id)
  const parsed = Body.safeParse(req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say whether other partners can buy this product.")
  }
  res.json(await setProductOpenToPartners(req.scope, partner.id, req.params.id, parsed.data.open_to_partners))
}
