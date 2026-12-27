/**
 * #3090 — a dedicated store shares its products with JYT, with the seller's
 * permission, over the signed link.
 *
 * GET:  what JYT holds for the caller (so the store can show its seller).
 * POST: the full set the store shares now; anything left out is removed.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../lib/jyt-link"
import { listListings, replaceListings } from "../../../lib/jyt-link-listings"
import type { LinkListingsPushBody } from "./validators"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await listListings(req.scope, linkCaller(req).partner_id))
}

export const POST = async (req: MedusaRequest<LinkListingsPushBody>, res: MedusaResponse) => {
  const body = req.validatedBody as LinkListingsPushBody
  res.json(await replaceListings(req.scope, linkCaller(req).partner_id, { products: body.products }))
}
