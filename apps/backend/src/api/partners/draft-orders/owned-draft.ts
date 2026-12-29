import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"

import { loadPartnerDraft } from "../../../lib/partner-draft-orders"
import { getPartnerStore } from "../helpers"

/**
 * The draft in the path, proved to be in this partner's store, or 404. A
 * converted draft is an order and reads as missing here, so none of the draft
 * edit routes can touch it.
 */
export const ownedDraft = async (req: AuthenticatedMedusaRequest) => {
  const { partner, store } = await getPartnerStore(req.auth_context, req.scope)
  const draft = await loadPartnerDraft(req.scope, store.default_sales_channel_id, req.params.id, ["id", "sales_channel_id"])
  return { partner, store, orderId: draft.id as string }
}
