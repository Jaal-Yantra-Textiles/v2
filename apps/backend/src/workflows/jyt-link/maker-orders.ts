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
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import type { LinkCaller } from "../../lib/jyt-link"
import {
  cancelMakerOrder,
  chargeShippedMakerOrder,
  containerMakerOrderDeps,
  creditDepositTopup,
  journaled,
  placeMakerOrder,
  recordDepositEntry,
  setCreditLimit,
  undoJournal,
  type LinkPaymentForFunding,
  type MakerOrderDeps,
  type MakerOrderJournal,
  type PlaceMakerOrderInput,
} from "../../lib/jyt-link-maker-orders"

/** Run one library operation with its writes noted; undo them at once if it throws. */
async function runJournaled<T>(container: MedusaContainer, operation: (deps: MakerOrderDeps) => Promise<T>) {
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

const compensate = async (journal: MakerOrderJournal | undefined, { container }: { container: MedusaContainer }) => {
  await undoJournal(containerMakerOrderDeps(container), journal)
}

// ─── Maker orders ───────────────────────────────────────────────────────────

export type PlaceMakerOrderWorkflowInput = { caller: LinkCaller; order: PlaceMakerOrderInput }

export const placeMakerOrderStep = createStep(
  "place-link-maker-order",
  async (input: PlaceMakerOrderWorkflowInput, { container }) =>
    runJournaled(container, (deps) => placeMakerOrder(deps, input.caller, input.order)),
  compensate
)

/** An instance sends (or re-sends, or edits) the lines a JYT maker ships. */
export const placeMakerOrderWorkflow = createWorkflow(
  "place-link-maker-order",
  (input: PlaceMakerOrderWorkflowInput) => new WorkflowResponse(placeMakerOrderStep(input))
)

export type CancelMakerOrderWorkflowInput = { caller: LinkCaller; reference_id: string }

export const cancelMakerOrderStep = createStep(
  "cancel-link-maker-order",
  async (input: CancelMakerOrderWorkflowInput, { container }) =>
    runJournaled(container, (deps) => cancelMakerOrder(deps, input.caller, input.reference_id)),
  compensate
)

/** The instance withdraws a maker order; money it held may release a waiting one. */
export const cancelMakerOrderWorkflow = createWorkflow(
  "cancel-link-maker-order",
  (input: CancelMakerOrderWorkflowInput) => new WorkflowResponse(cancelMakerOrderStep(input))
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
  compensate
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
  compensate
)

/** JYT staff record money on a partner's deposit; waiting orders it covers are released. */
export const recordDepositEntryWorkflow = createWorkflow(
  "record-link-deposit-entry",
  (input: RecordDepositEntryWorkflowInput) => new WorkflowResponse(recordDepositEntryStep(input))
)

export type SetCreditLimitWorkflowInput = { partner_id: string; credit_limit: number; note?: string | null }

export const setCreditLimitStep = createStep(
  "set-link-credit-limit",
  async (input: SetCreditLimitWorkflowInput, { container }) =>
    runJournaled(container, (deps) => setCreditLimit(deps, input.partner_id, input)),
  compensate
)

/** JYT staff set how far below zero a partner's deposit may go. */
export const setCreditLimitWorkflow = createWorkflow(
  "set-link-credit-limit",
  (input: SetCreditLimitWorkflowInput) => new WorkflowResponse(setCreditLimitStep(input))
)

export type CreditDepositTopupWorkflowInput = { payment: LinkPaymentForFunding }

export const creditDepositTopupStep = createStep(
  "credit-link-deposit-topup",
  async (input: CreditDepositTopupWorkflowInput, { container }) =>
    runJournaled(container, (deps) => creditDepositTopup(deps, input.payment)),
  compensate
)

/** PayU confirmed a top-up into JYT's account: put it on the deposit, once. */
export const creditDepositTopupWorkflow = createWorkflow(
  "credit-link-deposit-topup",
  (input: CreditDepositTopupWorkflowInput) => new WorkflowResponse(creditDepositTopupStep(input))
)
