import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { emailBuyerDropshipPreparing } from "../../../../lib/dropship-buyer-email"

import type { MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * #2732 — (re)send the "your maker is preparing your order" mail to the buyer
 * of a drop-ship order: maker, courier, AWB and tracking link.
 *
 * The mail fires by itself when the maker books the label. This job is for
 * orders whose label was booked before that existed (order #5024, 2026-12-07),
 * or a buyer who says they never got it. It reads the order's CURRENT waybill.
 *
 * Keyed per order AND waybill: running it twice for the same waybill sends
 * once. ⚠️ SENDING IS NOT REVERSIBLE — the dry run (default) reports the
 * recipient, the subject and the AWB first.
 */

const paramsSchema = z.object({ order_id: z.string().min(1) })

export const sendDropshipPreparingEmailJob: MaintenanceJob = {
  id: "send-dropship-preparing-email",
  label: "Email a drop-ship buyer who is preparing their order, with the AWB (#2732)",
  description:
    "Send the buyer of a drop-ship order the 'being prepared' mail: the maker's name and town, the items, the courier and the AWB with a tracking link. Fires by itself when the maker books the label; use this for orders booked before that, or to resend. One mail per order and waybill. Dry-run reports the recipient, subject and AWB; SENDING IS NOT REVERSIBLE.",
  params: [
    {
      name: "order_id",
      type: "string",
      required: true,
      description: "The drop-ship order, e.g. 'order_...'.",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params)
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ")
      )
    }
    const { order_id } = parsed.data

    const preview = await emailBuyerDropshipPreparing(container, order_id, { dryRun: true })
    if (!preview.to || !preview.awb) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Nothing to send for ${order_id}: ${preview.reason || "unknown"}`
      )
    }
    const change = {
      entity: "email",
      id: order_id,
      field: "order-dropship-preparing",
      before: "not sent",
      after: `to ${preview.to} · "${preview.subject}" · AWB ${preview.awb}`,
    }
    if (dry_run) {
      return {
        job_id: "send-dropship-preparing-email",
        dry_run,
        applied: false,
        summary: `Would email ${preview.to}: "${preview.subject}" with AWB ${preview.awb}`,
        changes: [change],
      }
    }

    const sent = await emailBuyerDropshipPreparing(container, order_id)
    if (!sent.sent) {
      throw new MedusaError(
        MedusaError.Types.UNEXPECTED_STATE,
        `Could not email the buyer of ${order_id}: ${sent.reason || "unknown"}`
      )
    }
    return {
      job_id: "send-dropship-preparing-email",
      dry_run,
      applied: true,
      summary: `Emailed ${sent.to}: "${sent.subject}" with AWB ${sent.awb}`,
      changes: [{ ...change, after: `sent ${change.after}` }],
    }
  },
}
