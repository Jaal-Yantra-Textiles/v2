import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { PARTNER_BILLING_MODULE } from "../../../../modules/partner_billing"
import { planShippingReversal, readShippingCharges } from "../../../../modules/partner_billing/shipping-ledger"
import type { MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * Take ONE courier charge off a partner's fee when its waybill was voided
 * OUTSIDE our cancel route (straight at the carrier).
 *
 * The cancel route reverses freight itself, but it voids whichever carrier the
 * fulfilment currently shows. On GOF #189 (2026-12-15) the fulfilment booked
 * Delhivery 41712510000195 by itself, then DTDC was booked on top, so the
 * fulfilment showed DTDC. The Delhivery waybill was cancelled directly at
 * Delhivery, and its ₹68.94 stayed on GOF's fee.
 *
 * Matched by order + fulfillment AND the charge's own AWB, so it can never take
 * off a different box's freight. Uses the same ledger planner as the cancel
 * route (keeps an audit line in `shipping_reversals`). Idempotent: a second run
 * finds no matching line and changes nothing.
 */
const paramsSchema = z.object({
  order_id: z.string().min(1),
  fulfillment_id: z.string().min(1),
  awb: z.string().min(1),
  reason: z.string().min(1),
})

export const reverseVoidedShippingChargeJob: MaintenanceJob = {
  id: "reverse-voided-shipping-charge",
  label: "Reverse a courier charge whose waybill was voided at the carrier",
  description:
    "Removes ONE platform-shipping charge from a partner fee: the line for this order + fulfillment whose AWB matches. Use when the waybill was cancelled directly at the carrier, so our cancel route never reversed it. Keeps an audit line in metadata.shipping_reversals. Preview first.",
  params: [
    { name: "order_id", type: "string", required: true, description: "Order id (order_…)" },
    { name: "fulfillment_id", type: "string", required: true, description: "Fulfillment the charge was booked on (ful_…)" },
    { name: "awb", type: "string", required: true, description: "The voided waybill; must equal the charge's AWB" },
    { name: "reason", type: "string", required: true, description: "Why, in plain words (kept on the audit line)" },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const { order_id, fulfillment_id, awb, reason } = paramsSchema.parse(params)
    const billing: any = container.resolve(PARTNER_BILLING_MODULE)

    const fee = await billing.findFeeForOrder(order_id)
    if (!fee) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `No partner fee for order ${order_id}`)
    }
    const line = readShippingCharges(fee).find(
      (c: any) => c.fulfillment_id === fulfillment_id && String(c.awb || "") === awb
    )
    if (!line) {
      return {
        job_id: reverseVoidedShippingChargeJob.id,
        dry_run,
        applied: false,
        summary: `Nothing to reverse: no charge on fee ${fee.id} for fulfillment ${fulfillment_id} with AWB ${awb}`,
        changes: [],
      }
    }

    const planned = planShippingReversal(fee, {
      fulfillment_id,
      awb,
      reason,
      reversed_by: "maintenance:reverse-voided-shipping-charge",
      reversed_at: new Date().toISOString(),
    })
    if (!planned) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Ledger planner found nothing to reverse")
    }

    const change = {
      entity: "partner_fee",
      id: fee.id,
      field: "shipping_amount",
      before: Number(fee.shipping_amount ?? 0),
      after: Number(planned.update.shipping_amount ?? 0),
      note: `${line.carrier} ${line.amount} ${line.currency_code} on AWB ${awb} (order ${order_id}): ${reason}`,
    }
    if (!dry_run) {
      await billing.updatePartnerFees([planned.update])
    }
    return {
      job_id: reverseVoidedShippingChargeJob.id,
      dry_run,
      applied: !dry_run,
      summary: `${dry_run ? "Would reverse" : "Reversed"} ${line.carrier} ${line.amount} ${line.currency_code} (AWB ${awb}) on fee ${fee.id}`,
      changes: [change],
    }
  },
}
