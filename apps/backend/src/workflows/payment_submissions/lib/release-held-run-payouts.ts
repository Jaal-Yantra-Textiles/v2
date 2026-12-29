import type { MedusaContainer } from "@medusajs/framework/types"

import { PAYMENT_SUBMISSIONS_MODULE } from "../../../modules/payment_submissions"
import { notifyMaker } from "../../production-runs/lib/run-quality-failures"
import { submitPaymentSubmissionWorkflow } from "../submit-payment-submission"
import { heldPayoutBlockFor } from "./held-payout-block"
import { formatMoney } from "../../inventory_orders/lib/order-whatsapp-text"

/**
 * #3095 — release the held part of run payouts whose hold has ended.
 *
 * Released = submitted: Draft → Pending, so it reaches staff's review queue
 * like any payout and is approved and paid the usual way. Chosen over "leave
 * it a Draft but approvable" because a Draft waits on the partner to submit
 * it, and a maker should not have to remember money that is theirs by date.
 *
 * Skipped (left for the next run): a held payout whose run still has a
 * maker-fault failure open or in rework — that failure may yet take from it.
 * Per-item: one bad payout never stops the sweep, and never vanishes either.
 */
export async function releaseHeldRunPayouts(
  container: MedusaContainer,
  now: Date = new Date()
): Promise<{ due: number; released: string[]; blocked: string[]; failed: string[] }> {
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const due = (await service.listPaymentSubmissions(
    { hold_reason: "retention", status: "Draft", held_until: { $lte: now } },
    { select: ["id", "partner_id", "total_amount", "currency", "hold_reason", "held_until", "held_for_run_id"] }
  )) as any[]

  const released: string[] = []
  const blocked: string[] = []
  const failed: string[] = []

  for (const s of due || []) {
    try {
      if (await heldPayoutBlockFor(container, s, now)) {
        blocked.push(String(s.id))
        continue
      }
      await submitPaymentSubmissionWorkflow(container).run({
        input: { submission_id: String(s.id), notes: "Released automatically: the hold ended with no quality failure open (#3095)." },
      })
      released.push(String(s.id))
      const amount = formatMoney(Number(s.total_amount), s.currency)
      await notifyMaker(container, {
        partner_id: String(s.partner_id),
        run_id: String(s.held_for_run_id),
        title: "Held payment released",
        description: `The held part of your run payout (${amount}) is released and sent for payment.`,
        key: `held_payout:${s.id}:released`,
        whatsapp: `the held part of your run payout (${amount}) is released and sent for payment.`,
      })
    } catch {
      failed.push(String(s.id))
    }
  }
  return { due: (due || []).length, released, blocked, failed }
}
