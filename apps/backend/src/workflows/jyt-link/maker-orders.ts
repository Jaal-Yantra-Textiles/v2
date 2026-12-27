/**
 * #3062 — every WRITE on maker orders and the partner's deposit with JYT, as
 * a Medusa workflow. Routes, the PayU webhook and other workflows call these;
 * nothing writes through the library functions directly.
 *
 * Each workflow is one step around the matching function in
 * `lib/jyt-link-maker-orders.ts` (which holds the rules and the partner's
 * lock). The step notes every row it writes (`journaled`), so:
 *   - a step that throws half-way puts back what it had already written;
 *   - when a LATER step of a bigger workflow fails (for example "book the
 *     label, then charge"), the compensation undoes this one.
 *
 * Workflows only where they are needed (founder, 26 Dec 2026): each of these
 * writes more than one record that must stand or fall together. Reads
 * (status, balance, agreements) are plain queries, and starting a PayU top-up
 * (one pending row, nothing to undo) is a plain call.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import type { LinkCaller } from "../../lib/jyt-link"
import { alertMakersOfReleasedOrders } from "../../lib/jyt-link-maker-shipments"
import {
  cancelMakerOrder,
  chargeShippedMakerOrder,
  containerMakerOrderDeps,
  creditDepositTopup,
  declineMakerOrder,
  journaled,
  placeMakerOrder,
  recordDepositEntry,
  setCreditLimit,
  adjustMakerOrderCourier,
  settleMakerOrderReturn,
  undoJournal,
  type LinkPaymentForFunding,
  type MakerOrderDeps,
  type MakerOrderJournal,
  type PlaceMakerOrderInput,
} from "../../lib/jyt-link-maker-orders"

/** Run one library operation with its writes noted; undo them at once if it throws. */
export async function runJournaled<T>(container: MedusaContainer, operation: (deps: MakerOrderDeps) => Promise<T>) {
  const real = containerMakerOrderDeps(container)
  const { deps, journal } = journaled(real)
  try {
    const result = await operation(deps)
    // Plain JSON only crosses a step boundary.
    return new StepResponse(JSON.parse(JSON.stringify(result ?? null)) as T, journal)
  } catch (error) {
    await undoJournal(real, journal).catch(() => undefined)
    throw error
  }
}

export const compensateJournal = async (journal: MakerOrderJournal | undefined, { container }: { container: MedusaContainer }) => {
  await undoJournal(containerMakerOrderDeps(container), journal)
}

/**
 * After money or an order came in: tell each maker about this seller's orders
 * that are now theirs to ship. Once per (order, maker), never throws, and has
 * nothing to undo: a message cannot be unsent.
 */
export const alertMakersOfReleasedStep = createStep(
  "alert-makers-of-released-link-orders",
  async (input: { partner_id: string }, { container }) =>
    new StepResponse(await alertMakersOfReleasedOrders(container, input.partner_id))
)

// ─── Maker orders ───────────────────────────────────────────────────────────

export type PlaceMakerOrderWorkflowInput = { caller: LinkCaller; order: PlaceMakerOrderInput }

export const placeMakerOrderStep = createStep(
  "place-link-maker-order",
  async (input: PlaceMakerOrderWorkflowInput, { container }) =>
    runJournaled(container, (deps) => placeMakerOrder(deps, input.caller, input.order)),
  compensateJournal
)

/** An instance sends (or re-sends, or edits) the lines a JYT maker ships. */
export const placeMakerOrderWorkflow = createWorkflow(
  "place-link-maker-order",
  (input: PlaceMakerOrderWorkflowInput) => {
    const placed = placeMakerOrderStep(input)
    alertMakersOfReleasedStep(transform({ input }, (d) => ({ partner_id: d.input.caller.partner_id })))
    return new WorkflowResponse(placed)
  }
)

export type CancelMakerOrderWorkflowInput = { caller: LinkCaller; reference_id: string }

export const cancelMakerOrderStep = createStep(
  "cancel-link-maker-order",
  async (input: CancelMakerOrderWorkflowInput, { container }) =>
    runJournaled(container, (deps) => cancelMakerOrder(deps, input.caller, input.reference_id)),
  compensateJournal
)

/** The instance withdraws a maker order; money it held may release a waiting one. */
export const cancelMakerOrderWorkflow = createWorkflow(
  "cancel-link-maker-order",
  (input: CancelMakerOrderWorkflowInput) => {
    const canceled = cancelMakerOrderStep(input)
    // The money a cancelled order held may have released a waiting one.
    alertMakersOfReleasedStep(transform({ input }, (d) => ({ partner_id: d.input.caller.partner_id })))
    return new WorkflowResponse(canceled)
  }
)

export type ChargeShippedMakerOrderWorkflowInput = {
  order: { id: string; partner_id: string }
  courier_cost?: number | null
  weight_grams?: number | null
}

export const chargeShippedMakerOrderStep = createStep(
  "charge-shipped-link-maker-order",
  async (input: ChargeShippedMakerOrderWorkflowInput, { container }) =>
    runJournaled(container, (deps) =>
      chargeShippedMakerOrder(deps, input.order, { courierCost: input.courier_cost, weightGrams: input.weight_grams })
    ),
  compensateJournal
)

/** The parcel left the maker: take what JYT is owed from the deposit, once. */
export const chargeShippedMakerOrderWorkflow = createWorkflow(
  "charge-shipped-link-maker-order",
  (input: ChargeShippedMakerOrderWorkflowInput) => new WorkflowResponse(chargeShippedMakerOrderStep(input))
)

// ─── The deposit ────────────────────────────────────────────────────────────

export type RecordDepositEntryWorkflowInput = {
  partner_id: string
  kind: "deposit" | "refund" | "adjustment"
  amount: number
  reason: string
  created_by?: string | null
}

