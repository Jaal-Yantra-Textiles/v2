import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import {
  availableMakerItems,
  productMakerItem,
  setProductMakerItem,
} from "../../../../../lib/jyt-maker-fulfilment"
import { assertProductOwnership } from "../../lib/assert-product-ownership"

/**
 * #3062 — on a dedicated instance: is this product made and shipped by a JYT
 * maker?
 *
 * GET    → { maker_item, available } (`available`: the seller's active agreements on JYT)
 * POST   { item_id } → mark the product with one of those agreements
 * DELETE → clear the mark; new orders ship from the seller again
 *
 * One product row changes and nothing needs undoing, so these are plain calls.
 */
const Body = z.object({ item_id: z.string().trim().min(1).max(64) }).strict()

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await assertProductOwnership(req, req.params.id)
  const available = await availableMakerItems()
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: req.params.id } })
  res.json({ maker_item: productMakerItem(data?.[0]?.metadata), available })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await assertProductOwnership(req, req.params.id)
  const parsed = Body.safeParse(req.body ?? {})
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose the maker agreement for this product.")
  res.json({ maker_item: await setProductMakerItem(req.scope, req.params.id, parsed.data.item_id) })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await assertProductOwnership(req, req.params.id)
  res.json({ maker_item: await setProductMakerItem(req.scope, req.params.id, null) })
}
