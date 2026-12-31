import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { type OwnCourier, saveOwnCourier } from "../../lib/own-courier"
import { tellParcelMoved } from "../../lib/parcel-bells"
import {
  assertPartnerMaySendFrom,
  openCourierBooking,
  transferCost,
  refuseCustomerParcel,
  transferParcelEnds,
} from "../../lib/courier-booking/book"
import { offeredPricePaise, priceParcel } from "../../lib/courier-booking/price"
import { indiaPostBooker } from "../../lib/courier-booking/booker"
import { readParcel, readPickupDate } from "../../lib/courier-booking/rules"
import { assertWithinSendable, piecesAlreadySent } from "../../lib/producer-run-sends"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { resolveShippingProvider } from "../../modules/shipping-providers/resolver"
import {
  ensureCarrierPickup,
  isInlineOriginPickupCarrier,
} from "../../modules/shipping-providers/carrier-pickups"
import { originAddressFromLocation } from "../../modules/shipping-providers/origin-address"
import {
  b2bRoutingEnabled,
  isB2bLaneCarrier,
  laneForShipment,
} from "../../modules/shipping-providers/shipment-lane"
import {
  billingHasPayerTaxId,
  decideCustomerPayerGst,
  resolveConsigneeGst,
} from "../../modules/shipping-providers/delhivery-b2b/payer-gst"
import { resolvePlatformTaxIdForCountry } from "../../modules/shipping-providers/seller-tax-id"
import { describeIntlPrereqError } from "../../modules/shipping-providers/shiprocket/client"
import type {
  Dimensions,
  FreightBillingAddress,
  FreightMode,
} from "../../modules/shipping-providers/provider-interface"
import { resolveBuyerType } from "../../lib/buyer-type"
import {
  missingDestinationAddressFields,
  normalizeDimensionsCm,
  resolveInventoryDestinationAddress,
} from "../inventory_orders/lib/inventory-order-shipment"
import {
  buildTransferShipmentInput,
  DEFAULT_TRANSFER_WEIGHT_GRAMS,
  transferQuantity,
  transferShipmentKind,
} from "./lib/goods-transfer-shipment"
import { resolvePartnerLocation } from "./lib/partner-location"
import { readSendToOrders } from "./lib/run-send-to"

/**
 * #891 — move a production run's output from where it was made to wherever it
 * needs to go next (a finishing partner, a QC/packaging warehouse, or stock).
 *
 * Reuses the shipment machinery wholesale: `resolveShippingProvider` (so both
 * Shiprocket and Delhivery work here on day one), `ensureCarrierPickup`
 * for the origin, `resolveInventoryDestinationAddress` for the destination, and
 * an `inventory_shipment` row for the carrier refs so the existing tracking
 * webhook needs no new routing. What's new is only the `goods_transfer` row
 * recording the movement's intent.
 *
 * A carrier booking is OPTIONAL. A hop between two of our own locations is
 * frequently someone driving a van, and that is still a real transfer whose
 * inventory consequences matter — so `carrier: undefined` records a `draft`
 * transfer with no AWB rather than refusing the movement.
 */

