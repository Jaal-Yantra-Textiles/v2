import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { mintQuoteDraft } from "../../../../../../lib/quotes/mint-draft"

/** Freeze a draft into a real quote (#1446). Answers what the ordinary mint answers, the raw token included. */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const out = await mintQuoteDraft(req.scope, String(req.params.id || ""), {
    actor_id: req.auth_context?.actor_id ?? null,
    freight_override_amount: (req.body as any)?.freight_override_amount,
  })
  res.status(201).json(out)
}
