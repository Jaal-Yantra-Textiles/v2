import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { planVariantPrices } from "../../../../../../../lib/variant-prices/plan"
import { loadVariantPrices, setVariantPricesWorkflow } from "../../../../../../../workflows/products/set-variant-prices"
import type { SetVariantPricesReq } from "./validators"

/**
 * POST /admin/products/:id/variants/:variant_id/prices   { prices, preview? }
 *
 * Set the plain price of a variant in the currencies named, and only those
 * (#1966). `preview: true` returns the same plan and writes nothing.
 * `conversion.queued` means the worker was ASKED to fill the store's other
 * currencies, not that it has.
 */
export const POST = async (req: AuthenticatedMedusaRequest<SetVariantPricesReq>, res: MedusaResponse) => {
  const { id: product_id, variant_id } = req.params
  const { prices, preview } = req.validatedBody
  if (preview) {
    const { existing } = await loadVariantPrices(req.scope, product_id, variant_id)
    return res.json({ product_id, variant_id, preview: true, ...planVariantPrices(existing, prices) })
  }
  const { result } = await setVariantPricesWorkflow(req.scope).run({ input: { product_id, variant_id, prices } })
  res.json({ product_id, variant_id, preview: false, ...result.plan, conversion: result.conversion })
}
