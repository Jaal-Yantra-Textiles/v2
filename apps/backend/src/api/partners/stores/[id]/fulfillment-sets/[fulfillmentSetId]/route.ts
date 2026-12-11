import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deleteFulfillmentSetsWorkflow } from "@medusajs/medusa/core-flows"
import { assertStoreOwnsShippingTarget, validatePartnerStoreAccess } from "../../../../helpers"

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )

  const { fulfillmentSetId } = req.params
  // The set must sit at one of THIS store's locations — otherwise any partner
  // could delete another partner's (or the house's) fulfillment set by id.
  await assertStoreOwnsShippingTarget(store, { fulfillmentSetId }, req.scope)

  await deleteFulfillmentSetsWorkflow(req.scope).run({ input: { ids: [fulfillmentSetId] } })

  res.json({
    id: fulfillmentSetId,
    object: "fulfillment_set",
    deleted: true,
  })
}
