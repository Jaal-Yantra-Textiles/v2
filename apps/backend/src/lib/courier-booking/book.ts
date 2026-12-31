import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { courierOfRun, isJytWarehouse } from "../courier-charge"
import InventoryOrdersStockLocationsLink from "../../links/inventory-orders-stock-locations"
import { DESIGN_MODULE } from "../../modules/designs"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { originAddressFromLocation, resolveOriginAddress } from "../../modules/shipping-providers/origin-address"
import type { ShipmentAddress } from "../../modules/shipping-providers/provider-interface"
import { INDIA_POST_AUTO_BOOK_EVENT } from "../../workflows/inventory_orders/lib/india-post-proxy"
import { resolveInventoryDestinationAddress } from "../../workflows/inventory_orders/lib/inventory-order-shipment"
import { uploadedLabelUrl } from "../../workflows/inventory_orders/lib/store-label-pdf"
import { partnerOwnLocationIds } from "../producer-run-access"
import { producerOfRun } from "../producer-run-sends"
import { readIndiaPostSettings } from "../india-post/settings"
import {
  indiaPostBooker,
  indiaPostBookerById,
  type BookingRequest,
  type BookingResult,
  type IndiaPostBooker,
} from "./booker"
import { tellStaff } from "./effects"
import { FEW_NUMBERS_LEFT, takeIndiaPostNumber } from "./numbers"
import {
  decideCostBearer,
  decidedBearer,
  possiblePickupDate,
  pickupDateProblem,
  type CostBearer,
  type CourierBookingRow,
} from "./rules"
import { confirmCourierBooking } from "./settle"
import { courierBookingById, moveCourierBooking, reserveCourierBooking, type NewCourierBooking } from "./store"

/**
 * Starting an India Post booking and reading how it went. Shared by
 * inventory-order shipments and production-run transfers.
 *
 * open → (event) → start → check … → awaiting_confirmation | unclear | not_booked
 *
 * India Post's API has no cart, so there staff approve first and the booking is
 * confirmed by itself: open → approve → (event) → start → confirmed.
 *
 * Every ending needs a person at JYT, so every ending tells staff. The partner
 * hears nothing until JYT confirms (`settle.ts`).
 */

export type Deps = { booker?: IndiaPostBooker | null; now?: () => Date }

const bookerOf = (deps: Deps) => (deps.booker !== undefined ? deps.booker : indiaPostBooker())
/** The booker this booking was asked of, whatever is switched on now. */
const bookerFor = (deps: Deps, booking: CourierBookingRow) =>
  deps.booker !== undefined ? deps.booker : indiaPostBookerById(booking.booker)
const nowOf = (deps: Deps) => (deps.now ?? (() => new Date()))()

/* ------------------------------------------------------------- who pays */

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
    // The producer agreed to pay it: JYT's wallet pays India Post, their bill carries the cost.
    const job = await courierOfRun(container, run.id, toLocationId)
    if (job.billed !== null) return { bearer: "jyt", reason: job.reason }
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
  input: Omit<NewCourierBooking, "booker" | "needsApproval">,
  deps: Deps = {}
): Promise<CourierBookingRow> {
  const booker = bookerOf(deps)
  if (!booker) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "India Post booking is not set up.")
  const booking = await reserveCourierBooking(
    container,
    { ...input, booker: booker.id, needsApproval: booker.needsApproval },
    nowOf(deps)
  )
  if (booking.status !== "queued") {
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

export type ParcelEnds = { from?: ShipmentAddress; to?: ShipmentAddress }

const shipTo = (dest: ReturnType<typeof resolveInventoryDestinationAddress>, name: string | null): ShipmentAddress => ({
  name: [dest.first_name, dest.last_name].filter(Boolean).join(" ") || dest.company || name || "",
  phone: dest.phone || "",
  address_1: dest.address_1 || "",
  address_2: dest.address_2 || undefined,
  city: dest.city || "",
  state: dest.province || "",
  pincode: String(dest.postal_code || ""),
  country: String(dest.country_code || "IN").toUpperCase(),
})

/** Where an inventory order's parcel leaves from and goes to. */
export async function orderParcelEnds(
  container: any,
  orderId: string,
  originId: string | null | undefined
): Promise<ParcelEnds> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: orders }, { data: links }] = await Promise.all([
    query.graph({ entity: "inventory_orders", fields: ["id", "shipping_address"], filters: { id: orderId } }),
    query.graph({
      entity: (InventoryOrdersStockLocationsLink as any).entryPoint,
      fields: ["to_location", "from_location", "stock_location.id", "stock_location.name", "stock_location.address.*"],
      filters: { inventory_orders_id: orderId },
    }),
  ])
  const place = (which: "to_location" | "from_location") => (links || []).find((l: any) => l?.[which])?.stock_location
  const to = place("to_location")
  return {
    from: originId
      ? await resolveOriginAddress(container, originId)
      : originAddressFromLocation(place("from_location")),
    to: shipTo(
      resolveInventoryDestinationAddress(orders?.[0]?.shipping_address, to?.address, to?.name ?? null),
      to?.name ?? null
    ),
  }
}

