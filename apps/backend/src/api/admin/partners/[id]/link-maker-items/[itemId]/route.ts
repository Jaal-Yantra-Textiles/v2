/** POST /admin/partners/:id/link-maker-items/:itemId — #3062: change or pause one maker agreement. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { updateMakerAgreement } from "../../../../../../lib/jyt-link-maker-items"
import type { AdminMakerAgreementUpdateBody } from "../validators"

export const POST = async (req: MedusaRequest<AdminMakerAgreementUpdateBody>, res: MedusaResponse) => {
  const agreement = await updateMakerAgreement(
    req.scope,
    String(req.params.id),
    String(req.params.itemId),
    req.validatedBody as AdminMakerAgreementUpdateBody
  )
  res.json({ agreement })
}
