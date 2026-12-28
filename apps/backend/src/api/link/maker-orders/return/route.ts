import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerMakerOrderDeps, makerOrderView, recordMakerOrderReturn } from "../../../../lib/jyt-link-maker-orders"
import type { LinkMakerOrderReturnBody } from "../validators"

/**
 * POST /link/maker-orders/return — #3062: the buyer returned an order the
 * maker shipped. JYT notes it on each of that order's parcels that was sent;
 * staff then settle what the return costs. Refunding the buyer is the
 * seller's own business on their server. A repeat changes nothing.
 */
export const POST = async (req: MedusaRequest<LinkMakerOrderReturnBody>, res: MedusaResponse) => {
  const { reference_id, reason } = req.validatedBody as LinkMakerOrderReturnBody
  const caller = linkCaller(req)
  const deps = containerMakerOrderDeps(req.scope)
  const rows = await deps.orders.list({ partner_id: caller.partner_id, reference_id })
  if (!rows.length) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No maker order with that reference")
  const orders: Array<ReturnType<typeof makerOrderView> & { recorded: boolean; reason_not: string | null }> = []
  for (const row of rows) {
    if (row.status === "returned") {
      orders.push({ ...makerOrderView(row), recorded: true, reason_not: null })
    } else if (row.status !== "shipped" && row.status !== "delivered") {
      orders.push({ ...makerOrderView(row), recorded: false, reason_not: "This parcel has not been sent, so it cannot be returned." })
    } else {
      // One row each, nothing to undo: plain calls.
      const { order } = await recordMakerOrderReturn(deps, row, { kind: "buyer_return", reason: reason ?? null })
      orders.push({ ...makerOrderView(order), recorded: true, reason_not: null })
    }
  }
  res.json({ orders })
}
