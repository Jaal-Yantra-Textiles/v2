/**
 * Fold everything a partner has been paid, or is owed, into ONE ledger (#1612).
 *
 * 🔴 There are two records of money for a partner and there is no longer a
 * surface that shows both. Since #1638 approval no longer writes an
 * `internal_payments` row, so a payout lives only as a payment SUBMISSION,
 * while the 31 historical rows written before that live only as
 * `internal_payments`. The partner page rendered them as two adjacent panels,
 * which meant the "Payments" panel silently became a history list — the #1621
 * shape, where a surface that can no longer see the current data reads as
 * *there is none* rather than *I cannot see it*.
 *
 * The two sources are NOT migrated into one another: the historical rows stay
 * as they are (founder's call). They are interleaved, and every entry says
 * which kind it is.
 *
 * PURE, so the arithmetic that answers "have we settled with them" can be
 * tested without a database behind it.
 */

import { appliedCreditsFor } from "../../../../../../modules/internal_payments/lib/apply-credit"

export type CreditLike = {
  id?: string
  amount?: number | string | null
  status?: string | null
  currency_code?: string | null
  reason?: string | null
  applied_to_submission_id?: string | null
  applied_at?: string | Date | null
}

export type SubmissionLike = {
  id: string
  status?: string | null
  total_amount?: number | string | null
  currency?: string | null
  submitted_at?: string | Date | null
  reviewed_at?: string | Date | null
  paid_at?: string | Date | null
  created_at?: string | Date | null
  notes?: string | null
}

export type SubmissionItemLike = {
  id: string
  submission_id?: string | null
  source_type?: string | null
  design_id?: string | null
  design_name?: string | null
  task_id?: string | null
  task_name?: string | null
  inventory_order_id?: string | null
  inventory_order_name?: string | null
  order_id?: string | null
  production_run_ids?: string[] | null
}

export type PaymentLike = {
  id: string
  amount?: number | string | null
  status?: string | null
  payment_type?: string | null
  payment_date?: string | Date | null
  created_at?: string | Date | null
  paid_to?: any
  attachments?: any[] | null
  metadata?: any
  /**
   * The inventory order this payment was recorded against, when it was reached
   * through the order rather than through the partner (#1710).
   *
   * 🔴 The whole defect. `POST /partners/inventory-orders/:id/submit-payment`
   * writes ONLY the order link, so two Completed INR 10,000 payments were
   * invisible to a ledger that reads exclusively through the partner link —
   * `recorded: 0` beside `outstanding: 28,200` on the very order they paid.
   * Reading both homes needs no backfill, so historical rows are covered too.
   */
  inventory_order_id?: string | null
  inventory_order_name?: string | null
  /** The payout this payment settles, via the direct link (#1710). */
  submission_id?: string | null
  /**
   * EVERY payout this payment is linked to (#1712 defect 2).
   *
   * 🔴 `submission_id` is one field, and `mergePaymentSources` fills an absent
   * field once — so a payment a human linked to TWO payouts arrived carrying
   * only the first, and the second read as unsettled with nothing saying why.
   * Measured: two payouts of 10,000 with one 10,000 payment linked to both gave
   * `settled: 10000` and `settled: 0`, and `outstanding: 10000` on money that
   * had already moved. An overstated `outstanding` is the direction that gets a
   * partner paid twice.
   *
   * ⚠️ The recorded defect said `paid` DOUBLE-counts such a payment. It does
   * not — the merge dropped the second link before any arithmetic saw it. The
   * risk was real but the mechanism was the opposite one, and the fix has to
   * close both: see the allocation below.
   */
  submission_ids?: string[] | null
}

/**
 * A payment recorded against something a payout ALSO bills.
 *
 * 🔑 Advisory, never arithmetic. It is attached to the payout so the operator
 * reading "INR 28,200 outstanding" sees, on the same row, that INR 20,000 has
 * already moved against the order that payout bills. It is deliberately not
 * subtracted from `outstanding`: whether an order-linked payment discharges a
 * payout is a money decision a human makes by linking it (`submission_id`),
 * not one this fold may infer from a shared order id.
 */
/**
 * A share of one payment named for one payout (#2523) — a `payment_allocation`
 * row. Only counts while the payment is still LINKED to that payout.
 */
export type AllocationLike = {
  payment_id: string
  payment_submission_id: string
  amount?: number | string | null
}