/**
 * JYT's contract, its price and its wallet, are for goods between makers and to
 * JYT. A customer's parcel never uses them (founder, 2026-12-29).
 */
export function refuseCustomerParcel(toOrderId: string | null | undefined) {
  if (!toOrderId) return
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    "India Post can't be booked for a customer's order. Choose another courier."
  )
}

/** The same for finished pieces going to a place. */
export async function transferParcelEnds(
  container: any,
  hop: { fromLocationId: string | null | undefined; toLocationId?: string | null; toOrderId?: string | null }
): Promise<ParcelEnds> {
  refuseCustomerParcel(hop.toOrderId)
  const from = await resolveOriginAddress(container, hop.fromLocationId)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "stock_location",
    fields: ["id", "name", "address.*"],
    filters: { id: hop.toLocationId },
  })
  const name = data?.[0]?.name ?? null
  return { from, to: shipTo(resolveInventoryDestinationAddress(null, data?.[0]?.address, name), name) }
}

type Parcel = ParcelEnds & { shipment: any }

async function readParcelOf(container: any, booking: CourierBookingRow): Promise<Parcel> {
  const goods = container.resolve(FULLFILLED_ORDERS_MODULE)
  const shipment = await goods.retrieveInventoryShipment(booking.inventory_shipment_id)
  const originId = shipment.pickup_stock_location_id
  if (!booking.goods_transfer_id) {
    return { shipment, ...(await orderParcelEnds(container, booking.inventory_order_id!, originId)) }
  }
  const transfer = await goods.retrieveGoodsTransfer(booking.goods_transfer_id)
  if (transfer.status === "cancelled" || transfer.shipment_id !== shipment.id) throw new Error("this parcel was cancelled")
  const hop = { fromLocationId: originId, toLocationId: transfer.to_location_id, toOrderId: transfer.to_order_id }
  return { shipment, ...(await transferParcelEnds(container, hop)) }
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

  const booker = bookerFor(deps, booking)
  if (!booker) return notBooked("India Post booking is not set up")
  if (booker.needsApproval && !booking.approved_by) return notBooked("Nobody at JYT approved it")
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
  let numbersLeft = Infinity
  const request: BookingRequest = {
    from: parcel.from!,
    to: parcel.to!,
    weightGrams: Number(parcel.shipment.weight_grams),
    box: { length: Number(d.length), breadth: Number(d.breadth ?? d.width), height: Number(d.height) },
    pickupDate: booking.pickup_date,
    maxTotalPaise: booking.max_total_paise,
    reference: booking.id,
    // Saved before India Post hears it, so an unclear answer can be looked up.
    takeNumber: async () => {
      const range = readIndiaPostSettings()?.booking?.range
      if (!range) throw new Error("Our India Post tracking numbers are not set up")
      const taken = await takeIndiaPostNumber(container, range, booking.id)
      numbersLeft = taken.left
      await moveCourierBooking(container, booking.id, ["booking"], { article_number: taken.number })
      return taken.number
    },
  }
  const started = await booker.start(request)
  if (started.state !== "started") {
    const few = numbersLeft < FEW_NUMBERS_LEFT ? `Only ${numbersLeft} India Post tracking numbers are left.` : undefined
    const ended = await end(container, claimed, ["booking"], started, few)
    if (started.state !== "booked" || ended.status !== "awaiting_confirmation") return ended
    return confirmApproved(container, ended, booker, request, started, few)
  }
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
  const booker = bookerFor(deps, booking)
  const giveUpMs = booker?.giveUpMs ?? 0
  const age = nowOf(deps).getTime() - new Date(booking.started_at ?? booking.created_at).getTime()
  const giveUp = (why: string) => end(container, booking, ["booking"], { state: "unclear", error: why })

  // Asked, but the answer never reached us.
  if (!booking.job_id) return age > 5 * 60_000 ? giveUp("India Post was asked but the answer was lost") : booking
  let result: BookingResult = { state: "working" }
  let why = "It did not finish in time"
  try {
    if (!booker) throw new Error("it is no longer set up")
    result = await booker.check(booking.job_id)
  } catch (e: any) {
    why = `The booking could not be looked up: ${e?.message}`
  }
  if (result.state === "working") return age > giveUpMs ? giveUp(why) : booking
  return end(container, booking, ["booking"], result)
}