export type CreateProductionRunTransferInput = {
  productionRunId: string
  /** Destination stock location. Exactly one of this and `toOrderId`. */
  toLocationId?: string
  /**
   * The customer leg: ship to this order's shipping address. The transfer row
   * then carries `to_order_id` and a null `to_location_id`, which the receipt
   * already reads as "customer leg, no stock to post".
   */
  toOrderId?: string
  /** Origin; defaults to the run's own goods location (see below). */
  fromLocationId?: string
  reason?: "finishing" | "qc" | "packaging" | "stock" | "customer" | "other"
  /** Units moving in this hop; defaults to what the run produced. */
  quantity?: number
  /**
   * Book with this carrier. Omitted → a `draft` transfer with no carrier
   * booking (a self-driven hop), which is a legitimate movement, not an error.
   */
  carrier?: string
  /** The sender's own courier: its name and number are kept, nothing is booked. Not with `carrier`. */
  ownCourier?: OwnCourier
  weightGrams?: number
  dimensionsCm?: Dimensions & { breadth?: number }
  preferredCourierId?: string | number
  /**
   * #2949, Delhivery B2B only (as on inventory-order shipments). Left out: the
   * freight comes off our account. "fod" (to-pay) needs the paying
   * consignee's GST number; when the billing address has none it is read from
   * our records: the destination partner's, JYT's for our own location, or a
   * business BUYER's own on the customer leg (never JYT's for a customer).
   */
  freightMode?: FreightMode
  billingAddress?: FreightBillingAddress
  /**
   * Founder, 2026-12-28: insure this hop in transit. Omitted → the run's own
   * choice (`insure_in_transit`, off by default). Only a courier booking on a
   * carrier that supports it (Delhivery B2B) can be insured; anything else is
   * refused before anything is written, never booked silently uninsured.
   */
  insurance?: boolean
  /** India Post: the day the postman comes, YYYY-MM-DD. Omitted → the first possible. */
  pickupDate?: string
  /** The partner sending it; the run's maker unless given. Partner sends only. */
  partnerId?: string
  /** Acting user's email recorded on a freshly-registered pickup (#427). */
  actingEmail?: string
  notes?: string
  /**
   * The cancelled hop this one replaces (#891 follow-up).
   *
   * 🔑 A re-booking is a NEW row, never an edit of the old one. The original
   * carries an AWB the carrier really issued and really cancelled; rewriting it
   * would erase the fact that the first attempt happened, and the transfer list
   * is the only record of what physically moved. So both rows survive and point
   * at each other — `replaces_transfer_id` here, `replaced_by_transfer_id`
   * there.
   *
   * 🔴 Only a CANCELLED transfer can be replaced. Replacing a live one would
   * leave two open movements for the same goods, and the second would silently
   * double-count the moment inventory learns to follow a transfer (S3).
   */
  replacesTransferId?: string
  /** Who reads the error — carrier-account failures are not a partner's doing. */
  audience?: "admin" | "partner"
  /** Extra facts stamped on the transfer row (e.g. #2935 `handover_to_run_id`). */
  metadata?: Record<string, unknown>
}

export type ProductionRunTransferResult = {
  transfer_id: string
  status: string
  from_location_id: string
  /** Null on the customer leg. */
  to_location_id: string | null
  to_order_id?: string | null
  quantity: number
  carrier?: string
  awb?: string
  tracking_url?: string
  label_url?: string
  shipment_id?: string
  /** India Post: nothing is booked until JYT confirms it. */
  booking_stage?: "waiting_confirm"
}

/** Fetch a stock location with the address the carrier needs. */
async function getStockLocation(
  container: MedusaContainer,
  id: string
): Promise<any | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  try {
    const { data } = await query.graph({
      entity: "stock_location",
      fields: ["id", "name", "metadata", "address.*"],
      filters: { id },
    })
    return data?.[0] || null
  } catch {
    return null
  }
}

/**
 * Where the run's goods physically are.
 *
 * Explicit input wins. Otherwise fall back to the location `stockFinishedGoodsStep`
 * would have stocked them at — the producing partner's store → default sales
 * channel → first stock location. That fallback is a RECONSTRUCTION, not a
 * record: nothing on the run says where its output was stocked (#891 S1 exists
 * to fix exactly that), so it is correct only for goods that have never moved.
 * Once a run has an earlier delivered transfer, THAT destination is where the
 * goods are, and it wins over the partner default.
 */
export async function resolveRunGoodsLocation(
  container: MedusaContainer,
  run: { id: string; partner_id?: string | null }
): Promise<string | undefined> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  // A previous hop that has been received is the most recent truth about where
  // the goods are — more reliable than any partner default.
  try {
    const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const prior = await service.listGoodsTransfers(
      { production_run_id: run.id, status: "delivered" },
      { order: { received_at: "DESC" }, take: 1 }
    )
    const landedAt = prior?.[0]?.to_location_id
    if (landedAt) return String(landedAt)
  } catch {
    // No transfers yet (or the listing failed) — fall through to the default.
  }

  /**
   * 🔴 Was a second, independent copy of the partner → stores[0] → channel →
   * stock_locations[0] walk, failing to `undefined` at every hop with no log —
   * the same four hops `stockFinishedGoodsStep` used, maintained separately.
   *
   * Two copies of a location lookup is worse than one wrong one: fix either
   * alone and completion and transfer start disagreeing about the same physical
   * warehouse. Both now call `resolvePartnerLocation`, which asks the typed
   * partner→location link first and says which hop broke. #2053
   */
  const resolved = await resolvePartnerLocation(container, run.partner_id)
  return resolved.location_id
}

/**
 * Put the hop on the run's timeline.
 *
 * A goods movement is exactly the kind of thing someone opening a run wants to
 * see next to "partner marked the run finished" — but transfers used to write
 * only a `goods_transfer` row, so the timeline showed the run being made and
 * then nothing about the goods leaving. Best-effort throughout: the transfer
 * (and any carrier booking it paid for) is already real, and must never be
 * undone because an audit row failed to write.
 */
