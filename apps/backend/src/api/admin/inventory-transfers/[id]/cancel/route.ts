/**
 * @route POST /admin/inventory-transfers/:id/cancel
 * @scope admin
 *
 * Cancel a material transfer that has not been counted in — a loan still on
 * its way, or a drafted loan return the partner will keep. Moves no stock
 * (nothing had moved) and messages nobody. A transfer already counted in is
 * refused: undoing it is a new transfer back.
 *
 * Body: { reason } — kept on the transfer's notes.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { cancelMaterialTransfer } from "../../../../../workflows/inventory-transfers/material-transfer"
import { cancelMaterialTransferSchema } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const parsed = cancelMaterialTransferSchema.safeParse(
    (req as any).validatedBody ?? req.body ?? {}
  )
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }
  const transfer = await cancelMaterialTransfer(req.scope, {
    transferId: req.params.id,
    reason: parsed.data.reason,
    actingUserId: (req as any).auth_context?.actor_id ?? null,
  })
  res.status(200).json({ material_transfer: transfer })
}