/** Record how it ended, then tell staff. A booking that already moved on is left alone. */
async function end(
  container: any,
  booking: CourierBookingRow,
  from: Array<"queued" | "booking">,
  result: Exclude<BookingResult, { state: "working" }>,
  more?: string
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
      : result.state === "booked"
      ? {
          status: "awaiting_confirmation" as const,
          article_number: result.articleNumber,
          price_paise: result.pricePaise,
          error: result.note,
        }
      : {
          status: result.state,
          error: result.error.slice(0, 500),
          // Refused for certain, so this number belongs to no parcel.
          ...(result.state === "not_booked" ? { article_number: null } : {}),
        }),
  })
  if (!row) return courierBookingById(container, booking.id)
  // A clean API booking is confirmed next, in its approver's name: nothing to ask of staff.
  if (result.state !== "booked" || result.note) await tellStaff(container, row, more)
  return row
}

/* ------------------------------------------------------------ approval */

/**
 * A person at JYT lets a booking that can't be undone go ahead. Who pays is
 * settled here, because the booking is confirmed by itself afterwards.
 */
export async function approveCourierBooking(
  container: any,
  input: { bookingId: string; costBearer?: CostBearer; actingEmail: string },
  deps: Deps = {}
): Promise<CourierBookingRow> {
  const booking = await courierBookingById(container, input.bookingId)
  const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
  if (booking.status !== "needs_approval") throw refuse("This parcel is not waiting for approval.")
  const booker = bookerFor(deps, booking)
  if (!booker)
    throw refuse("Booking through India Post's API is switched off. Cancel this parcel and send it another way.")
  const approved = await moveCourierBooking(container, booking.id, ["needs_approval"], {
    status: "queued",
    cost_bearer: decidedBearer(booking, input.costBearer),
    approved_by: input.actingEmail,
    pickup_date: possiblePickupDate(booking.pickup_date, booker.pickup, nowOf(deps)),
  })
  if (!approved) throw refuse("This booking changed while you were approving it. Look again.")
  await queueCourierBooking(container, approved)
  return approved
}

/** Booked, and approved before it was: make it real for the partner. */
async function confirmApproved(
  container: any,
  booking: CourierBookingRow,
  booker: IndiaPostBooker,
  request: BookingRequest,
  booked: Extract<BookingResult, { state: "booked" }>,
  few: string | undefined
): Promise<CourierBookingRow> {
  if (booked.note) return booking
  const awb = booked.articleNumber
  let labelUrl: string | undefined
  let noLabel: string | undefined
  try {
    const pdf = await booker.label?.(request, awb, booked.pricePaise)
    labelUrl = pdf && (await uploadedLabelUrl(container, awb, [{ buffer: pdf, mimetype: "application/pdf" }]))
  } catch (e: any) {
    noLabel = `The label could not be made (${e?.message}). Print it on India Post's site and send it to the partner.`
  }
  let row = booking
  let failed: string | undefined
  try {
    const actingEmail = booking.approved_by ?? undefined
    row = (await confirmCourierBooking(container, { bookingId: booking.id, labelUrl, actingEmail })).booking
  } catch (e: any) {
    failed = `It is booked, but could not be confirmed here: ${e?.message}`
  }
  const news = [failed, noLabel, few].filter(Boolean).join(" ")
  if (news) await tellStaff(container, row, news)
  return row
}
