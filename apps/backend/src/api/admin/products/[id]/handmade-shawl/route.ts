import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { confirmHandmadeShawl, readHandmadeShawl } from "../../../../../lib/gst/handmade-shawls"
import type { AdminConfirmHandmadeShawlReqType } from "./validators"

/** GET /admin/products/:id/handmade-shawl — the staff mark, and what the partner says. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ handmade_shawl: await readHandmadeShawl(req.scope, req.params.id) })
}

/** POST /admin/products/:id/handmade-shawl — set or remove the mark. Set = GST 5% at any price. */
export const POST = async (
  req: AuthenticatedMedusaRequest<AdminConfirmHandmadeShawlReqType>,
  res: MedusaResponse
) => {
  res.json({
    handmade_shawl: await confirmHandmadeShawl(req.scope, {
      product_id: req.params.id,
      ...req.validatedBody,
      actor: req.auth_context?.actor_id ?? null,
    }),
  })
}
