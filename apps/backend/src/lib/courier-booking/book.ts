import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import InventoryOrdersStockLocationsLink from "../../links/inventory-orders-stock-locations"
import { DESIGN_MODULE } from "../../modules/designs"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { PARTNER_MODULE } from "../../modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { originAddressFromLocation, resolveOriginAddress } from "../../modules/shipping-providers/origin-address"
import type { ShipmentAddress } from "../../modules/shipping-providers/provider-interface"
import { INDIA_POST_AUTO_BOOK_EVENT } from "../../workflows/inventory_orders/lib/india-post-proxy"
import { resolveInventoryDestinationAddress } from "../../workflows/inventory_orders/lib/inventory-order-shipment"
import {
  sendManualBookingAlert,
  adminProductionRunUrl,
} from "../../workflows/inventory_orders/lib/manual-booking-alert"
import { recordInventoryOrderActivity } from "../../workflows/inventory_orders/lib/record-inventory-order-activity"
import { readSendToOrders } from "../../workflows/production-runs/lib/run-send-to"
import { partnerOwnLocationIds } from "../producer-run-access"
import { producerOfRun } from "../producer-run-sends"
import { indiaPostBooker, type BookingResult, type IndiaPostBooker } from "./booker"
import {
  decideCostBearer,
  pickupDateProblem,
  staffCourierBooking,
  WAITING_FOR_JYT,
  type CostBearer,
  type CourierBookingRow,
} from "./rules"
import { courierBookingById, moveCourierBooking, reserveCourierBooking, type NewCourierBooking } from "./store"

/**
 * Starting an India Post booking and reading how it went. Shared by
 * inventory-order shipments and production-run transfers.
 *
 * open → (event) → start → check … → awaiting_confirmation | unclear | not_booked
 *
 * Every ending needs a person at JYT, so every ending tells staff. The partner
 * hears nothing until JYT confirms (`settle.ts`).
 */

export type Deps = { booker?: IndiaPostBooker | null; now?: () => Date }

const bookerOf = (deps: Deps) => (deps.booker !== undefined ? deps.booker : indiaPostBooker())
const nowOf = (deps: Deps) => (deps.now ?? (() => new Date()))()

/* ------------------------------------------------------------- who pays */

/** Is this one of JYT's own warehouses? Throws when that cannot be read. */
async function isJytWarehouse(container: any, locationId: string | null | undefined): Promise<boolean> {
  if (!locationId) return false
  const rows = await container
    .resolve("location_ownership")
    .listLocationOwnerships({ stock_location_id: locationId, is_core: true }, { take: 1 })
  return rows.length > 0
}

type Cost = { bearer: CostBearer | null; reason: string }
/** A record we could not read decides nothing: staff say. */
const orAskStaff = (read: () => Promise<Cost>): Promise<Cost> =>
  read().catch(() => ({ bearer: null, reason: "The records could not be read." }))

export const orderCost = (
  container: any,
  order: { buyer_partner_id?: string | null },
  toLocationId: string | null,
  askedBy: string | null
): Promise<Cost> =>
  orAskStaff(async () =>
    decideCostBearer({
      kind: "inventory_order",
      buyer_partner_id: order.buyer_partner_id ?? null,
      to_jyt: await isJytWarehouse(container, toLocationId),
      asked_by: askedBy,
    })
  )

export const transferCost = (
  container: any,
  run: any,
  toLocationId: string | null,
  askedBy: string | null
): Promise<Cost> =>
  orAskStaff(async () => {
    const design = run.design_id
      ? await container.resolve(DESIGN_MODULE).retrieveDesign(run.design_id, { select: ["id", "owner_partner_id"] })
      : null
    return decideCostBearer({
      kind: "goods_transfer",
      to_jyt: await isJytWarehouse(container, toLocationId),
      producer_partner_id: await producerOfRun(container, run),
      design_owner_partner_id: design ? design.owner_partner_id ?? null : null,
      asked_by: askedBy,
    })
  })