export type RecordedAgainst = {
  payment_id: string
  amount: number
  status: string | null
  payment_type: string | null
  payment_date: string | null
  /** How this payment was tied to the payout. */
  via: "submission" | "inventory_order"
  inventory_order_id: string | null
  inventory_order_name: string | null
}

/**
 * A reconciliation says an `internal_payments` row came from a submission.
 *
 * 🔴 CORRECTED (#1710). This file used to assert it was the ONLY such thing,
 * because `defineLink(paymentSubmission, internalPayments)` generates a
 * 73-character table name and Postgres truncates identifiers at 63 bytes — so
 * the table "was never created, in either environment". That is wrong. Medusa
 * abbreviates each segment of an over-long link name to four characters and
 * appends a hash; the table exists, migrated, in both environments:
 *
 *     paym_subm_paym_subm_inte_paym_inte_paym-9812b09f
 *
 * It read as absent because it held ZERO ROWS — nothing ever wrote it. A
 * capability declared dead on a mechanism that was never the mechanism, so
 * nobody built the writer. `linkPaymentToSubmissionsStep` is that writer now,
 * and `PaymentLike.submission_id` below is how a linked row arrives here.
 *
 * The reconciliation path stays: it resolves the 5 historical rows, and it is
 * correctly null for everything written since #1638.
 */
export type ReconciliationLike = {
  reference_type?: string | null
  reference_id?: string | null
  payment_id?: string | null
  settled_at?: string | Date | null
}

export type LedgerEntry = {
  /** Stable React key. Prefixed so a submission and a payment cannot collide. */
  id: string
  /** Which record this is. Never inferred by the renderer. */
  kind: "payout" | "payment"
  status: string | null
  amount: number
  currency: string
  /** When this entry happened, for the single chronological ordering. */
  occurred_at: string | null

  // ── payout only ────────────────────────────────────────────────────────
  submission_id?: string | null
  /**
   * What the payout covered, reduced to exactly what `describePaymentLine`
   * reads. Not the whole item row: the panel needs the SOURCE, and shipping the
   * amounts too invites a second screen to re-derive a total from the lines
   * rather than trust `amount` — which underpaid a partner by 22% (#1596).
   */
  lines?: SubmissionItemLike[]
  submitted_at?: string | null
  reviewed_at?: string | null
  paid_at?: string | null
  notes?: string | null
  /**
   * The historical `internal_payments` row this payout was settled by, when one
   * exists. Attached rather than listed separately — the same money rendered
   * twice would double the totals a founder reads off this panel.
   */
  settled_by?: {
    payment_id: string
    payment_type: string | null
    payment_date: string | null
    status: string | null
  } | null
  /**
   * Money already recorded against something THIS payout bills (#1710).
   *
   * 🔴 The reading that pays someone twice is "INR 28,200 outstanding" printed
   * with no hint that INR 20,000 has moved against the same order. This is that
   * hint, attached to the row that makes the claim.
   *
   * ⚠️ Advisory. It never enters `paid` or `outstanding` — see `RecordedAgainst`.
   */
  recorded_against?: RecordedAgainst[]
  /** Sum of `recorded_against`. Advisory, for the same reason. */
  recorded_against_total?: number
  /**
   * What has been SETTLED against this payout — money a human linked to it
   * (#1710). Unlike `recorded_against` this is not advisory: it enters `paid`.
   *
   * Capped at the payout's own amount. A INR 30,000 payment linked to a INR
   * 28,200 payout settles 28,200 of it; the surplus belongs somewhere else and
   * must not make the partner look overpaid on this row.
   */
  settled_amount?: number
  /**
   * Other payouts that share a payment with this one (#1712 defect 2).
   *
   * 🔑 Present only when a payment really is linked to more than one payout.
   * Without it a payout shows less settled than the linked payment's face value
   * and nothing on the row explains the gap — which reads as an arithmetic bug
   * rather than as money already spent on another claim.
   */
  settled_shared_with?: string[]
  /**
   * Credits a human APPLIED to this payout (#1712).
   *
   * 🔴 Unlike `recorded_against` this is NOT advisory — it enters `outstanding`.
   * The distinction is the whole design: a shared order id is evidence someone
   * should look, while an applied credit IS the decision, made by a human
   * naming the payout it discharges. Treating the first as arithmetic pays
   * twice; treating the second as advisory leaves a claim standing that
   * everyone agreed was already settled.
   */
  credits_applied?: Array<{
    credit_id: string
    amount: number
    reason: string | null
    applied_at: string | null
  }>
  /** Sum of `credits_applied`. Enters `credited`, and so `outstanding`. */
  credited_amount?: number

  // ── payment only ───────────────────────────────────────────────────────
  payment_type?: string | null
  payment_date?: string | null
  attachments?: any[]
  paid_to?: any
  /** Which inventory order this money was recorded against, if any (#1710). */
  inventory_order_id?: string | null
  inventory_order_name?: string | null
}

