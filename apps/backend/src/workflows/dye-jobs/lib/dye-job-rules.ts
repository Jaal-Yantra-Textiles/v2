/**
 * #2766 — a dye job: fabric sent to a dyer, dyed, counted back as the dyed
 * colour of the same fabric. PURE rules; I/O lives in `../dye-job.ts`.
 *
 * Founder decisions 2026-12-09:
 * - The dyer is paid rate per metre × metres SENT + a batch fee (either may be
 *   0). Shrinkage in the vat is normal and not the dyer's loss.
 * - The dyed fabric is checked (colour, shrinkage) before the dyer is paid. A
 *   failed check holds the pay until a later check passes (redye at the
 *   dyer's cost).
 */

/** `production_runs.metadata.source` of a dye job's run. */
export const DYE_JOB_SOURCE = "dye_job"
/** `production_runs.role` of a dye job's run (the design stage role). */
export const DYE_JOB_ROLE = "dyeing"

export type DyeCheckStatus = "awaiting" | "passed" | "failed"

export type DyeJobRecord = {
  input_inventory_item_id: string
  output_inventory_item_id: string
  target_color: string
  metres_sent: number
  rate_per_m: number
  batch_fee: number
  /** What the dyer is paid: rate_per_m × metres_sent + batch_fee. */
  pay: number
  from_location_id: string
  dyer_location_id: string
  /** true → a return of the dyed fabric to `from_location_id` is drafted on completion. */
  return_to_origin: boolean
  loan_transfer_id?: string | null
  /** Set once, when completion swapped the stock. */
  settled_at?: string | null
  metres_received?: number | null
  metres_out?: number | null
  return_transfer_id?: string | null
  check?: { status: DyeCheckStatus; at?: string | null; note?: string | null; by?: string | null; history?: any[] } | null
  settle_problem?: string | null
  /** Staff note for the job. Kept here: production runs have no notes column. */
  notes?: string | null
}

/**
 * A dye job saved before the dyer, colour and pay are chosen: just the fabric,
 * where it is and how much. Nothing has moved and nobody has been told. The
 * run is `draft` with no partner; "send" turns it into a full `DyeJobRecord`.
 */
export type DyeJobDraftRecord = {
  draft: true
  input_inventory_item_id: string
  from_location_id: string
  metres_sent: number
  notes?: string | null
}

export const isDyeJobDraftRecord = (d: any): d is DyeJobDraftRecord => d?.draft === true

const round2 = (n: number) => Math.round(n * 100) / 100

/** PURE — what the dyer is paid for the job. */
export function dyeJobPay(input: { metres_sent: number; rate_per_m: number; batch_fee: number }): number {
  return round2(Number(input.rate_per_m || 0) * Number(input.metres_sent || 0) + Number(input.batch_fee || 0))
}

export type DyeJobInputProblem =
  | "metres_must_be_positive"
  | "rates_cannot_be_negative"
  | "no_pay"
  | "same_location"
  | "no_color"

/** PURE — what is wrong with a dye job request, or null. */
export function validateDyeJobInput(input: {
  metres: number
  rate_per_m: number
  batch_fee: number
  from_location_id: string
  dyer_location_id?: string | null
  target_color: string
}): DyeJobInputProblem | null {
  if (!(Number(input.metres) > 0)) return "metres_must_be_positive"
  if (Number(input.rate_per_m) < 0 || Number(input.batch_fee) < 0) return "rates_cannot_be_negative"
  if (!(dyeJobPay({ metres_sent: input.metres, rate_per_m: input.rate_per_m, batch_fee: input.batch_fee }) > 0))
    return "no_pay"
  if (!String(input.target_color ?? "").trim()) return "no_color"
  if (input.dyer_location_id && input.dyer_location_id === input.from_location_id) return "same_location"
  return null
}

export const DYE_JOB_INPUT_PROBLEM_MESSAGE: Record<DyeJobInputProblem, string> = {
  metres_must_be_positive: "Enter how many metres go to the dyer.",
  rates_cannot_be_negative: "The rate per metre and the batch fee cannot be negative.",
  no_pay: "Enter a rate per metre, a batch fee, or both: the dyer has to be paid something.",
  same_location: "The fabric is already at the dyer's unit. Send it from somewhere else.",
  no_color: "Name the colour the fabric is dyed to.",
}

/** PURE — a colour name compared the way people type it. */
export const sameColor = (a: string | null | undefined, b: string | null | undefined) =>
  String(a ?? "").trim().toLowerCase().replace(/\s+/g, " ") ===
  String(b ?? "").trim().toLowerCase().replace(/\s+/g, " ")

export type DyeSettlePlan =
  | { ok: false; problem: string }
  | {
      ok: true
      /** Undyed metres taken off at the dyer's unit (what arrived there). */
      consume: number
      /** Dyed metres added at the dyer's unit. */
      stock: number
      /** Dyed metres to send back to the sender (draft), 0 when the fabric stays. */
      return_quantity: number
    }

/**
 * PURE — what completing a dye job does to stock.
 *
 * Only fabric the dyer's unit COUNTED IN can be used up there: a loan still in
 * transit has not moved any stock, so swapping it would take metres off a
 * shelf they never reached.
 */
export function planDyeSettle(input: {
  loan_status: string | null | undefined
  received_quantity: number | null | undefined
  metres_out: number | null | undefined
  return_to_origin: boolean
}): DyeSettlePlan {
  if (input.loan_status !== "delivered" || !(Number(input.received_quantity) > 0)) {
    return {
      ok: false,
      problem: "the fabric was never counted in at the dyer's unit, so there is nothing there to swap",
    }
  }
  const out = Number(input.metres_out)
  if (!(out > 0)) {
    return { ok: false, problem: "the dyer did not say how many metres came out" }
  }
  const received = Number(input.received_quantity)
  return {
    ok: true,
    consume: received,
    stock: out,
    return_quantity: input.return_to_origin ? out : 0,
  }
}

export type DyePayoutHold = "not_settled" | "awaiting_check" | "check_failed"

/** PURE — why a dye job's payout cannot be approved yet, or null. */
export function dyePayoutHold(dye: Pick<DyeJobRecord, "settled_at" | "check"> | null | undefined): DyePayoutHold | null {
  if (!dye?.settled_at) return "not_settled"
  const status = dye.check?.status
  if (status === "passed") return null
  if (status === "failed") return "check_failed"
  return "awaiting_check"
}

export const DYE_PAYOUT_HOLD_MESSAGE: Record<DyePayoutHold, string> = {
  not_settled: "the dyed fabric has not been counted in yet",
  awaiting_check: "the dyed fabric has not been checked yet (colour, shrinkage). Record the check first",
  check_failed: "the last check failed; the dyer redyes at their cost and the fabric is checked again",
}
