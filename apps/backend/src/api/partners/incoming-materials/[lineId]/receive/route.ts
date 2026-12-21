/**
 * @route POST /partners/incoming-materials/:lineId/receive — the maker counts JYT fabric in (#2990)
 * @scope partner (the maker the fabric was sent to)
 *
 * The count posts the stock at the maker's warehouse (only a receiver's count
 * does). Short or damaged fabric lowers the producer's bill line to what was
 * accepted and leaves the difference open for JYT. A maker job that was
 * waiting for this fabric is then sent.
 *
 * Someone else's delivery reads exactly like a missing one (404).
 *
 * Success: 200 -> { line_id, accepted_quantity, shortfall_quantity, started_job_ids }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { applyMaterialReceipt, billsWithWaitingJobs } from "../../../../../lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../../../../../modules/inventory_orders"
import { startBillJobs } from "../../../../../workflows/design-inquiries/start-estimate-job"
import { getPartnerFromAuthContext } from "../../../helpers"
import type { PartnerReceiveIncomingMaterialReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<PartnerReceiveIncomingMaterialReq>, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const svc: any = req.scope.resolve(ORDER_INVENTORY_MODULE)
  const [line] = await svc.listPurchaseBillMaterials({ id: req.params.lineId, maker_partner_id: partner.id }, { take: 1 })
  if (!line || !line.transfer_id) {
    return res.status(404).json({ message: `Incoming material ${req.params.lineId} not found` })
  }
  const body = req.validatedBody
  const out = await applyMaterialReceipt(req.scope, {
    line_id: line.id,
    counted: body.counted,
    damaged: body.damaged ?? 0,
    photos: body.photos,
    notes: body.notes ?? null,
    by: partner.id,
    by_type: "partner",
  })

  const started: string[] = []
  for (const billId of await billsWithWaitingJobs(req.scope, out.design_id)) {
    started.push(...(await startBillJobs(req.scope, billId)))
  }
  // No money in the answer: the maker sees quantities only.
  res.json({
    line_id: out.line_id,
    accepted_quantity: out.accepted_quantity,
    shortfall_quantity: out.shortfall_quantity,
    started_job_ids: started,
  })
}
