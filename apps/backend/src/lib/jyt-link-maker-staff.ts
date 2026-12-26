/**
 * #3062 — JYT staff step in on a maker order from a dedicated instance.
 *
 * A maker who does not answer must not leave a buyer waiting: staff can do,
 * in the maker's place, everything the maker can (accept, decline, book the
 * label, cancel it), and the two things only staff decide: that a parcel came
 * back, and what that return costs. Every staff action is written on the
 * order with who did it.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { listPayableDropshipShipments } from "./dropship-supplier-pay"
import {
  acceptMakerOrder,
  containerMakerOrderDeps,
  recordMakerOrderReturn,
  staffMakerOrder,
} from "./jyt-link-maker-orders"
import { listMakerOrdersForStaff } from "./jyt-link-maker-items"
import { parseMakerLabelRequest } from "./jyt-link-maker-shipments"
import { bookMakerOrderLabelWorkflow, cancelMakerOrderLabelWorkflow } from "../workflows/jyt-link/maker-label"
import { declineMakerOrderWorkflow, settleMakerOrderReturnWorkflow, adjustMakerOrderCourierWorkflow } from "../workflows/jyt-link/maker-orders"

export type StaffMakerOrderAction = {
  action: "accept" | "decline" | "book_label" | "cancel_label" | "record_return" | "settle_return" | "adjust_courier"
  amount?: number
  reason?: string | null
  carrier?: string
  weight_grams?: number
  dimensions_cm?: { length: number; width: number; height: number }
  kind?: "rto" | "buyer_return"
  return_courier?: number
  refund_maker_pay?: boolean
  note?: string | null
}

/** One action by staff on one of this seller's maker orders. Returns the order as staff see it. */
export async function actOnMakerOrderForStaff(
  container: MedusaContainer,
  sellerPartnerId: string,
  orderId: string,
  body: StaffMakerOrderAction,
  staffId: string
) {
  const deps = containerMakerOrderDeps(container)
  const row = await staffMakerOrder(deps, sellerPartnerId, orderId)
  const order = { id: row.id, partner_id: row.partner_id }
  const by = staffId || "staff"

  switch (body.action) {
    case "accept": {
      if (row.status !== "released" && row.status !== "accepted") {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only an order waiting on the maker can be accepted for them.")
      }
      // One row, nothing to undo: a plain call.
      await acceptMakerOrder(deps, row.maker_partner_id, row.id, { by })
      break
    }
    case "decline":
      await declineMakerOrderWorkflow(container).run({ input: { order, reason: String(body.reason || ""), by } })
      break
    case "book_label":
      await bookMakerOrderLabelWorkflow(container).run({
        input: { maker_partner_id: row.maker_partner_id, order_id: row.id, label: parseMakerLabelRequest(body), by },
      })
      break
    case "cancel_label":
      await cancelMakerOrderLabelWorkflow(container).run({ input: { order, by, reason: body.reason ?? null } })
      break
    case "record_return":
      // One row, nothing to undo: a plain call.
      await recordMakerOrderReturn(deps, order, { kind: body.kind === "buyer_return" ? "buyer_return" : "rto", reason: body.reason ?? null, by })
      break
    case "settle_return": {
      // Pay already sent to the maker cannot be given back to the seller from here.
      const [payable] = body.refund_maker_pay
        ? await listPayableDropshipShipments(container, row.maker_partner_id, { orderId: row.id, includePaid: true })
        : []
      await settleMakerOrderReturnWorkflow(container).run({
        input: {
          order,
          return_courier: Number(body.return_courier),
          refund_maker_pay: !!body.refund_maker_pay,
          maker_already_paid: (payable?.claimed ?? 0) > 0,
          note: body.note ?? null,
          by,
        },
      })
      break
    }
    case "adjust_courier":
      await adjustMakerOrderCourierWorkflow(container).run({
        input: { order, amount: Number(body.amount), note: String(body.note || ""), by },
      })
      break
  }
  const after = (await listMakerOrdersForStaff(container, sellerPartnerId, {})).find((o) => o.id === orderId)
  return after ?? null
}