export const recordDepositEntryStep = createStep(
  "record-link-deposit-entry",
  async (input: RecordDepositEntryWorkflowInput, { container }) =>
    runJournaled(container, (deps) => recordDepositEntry(deps, input.partner_id, input)),
  compensateJournal
)

/** JYT staff record money on a partner's deposit; waiting orders it covers are released. */
export const recordDepositEntryWorkflow = createWorkflow(
  "record-link-deposit-entry",
  (input: RecordDepositEntryWorkflowInput) => {
    const recorded = recordDepositEntryStep(input)
    alertMakersOfReleasedStep(transform({ input }, (d) => ({ partner_id: d.input.partner_id })))
    return new WorkflowResponse(recorded)
  }
)

export type SetCreditLimitWorkflowInput = { partner_id: string; credit_limit: number; note?: string | null; house?: boolean }

export const setCreditLimitStep = createStep(
  "set-link-credit-limit",
  async (input: SetCreditLimitWorkflowInput, { container }) =>
    runJournaled(container, (deps) => setCreditLimit(deps, input.partner_id, input)),
  compensateJournal
)

/** JYT staff set how far below zero a partner's deposit may go. */
export const setCreditLimitWorkflow = createWorkflow(
  "set-link-credit-limit",
  (input: SetCreditLimitWorkflowInput) => {
    const set = setCreditLimitStep(input)
    alertMakersOfReleasedStep(transform({ input }, (d) => ({ partner_id: d.input.partner_id })))
    return new WorkflowResponse(set)
  }
)

export type CreditDepositTopupWorkflowInput = { payment: LinkPaymentForFunding }

export const creditDepositTopupStep = createStep(
  "credit-link-deposit-topup",
  async (input: CreditDepositTopupWorkflowInput, { container }) =>
    runJournaled(container, (deps) => creditDepositTopup(deps, input.payment)),
  compensateJournal
)

/** PayU confirmed a top-up into JYT's account: put it on the deposit, once. */
export const creditDepositTopupWorkflow = createWorkflow(
  "credit-link-deposit-topup",
  (input: CreditDepositTopupWorkflowInput) => {
    const credited = creditDepositTopupStep(input)
    alertMakersOfReleasedStep(transform({ input }, (d) => ({ partner_id: d.input.payment.partner_id })))
    return new WorkflowResponse(credited)
  }
)

// ─── When it does not go to plan ────────────────────────────────────────────

export type DeclineMakerOrderWorkflowInput = {
  order: { id: string; partner_id: string }
  /** Set when the maker declines; left out when JYT staff decline for them. */
  maker_partner_id?: string
  reason: string
  by?: string | null
}

export const declineMakerOrderStep = createStep(
  "decline-link-maker-order",
  async (input: DeclineMakerOrderWorkflowInput, { container }) =>
    runJournaled(container, (deps) =>
      declineMakerOrder(deps, input.order, { makerPartnerId: input.maker_partner_id, reason: input.reason, by: input.by })
    ),
  compensateJournal
)

/** The maker (or staff for them) says no: the order closes and the money it held may release a waiting one. */
export const declineMakerOrderWorkflow = createWorkflow(
  "decline-link-maker-order",
  (input: DeclineMakerOrderWorkflowInput) => {
    const declined = declineMakerOrderStep(input)
    alertMakersOfReleasedStep(transform({ input }, (d) => ({ partner_id: d.input.order.partner_id })))
    return new WorkflowResponse(declined)
  }
)

export type SettleMakerOrderReturnWorkflowInput = {
  order: { id: string; partner_id: string }
  return_courier: number
  refund_maker_pay?: boolean
  maker_already_paid?: boolean
  note?: string | null
  by?: string | null
}

export const settleMakerOrderReturnStep = createStep(
  "settle-link-maker-order-return",
  async (input: SettleMakerOrderReturnWorkflowInput, { container }) =>
    runJournaled(container, (deps) =>
      settleMakerOrderReturn(deps, input.order, {
        returnCourier: input.return_courier,
        refundMakerPay: input.refund_maker_pay,
        makerAlreadyPaid: input.maker_already_paid,
        note: input.note,
        by: input.by,
      })
    ),
  compensateJournal
)

export type AdjustMakerOrderCourierWorkflowInput = {
  order: { id: string; partner_id: string }
  amount: number
  note: string
  by?: string | null
}

export const adjustMakerOrderCourierStep = createStep(
  "adjust-link-maker-order-courier",
  async (input: AdjustMakerOrderCourierWorkflowInput, { container }) =>
    runJournaled(container, (deps) =>
      adjustMakerOrderCourier(deps, input.order, { amount: input.amount, note: input.note, by: input.by })
    ),
  compensateJournal
)

/** Staff correct a parcel's courier charge (a ledger line and the order together); money given back re-checks waiting orders. */
export const adjustMakerOrderCourierWorkflow = createWorkflow(
  "adjust-link-maker-order-courier",
  (input: AdjustMakerOrderCourierWorkflowInput) => {
    const adjusted = adjustMakerOrderCourierStep(input)
    alertMakersOfReleasedStep(transform({ input }, (d) => ({ partner_id: d.input.order.partner_id })))
    return new WorkflowResponse(adjusted)
  }
)

/** Staff close a return: the return courier is charged, the maker's pay may go back, waiting orders are re-checked. */
export const settleMakerOrderReturnWorkflow = createWorkflow(
  "settle-link-maker-order-return",
  (input: SettleMakerOrderReturnWorkflowInput) => {
    const settled = settleMakerOrderReturnStep(input)
    alertMakersOfReleasedStep(transform({ input }, (d) => ({ partner_id: d.input.order.partner_id })))
    return new WorkflowResponse(settled)
  }
)
