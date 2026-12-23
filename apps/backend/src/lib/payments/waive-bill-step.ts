import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { nextBillStatus, nextBillStep } from "../../modules/inventory_orders/lib/purchase-bill"
import { balanceHeldForQualityCheck } from "../../modules/inventory_orders/lib/purchase-bill-job"
import { startBillJobs } from "../../workflows/design-inquiries/start-estimate-job"
import { cancelOpenBillPayment } from "./cancel-open-bill-payment"
import { activatePaidBillMaterials, sendBillOrdersToSuppliers } from "./purchase-bill-payu"

/**
 * Founder, 2026-12-23 — JYT lets a producer's bill step go without money.
 *
 * "Keep the ledger, mark it waived": the bill, its lines and its total stay
 * exactly as they are. The step that was due (deposit, balance or the full
 * amount) is written as ONE payment row with status `waived`, who did it and
 * why. From there the bill moves exactly as if PayU had confirmed that step:
 * purchases go to their suppliers, JYT material becomes the producer's, and
 * a maker's job goes out.
 *
 * 🔴 No money came in. A waived amount is never money we hold, so it can
 * never come back as a refund (`billRefundDue`). The MAKER is still paid in
 * full by JYT for the work: waiving is JYT's cost, which is why this is an
 * admin action with a reason and never something a partner can do.
 *
 * The balance of a maker's job still waits for the producer's quality check,
 * the same as a paid one.
 */
export const NOTHING_TO_WAIVE = "Nothing is owed on this bill, so there is nothing to waive."
export const WAIVE_HELD_FOR_QUALITY_CHECK =
  "The balance waits for the producer's quality check of the maker's work. Waive it after the check."

export type WaiveBillStepResult = {
  preview: boolean
  bill_id: string
  step: { kind: string; amount: number }
  /** The open PayU link this replaces, switched off so it cannot be paid as well. */
  cancelled_link: { payment_id: string; link_deactivated: boolean } | null
  payment_id: string | null
  sent_order_ids: string[]
  started_job_ids: string[]
}

export async function waiveNextBillStep(
  container: any,
  input: { bill_id: string; reason: string; by: string | null; preview?: boolean }
): Promise<WaiveBillStepResult> {
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const bill = await svc
    .retrievePurchaseBill(input.bill_id, { relations: ["payments", "adjustments", "jobs"] })
    .catch(() => null)
  if (!bill) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bill not found")
  if (bill.status === "cancelled") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bill is cancelled.")
  }
  const payments = (bill.payments ?? []).filter((p: any) => !p.deleted_at)
  const step = nextBillStep(bill, payments, bill.adjustments ?? [])
  if (!step) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOTHING_TO_WAIVE)
  if (step.kind === "balance" && balanceHeldForQualityCheck(bill.jobs ?? [])) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, WAIVE_HELD_FOR_QUALITY_CHECK)
  }

  const base = { bill_id: bill.id as string, step: { kind: step.kind as string, amount: step.amount } }
  if (input.preview) {
    const open = payments.find((p: any) => p.status === "pending")
    return {
      ...base,
      preview: true,
      cancelled_link: open ? { payment_id: open.id, link_deactivated: false } : null,
      payment_id: null,
      sent_order_ids: [],
      started_job_ids: [],
    }
  }

  // The open link asks for the same money: switch it off first. If PayU took
  // money on it anyway, the webhook records it and it shows as refund due.
  const cancelled = await cancelOpenBillPayment(container, bill.id, `waived: ${input.reason}`)

  // 🔴 One waiver per step, even on a double click: the row is only written
  // while the bill still owes exactly this step (re-read under a lock).
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const paymentId: string | null = await pg.transaction(async (trx: any) => {
    await trx.raw(`select pg_advisory_xact_lock(hashtext(?))`, [`waive-bill-step:${bill.id}`])
    const fresh = await svc.retrievePurchaseBill(bill.id, { relations: ["payments", "adjustments"] })
    const again = nextBillStep(fresh, (fresh.payments ?? []).filter((p: any) => !p.deleted_at), fresh.adjustments ?? [])
    if (!again || again.kind !== step.kind || again.amount !== step.amount) return null
    const row = await svc.createPurchaseBillPayments({
      bill_id: bill.id,
      kind: step.kind,
      amount: step.amount,
      status: "waived",
      waived_at: new Date(),
      waived_by: input.by,
      waived_reason: input.reason,
    })
    return row.id as string
  })
  if (!paymentId) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bill changed just now. Look at it again before waiving.")
  }

  const after = await svc.retrievePurchaseBill(bill.id, { relations: ["payments", "adjustments"] })
  await svc.updatePurchaseBills({ id: bill.id, status: nextBillStatus(after, after.payments ?? [], after.adjustments ?? []) })
  logger?.info?.(
    `[purchase-bill] bill=${bill.id} ${step.kind} of ${step.amount} WAIVED by ${input.by ?? "unknown"}: ${input.reason}`
  )

  // From here it is the same road a confirmed payment takes.
  const sent = await sendBillOrdersToSuppliers(container, bill.id)
  await activatePaidBillMaterials(container, bill.id)
  const started = await startBillJobs(container, bill.id)
  return {
    ...base,
    preview: false,
    cancelled_link: cancelled,
    payment_id: paymentId,
    sent_order_ids: sent,
    started_job_ids: started,
  }
}
