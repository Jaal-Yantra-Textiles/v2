/** POST /partners/me/delivery-address/:id: change one of your own. See ../route.ts. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { changeDeliveryAddress, type DeliveryAddressInput } from "../../../../../lib/partner-delivery-address"

export const POST = async (req: AuthenticatedMedusaRequest<DeliveryAddressInput>, res: MedusaResponse) => {
  res.json({
    delivery_addresses: await changeDeliveryAddress(req.scope, req.auth_context.actor_id, req.params.id, req.validatedBody),
  })
}
