/**
 * @route POST /admin/inventory-transfers/:id/receive
 * @scope admin
 *
 * #2144 — somebody at the far end counted the material, so move the stock.
 *
 * Receipt and posting happen together here. On a run's output they are held
 * apart, because the approval that accepts the partner's claim can arrive
 * later; material has no such claim and no approval, so separating them would
 * only strand stock at an origin it has physically left.
 *
 * Body is optional: omit it and the quantity that was sent is accepted, which
 * is the ordinary case. Success: 200 -> the move that was made, or the reason
 * none was.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { JYT_MATERIAL_TRANSFER_KEY, applyMaterialReceipt, billsWithWaitingJobs } from "../../../../../lib/jyt-materials"
import { FULLFILLED_ORDERS_MODULE } from "../../../../../modules/fullfilled_orders"
import { startBillJobs } from "../../../../../workflows/design-inquiries/start-estimate-job"
import { receiveMaterialTransfer } from "../../../../../workflows/inventory-transfers/material-transfer"
import { receiveMaterialTransferSchema } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const parsed = receiveMaterialTransferSchema.safeParse(
    (req as any).validatedBody ?? req.body ?? {}
  )
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }

  // #2990 — a transfer carrying a producer's JYT fabric is counted in through
  // its bill line, so the hold follows the fabric and the bill follows the count.
  const transfers: any = req.scope.resolve(FULLFILLED_ORDERS_MODULE)
  const [transfer] = await transfers.listGoodsTransfers({ id: req.params.id }, { take: 1 })
  const lineId = transfer?.metadata?.[JYT_MATERIAL_TRANSFER_KEY]
  if (lineId && transfer.status !== "delivered" && transfer.status !== "cancelled") {
    const out = await applyMaterialReceipt(req.scope, {
      line_id: lineId,
      counted: parsed.data.received_quantity ?? Number(transfer.quantity ?? 0),
      notes: parsed.data.notes ?? null,
      by: (req as any).auth_context?.actor_id ?? null,
      by_type: "admin",
    })
    for (const billId of await billsWithWaitingJobs(req.scope, out.design_id)) {
      await startBillJobs(req.scope, billId)
    }
    return res.status(200).json({
      transfer_id: req.params.id,
      moved: (parsed.data.received_quantity ?? Number(transfer.quantity ?? 0)) > 0,
      quantity: Math.min(Number(transfer.quantity ?? 0), parsed.data.received_quantity ?? Number(transfer.quantity ?? 0)),
      inventory_item_id: transfer.inventory_item_id ?? null,
      from_location_id: transfer.from_location_id,
      to_location_id: transfer.to_location_id ?? undefined,
      shortfall: out.shortfall_quantity,
      jyt_material_line_id: lineId,
    })
  }

  const result = await receiveMaterialTransfer(req.scope, {
    transferId: req.params.id,
    receivedQuantity: parsed.data.received_quantity ?? null,
    notes: parsed.data.notes ?? null,
    actingUserId: (req as any).auth_context?.actor_id ?? null,
  })

  res.status(200).json(result)
}
