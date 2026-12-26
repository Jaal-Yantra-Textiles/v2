/**
 * #3062 — a maker books the courier label for an order from a dedicated
 * instance. A workflow because three things must stand or fall together, and
 * one of them is a real courier booking that costs money:
 *
 *   1. set the seller's money aside for the parcel at its REAL weight
 *      (refused here, before any courier is called, when it is not covered);
 *   2. book the parcel with the carrier;
 *   3. write the label on the order and charge the seller's deposit.
 *
 * If 2 fails, the money set aside in 1 goes back as it was. If 3 fails, the
 * carrier booking is cancelled and 1 is undone.
 */
import { MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import {
  containerMakerOrderDeps,
  makerSideOrders,
  recordMakerLabel,
  releaseMakerLabel,
  reserveMakerLabel,
  type MakerLabel,
} from "../../lib/jyt-link-maker-orders"
import {
  bookMakerCarrierLabel,
  cancelMakerCarrierBooking,
  cancelMakerCarrierLabel,
  quoteMakerCourier,
  resolveMakerShipFrom,
  type MakerLabelRequest,
} from "../../lib/jyt-link-maker-shipments"
import { compensateJournal, runJournaled } from "./maker-orders"

export type BookMakerOrderLabelInput = {
  maker_partner_id: string
  order_id: string
  label: MakerLabelRequest
  /** JYT staff booking it for a maker who has not: who. */
  by?: string | null
}

/** The maker's own order and where it ships from, or the reason a label cannot be booked. */
async function orderAndShipFrom(container: any, input: BookMakerOrderLabelInput) {
  const [row] = await makerSideOrders(containerMakerOrderDeps(container), input.maker_partner_id, { id: input.order_id })
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipment not found")
  const from = await resolveMakerShipFrom(container, row)
  if (!from) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "You have no ship-from location with a full address on JYT. Add one before you book a label."
    )
  }
  return { row, from }
}

export const reserveMakerLabelStep = createStep(
  "reserve-link-maker-label",
  async (input: BookMakerOrderLabelInput, { container }) => {
    const { row, from } = await orderAndShipFrom(container, input)
    const quote = await quoteMakerCourier(container, row, from, input.label)
    return runJournaled(container, (deps) =>
      reserveMakerLabel(deps, row, {
        makerPartnerId: input.maker_partner_id,
        weightGrams: input.label.weight_grams,
        courierQuote: quote,
      })
    )
  },
  compensateJournal
)

export const bookMakerCarrierLabelStep = createStep(
  "book-link-maker-carrier-label",
  async (input: BookMakerOrderLabelInput, { container }) => {
    const { row, from } = await orderAndShipFrom(container, input)
    const label: MakerLabel = JSON.parse(JSON.stringify(await bookMakerCarrierLabel(container, row, from, input.label)))
    return new StepResponse(label, label)
  },
  async (label: MakerLabel | undefined, { container }) => {
    if (label?.awb) await cancelMakerCarrierLabel(container, label)
  }
)

export const recordMakerLabelStep = createStep(
  "record-link-maker-label",
  async (input: { order: { id: string; partner_id: string }; label: MakerLabel; by?: string | null }, { container }) =>
    runJournaled(container, (deps) => recordMakerLabel(deps, input.order, input.label, { by: input.by })),
  compensateJournal
)

export const bookMakerOrderLabelWorkflow = createWorkflow(
  "book-link-maker-order-label",
  (input: BookMakerOrderLabelInput) => {
    const reserved = reserveMakerLabelStep(input)
    const label = bookMakerCarrierLabelStep(input)
    const recorded = recordMakerLabelStep(
      transform({ reserved, label, input }, (d) => ({
        order: { id: d.reserved.order.id, partner_id: d.reserved.order.partner_id },
        label: d.label,
        by: d.input.by ?? null,
      }))
    )
    return new WorkflowResponse(recorded)
  }
)

export type CancelMakerOrderLabelInput = {
  order: { id: string; partner_id: string }
  /** Set when the maker cancels their own label; left out when JYT staff do. */
  maker_partner_id?: string
  by?: string | null
  reason?: string | null
}

export const releaseMakerLabelStep = createStep(
  "release-link-maker-label",
  async (input: CancelMakerOrderLabelInput, { container }) =>
    runJournaled(container, (deps) =>
      releaseMakerLabel(deps, input.order, { makerPartnerId: input.maker_partner_id, by: input.by, reason: input.reason })
    ),
  compensateJournal
)

export const cancelCarrierBookingStep = createStep(
  "cancel-link-maker-carrier-booking",
  async (label: { carrier: string; awb: string; provider_refs?: Record<string, any> | null }, { container }) => {
    // Throws when the carrier refuses: the books are then put back as they were.
    await cancelMakerCarrierBooking(container, label)
    return new StepResponse({ canceled: true })
  }
)

/**
 * Cancel a booked label before pickup. The books first (charge back to the
 * seller's balance, order "accepted" again), then the carrier: if the carrier
 * will not cancel, the books go back and the label stands.
 */
export const cancelMakerOrderLabelWorkflow = createWorkflow(
  "cancel-link-maker-order-label",
  (input: CancelMakerOrderLabelInput) => {
    const released = releaseMakerLabelStep(input)
    cancelCarrierBookingStep(transform({ released }, (d) => d.released.label))
    return new WorkflowResponse(released)
  }
)
