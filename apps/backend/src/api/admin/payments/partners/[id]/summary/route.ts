/**
 * @route GET /admin/payments/partners/:id/summary
 *
 * Paid / unpaid per inventory order and per work line for one partner, with
 * totals — see ./fold-summary.ts for the rules. Built ONLY from the two readers
 * that already decide money elsewhere (the ledger and the payable-orders
 * route), so this screen cannot disagree with either.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PAYMENT_SUBMISSIONS_MODULE } from "../../../../../../modules/payment_submissions"
import { listPayableInventoryOrders } from "../../../../../../workflows/payment_submissions/lib/payable-inventory-orders"
import { listPayableRuns } from "../../../../../../workflows/payment_submissions/lib/payable-runs"
import { defaultRunLineAmount } from "../../../../../../workflows/payment_submissions/lib/run-line-pricing"
import { summarizePartnerOwed } from "../../../../payment-submissions/partners-owed/summarize"
import { readPartnerLedger } from "../ledger/read-ledger"
import { foldPartnerPaymentSummary } from "./fold-summary"

export const readPartnerPaymentSummary = async (container: any, partnerId: string) => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "handle", "status"],
    filters: { id: partnerId },
  })
  const partner = partners?.[0]
  if (!partner) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Partner ${partnerId} not found`)
  }

  const ledger: any = await readPartnerLedger(container, partnerId)
  const payouts = (ledger.entries || [])
    .filter((e: any) => e.kind === "payout")
    .map((e: any) => ({
      submission_id: e.submission_id,
      status: e.status,
      amount: e.amount,
      settled_amount: e.settled_amount,
      credited_amount: e.credited_amount,
    }))

  const submissionsService: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const items = payouts.length
    ? await submissionsService.listPaymentSubmissionItems({
        submission_id: payouts.map((p: any) => p.submission_id),
      })
    : []

  const [orders, runs] = await Promise.all([
    listPayableInventoryOrders(container, partnerId),
    listPayableRuns(container, partnerId),
  ])

  /**
   * Finished runs no payout bills yet — the SAME selection and price "Who to
   * pay" uses (partners-owed/summarize.ts): billing_status clear / partly
   * billed, priced by defaultRunLineAmount. Runs to check and work with no
   * price stay OUT of owed, reported as flags beside it.
   */
  const unbilled_runs = ((runs as any).payable_runs || [])
    .filter((r: any) => ["clear", "partly_billed"].includes(String(r?.billing_status || "")))
    .map((r: any) => ({
      run_id: String(r.run_id),
      label: r.design_name ? `${r.design_name} (run …${String(r.run_id).slice(-6)})` : `Run …${String(r.run_id).slice(-6)}`,
      amount: defaultRunLineAmount(r),
      completed_at: r.completed_at ?? null,
    }))

  /** "Who to pay"'s own row for this partner, so the two screens can be compared. */
  const whoToPay = summarizePartnerOwed({
    partner,
    runs: runs as any,
    inventoryOrders: orders as any[],
    ledger,
  })

  const summary = foldPartnerPaymentSummary({
    payouts,
    items: (items as any[]).map((i) => ({ ...i, amount: i.amount })),
    orders: orders as any[],
    unbilled_runs,
    unallocated: ledger.totals?.unallocated,
    ledger_outstanding: ledger.totals?.outstanding,
  })

  return {
    partner: { id: partner.id, name: partner.name },
    currency: ledger.totals?.currency ?? null,
    ...summary,
    /** Every payment to the partner with the bills it paid (from the ledger). */
    payments: ledger.payments ?? [],
    /** Shown beside owed, never inside it — the same flags as "Who to pay". */
    flags: {
      check_first_count: whoToPay.check_first_count,
      check_first_amount: whoToPay.check_first_amount,
      needs_price_count: whoToPay.needs_price_count,
      goods_possibly_prepaid_count: whoToPay.goods_possibly_prepaid_count,
    },
    who_to_pay_total: whoToPay.total_owed,
  }
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { id } = req.params
  res.json(await readPartnerPaymentSummary(req.scope, id))
}