/** One payment and the bills it actually paid (#2775). */
export type LedgerPayment = {
  payment_id: string
  status: string | null
  amount: number
  payment_type: string | null
  payment_date: string | null
  reference: string | null
  paid_to: any
  inventory_order_id: string | null
  applied: Array<{ payment_submission_id: string; amount: number }>
  unallocated: number
  linked_to_payout: boolean
  settles_payout_id: string | null
}

export type LedgerTotals = {
  /** Everything claimed and not rejected, at any status. */
  billed: number
  /**
   * Of that, what has actually been settled.
   *
   * Two ways a payout counts here, and they never double up:
   *
   *   1. its status is `Paid` — the whole amount, as before; or
   *   2. payments have been LINKED to it, which settles it in PART.
   *
   * 🔴 (2) is what makes a partial payout expressible at all (#1710). A payout
   * of INR 28,200 against which INR 20,000 has moved had no honest reading
   * before: `Paid` claims 28,200 moved, and `Approved` claims nothing did. Both
   * are wrong, and the second is the one that pays a partner twice.
   *
   * ⚠️ Only the DIRECT link counts — a human naming the payout a payment
   * settles. A reconciliation-derived association is provenance, not a
   * statement about how much is discharged, and letting it move `paid` would
   * silently restate historical numbers nobody re-examined.
   */
  paid: number
  /**
   * Of `billed`, what applied credits discharged (#1712).
   *
   * 🔑 Kept SEPARATE from `paid` rather than folded into it. `paid` means money
   * that moved against these payouts; `credited` means money that had already
   * moved, was recorded as a credit, and has now been named against a claim.
   * Summing them would make a partner's `paid` figure grow without a transfer,
   * and the next reader reconciling this screen against a bank statement would
   * find a number no statement can explain.
   */
  credited: number
  /** Still owed. `billed - paid - credited`. */
  outstanding: number
  /**
   * Historical money movement that NO payout accounts for. Deliberately not
   * added to `paid`: these rows predate the submission model, so summing them
   * together would count the 5 submission-derived ones twice and describe the
   * other 26 as if a payout existed for them.
   */
  recorded: number
  /**
   * Of `recorded`, what was recorded against a source an UNPAID payout bills
   * (#1710).
   *
   * 🔑 The anti-double-pay figure. `outstanding` says what the payouts still
   * claim; this says how much of that has money already sitting against it,
   * unmatched. On the order that opened #1710 it is INR 20,000 against INR
   * 28,200 outstanding.
   *
   * ⚠️ NOT subtracted from `outstanding`. Two Completed payments touching the
   * same order as a payout is evidence a human should look, not proof the
   * payout is discharged — an advance and a payout can legitimately coexist.
   * Linking the payment to the submission is how a human states that it does.
   */
  recorded_against_open: number
  /**
   * Money LINKED to payouts that no payout took (#2523) — what is left of a
   * payment after every named share and the oldest-first fallback. Shown
   * beside `outstanding`, never subtracted from it: it is money a human still
   * has to point at a bill.
   */
  unallocated: number
  unallocated_payments: Array<{
    payment_id: string
    amount: number
    unallocated: number
  }>
  /**
   * The currency all live submissions agree on, or null when they do not. A
   * caller must not render an aggregate against a null currency.
   */
  currency: string | null
}

/**
 * Union the payment rows a partner's money can arrive through, deduped by id
 * (#1710).
 *
 * 🔴 THE FIX. One payment has up to three homes — the partner link, the
 * inventory-order link, the submission link — and until this existed the ledger
 * read exactly one of them. Two Completed INR 10,000 rows lived only in the
 * order home, so the screen that answers "what do we owe this partner" reported
 * `recorded: 0` against `outstanding: 28,200` on the very order they paid.
 *
 * 🔑 Order matters, and it is the caller's: the FIRST source to supply a row
 * owns its provenance, and later sources may only FILL IN fields that are still
 * absent. A payment reached through the partner link keeps that identity while
 * still learning which order it was recorded against.
 *
 * PURE, so the union that decides whether money is visible at all can be tested
 * without a graph behind it.
 */
