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
import { readPartnerLedger } from "../ledger/read-ledger"
import { foldPartnerPaymentSummary } from "./fold-summary"

export const readPartnerPaymentSummary = async (container: any, partnerId: string) => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "name"],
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

  const orders = await listPayableInventoryOrders(container, partnerId)

  const summary = foldPartnerPaymentSummary({
    payouts,
    items: (items as any[]).map((i) => ({ ...i, amount: i.amount })),
    orders: orders as any[],
    unallocated: ledger.totals?.unallocated,
    ledger_outstanding: ledger.totals?.outstanding,
  })

  return {
    partner: { id: partner.id, name: partner.name },
    currency: ledger.totals?.currency ?? null,
    ...summary,
  }
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { id } = req.params
  res.json(await readPartnerPaymentSummary(req.scope, id))
}
