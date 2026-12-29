import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { convertDraftOrderWorkflow } from "@medusajs/medusa/core-flows"

import { loadPartnerDraft } from "../../../../../lib/partner-draft-orders"
import { ownedDraft } from "../../owned-draft"

/**
 * Medusa's name and response for turning a draft into an order. The phone apps
 * use `/convert`, which does the same and answers with a shorter body.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { orderId, store } = await ownedDraft(req)
  const draft = await loadPartnerDraft(req.scope, store.default_sales_channel_id, orderId)
  if (!(draft.items ?? []).length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Add at least one item before turning this into an order.")
  }
  await convertDraftOrderWorkflow(req.scope).run({ input: { id: orderId } })
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "orders", filters: { id: orderId }, fields: req.queryConfig.fields })
  res.status(200).json({ order: data[0] })
}
