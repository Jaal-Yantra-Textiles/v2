import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readAsk, saveAsk } from "../../../../../../lib/price-asks/buyer"
import type { PriceAskType } from "./validators"

/**
 * "Ask for a different price" on a quote link (#2984). Only JYT sees it.
 *
 * GET answers with the ask only for the `x-price-ask-token` its own browser
 * was given. The quote link alone gets `ask: null`, whether or not one exists:
 * the shop has that link too. POST takes the same header: with it the new ask
 * replaces the earlier one, without it both stay open for staff to compare.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.setHeader("cache-control", "no-store")
  res.json(await readAsk(req, req.params.token, req.headers["x-price-ask-token"]))
}

export const POST = async (req: MedusaRequest<PriceAskType>, res: MedusaResponse) => {
  res.setHeader("cache-control", "no-store")
  res.status(201).json(await saveAsk(req, req.params.token, req.validatedBody, req.headers["x-price-ask-token"]))
}
