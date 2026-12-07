import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"

import { disableDropship, enableDropship, readDropshipState } from "../../../../../lib/dropship"
import { assertProductOwnership } from "../../lib/assert-product-ownership"

/**
 * #2745 — drop-ship this product from a supplier partner: checkout quotes the
 * courier from the supplier, and the supplier ships straight to the buyer.
 *
 * GET    → { dropship: state | null }
 * POST   { supplier_partner_id } → switch on (idempotent)
 * DELETE → switch off, restoring the product's previous shipping profile
 */
const Body = z.object({
  supplier_partner_id: z.string().min(1),
  /**
   * #2732 — what the supplier is paid: `{ mode: "cut", cut_percent: 15–20 }`
   * (the seller's cut; default 20) or `{ mode: "fixed", amount }` (₹ per piece).
   * Validated by `normalizeSupplierPayRule`. Absent keeps the current rule.
   */
  supplier_pay: z.unknown().optional(),
})

/**
 * #2732 N-8 — the store owner may switch drop-ship on. Ownership is the shared
 * rule (product in the partner's store channel, or the owner link). This used
 * to accept ONLY the partner↔product link, which artisan proposals alone
 * write, so a seller's own product answered 404.
 */
const ownedProduct = (req: AuthenticatedMedusaRequest) => assertProductOwnership(req, req.params.id)

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await ownedProduct(req)
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: req.params.id } })
  res.json({ dropship: readDropshipState(data?.[0]?.metadata) })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await ownedProduct(req)
  const parsed = Body.safeParse(req.body ?? {})
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose the supplier who ships this product.")
  const out = await enableDropship({
    container: req.scope,
    producer_partner_id: partner.id,
    product_id: req.params.id,
    supplier_partner_id: parsed.data.supplier_partner_id,
    supplier_pay: parsed.data.supplier_pay,
  })
  res.json(out)
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await ownedProduct(req)
  const out = await disableDropship({ container: req.scope, producer_partner_id: partner.id, product_id: req.params.id })
  res.json({ dropship: null, ...out })
}