async function recordTransferActivity(
  container: MedusaContainer,
  run: { id: string; partner_id?: string | null },
  transfer: ProductionRunTransferResult,
  extra: {
    reason?: string
    notes?: string | null
    /**
     * The cancelled hop this one re-books, when there is one.
     *
     * 🔑 It lives on the transfer's metadata already, but the ACTIVITY row is
     * the permanent record — a transfer can be hard-deleted, and the timeline
     * is then the only place the chain survives. The admin timeline resolves it
     * from either source (#1542) so rows written before this stamp still read
     * as a chain; new rows carry it themselves.
     */
    replacesTransferId?: string | null
    /** "#5024" for the customer leg, so the timeline line reads. */
    toOrderLabel?: string | null
  }
): Promise<void> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)

    const [from, to] = await Promise.all([
      getStockLocation(container, transfer.from_location_id),
      transfer.to_location_id
        ? getStockLocation(container, transfer.to_location_id)
        : Promise.resolve(null),
    ])
    const fromName = from?.name || transfer.from_location_id
    // The customer's name stays off the timeline: the order says who it is.
    const toName = transfer.to_location_id
      ? to?.name || transfer.to_location_id
      : `the customer (order ${extra.toOrderLabel || transfer.to_order_id})`

    const summary = transfer.carrier
      ? `${transfer.quantity} unit${transfer.quantity === 1 ? "" : "s"} shipped ${fromName} → ${toName} via ${transfer.carrier}${transfer.awb ? ` (AWB ${transfer.awb})` : ""}`
      : `${transfer.quantity} unit${transfer.quantity === 1 ? "" : "s"} recorded moving ${fromName} → ${toName} (no carrier)`

    await runService.createProductionRunActivities({
      production_run_id: run.id,
      activity_type: "lifecycle_event",
      kind: transfer.carrier ? "goods_transfer_shipped" : "goods_transfer_recorded",
      actor_type: "system",
      actor_id: null,
      partner_id: run.partner_id ?? null,
      channel: null,
      message_id: null,
      template_name: null,
      recipient: null,
      summary,
      payload: {
        goods_transfer_id: transfer.transfer_id,
        from_location_id: transfer.from_location_id,
        to_location_id: transfer.to_location_id,
        to_order_id: transfer.to_order_id ?? null,
        quantity: transfer.quantity,
        reason: extra.reason ?? null,
        notes: extra.notes ?? null,
        replaces_transfer_id: extra.replacesTransferId ?? null,
        carrier: transfer.carrier ?? null,
        awb: transfer.awb ?? null,
        tracking_url: transfer.tracking_url ?? null,
        shipment_id: transfer.shipment_id ?? null,
      },
      occurred_at: new Date(),
    })
  } catch (e: any) {
    logger.error(
      `[goods-transfer] transfer ${transfer.transfer_id} saved but timeline write failed: ${e?.message}`
    )
  }
}

/**
 * PURE: may this cancelled hop be replaced by a new one?
 *
 * Split out because it is the whole decision, and both wrong answers are
 * expensive: replacing a transfer on ANOTHER run links two unrelated movements
 * and misreports where goods are, while replacing a LIVE one leaves two open
 * movements for the same consignment — which double-counts the moment
 * inventory learns to follow a transfer (S3). Testable without a container, a
 * carrier account, or a real waybill.
 *
 * Throws rather than returning false: every caller's only sensible response is
 * to stop, and a boolean invites one of them not to.
 */
export function assertReplaceableTransfer(
  replaced: { id?: string; production_run_id?: string; status?: string } | null,
  runId: string,
  requestedId: string
): void {
  if (!replaced || replaced.production_run_id !== runId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Goods transfer ${requestedId} not found on production run ${runId}, so it cannot be the hop this one replaces.`
    )
  }
  if (replaced.status !== "cancelled") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Transfer ${replaced.id} is "${replaced.status}", not cancelled — replacing a live hop would leave two open movements for the same goods. Cancel it first.`
    )
  }
}

/**
 * A hop whose carrier booking failed before anything was booked: cancel its
 * `draft` so it stops blocking the next attempt (#3109). Conditional on the row
 * still being a draft — never touches a hop that got further. Best-effort: the
 * caller still sees the booking error either way.
 */