/**
 * Accumulate rather than overwrite. `submission_id` keeps first-writer-wins for
 * every existing reader; `submission_ids` is the complete set, and a payout is
 * settled from THAT (#1712 defect 2).
 */
const addSubmissionId = (row: any, id: unknown) => {
  if (typeof id !== "string" || !id) return
  if (!Array.isArray(row.submission_ids)) row.submission_ids = []
  if (!row.submission_ids.includes(id)) row.submission_ids.push(id)
}

export const mergePaymentSources = (
  sources: Array<{
    rows: any[]
    /** Fields this source knows that the row itself does not carry. */
    attribution?: Record<string, any>
  }>
): PaymentLike[] => {
  const byId = new Map<string, any>()

  for (const source of sources) {
    for (const row of source.rows || []) {
      if (!row?.id) continue
      const extra = source.attribution || {}
      const existing = byId.get(row.id)
      if (existing) {
        for (const [k, v] of Object.entries(extra)) {
          if (v != null && existing[k] == null) existing[k] = v
        }
        addSubmissionId(existing, extra.submission_id)
        continue
      }
      const merged = { ...row, ...extra }
      merged.submission_ids = []
      addSubmissionId(merged, extra.submission_id)
      byId.set(row.id, merged)
    }
  }

  return [...byId.values()]
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

const iso = (v: unknown): string | null => {
  if (!v) return null
  const d = v instanceof Date ? v : new Date(String(v))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/**
 * The one status that means money has actually left.
 *
 * ⚠️ `Approved` is deliberately NOT here. Since #1639 approval stops at
 * `Approved` and `Paid` is written when the reconciliation settles. On prod the
 * gap between the two ran to 34 days, so counting Approved as paid would tell a
 * founder a partner is settled while the transfer is still owed.
 */
const PAID_STATUSES = new Set(["Paid"])

/** Payment statuses that never moved money (#2480). */
const DID_NOT_MOVE = new Set(["Failed", "Cancelled"])

/**
 * Only a `Completed` payment settles anything.
 *
 * ⚠️ `Pending` is the status the partner portal writes on a payment a partner
 * records themselves, so counting it would let a partner move their own `paid`
 * figure by asserting they had been paid. The admin marking it `Completed` is
 * the only control on that assertion.
 */
const SETTLES_ONLY_COMPLETED = (p: PaymentLike): boolean =>
  String(p.status ?? "") === "Completed"

export const foldPartnerLedger = (input: {
  submissions: SubmissionLike[]
  items: SubmissionItemLike[]
  payments: PaymentLike[]
  reconciliations: ReconciliationLike[]
  /**
   * The partner's credits (#1712). Optional so every existing caller and test
   * keeps its meaning: a ledger folded without them reports `credited: 0`,
   * which is exactly what it reported before they existed.
   */
  credits?: CreditLike[]
  /**
   * The shares a human named for a payment split across payouts (#2523).
   * Optional for the same reason as `credits`: folded without them, every
   * payment allocates oldest-first exactly as it did before.
   */
  allocations?: AllocationLike[]
}): { entries: LedgerEntry[]; payments: LedgerPayment[]; totals: LedgerTotals } => {
  const { submissions, items, payments, reconciliations } = input
  const credits = input.credits || []
  const allocations = input.allocations || []

  const itemsBySubmission = new Map<string, SubmissionItemLike[]>()
  for (const item of items) {
    if (!item.submission_id) continue
    const list = itemsBySubmission.get(item.submission_id) || []
    list.push(item)
    itemsBySubmission.set(item.submission_id, list)
  }

  const submissionIds = new Set(submissions.map((s) => s.id))

  /**
   * payment id → the submission it settled.
   *
   * ⚠️ Only reconciliations that actually name both ends count. `payment_id` is
   * vestigial for anything written after #1638 and is null there, which is
   * correct: a modern payout has no `internal_payments` row to point at.
   */
  const settlementByPayment = new Map<string, ReconciliationLike>()
  const paymentBySubmission = new Map<string, string>()
  for (const rec of reconciliations) {
    if (rec.reference_type !== "payment_submission") continue
    if (!rec.payment_id || !rec.reference_id) continue
    if (!submissionIds.has(rec.reference_id)) continue
    settlementByPayment.set(rec.payment_id, rec)
    paymentBySubmission.set(rec.reference_id, rec.payment_id)
  }

  /**
   * The DIRECT link (#1710): a payment that names the submission it settles.
   *
   * 🔑 Applied ON TOP of the reconciliations, never instead — the 5 historical
   * rows have only a reconciliation, and this must not take their settlement
   * away. Every directly-linked payment is marked settled, so none of them can
   * also be reported as unmatched money against the same order.
   *
   * ⚠️ Where BOTH exist for one submission the reconciliation keeps the
   * `settled_by` slot, which is why the guard below is `!has` rather than an
   * overwrite. It is one display slot, not an arithmetic precedence: both
   * payments are attached either way, so neither total moves.
   */
  for (const p of payments) {
    if (!p.submission_id) continue
    if (!submissionIds.has(p.submission_id)) continue
    settlementByPayment.set(p.id, {
      reference_type: "payment_submission",
      reference_id: p.submission_id,
      payment_id: p.id,
    })
    if (!paymentBySubmission.has(p.submission_id)) {
      paymentBySubmission.set(p.submission_id, p.id)
    }
  }

  const paymentsById = new Map(payments.map((p) => [p.id, p]))

  /**
   * inventory order id → the payments recorded against it, for payments that no
   * payout already accounts for (#1710).
   *
   * A payment already attached as `settled_by` is excluded: it is described on
   * its payout as the money that settled it, and describing it a second time as
   * "unmatched money against the same order" would contradict that.
   */
  const paymentsByOrder = new Map<string, PaymentLike[]>()
  for (const p of payments) {
    if (!p.inventory_order_id) continue
    if (settlementByPayment.has(p.id)) continue
    const list = paymentsByOrder.get(p.inventory_order_id) || []
    list.push(p)
    paymentsByOrder.set(p.inventory_order_id, list)
  }

  /**
   * ── Allocating a payment across the payouts it settles (#1712 defect 2) ──
   *
   * A human may link ONE payment to TWO payouts — it is the obvious way to
   * carry a surplus forward. Both readings of that were wrong before:
   *
   *   - the merge kept only the first link, so the second payout read
   *     `settled: 0` and its money looked still owed. An overstated
   *     `outstanding` is the direction that gets a partner paid twice.
   *   - and had the merge kept both, each payout would have counted the
   *     payment IN FULL, so `paid` would have claimed more money moved than
   *     ever left the bank.
   *
   * Allocation closes both. Each payment is spent ONCE, across the payouts it
   * names, and no payout receives more than it still claims. `recorded_against_open`
   * has counted per PAYMENT since #1710 for the same reason; this gives `paid`
   * the same protection.
   *
   * ⚠️ Order matters and is therefore FIXED — oldest payout first, id as the
   * tie-break. An allocation that depended on graph row order would move money
   * between payouts on a page refresh.
   *
   * 🔑 Only `Completed` payments allocate, the same rule as below: a payout must
   * not read as settled before the transfer happened.
   */
  const SETTLING_STATUSES = new Set(["Completed"])
  const allocationBySubmission = new Map<string, number>()
  const unallocatedByPayment = new Map<string, number>()
  /** payment id → the shares it actually paid, in the order they were taken. */
  const appliedByPayment = new Map<
    string,
    Array<{ payment_submission_id: string; amount: number }>
  >()

  /** payment id → (payout id → named share), from `payment_allocation` (#2523). */
  const explicitShares = new Map<string, Map<string, number>>()
  for (const a of allocations) {
    if (!a?.payment_id || !a?.payment_submission_id) continue
    const shares = explicitShares.get(a.payment_id) ?? new Map<string, number>()
    shares.set(
      a.payment_submission_id,
      (shares.get(a.payment_submission_id) ?? 0) + num(a.amount)
    )
    explicitShares.set(a.payment_id, shares)
  }
  const sharedWithBySubmission = new Map<string, string[]>()

  const submissionOrder = [...submissions].sort((a, b) => {
    const at = iso(a.submitted_at) || iso(a.created_at) || ""
    const bt = iso(b.submitted_at) || iso(b.created_at) || ""
    return at === bt ? a.id.localeCompare(b.id) : at.localeCompare(bt)
  })
  const claimById = new Map(
    submissionOrder.map((sub) => [sub.id, num(sub.total_amount)])
  )
  const headroom = new Map(claimById)

  for (const p of payments) {
    if (!SETTLES_ONLY_COMPLETED(p)) continue
    const named = (
      Array.isArray(p.submission_ids) && p.submission_ids.length
        ? p.submission_ids
        : p.submission_id
          ? [p.submission_id]
          : []
    ).filter((id) => claimById.has(id))
    if (!named.length) continue

    let remaining = num(p.amount)
    const ordered = submissionOrder
      .map((sub) => sub.id)
      .filter((id) => named.includes(id))

    const spend = (id: string, wanted: number) => {
      const room = Math.max(0, headroom.get(id) ?? 0)
      const take = Math.round(Math.min(remaining, room, wanted) * 100) / 100
      if (take <= 0) return
      allocationBySubmission.set(id, (allocationBySubmission.get(id) ?? 0) + take)
      const applied = appliedByPayment.get(p.id) ?? []
      applied.push({ payment_submission_id: id, amount: take })
      appliedByPayment.set(p.id, applied)
      headroom.set(id, room - take)
      remaining = Math.round((remaining - take) * 100) / 100
    }

    /**
     * 🔑 Named shares first (#2523), in the same fixed payout order. A payout
     * with a named share gets exactly that — capped by what the payment has
     * left and what the payout still claims, never topped up by the fallback.
     */
    const named_shares = explicitShares.get(p.id)
    for (const id of ordered) {
      if (!named_shares?.has(id)) continue
      spend(id, named_shares.get(id) ?? 0)
    }

    // Then oldest-first for the links nobody named a share for (#1712).
    for (const id of ordered) {
      if (remaining <= 0) break
      if (named_shares?.has(id)) continue
      spend(id, Infinity)
    }

    /**
     * What this payment has left after every payout it pays took its share.
     * Before #2523 it showed nowhere: a 25,000 payment with 20,000 named read
     * as 20,000 of money and 5,000 of nothing.
     */
    if (remaining > 0) {
      unallocatedByPayment.set(p.id, remaining)
    }

    /**
     * A payout that shares its payment with another says so. Without this a
     * payout linked to a payment shows less settled than the payment's face
     * value and nothing on the row explains the difference — which reads as an
     * arithmetic bug rather than as money spent elsewhere.
     */
    if (ordered.length > 1) {
      for (const id of ordered) {
        const others = ordered.filter((o) => o !== id)
        sharedWithBySubmission.set(
          id,
          Array.from(new Set([...(sharedWithBySubmission.get(id) ?? []), ...others]))
        )
      }
    }
  }

  const payoutEntries: LedgerEntry[] = submissions.map((submission) => {
    const settlingPaymentId = paymentBySubmission.get(submission.id)
    const settlingPayment = settlingPaymentId
      ? paymentsById.get(settlingPaymentId)
      : undefined

    const submitted = iso(submission.submitted_at)
    const paid = iso(submission.paid_at)

    /**
     * Money sitting against the orders THIS payout bills (#1710). Deduped by
     * payment id: one payout may bill several lines of the same order, and a
     * mixed payout may bill several orders that share a payment.
     */
    const lines = itemsBySubmission.get(submission.id) || []
    const seenPayment = new Set<string>()
    const recordedAgainst: RecordedAgainst[] = []
    for (const line of lines) {
      if (!line.inventory_order_id) continue
      for (const p of paymentsByOrder.get(line.inventory_order_id) || []) {
        if (seenPayment.has(p.id)) continue
        seenPayment.add(p.id)
        recordedAgainst.push({
          payment_id: p.id,
          amount: num(p.amount),
          status: p.status ?? null,
          payment_type: p.payment_type ?? null,
          payment_date: iso(p.payment_date),
          via: "inventory_order",
          inventory_order_id: line.inventory_order_id ?? null,
          inventory_order_name: line.inventory_order_name ?? null,
        })
      }
    }

    /**
     * Money a human LINKED to this payout, and so a statement that it is
     * discharged in part (#1710).
     *
     * 🔴 ONLY `Completed` settles. This is the same rule as `PAID_STATUSES`
     * above and it is load-bearing for the same reason (#1639): a payout must
     * not read as settled before the transfer happened. `Pending` is the status
     * the partner portal writes on a payment a partner records themselves — so
     * counting it here would let a partner move their own `paid` figure by
     * asserting they had been paid. The admin marking it `Completed` is the
     * only control on that assertion, and it is deliberately a human act.
     *
     * ⚠️ Deliberately STRICTER than `recorded_against_open`, which counts
     * Pending on purpose. A warning should over-fire; a settlement must not.
     */
    /**
     * What the allocation above gave this payout. Already capped at the payout's
     * own claim, so the `Math.min` the old code applied per payment is now a
     * property of the allocation rather than a clamp that could silently absorb
     * a surplus — the clamp that hid devnathloom's 1,380 (#1712 defect 3).
     */
    const settledAmount =
      Math.round((allocationBySubmission.get(submission.id) ?? 0) * 100) / 100
    const settledSharedWith = sharedWithBySubmission.get(submission.id) ?? []

    /**
     * Credits a human applied to THIS payout, by the shared rule the admin
     * route checks before writing one. Only `Applied` rows naming this
     * submission count — an `Open` credit has discharged nothing.
     */
    const applied = appliedCreditsFor(submission.id, credits)
    const appliedCreditsTotal = applied.total
    const appliedCredits = credits
      .filter((c) => applied.ids.includes(String(c.id ?? "")))
      .map((c) => ({
        credit_id: String(c.id ?? ""),
        amount: num(c.amount),
        reason: c.reason ?? null,
        applied_at: iso(c.applied_at),
      }))

    return {
      id: `payout:${submission.id}`,
      kind: "payout",
      status: submission.status ?? null,
      amount: num(submission.total_amount),
      currency: (submission.currency || "inr").toLowerCase(),
      occurred_at: paid || submitted || iso(submission.created_at),
      submission_id: submission.id,
      lines: lines.map((item) => ({
        id: item.id,
        submission_id: item.submission_id ?? null,
        source_type: item.source_type ?? null,
        design_id: item.design_id ?? null,
        design_name: item.design_name ?? null,
        task_id: item.task_id ?? null,
        task_name: item.task_name ?? null,
        inventory_order_id: item.inventory_order_id ?? null,
        inventory_order_name: item.inventory_order_name ?? null,
        order_id: item.order_id ?? null,
        production_run_ids: item.production_run_ids ?? null,
      })),
      submitted_at: submitted,
      reviewed_at: iso(submission.reviewed_at),
      paid_at: paid,
      notes: submission.notes ?? null,
      settled_by: settlingPayment
        ? {
            payment_id: settlingPayment.id,
            payment_type: settlingPayment.payment_type ?? null,
            payment_date: iso(settlingPayment.payment_date),
            status: settlingPayment.status ?? null,
          }
        : null,
      recorded_against: recordedAgainst,
      recorded_against_total: recordedAgainst.reduce(
        (acc, r) => acc + r.amount,
        0
      ),
      settled_amount: settledAmount,
      settled_shared_with: settledSharedWith.length ? settledSharedWith : undefined,
      credits_applied: appliedCredits,
      credited_amount: appliedCreditsTotal,
    }
  })

  /**
   * Only the payments no payout already accounts for. A row attached above is
   * still visible — on its payout, saying how the money moved — but it is not a
   * second entry, and it is not a second contribution to the totals.
   */
  const standalonePayments = payments.filter(
    (p) => !settlementByPayment.has(p.id)
  )

  const paymentEntries: LedgerEntry[] = standalonePayments.map((p) => ({
    id: `payment:${p.id}`,
    kind: "payment",
    status: p.status ?? null,
    amount: num(p.amount),
    /** `internal_payments` carries no currency column; every row is rupees. */
    currency: "inr",
    occurred_at: iso(p.payment_date) || iso(p.created_at),
    payment_type: p.payment_type ?? null,
    payment_date: iso(p.payment_date),
    attachments: Array.isArray(p.attachments) ? p.attachments : [],
    paid_to: p.paid_to ?? null,
    inventory_order_id: p.inventory_order_id ?? null,
    inventory_order_name: p.inventory_order_name ?? null,
  }))

  const entries = [...payoutEntries, ...paymentEntries].sort((a, b) =>
    String(b.occurred_at || "").localeCompare(String(a.occurred_at || ""))
  )

  /**
   * ⚠️ Rejected is excluded from both totals, not just from `paid`. A rejected
   * claim never paid anyone and is not owed either — counting it as outstanding
   * would overstate what this partner is due.
   */
  const live = payoutEntries.filter((e) => e.status !== "Rejected")
  const billed = live.reduce((acc, e) => acc + e.amount, 0)
  /**
   * 🔴 A payout counts as paid EITHER by status OR by what has been linked to
   * it — never both, or a `Paid` payout with a linked payment would be counted
   * twice and report a partner as overpaid.
   *
   * The status wins outright where it is set: `Paid` means the whole payout
   * settled, whatever subset of payments happens to carry the link.
   */
  const paid = live.reduce((acc, e) => {
    if (PAID_STATUSES.has(String(e.status))) return acc + e.amount
    return acc + (e.settled_amount ?? 0)
  }, 0)

  /**
   * ⚠️ Credits on a payout that is already `Paid` are excluded, the same way
   * `paid` refuses to count status and settlement together. A Paid payout
   * contributes its whole amount to `paid`; also subtracting a credit from it
   * would push `outstanding` negative and report the partner as overpaid on a
   * row that is simply settled. The apply route refuses to create that state,
   * but a ledger must read historical rows it did not write.
   */
  const credited = live.reduce((acc, e) => {
    if (PAID_STATUSES.has(String(e.status))) return acc
    return acc + (e.credited_amount ?? 0)
  }, 0)

  const currencies = new Set(live.map((e) => e.currency))
  for (const e of paymentEntries) currencies.add(e.currency)

  /**
   * Every payment to this partner, newest first, with the bills it actually
   * paid (the SAME split that produced each payout's `settled_amount` above) —
   * "where did my ₹X go". Additive: no total reads from it.
   */
  const paymentList = [...payments]
    .map((p) => ({
      payment_id: p.id,
      status: p.status ?? null,
      amount: num(p.amount),
      payment_type: p.payment_type ?? null,
      payment_date: iso(p.payment_date) || iso(p.created_at),
      reference:
        (p.metadata && (p.metadata.reference ?? p.metadata.utr ?? p.metadata.ref)) ?? null,
      paid_to: p.paid_to ?? null,
      inventory_order_id: p.inventory_order_id ?? null,
      applied: appliedByPayment.get(p.id) ?? [],
      unallocated: unallocatedByPayment.get(p.id) ?? 0,
      linked_to_payout: settlementByPayment.has(p.id),
      /** The payout this payment settles by its settlement record (a payout
       *  marked Paid takes the whole payment without a named split). */
      settles_payout_id: (settlementByPayment.get(p.id) as any)?.reference_id ?? null,
    }))
    .sort((a, b) => String(b.payment_date || "").localeCompare(String(a.payment_date || "")))

  return {
    entries,
    payments: paymentList,
    totals: {
      billed,
      paid,
      credited,
      outstanding: billed - paid - credited,
      /**
       * 🔑 `Failed` and `Cancelled` never moved money — the same rule
       * `sumRecordedPayments` applies on the order. A duplicate ₹28,000 entry
       * on Bhagalpur's ledger, marked Cancelled 2026-11-01, still read as
       * money recorded. The row stays in `entries` so the history is visible.
       */
      recorded: paymentEntries
        .filter((e) => !DID_NOT_MOVE.has(String(e.status ?? "")))
        .reduce((acc, e) => acc + e.amount, 0),
      /**
       * Counted once per PAYMENT, not once per payout that mentions it — two
       * open payouts billing the same order must not double the warning.
       * Only payouts that are not already Paid contribute: money against a
       * settled payout is history, not a double-pay risk.
       */
      recorded_against_open: (() => {
        const seen = new Set<string>()
        let total = 0
        for (const entry of live) {
          if (PAID_STATUSES.has(String(entry.status))) continue
          for (const r of entry.recorded_against || []) {
            if (seen.has(r.payment_id)) continue
            seen.add(r.payment_id)
            total += r.amount
          }
        }
        return total
      })(),
      /**
       * Money linked to payouts that none of them took (#2523): a named split
       * that left some of the payment over, or a payment larger than every
       * payout it pays. Not in `paid` (no payout absorbed it) and not in
       * `recorded` (it is not a standalone payment) — before this it was in no
       * figure at all.
       */
      unallocated: Math.round(
        [...unallocatedByPayment.values()].reduce((a, b) => a + b, 0) * 100
      ) / 100,
      unallocated_payments: [...unallocatedByPayment.entries()].map(
        ([payment_id, unallocated]) => ({
          payment_id,
          amount: num(paymentsById.get(payment_id)?.amount),
          unallocated,
        })
      ),
      currency: currencies.size === 1 ? [...currencies][0] : null,
    },
  }
}
