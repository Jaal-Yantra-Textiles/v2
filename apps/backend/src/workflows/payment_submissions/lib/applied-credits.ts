import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import PartnerCreditLink from "../../../links/partner-credit-link"
import { appliedCreditsFor } from "../../../modules/internal_payments/lib/apply-credit"
import { PAYMENT_REPORTS_MODULE } from "../../../modules/payment_reports"

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * #3095 — what a payout's applied credits take off it. A credit records money
 * the partner already holds (or owes back), so a payout it is applied to pays
 * `total − applied credits`, never the full total.
 *
 * Read through the partner link (a credit has no partner column), never by id.
 */
export const appliedCreditTotal = async (
  container: MedusaContainer,
  partnerId: string | null | undefined,
  submissionId: string
): Promise<number> => {
  if (!partnerId) return 0
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: PartnerCreditLink.entryPoint,
    fields: ["partner_credit.*"],
    filters: { partner_id: partnerId },
  })
  const credits = ((data || []) as any[]).map((r) => r?.partner_credit).filter(Boolean)
  return appliedCreditsFor(submissionId, credits).total
}

/** What a payout pays: its total less what applied credits already discharged, never below 0. */
export const netPayoutAmount = (total: number | string | null | undefined, credited: number) =>
  round2(Math.max(0, (Number(total) || 0) - (Number(credited) || 0)))

/**
 * A credit applied AFTER approval: approval already wrote the figure to pay on
 * the payout's reconciliation, so lower that figure by the credit (only while
 * it is unsettled — a settled one means the money moved, and the apply route
 * refuses a Paid payout anyway).
 */
export const lowerUnsettledReconciliation = async (
  container: MedusaContainer,
  submissionId: string,
  by: number
): Promise<{ id: string; expected_amount: number; actual_amount: number } | null> => {
  if (!(by > 0)) return null
  const reports: any = container.resolve(PAYMENT_REPORTS_MODULE)
  const rows = (await reports.listPaymentReconciliations({
    reference_type: "payment_submission",
    reference_id: submissionId,
  })) as any[]
  const open = (rows || []).filter((r) => String(r.status) !== "Settled" && String(r.status) !== "Waived")
  if (open.length !== 1) return null
  const rec = open[0]
  const expected = round2(Math.max(0, Number(rec.expected_amount) - by))
  const actual = round2(Math.max(0, Number(rec.actual_amount ?? rec.expected_amount) - by))
  const discrepancy = round2(actual - expected)
  await reports.updatePaymentReconciliations({
    id: rec.id,
    expected_amount: expected,
    actual_amount: actual,
    discrepancy,
    status: Math.abs(discrepancy) < 0.01 ? "Matched" : "Discrepant",
  })
  return { id: String(rec.id), expected_amount: expected, actual_amount: actual }
}