export async function cancelUnbookedDraft(
  transferService: any,
  transferId: string,
  bookingError: any,
  logger?: any
): Promise<boolean> {
  try {
    const row = await transferService.retrieveGoodsTransfer(transferId).catch(() => null)
    if (!row || row.status !== "draft") return false
    await transferService.updateGoodsTransfers({
      id: transferId,
      status: "cancelled",
      metadata: {
        ...((row.metadata ?? {}) as Record<string, unknown>),
        booking_failed: {
          message: String(bookingError?.message ?? bookingError).slice(0, 500),
          at: new Date().toISOString(),
        },
      },
    })
    return true
  } catch (e: any) {
    logger?.error?.(`[goods-transfer] ${transferId}: booking failed and the draft could not be cancelled: ${e?.message}`)
    return false
  }
}

/** Carriers whose bookings can carry transit insurance (Delhivery B2B's `rov_insurance`). */
export const INSURABLE_CARRIERS = new Set(["delhivery"])

/**
 * PURE. Whether this hop is insured, or why it cannot be (founder,
 * 2026-12-28: insurance off by default, the producer may ask for it).
 *
 *  - asked explicitly → that answer; else the run's own choice;
 *  - insured by hand (no carrier) → refused when asked explicitly; a run that
 *    prefers insurance can still be carried by hand (no courier, so a loss is
 *    JYT's, as for any uninsured hop);
 *  - insured on a carrier that cannot insure → refused, never booked
 *    silently uninsured.
 */
