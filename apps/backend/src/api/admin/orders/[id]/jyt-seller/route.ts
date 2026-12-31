import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { markJytSeller, readJytSeller } from "../../../../../lib/invoices/jyt-seller"
import type { AdminMarkJytSellerReqType } from "./validators"

/** GET /admin/orders/:id/jyt-seller — is JYT marked as the seller, and what still stops a JYT invoice. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ jyt_seller: await readJytSeller(req.scope, req.params.id) })
}

/** POST /admin/orders/:id/jyt-seller — set or remove the mark. Issues nothing and emails nobody. */
export const POST = async (req: AuthenticatedMedusaRequest<AdminMarkJytSellerReqType>, res: MedusaResponse) => {
  res.json({
    jyt_seller: await markJytSeller(req.scope, {
      order_id: req.params.id,
      ...req.validatedBody,
      actor: req.auth_context?.actor_id ?? null,
    }),
  })
}