/**
 * A partner may only send from a place that is theirs, or the place the work
 * already ships from: India Post would otherwise collect at someone else's door.
 */
export async function assertPartnerMaySendFrom(
  container: any,
  input: { partnerId: string | null; locationId: string | null | undefined; usual: string | null | undefined }
) {
  if (!input.partnerId || !input.locationId || input.locationId === input.usual) return
  if ((await partnerOwnLocationIds(container, input.partnerId)).includes(input.locationId)) return
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Send the parcel from one of your own locations.")
}

/* ---------------------------------------------------------------- open */

/** Save the booking and hand it to the background. Never waits for India Post. */
export async function openCourierBooking(
  container: any,
  input: Omit<NewCourierBooking, "booker">,
  deps: Deps = {}
): Promise<CourierBookingRow> {
  const booker = bookerOf(deps)
  if (!booker) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "India Post booking is not set up.")
  const booking = await reserveCourierBooking(container, { ...input, booker: booker.id }, nowOf(deps))
  if (booking.status === "not_booked") {
    await tellStaff(container, booking)
    return booking
  }
  await queueCourierBooking(container, booking)
  return booking
}

/** Hand a `queued` booking to the background; without an event bus, to staff. */
export async function queueCourierBooking(container: any, booking: CourierBookingRow) {
  try {
    await container.resolve(Modules.EVENT_BUS).emit({
      name: INDIA_POST_AUTO_BOOK_EVENT,
      data: { booking_id: booking.id },
    })
  } catch (e: any) {
    await end(container, booking, ["queued"], { state: "not_booked", error: `It could not be started: ${e?.message}` })
  }
}

/* --------------------------------------------------------------- parcel */

type Parcel = { from?: ShipmentAddress; to?: ShipmentAddress; shipment: any }

async function readParcelOf(container: any, booking: CourierBookingRow): Promise<Parcel> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const goods = container.resolve(FULLFILLED_ORDERS_MODULE)
  const shipment = await goods.retrieveInventoryShipment(booking.inventory_shipment_id)
  const originId = shipment.pickup_stock_location_id
  let dest: ReturnType<typeof resolveInventoryDestinationAddress>
  let destName: string | null = null
  let from = await resolveOriginAddress(container, originId)
  if (booking.goods_transfer_id) {
    const transfer = await goods.retrieveGoodsTransfer(booking.goods_transfer_id)
    if (transfer.to_order_id) {
      const order = (await readSendToOrders(container, [transfer.to_order_id])).get(transfer.to_order_id)
      dest = resolveInventoryDestinationAddress(order?.shipping_address, null, null)
    } else {
      const { data } = await query.graph({
        entity: "stock_location",
        fields: ["id", "name", "address.*"],
        filters: { id: transfer.to_location_id },
      })
      destName = data?.[0]?.name ?? null
      dest = resolveInventoryDestinationAddress(null, data?.[0]?.address, destName)
    }
  } else {
    const [{ data: orders }, { data: links }] = await Promise.all([
      query.graph({
        entity: "inventory_orders",
        fields: ["id", "shipping_address"],
        filters: { id: booking.inventory_order_id },
      }),
      query.graph({
        entity: (InventoryOrdersStockLocationsLink as any).entryPoint,
        fields: [
          "to_location",
          "from_location",
          "stock_location.id",
          "stock_location.name",
          "stock_location.address.*",
        ],
        filters: { inventory_orders_id: booking.inventory_order_id },
      }),
    ])
    const to = (links || []).find((l: any) => l?.to_location)?.stock_location
    destName = to?.name ?? null
    dest = resolveInventoryDestinationAddress(orders?.[0]?.shipping_address, to?.address, destName)
    if (!originId) {
      from = originAddressFromLocation((links || []).find((l: any) => l?.from_location)?.stock_location)
    }
  }
  return {
    shipment,
    from,
    to: {
      name: [dest.first_name, dest.last_name].filter(Boolean).join(" ") || dest.company || destName || "",
      phone: dest.phone || "",
      address_1: dest.address_1 || "",
      address_2: dest.address_2 || undefined,
      city: dest.city || "",
      state: dest.province || "",
      pincode: String(dest.postal_code || ""),
      country: String(dest.country_code || "IN").toUpperCase(),
    },
  }
}

