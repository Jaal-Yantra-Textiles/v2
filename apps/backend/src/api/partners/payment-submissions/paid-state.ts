import type { MedusaContainer } from "@medusajs/framework/types"

import { readPartnerLedger } from "../../admin/payments/partners/[id]/ledger/read-ledger"

/**
 * Whether the money on each payout has actually reached the partner, for the
 * partner app.
 *
 * `status` alone cannot say it. Money paid OUTSIDE the system is LINKED to its
 * payout (link_payment_to_payout) and the payout is deliberately never
 * settled, because settling records the money a second time and WhatsApps the
 * partner. Those payouts stay `Pending` or `Draft` forever, fully paid. The
 * partner app showed them as pending money (Shramdaan, 2026-12-08: ₹85,931
 * across two payouts, owed ₹0).
 *
 * This reads the same ledger "Who to pay" reads and adds two read-only fields;
 * it never changes a status.
 *
 *   paid_amount  = what payments and credits have covered (capped at the payout)
 *   paid_in_full = `Paid`, or covered to within ₹1 (the #2815 rounding rule)
 */

type LedgerPayoutEntry = {
  kind?: string
  submission_id?: string
  settled_amount?: number | null
  credited_amount?: number | null
}

const SUB_RUPEE = 1

export const paidStateFor = (
  submission: { status?: string | null; total_amount?: unknown },
  entry: LedgerPayoutEntry | undefined
): { paid_amount: number; paid_in_full: boolean } => {
  const amount = Number(submission.total_amount ?? 0) || 0
  if (submission.status === "Paid") return { paid_amount: amount, paid_in_full: true }
  if (submission.status === "Rejected") return { paid_amount: 0, paid_in_full: false }
  const covered =
    (Number(entry?.settled_amount ?? 0) || 0) + (Number(entry?.credited_amount ?? 0) || 0)
  const paid_amount = Math.min(covered, amount)
  return {
    paid_amount,
    paid_in_full: amount > 0 && amount - covered < SUB_RUPEE,
  }
}

/**
 * Add `paid_amount` / `paid_in_full` to each submission from the partner's
 * ledger. If the ledger cannot be read, the submissions go back unchanged: the
 * app then shows the stored status, as it did before.
 */
export const withPaidState = async <T extends { id: string; status?: string | null }>(
  container: MedusaContainer,
  partnerId: string,
  submissions: T[]
): Promise<Array<T & { paid_amount?: number; paid_in_full?: boolean }>> => {
  if (!submissions.length) return submissions
  let entries: LedgerPayoutEntry[]
  try {
    const ledger: any = await readPartnerLedger(container, partnerId)
    entries = Array.isArray(ledger?.entries) ? ledger.entries : []
  } catch {
    return submissions
  }
  const bySubmission = new Map<string, LedgerPayoutEntry>()
  for (const e of entries) {
    if (e.kind === "payout" && e.submission_id) bySubmission.set(e.submission_id, e)
  }
  return submissions.map((s) => ({ ...s, ...paidStateFor(s as any, bySubmission.get(s.id)) }))
}
