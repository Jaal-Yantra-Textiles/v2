/**
 * @route POST /admin/inventory-transfers/:id/book-courier
 * @scope admin
 *
 * Book a carrier (Delhivery, Shiprocket) for a material transfer that is
 * already recorded. Orders a real, billable pickup. The AWB lands on an
 * `inventory_shipment` row, so the carrier's tracking reaches it.
 *
 * Body: { carrier, weight_grams?, dimensions_cm?, declared_unit_value?,
 *         auto_receive_on_delivery? (default true) }
 * Success: 200 -> { transfer_id, carrier, awb, tracking_url, label_url, ... }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { actorEmail } from "../../../../../lib/actor-email"
import { bookMaterialTransferCourier } from "../../../../../workflows/inventory-transfers/book-material-transfer-courier"
import { bookMaterialTransferCourierSchema } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const parsed = bookMaterialTransferCourierSchema.safeParse(
    (req as any).validatedBody ?? req.body ?? {}
  )
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }
  const result = await bookMaterialTransferCourier(req.scope, {
    transferId: req.params.id,
    carrier: parsed.data.carrier,
    weightGrams: parsed.data.weight_grams,
    dimensionsCm: (parsed.data.dimensions_cm as any) ?? null,
    declaredUnitValue: parsed.data.declared_unit_value,
    pickupDate: parsed.data.pickup_date,
    actingEmail: await actorEmail(req),
    autoReceiveOnDelivery: parsed.data.auto_receive_on_delivery,
  })
  res.status(200).json(result)
}