/* -------------------------------------------------------- start, check */

/**
 * Ask the booker, once. The row moves to `booking` BEFORE the request leaves,
 * so a repeated event, or a crash half way, can never ask a second time.
 */
export async function startCourierBooking(
  container: any,
  bookingId: string,
  deps: Deps = {}
): Promise<CourierBookingRow> {
  const booking = await courierBookingById(container, bookingId)
  if (booking.status !== "queued") return booking
  const notBooked = (error: string) => end(container, booking, ["queued"], { state: "not_booked", error })

  const booker = bookerOf(deps)
  if (!booker) return notBooked("India Post booking is not set up")
  // It may have waited past the time a pickup today could still be asked for.
  const late = pickupDateProblem(booking.pickup_date, booker.pickup, nowOf(deps))
  if (late) return notBooked(late)
  let parcel: Parcel
  try {
    parcel = await readParcelOf(container, booking)
  } catch (e: any) {
    return notBooked(`The parcel's addresses could not be read: ${e?.message}`)
  }
  const problems = [booker.addressProblem(parcel.from, "Ship-from"), booker.addressProblem(parcel.to, "Destination")]
  if (problems.some(Boolean)) return notBooked(problems.filter(Boolean).join("; "))

  const claimed = await moveCourierBooking(container, booking.id, ["queued"], {
    status: "booking",
    started_at: nowOf(deps),
  })
  if (!claimed) return courierBookingById(container, booking.id)

  const d = parcel.shipment.dimensions_cm ?? {}
  const started = await booker.start({
    from: parcel.from!,
    to: parcel.to!,
    weightGrams: Number(parcel.shipment.weight_grams),
    box: { length: Number(d.length), breadth: Number(d.breadth ?? d.width), height: Number(d.height) },
    pickupDate: booking.pickup_date,
    maxTotalPaise: booking.max_total_paise,
  })
  if (started.state !== "started") return end(container, claimed, ["booking"], started)
  return (
    (await moveCourierBooking(container, booking.id, ["booking"], { job_id: started.jobId })) ??
    courierBookingById(container, booking.id)
  )
}

/** Read a booking the booker is working on. Still `booking` = ask again later. */
export async function checkCourierBooking(
  container: any,
  bookingId: string,
  deps: Deps = {}
): Promise<CourierBookingRow> {
  const booking = await courierBookingById(container, bookingId)
  if (booking.status !== "booking") return booking
  const booker = bookerOf(deps)
  const giveUpMs = booker?.giveUpMs ?? 0
  const age = nowOf(deps).getTime() - new Date(booking.started_at ?? booking.created_at).getTime()
  const giveUp = (why: string) => end(container, booking, ["booking"], { state: "unclear", error: why })

  // Asked, but the answer never reached us.
  if (!booking.job_id) return age > 5 * 60_000 ? giveUp("The bot was asked but its answer was lost") : booking
  let result: BookingResult = { state: "working" }
  let why = "It did not finish in time"
  try {
    if (!booker) throw new Error("it is no longer set up")
    result = await booker.check(booking.job_id)
  } catch (e: any) {
    why = `The India Post bot could not be reached: ${e?.message}`
  }
  if (result.state === "working") return age > giveUpMs ? giveUp(why) : booking
  return end(container, booking, ["booking"], result)
}

