import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { convertDraftOrderWorkflow } from "@medusajs/medusa/core-flows"

import { getPartnerStore } from "../../../helpers"
import { loadPartnerDraft } from "../../../../../lib/partner-draft-orders"

/**
 * POST /partners/draft-orders/:id/convert — the draft becomes a real order
 * (stock is reserved for tracked products). Nothing is paid yet: take payment
 * with /partners/orders/:id/payment-link or /mark-paid, then ship it through
 * the order's fulfilment routes.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { store } = await getPartnerStore(req.auth_context, req.scope)
  const draft = await loadPartnerDraft(req.scope, store.default_sales_channel_id, req.params.id)
  if (!(draft.items ?? []).length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Add at least one item before turning this into an order.")
  }
  const { result } = await convertDraftOrderWorkflow(req.scope).run({ input: { id: draft.id } })
  res.json({ order: { id: (result as any).id, display_id: (result as any).display_id, status: (result as any).status } })
}
