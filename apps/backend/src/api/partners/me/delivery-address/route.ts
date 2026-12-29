/**
 * GET  /partners/me/delivery-address: where makers send this partner's pieces.
 * POST /partners/me/delivery-address: add the first one.
 *
 * Answered by JYT for a partner on a dedicated server; 404 for anyone else.
 * The partner comes from the sign-in. Rules: src/lib/partner-delivery-address.ts.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { addDeliveryAddress, listDeliveryAddresses, type DeliveryAddressInput } from "../../../../lib/partner-delivery-address"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ delivery_addresses: await listDeliveryAddresses(req.scope, req.auth_context.actor_id) })
}

export const POST = async (req: AuthenticatedMedusaRequest<DeliveryAddressInput>, res: MedusaResponse) => {
  res.status(201).json({ delivery_addresses: await addDeliveryAddress(req.scope, req.auth_context.actor_id, req.validatedBody) })
}