/** Record how it ended, then tell staff. A booking that already moved on is left alone. */
async function end(
  container: any,
  booking: CourierBookingRow,
  from: Array<"queued" | "booking">,
  result: Exclude<BookingResult, { state: "working" }>
): Promise<CourierBookingRow> {
  const over = result.state === "in_cart" && (result.pricePaise ?? 0) > booking.max_total_paise
  const row = await moveCourierBooking(container, booking.id, from, {
    finished_at: new Date(),
    ...(result.state === "in_cart"
      ? {
          status: "awaiting_confirmation" as const,
          article_number: result.articleNumber,
          booking_ref: result.bookingRef,
          price_paise: result.pricePaise,
          charged_weight: result.chargedWeight,
          error: over
            ? `It costs ₹${result.pricePaise! / 100}, more than the ₹${
                booking.max_total_paise / 100
              } allowed. Check it before paying.`
            : null,
        }
      : { status: result.state, error: result.error.slice(0, 500) }),
  })
  if (!row) return courierBookingById(container, booking.id)
  await tellStaff(container, row)
  return row
}

/* --------------------------------------------------------------- staff */

/** Timeline and email. Best effort: the booking row is the record. */
export async function tellStaff(container: any, booking: CourierBookingRow) {
  const view = staffCourierBooking(booking)!
  const text = [`India Post: ${WAITING_FOR_JYT.toLowerCase()}.`, view.line, booking.error].filter(Boolean).join(" ")
  const payload = {
    courier_booking_id: booking.id,
    shipment_id: booking.inventory_shipment_id,
    status: booking.status,
    booking_ref: booking.booking_ref,
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const shipment = await container
      .resolve(FULLFILLED_ORDERS_MODULE)
      .retrieveInventoryShipment(booking.inventory_shipment_id)
    if (booking.inventory_order_id) {
      await recordInventoryOrderActivity(container, {
        inventory_order_id: booking.inventory_order_id,
        activity_type: "lifecycle_event",
        kind: "shipment_waiting_for_jyt",
        actor_type: "system",
        actor_id: null,
        summary: text,
        payload,
      })
    } else {
      await recordRunLine(container, booking, "goods_transfer_waiting_for_jyt", text, payload)
    }
    const partner = booking.partner_id
      ? await container
          .resolve(PARTNER_MODULE)
          .retrievePartner(booking.partner_id, { select: ["id", "name"] })
          .catch(() => null)
      : null
    await sendManualBookingAlert(container, "requested", {
      orderId: booking.inventory_order_id ?? booking.production_run_id ?? booking.id,
      ...(booking.inventory_order_id ? {} : { adminUrl: adminProductionRunUrl(booking.production_run_id ?? "") }),
      shipmentId: booking.inventory_shipment_id,
      carrier: booking.carrier,
      partnerId: booking.partner_id,
      partnerName: partner?.name ?? (booking.inventory_order_id ? null : "JYT"),
      weightGrams: shipment.weight_grams,
      dimensionsCm: shipment.dimensions_cm,
      pickupDate: booking.pickup_date,
      requestedAt: new Date(booking.created_at).toISOString(),
      requestedBy: booking.requested_by,
      notes: [shipment.metadata?.manual_booking?.notes, text].filter(Boolean).join(" | "),
    })
  } catch (e: any) {
    logger.error(`[india-post] ${booking.id} is '${booking.status}' but staff could not be told: ${e?.message}`)
  }
}

/** A line on the production run's timeline. Best effort. */
export async function recordRunLine(
  container: any,
  booking: CourierBookingRow,
  kind: string,
  summary: string,
  payload: Record<string, unknown>,
  actorId: string | null = null
) {
  await container
    .resolve(PRODUCTION_RUNS_MODULE)
    .createProductionRunActivities({
      production_run_id: booking.production_run_id,
      activity_type: "lifecycle_event",
      kind,
      actor_type: actorId ? "admin" : "system",
      actor_id: actorId,
      partner_id: booking.partner_id,
      channel: null,
      message_id: null,
      template_name: null,
      recipient: null,
      summary,
      payload: { goods_transfer_id: booking.goods_transfer_id, ...payload },
      occurred_at: new Date(),
    })
    .catch(() => undefined)
}