export function transferInsurance(input: {
  asked?: boolean
  run_default?: boolean
  carrier?: string | null
}): boolean {
  const want = input.asked ?? input.run_default === true
  if (!want) return false
  if (!input.carrier) {
    if (input.asked === true) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Insurance needs a courier booking. Choose a carrier that insures (Delhivery), or send the pieces without insurance."
      )
    }
    return false
  }
  if (!INSURABLE_CARRIERS.has(String(input.carrier).toLowerCase())) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${input.carrier} cannot insure parcels here; only Delhivery (B2B) can. ${input.asked === true ? "Book with Delhivery, or send without insurance (insurance: false)." : "This job asks for insured transit: book with Delhivery, or send with insurance: false."} Nothing was booked.`
    )
  }
  return true
}

const isIndiaPost = (carrier?: string) => String(carrier || "").trim().toLowerCase() === "india_post"

/** Two boxes alike are real, but not a moment apart: that is one press too many, and India Post can't cancel. */
const SAME_PRESS_MS = 2 * 60_000

async function refuseSecondPress(container: MedusaContainer, run: any, input: CreateProductionRunTransferInput) {
  const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const recent: any[] = await goods.listGoodsTransfers(
    {
      production_run_id: run.id,
      status: ["draft", "in_transit"],
      to_location_id: input.toLocationId ?? null,
      created_at: { $gt: new Date(Date.now() - SAME_PRESS_MS) },
    },
    { take: null }
  )
  const same = recent.filter((t) => t.shipment_id && Number(t.quantity) === transferQuantity(run, input.quantity)).map((t) => t.shipment_id)
  if (!same.length) return
  const booked = await goods.listInventoryShipments({ id: same, carrier: "india_post" }, { take: 1 })
  if (booked.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "You just sent a parcel like this by India Post. If this is a second box, wait two minutes and send it again."
    )
  }
}

/** Everything that can refuse an India Post parcel, before anything is saved. */
async function prepareIndiaPost(
  container: MedusaContainer,
  input: CreateProductionRunTransferInput,
  run: any,
  fromLocationId: string
) {
  refuseCustomerParcel(input.toOrderId)
  const booker = indiaPostBooker()
  if (!booker) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "India Post can't be booked for this job. Choose another courier.")
  }
  if (input.freightMode || input.billingAddress) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "India Post can't collect the freight from the receiver.")
  }
  const partnerId = input.audience === "partner" ? input.partnerId ?? run.partner_id ?? null : null
  if (partnerId) {
    // Read again here, in turn: two taps must not send the same pieces twice.
    assertWithinSendable(run, await piecesAlreadySent(container, run.id), transferQuantity(run, input.quantity))
    await assertPartnerMaySendFrom(container, {
      partnerId,
      locationId: fromLocationId,
      usual: await resolveRunGoodsLocation(container, run),
    })
  }
  await refuseSecondPress(container, run, input)
  const parcel = readParcel(input)
  const ends = transferParcelEnds(container, { fromLocationId, toLocationId: input.toLocationId, toOrderId: input.toOrderId })
  return {
    booker,
    partnerId,
    parcel,
    quotedPaise: offeredPricePaise(await priceParcel(ends, parcel)),
    pickupDate: readPickupDate(input.pickupDate, booker.pickup, new Date()),
  }
}

/**
 * Give a hop to India Post through JYT's account (`lib/courier-booking`). The
 * hop stays a `draft` with a parcel that waits: it leaves when JYT confirms.
 */
async function sendByIndiaPost(
  container: MedusaContainer,
  input: CreateProductionRunTransferInput,
  run: any,
  base: ProductionRunTransferResult,
  prepared: Awaited<ReturnType<typeof prepareIndiaPost>>
): Promise<ProductionRunTransferResult> {
  const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  let shipmentId: string | undefined
  try {
    const shipment = await goods.createInventoryShipments({
      carrier: "india_post",
      pickup_stock_location_id: base.from_location_id,
      status: "booking_pending",
      weight_grams: prepared.parcel.weightGrams,
      dimensions_cm: prepared.parcel.box,
      metadata: {
        context: "goods_transfer",
        goods_transfer_id: base.transfer_id,
        manual_booking: { notes: input.notes ?? null, requested_at: new Date().toISOString() },
      },
    })
    shipmentId = shipment.id
    await goods.updateGoodsTransfers({ id: base.transfer_id, shipment_id: shipment.id })
    await openCourierBooking(
      container,
      {
        shipmentId: shipment.id,
        transferId: base.transfer_id,
        runId: run.id,
        partnerId: prepared.partnerId,
        requestedBy: input.actingEmail ?? null,
        pickupDate: prepared.pickupDate,
        quotedPaise: prepared.quotedPaise,
        cost: await transferCost(container, run, base.to_location_id, prepared.partnerId),
      },
      { booker: prepared.booker }
    )
  } catch (e: any) {
    // The booking was never saved, so nothing was asked of India Post.
    if (shipmentId) await goods.updateInventoryShipments({ id: shipmentId, status: "cancelled" }).catch(() => undefined)
    await cancelUnbookedDraft(goods, base.transfer_id, e, container.resolve(ContainerRegistrationKeys.LOGGER))
    throw e
  }
  return { ...base, carrier: "india_post", shipment_id: shipmentId, booking_stage: "waiting_confirm" }
}

export const createProductionRunTransfer = (
  container: MedusaContainer,
  input: CreateProductionRunTransferInput
): Promise<ProductionRunTransferResult> =>
  isIndiaPost(input.carrier)
    ? (container.resolve(Modules.LOCKING) as any).execute(
        `india-post-transfer:${input.productionRunId}`,
        () => createTransfer(container, input),
        { timeout: 30 }
      )
    : createTransfer(container, input)

async function createTransfer(
  container: MedusaContainer,
  input: CreateProductionRunTransferInput
): Promise<ProductionRunTransferResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const transferService: any = container.resolve(FULLFILLED_ORDERS_MODULE)

  const run = await runService
    .retrieveProductionRun(input.productionRunId)
    .catch(() => null)
  if (!run) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Production run ${input.productionRunId} not found`
    )
  }

  if (input.ownCourier && input.carrier) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Give your own courier, or a courier we book. Not both.")
  }
  const fromLocationId =
    input.fromLocationId || (await resolveRunGoodsLocation(container, run))
  if (!fromLocationId) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      // A partner's app has no source to pass: say who can fix it.
      input.audience === "partner"
        ? "We don't know which of your places this work is leaving from. Ask JYT to set your pickup location, then try again."
        : "Could not determine where this run's goods are. Pass an explicit source location, or link the partner to the stock location that holds their goods."
    )
  }
  if (!input.toLocationId === !input.toOrderId) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "A transfer needs exactly one destination: a stock location or a customer order."
    )
  }
  if (input.toLocationId && fromLocationId === input.toLocationId) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "The source and destination locations are the same — there is nothing to move."
    )
  }

  const toLocation = input.toLocationId
    ? await getStockLocation(container, input.toLocationId)
    : null
  if (input.toLocationId && !toLocation) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Destination stock location ${input.toLocationId} not found`
    )
  }

  // The customer leg ships to the order's shipping address as it reads NOW,
  // so an address corrected after staff set the destination wins.
  let toOrder: any = null
  if (input.toOrderId) {
    toOrder =
      (await readSendToOrders(container, [input.toOrderId])).get(input.toOrderId) ?? null
    if (!toOrder) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Destination order ${input.toOrderId} not found`
      )
    }
  }
  const toOrderLabel = toOrder
    ? toOrder.display_id
      ? `#${toOrder.display_id}`
      : String(toOrder.id)
    : null
  const defaultReason = input.toOrderId ? "customer" : "stock"

  // #2949 (founder 2026-12-25): on the customer leg, a BUSINESS buyer goes
  // B2B like any run transfer; an individual (or a buyer nobody typed) goes
  // by weight. Read from the order, then the buyer's customer record.
  const buyer = toOrder ? resolveBuyerType(toOrder, toOrder.customer) : null

  /**
   * The hop being re-booked, when this is a replacement.
   *
   * Validated BEFORE anything is created: a replacement that names a transfer
   * on another run, or one that is still live, is a mistake worth refusing
   * rather than a link worth writing. Checked here rather than in the route so
   * the partner mirror gets the same guard for free.
   */
  let replaced: any = null
  if (input.replacesTransferId) {
    replaced = await transferService
      .retrieveGoodsTransfer(input.replacesTransferId)
      .catch(() => null)

    assertReplaceableTransfer(replaced, run.id, input.replacesTransferId)
  }

  const quantity = transferQuantity(run, input.quantity)

  const insure = transferInsurance({
    asked: input.insurance,
    run_default: run?.insure_in_transit === true,
    carrier: input.carrier,
  })

  const indiaPost = isIndiaPost(input.carrier) ? await prepareIndiaPost(container, input, run, fromLocationId) : null

  // The transfer row is created FIRST, before any carrier call. Two reasons:
  // the carrier reference has to be per-hop (`create/adhoc` dedupes on it, and
  // two hops of one run sharing a reference would assign against each other's
  // shipment — #1225), and a booking that fails then leaves a visible `draft`
  // the operator can retry, rather than a movement that never existed.
  const transfer = await transferService.createGoodsTransfers({
    production_run_id: run.id,
    design_id: run.design_id ?? null,
    quantity,
    from_location_id: fromLocationId,
    to_location_id: input.toLocationId ?? null,
    to_order_id: input.toOrderId ?? null,
    reason: input.reason || defaultReason,
    status: "draft",
    notes: input.notes ?? null,
    metadata:
      replaced || input.metadata
        ? { ...(input.metadata ?? {}), ...(replaced ? { replaces_transfer_id: replaced.id } : {}) }
        : null,
  })

  /**
   * Point the cancelled row FORWARD at its replacement.
   *
   * Best-effort and merged, never assigned: `metadata` is a shared blob, and
   * the new transfer already carries the backward link — so a failure here
   * costs a convenience, not the history. Losing whatever else was in that blob
   * to a wholesale overwrite would cost real information.
   */
  if (replaced) {
    try {
      await transferService.updateGoodsTransfers({
        id: replaced.id,
        metadata: {
          ...((replaced.metadata ?? {}) as Record<string, unknown>),
          replaced_by_transfer_id: transfer.id,
        },
      })
    } catch (e: any) {
      logger.error(
        `[goods-transfer] ${transfer.id} replaces ${replaced.id} but the back-link write failed: ${e?.message}`
      )
    }
  }

  const base: ProductionRunTransferResult = {
    transfer_id: transfer.id,
    status: "draft",
    from_location_id: fromLocationId,
    to_location_id: input.toLocationId ?? null,
    to_order_id: input.toOrderId ?? null,
    quantity,
  }

  // No carrier asked for → a self-driven hop. The transfer stands on its own.
  if (!input.carrier) {
    if (input.ownCourier) {
      try {
        await saveOwnCourier(container, transfer.id, input.ownCourier)
      } catch (e: any) {
        await cancelUnbookedDraft(transferService, transfer.id, e, logger)
        throw e
      }
      Object.assign(base, {
        status: "in_transit",
        carrier: input.ownCourier.carrier_name,
        awb: input.ownCourier.tracking_number,
      })
    }
    await recordTransferActivity(container, run, base, {
      reason: input.reason || defaultReason,
      notes: input.notes ?? null,
      replacesTransferId: replaced?.id ?? null,
      toOrderLabel,
    })
    await tellParcelMoved(container, transfer.id, "sent")
    return base
  }

  if (indiaPost) return sendByIndiaPost(container, input, run, base, indiaPost)

  const carrier = input.carrier
  /**
   * #3109 gap: everything from here until the carrier confirms the booking runs
   * inside one try. A failure in this window means NOTHING was booked, so the
   * draft row written above is cancelled (with the reason) instead of being
   * left behind — a left-over draft counted as a live hop and refused every
   * later handover of the same pieces. After a successful booking nothing is
   * undone: a waybill exists and the row must say so.
   */
  let result
  let pickupLocationName: string
  try {
  const provider = await resolveShippingProvider(container, carrier)
  if (!provider.createShipment) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${carrier} provider does not support shipment creation`
    )
  }

  // #2949: which lane this hop is on, decided exactly as the carrier's lane
  // router will decide it (same helper, same weight and box), so the pickup
  // registration and the booking agree. A hop to a location or a business
  // buyer is B2B whatever it weighs; to an individual, by weight.
  const dimensionsCm = normalizeDimensionsCm(input.dimensionsCm as any)
  const destinationKind = toOrder ? ("customer" as const) : ("location" as const)
  const shipmentKind = transferShipmentKind({ destinationKind, buyerType: buyer?.type })
  const onB2bLane =
    b2bRoutingEnabled() &&
    laneForShipment({
      weight_grams: input.weightGrams || DEFAULT_TRANSFER_WEIGHT_GRAMS,
      dimensions_cm: dimensionsCm,
      shipment_kind: shipmentKind,
    }).lane === "b2b"

  // Origin: the source location must be a registered carrier pickup. Reuse the
  // recorded nickname when there is one; otherwise register on the fly. There is
  // deliberately NO any-registered-pickup fallback — every party shares one
  // Shiprocket account, so "first registered pickup" is someone else's warehouse.
  const fromLocation = await getStockLocation(container, fromLocationId)
  try {
    // Register with the carrier actually being used. This used to always call
    // Shiprocket, so a Delhivery transfer shipped from a nickname Delhivery had
    // never heard of and was refused every time.
    pickupLocationName = await ensureCarrierPickup(container, carrier, fromLocationId, {
      email: input.actingEmail,
      metadata: fromLocation?.metadata,
      name: fromLocation?.name,
      // #2949: with routing on, a hop on the B2B lane (see `onB2bLane`)
      // uses the B2B account. Delhivery B2B keeps its own warehouse list and
      // registers the ship-from from `from` itself.
      lane: onB2bLane ? "b2b" : "b2c",
    })
  } catch (e: any) {
    // Don't append a guess at the cause — the registration errors already name
    // the missing fields, and blaming "phone + pincode" for (say) an address
    // line the carrier rejected sends the operator to fix the wrong thing.
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `The source location "${fromLocation?.name || fromLocationId}" could not be registered as a ${carrier} pickup: ${e?.message}`
    )
  }

  // Destination: a stock location carries a proper structured address, which is
  // exactly what the inventory-order path already knows how to turn into a
  // carrier-acceptable one. There is no free-form override here — a transfer
  // ships to a location, not to a person.
  //
  // The customer leg is the one exception: it ships to the order's own
  // shipping address, and uses nothing else about the customer.
  const destinationAddress = toOrder
    ? resolveInventoryDestinationAddress(toOrder.shipping_address, null, null)
    : resolveInventoryDestinationAddress(null, toLocation.address, toLocation.name)
  const missing = missingDestinationAddressFields(destinationAddress)
  if (missing.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      toOrder
        ? `The shipping address on order ${toOrderLabel} is incomplete (missing ${missing.join(", ")}). Complete it before booking a carrier for this transfer.`
        : `Destination location "${toLocation.name || input.toLocationId}" has an incomplete address (missing ${missing.join(", ")}). Complete it before booking a carrier for this transfer.`
    )
  }

  const taxId = await resolvePlatformTaxIdForCountry(
    container,
    destinationAddress.country_code || "IN"
  )

  // The ship-from, inline. DTDC / Blue Dart and the B2B accounts read the
  // origin from `from`; registry carriers ignore it. Where it is the only
  // origin the carrier gets, an incomplete address is refused here, before
  // anything is booked, with the fix.
  const origin = originAddressFromLocation(fromLocation)
  const b2bLane = onB2bLane && isB2bLaneCarrier(carrier)
  if (!origin && (isInlineOriginPickupCarrier(carrier) || b2bLane)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `The source location "${fromLocation?.name || fromLocationId}" has no complete address (street line and pincode), and ${carrier}${b2bLane ? " B2B" : ""} takes the ship-from from it. Complete the location's address, then book again.`
    )
  }

  const shipmentInput = buildTransferShipmentInput(run, {
    pickupLocationName,
    destinationAddress,
    quantity,
    weightGrams: input.weightGrams,
    // breadth → width, or the operator's breadth is silently dropped and the
    // carrier defaults the box to 10 cm.
    dimensionsCm,
    preferredCourierId: input.preferredCourierId,
    taxId,
    transferId: transfer.id,
    from: origin,
    destinationKind,
    buyerType: buyer?.type,
  })

  // #2949: who pays the freight (Delhivery B2B; refused by the lane router on
  // any other account). A to-pay booking needs the payer's GST number; when
  // the operator gave neither a GSTIN nor a PAN, read it from our records.
  // 🔴 On the customer leg only the buyer's own GSTIN will do, never JYT's.
  if (input.freightMode) shipmentInput.freight_mode = input.freightMode
  // Only reached on a carrier that can insure (checked above); the lane router
  // still refuses insurance on a retail-lane booking rather than drop it.
  if (insure) shipmentInput.insurance = true
  if (input.billingAddress) shipmentInput.billing_address = { ...input.billingAddress }
  if (
    input.freightMode === "fod" &&
    shipmentInput.billing_address &&
    !billingHasPayerTaxId(shipmentInput.billing_address)
  ) {
    const payer = buyer
      ? decideCustomerPayerGst({ ...buyer, order_label: toOrderLabel })
      : await resolveConsigneeGst(container, toLocation)
    if (payer.gst_number === null) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `A to-pay booking (the consignee pays the freight) needs the payer's GST number. ${payer.reason} Nothing was booked.`
      )
    }
    shipmentInput.billing_address.gst_number = payer.gst_number
  }

  try {
    result = await provider.createShipment(shipmentInput)
  } catch (e: any) {
    // Carrier-account failures (empty wallet, KYC, settlement bank) are none of
    // a partner's doing and unfixable from a dashboard they can't log into.
    const gate = describeIntlPrereqError({
      message: e?.message,
      fieldErrors: e?.fieldErrors,
    })
    if (gate?.reason === "insufficient_balance") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        input.audience === "partner" ? gate.partnerMessage : gate.message
      )
    }
    throw e
  }
  } catch (bookingError: any) {
    await cancelUnbookedDraft(transferService, transfer.id, bookingError, logger)
    throw bookingError
  }

  // Carrier refs land on an `inventory_shipment` row — the same shape the
  // tracking webhook already matches AWBs against, so a transfer tracks without
  // a second webhook path. Best-effort: the carrier shipment exists and has been
  // paid for; a persistence hiccup must not fail the call.
  let shipmentRecordId: string | undefined
  try {
    const record = await transferService.createInventoryShipments({
      carrier,
      awb: result.awb ?? null,
      tracking_number: result.tracking_number ?? null,
      tracking_url: result.tracking_url ?? null,
      label_url: result.label_url ?? null,
      pickup_location_name: pickupLocationName,
      pickup_stock_location_id: fromLocationId,
      status: "created",
      weight_grams: input.weightGrams ?? null,
      dimensions_cm: input.dimensionsCm ?? null,
      provider_refs: result.provider_refs ?? null,
      metadata: { context: "goods_transfer", goods_transfer_id: transfer.id },
    })
    shipmentRecordId = record.id
  } catch (e) {
    logger.error(
      `Failed to persist inventory_shipment for goods transfer ${transfer.id} (AWB ${result.awb}):`,
      e as Error
    )
  }

  await transferService.updateGoodsTransfers({
    id: transfer.id,
    status: "in_transit",
    shipped_at: new Date(),
    shipment_id: shipmentRecordId ?? null,
  })

  const shipped: ProductionRunTransferResult = {
    ...base,
    status: "in_transit",
    carrier,
    awb: result.awb,
    tracking_url: result.tracking_url,
    label_url: result.label_url,
    shipment_id: shipmentRecordId,
  }

  await recordTransferActivity(container, run, shipped, {
    reason: input.reason || defaultReason,
    notes: input.notes ?? null,
    replacesTransferId: replaced?.id ?? null,
    toOrderLabel,
  })
  await tellParcelMoved(container, transfer.id, "sent")

  return shipped
}

const createProductionRunTransferStep = createStep(
  "create-production-run-transfer",
  async (input: CreateProductionRunTransferInput, { container }) => {
    const result = await createProductionRunTransfer(container, input)
    return new StepResponse(result)
  }
)

export const createProductionRunTransferWorkflow = createWorkflow(
  "create-production-run-transfer",
  (input: CreateProductionRunTransferInput) => {
    const result = createProductionRunTransferStep(input)
    return new WorkflowResponse(result)
  }
)
