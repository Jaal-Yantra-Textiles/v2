import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { QuoteRequest, quoteFromActiveCards } from "../../../../lib/carrier-rate-card-store"

/**
 * POST /admin/carrier-rate-cards/quote — #2949. What a shipment costs on our
 * contracted rate cards (before GST). Above 10 kg chargeable weight only the
 * B2B cards answer, unless `lane` says otherwise. Reads only.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const result = await quoteFromActiveCards(req.scope, req.validatedBody as QuoteRequest)
  res.json(result)
}
