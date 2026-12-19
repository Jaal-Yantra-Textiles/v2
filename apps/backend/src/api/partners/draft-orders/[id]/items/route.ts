import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getPartnerStore } from "../../../helpers"
import {
  editDraftLines,
  loadPartnerDraft,
  resolveDraftStoreContext,
} from "../../../../../lib/partner-draft-orders"

/**
 * POST /partners/draft-orders/:id/items — add lines (from the catalogue or a
 * product made on the way) and change or remove existing ones (quantity 0),
 * in one edit. Prices typed here apply to this order only.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner, store } = await getPartnerStore(req.auth_context, req.scope)
  const draft = await loadPartnerDraft(req.scope, store.default_sales_channel_id, req.params.id)
  const ctx = await resolveDraftStoreContext(req.scope, store)

  const { created_product_ids } = await editDraftLines(req.scope, {
    draft,
    ctx,
    partnerId: partner.id,
    actorId: req.auth_context.actor_id,
    edits: req.validatedBody as any,
  })

  const fresh = await loadPartnerDraft(req.scope, store.default_sales_channel_id, draft.id)
  res.json({ draft_order: fresh, created_product_ids })
}
