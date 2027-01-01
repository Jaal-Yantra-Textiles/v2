// Material ON LOAN to a production run, and its way home.
//
// The case: dye (or cloth, or a frame) we own goes from Dharamshala to Bharani
// to be used by one run, and whatever is left comes back. Before this, the
// outbound hop was a plain material transfer that knew nothing about the run,
// and the return was a second transfer somebody had to remember to make, with
// a quantity somebody had to work out by hand.
//
// Pure rules, so the cases where they must NOT act can be exercised directly.

import { materialKey } from "../../production-runs/lib/run-material-reservations"

export type LoanRow = {
  id: string
  inventory_item_id: string | null
  from_location_id: string
  to_location_id: string | null
  quantity: number | null
  received_quantity: number | null
  received_at?: string | Date | null
  status: string | null
  return_to_origin: boolean | null
}

export type ReturnRow = {
  id: string
  returns_transfer_id: string | null
  quantity: number | null
  status: string | null
}

export type LoanBalance = {
  loan_id: string
  inventory_item_id: string
  /** Where the loan sits now (the loan's destination). */
  location_id: string
  /** Where it goes back to (the loan's origin). */
  origin_location_id: string
  received: number
  used: number
  left: number
  return_to_origin: boolean
}

/** Statuses after which nothing more of the loan will be used. */
export const LOAN_SETTLING_STATUSES = new Set(["completed", "cancelled"])

const toTime = (v: string | Date | null | undefined) =>
  v ? new Date(v).getTime() : Number.MAX_SAFE_INTEGER

/**
 * What is left of each COUNTED-IN loan, given what the run has used.
 *
 * `usedByKey` is the run's applied consumption per `item@location` — what
 * really came off the shelf there, not what was logged. Use is charged to the
 * loans at that shelf oldest first, and never beyond what a loan delivered:
 * anything used past the loans came from stock that was already there, which
 * is not ours to send back.
 *
 * A loan still in transit (or cancelled) has nothing at the far end yet, so it
 * has no balance.
 */
export const loanBalances = (
  loans: LoanRow[],
  usedByKey: Record<string, number>
): LoanBalance[] => {
  const delivered = loans
    .filter(
      (l) =>
        l.status === "delivered" &&
        l.inventory_item_id &&
        l.to_location_id &&
        Number(l.received_quantity ?? 0) > 0
    )
    .sort(
      (a, b) =>
        toTime(a.received_at) - toTime(b.received_at) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    )

  const remainingUse: Record<string, number> = { ...usedByKey }
  return delivered.map((l) => {
    const key = materialKey(l.inventory_item_id as string, l.to_location_id as string)
    const received = Number(l.received_quantity ?? 0)
    const pool = Math.max(0, Number(remainingUse[key] ?? 0))
    const used = Math.min(received, pool)
    remainingUse[key] = pool - used
    return {
      loan_id: l.id,
      inventory_item_id: l.inventory_item_id as string,
      location_id: l.to_location_id as string,
      origin_location_id: l.from_location_id,
      received,
      used,
      left: round(received - used),
      return_to_origin: Boolean(l.return_to_origin),
    }
  })
}

export type LoanReturnPlan = {
  create: Array<{
    loan_id: string
    inventory_item_id: string
    from_location_id: string
    to_location_id: string
    quantity: number
  }>
  update: Array<{ id: string; quantity: number; was: number }>
  cancel: Array<{ id: string; reason: string }>
}

/**
 * Draft the trip home once the run can use nothing more.
 *
 * - Only for a run that is completed or cancelled. While it is live the
 *   material is still the run's to use.
 * - Only for loans marked `return_to_origin`.
 * - A DRAFT return follows the balance: consumption is applied by a subscriber
 *   that can land after the completion event, so the first draft may be for
 *   the whole loan and shrink moments later. A draft whose balance reaches 0
 *   is cancelled — there is nothing to bring back.
 * - A return already in transit or counted in is never touched: somebody has
 *   physically acted on it.
 * - A CANCELLED return is final. Either a person cancelled it (the partner
 *   keeps the leftover) or it was cancelled here because everything was used —
 *   and use only grows, so nothing can be left later. Re-drafting it would
 *   overrule the person who said no.
 * - Nothing here moves stock or messages anyone. The return is received at
 *   the origin like any transfer, and only that count moves the material.
 */
export const planLoanReturns = (input: {
  runStatus: string | null | undefined
  balances: LoanBalance[]
  existingReturns: ReturnRow[]
}): LoanReturnPlan => {
  const plan: LoanReturnPlan = { create: [], update: [], cancel: [] }
  if (!LOAN_SETTLING_STATUSES.has(String(input.runStatus ?? ""))) {
    return plan
  }

  for (const b of input.balances) {
    if (!b.return_to_origin) continue

    const mine = input.existingReturns.filter((r) => r.returns_transfer_id === b.loan_id)
    const draft = mine.find((r) => r.status === "draft")
    const settled = mine.some(
      (r) => r.status === "in_transit" || r.status === "delivered" || r.status === "cancelled"
    )

    if (settled && !draft) continue

    if (!draft) {
      if (b.left > 0) {
        plan.create.push({
          loan_id: b.loan_id,
          inventory_item_id: b.inventory_item_id,
          from_location_id: b.location_id,
          to_location_id: b.origin_location_id,
          quantity: b.left,
        })
      }
      continue
    }

    if (b.left <= 0) {
      plan.cancel.push({ id: draft.id, reason: "all of the loan was used" })
    } else if (Number(draft.quantity ?? 0) !== b.left) {
      plan.update.push({ id: draft.id, quantity: b.left, was: Number(draft.quantity ?? 0) })
    }
  }

  return plan
}

/** Outstanding loan material per shelf — what the run is still holding. */
export const loanHoldsByKey = (balances: LoanBalance[]): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const b of balances) {
    if (b.left <= 0) continue
    const key = materialKey(b.inventory_item_id, b.location_id)
    out[key] = round((out[key] ?? 0) + b.left)
  }
  return out
}

const round = (n: number) => Math.round(n * 1e6) / 1e6
