/**
 * @route POST /partners/production-runs/:id/stage/receive-material — #2935 S3:
 *   the maker counts in material the producer sent for this job. The stock
 *   moves to the maker's warehouse and is set aside for this run.
 * @scope partner (this run's maker, or the producer who sent it)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { FULLFILLED_ORDERS_MODULE } from "../../../../../../modules/fullfilled_orders"
import { receiveMaterialTransfer } from "../../../../../../workflows/inventory-transfers/material-transfer"
import { loadStageRunForPartner } from "../helpers"

const ReceiveMaterialSchema = z.object({
  transfer_id: z.string().min(1),
  received_quantity: z.number().min(0).optional(),
  notes: z.string().max(2000).optional(),
})

export const POST = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const { run, partnerId } = await loadStageRunForPartner(req, req.params.id)

  const parsed = ReceiveMaterialSchema.safeParse((req as any).validatedBody || req.body || {})
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }
  const body = parsed.data

  const service: any = req.scope.resolve(FULLFILLED_ORDERS_MODULE)
  const [transfer] = await service.listGoodsTransfers({ id: body.transfer_id }, { take: 1 })
  if (!transfer || transfer.for_production_run_id !== run.id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `No material ${body.transfer_id} is coming to this job`)
  }

  const received = await receiveMaterialTransfer(req.scope, {
    transferId: transfer.id,
    receivedQuantity: body.received_quantity ?? null,
    notes: body.notes ?? null,
    actingUserId: partnerId,
  })
  res.json({ received })
}
