import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import InventoryOrdersStockLocationsLink from "../../links/inventory-orders-stock-locations"
import {
  originAddressFromLocation,
  resolveOriginAddress,
} from "../../modules/shipping-providers/origin-address"
import type { ShipmentAddress } from "../../modules/shipping-providers/provider-interface"
import { resolveInventoryDestinationAddress } from "./lib/inventory-order-shipment"
import {
  buildIndiaPostBookingRequest,
  getIndiaPostJob,
  indiaPostAddressProblem,
  IndiaPostProxyError,
  parseIndiaPostJob,
  readIndiaPostProxyConfig,
  startIndiaPostBooking,
  type IndiaPostBooking,
  type IndiaPostProxyConfig,
} from "./lib/india-post-proxy"
import { recordInventoryOrderActivity } from "./lib/record-inventory-order-activity"
import { sendManualBookingAlert } from "./lib/manual-booking-alert"

export { INDIA_POST_AUTO_BOOK_EVENT } from "./lib/india-post-proxy"

export const INDIA_POST_BOT_ACTOR = "india-post-bot"

/**
 * A job still running after this long is given up on as "unknown": a booking
 * takes ~75 s, and the bot's jobs live in memory on Cloud Run.
 */
export const INDIA_POST_JOB_GIVE_UP_MS = 15 * 60 * 1000

type Deps = {
  config?: IndiaPostProxyConfig | null
  start?: typeof startIndiaPostBooking
  getJob?: typeof getIndiaPostJob
  now?: () => number
}

export type IndiaPostAutoBookInput = {
  orderId: string
  shipmentId: string
  /**
   * An admin pressed "Retry with the bot" after a failed or unknown attempt.
   * Without it, a shipment the bot already tried is left alone: a second run
   * makes a second real booking.
   */
  retry?: boolean
  actingEmail?: string
}

export type IndiaPostAutoBookOutcome =
  | { status: "queued"; jobId: string }
  | { status: "booked"; awb: string; bookingRef: string | null }
  | { status: "failed" | "unknown"; error: string }
  | { status: "running" }
  | { status: "skipped"; reason: string }

/** What the team must still do after the bot has booked. */
export function indiaPostNextSteps(awb: string, bookingRef: string | null): string {
  const where = bookingRef
    ? `booking reference ${bookingRef} (Domestic booking → hourglass "Pending booking references" → ${bookingRef} → Select booking → Pay Now)`
    : `it under "Pending booking references"`
  return (
    `India Post bot booked AWB ${awb}. Still to do: pay ${where} in the India Post portal, ` +
    `download the label, then upload it on the order with "Complete booking" (AWB ${awb}).`
  )
}

type Ctx = {
  container: MedusaContainer
  query: any
  fulfilledOrders: any
  order: any
  shipment: any
}

async function loadCtx(container: MedusaContainer, orderId: string, shipmentId: string): Promise<Ctx> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "shipping_address", "inventory_shipments.*"],
    filters: { id: orderId },
  })
  const order = data?.[0]
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Inventory order ${orderId} not found`)
  }
  const shipment = ((order.inventory_shipments || []) as any[]).find((s) => s?.id === shipmentId)
  if (!shipment) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Shipment ${shipmentId} is not on inventory order ${orderId}`)
  }
  return { container, query, fulfilledOrders: container.resolve(FULLFILLED_ORDERS_MODULE), order, shipment }
}

/** Replace `metadata.auto_booking`, keeping every other metadata key as stored now. */
async function writeAttempt(ctx: Ctx, auto: Record<string, unknown>) {
  const { data: fresh } = await ctx.query.graph({
    entity: "inventory_shipment",
    fields: ["id", "metadata"],
    filters: { id: ctx.shipment.id },
  })
  const meta = (fresh?.[0]?.metadata as Record<string, unknown>) || {}
  await ctx.fulfilledOrders.updateInventoryShipments({
    id: ctx.shipment.id,
    metadata: { ...meta, auto_booking: auto },
  })
}

function alertBase(ctx: Ctx) {
  const mb = (ctx.shipment.metadata as any)?.manual_booking || {}
  return {
    mb,
    base: {
      orderId: ctx.order.id,
      shipmentId: ctx.shipment.id,
      carrier: "india_post",
      partnerId: mb.requested_by_partner_id ?? null,
      weightGrams: ctx.shipment.weight_grams ?? null,
      dimensionsCm: ctx.shipment.dimensions_cm ?? null,
      pickupDate: mb.pickup_date ?? null,
      requestedAt: mb.requested_at ?? null,
      requestedBy: mb.requested_by ?? null,
    },
  }
}

async function recordFailure(
  ctx: Ctx,
  previous: Record<string, any>,
  outcome: "failed" | "unknown",
  error: string,
  jobId: string | null = null
): Promise<IndiaPostAutoBookOutcome> {
  await writeAttempt(ctx, {
    ...previous,
    status: outcome,
    finished_at: new Date().toISOString(),
    error,
    ...(jobId ? { job_id: jobId } : {}),
  })
  const action =
    outcome === "unknown"
      ? "A booking MAY have been made: check Pending booking references in the India Post portal before booking by hand."
      : "Nothing was booked: book it by hand."
  await recordInventoryOrderActivity(ctx.container, {
    inventory_order_id: ctx.order.id,
    activity_type: "lifecycle_event",
    kind: "shipment_auto_booking_failed",
    actor_type: "system",
    actor_id: INDIA_POST_BOT_ACTOR,
    summary: `India Post bot could not book the parcel: ${error}. ${action}`,
    payload: { shipment_id: ctx.shipment.id, outcome, error, job_id: jobId },
  })
  // The team only hears about a request when they have to act on it.
  const { mb, base } = alertBase(ctx)
  await sendManualBookingAlert(ctx.container, "requested", {
    ...base,
    notes: [mb.notes, `India Post bot failed: ${error}. ${action}`].filter(Boolean).join(" | "),
  })
  return { status: outcome, error }
}

/**
 * The parcel is booked. The shipment STAYS `booking_pending` with the article
 * number and reference saved: the bot does not pay and cannot fetch the label,
 * so the team pays, downloads the label and finishes with "Complete booking"
 * (AWB pre-filled). Only then does the partner see the AWB.
 */
async function recordBooked(
  ctx: Ctx,
  previous: Record<string, any>,
  booking: IndiaPostBooking,
  actor: string
): Promise<IndiaPostAutoBookOutcome> {
  const nextSteps = indiaPostNextSteps(booking.articleNumber, booking.bookingRef)
  // Recorded first, so a failure below can never make it look unbooked (and
  // invite a second, real booking).
  await writeAttempt(ctx, {
    ...previous,
    status: "booked",
    finished_at: new Date().toISOString(),
    article_number: booking.articleNumber,
    booking_ref: booking.bookingRef,
    service: booking.service,
    charged_weight_grams: booking.chargedWeight,
    job_id: booking.jobId ?? previous.job_id ?? null,
    run_id: booking.runId ?? previous.run_id ?? null,
  })
  await recordInventoryOrderActivity(ctx.container, {
    inventory_order_id: ctx.order.id,
    activity_type: "lifecycle_event",
    kind: "shipment_auto_booked",
    actor_type: "system",
    actor_id: actor,
    summary: nextSteps,
    payload: {
      shipment_id: ctx.shipment.id,
      awb: booking.articleNumber,
      booking_ref: booking.bookingRef,
      job_id: booking.jobId,
    },
  })
  const { mb, base } = alertBase(ctx)
  await sendManualBookingAlert(ctx.container, "requested", {
    ...base,
    notes: [mb.notes, nextSteps].filter(Boolean).join(" | "),
  })
  return { status: "booked", awb: booking.articleNumber, bookingRef: booking.bookingRef }
}

/**
 * Hand a `booking_pending` India Post shipment to the bot: queue the booking
 * and return. `checkIndiaPostAutoBooking` reads the result. Never throws for a
 * bot failure.
 */
export async function autoBookIndiaPostShipment(
  container: MedusaContainer,
  input: IndiaPostAutoBookInput,
  deps: Deps = {}
): Promise<IndiaPostAutoBookOutcome> {
  const config = deps.config !== undefined ? deps.config : readIndiaPostProxyConfig()
  if (!config) return { status: "skipped", reason: "India Post bot is not configured" }

  const ctx = await loadCtx(container, input.orderId, input.shipmentId)
  const { shipment, order, query } = ctx
  if (String(shipment.carrier) !== "india_post") {
    return { status: "skipped", reason: `carrier is ${shipment.carrier}, not India Post` }
  }
  if (shipment.status !== "booking_pending") {
    return { status: "skipped", reason: `shipment is '${shipment.status}', not waiting for a booking` }
  }
  const previous = (shipment.metadata as any)?.auto_booking
  if (previous?.status === "running") {
    return { status: "skipped", reason: "the bot is already booking this shipment" }
  }
  if (previous?.status === "booked") {
    // Never twice: that would be a second real booking.
    return { status: "skipped", reason: `the bot already booked AWB ${previous.article_number}` }
  }
  if (previous && !input.retry) {
    return { status: "skipped", reason: `the bot already tried (${previous.status}); an admin can retry` }
  }

  const attempt = {
    order_id: order.id,
    started_at: new Date((deps.now ?? Date.now)()).toISOString(),
    attempts: Number(previous?.attempts || 0) + 1,
    actor: input.actingEmail || INDIA_POST_BOT_ACTOR,
  }

  // Both ends, the same way the carrier shipment workflow resolves them.
  let fromLocation: any = null
  let toLocation: any = null
  try {
    const { data: links } = await query.graph({
      entity: (InventoryOrdersStockLocationsLink as any).entryPoint,
      fields: ["to_location", "from_location", "stock_location.id", "stock_location.name", "stock_location.address.*"],
      filters: { inventory_orders_id: order.id },
    })
    toLocation = (links || []).find((l: any) => l?.to_location)?.stock_location || null
    fromLocation = (links || []).find((l: any) => l?.from_location)?.stock_location || null
  } catch {
    // the address checks below say what is missing
  }
  const from: ShipmentAddress | undefined = shipment.pickup_stock_location_id
    ? await resolveOriginAddress(container, shipment.pickup_stock_location_id)
    : originAddressFromLocation(fromLocation)
  const dest = resolveInventoryDestinationAddress(order.shipping_address, toLocation?.address, toLocation?.name)
  const to: ShipmentAddress = {
    name: [dest.first_name, dest.last_name].filter(Boolean).join(" ") || dest.company || toLocation?.name || "",
    phone: dest.phone || "",
    address_1: dest.address_1 || "",
    address_2: dest.address_2 || undefined,
    city: dest.city || "",
    state: dest.province || "",
    pincode: String(dest.postal_code || ""),
    country: String(dest.country_code || "IN").toUpperCase(),
  }

  const problem = [indiaPostAddressProblem(from, "Ship-from"), indiaPostAddressProblem(to, "Destination")]
    .filter(Boolean)
    .join("; ")
  if (problem) return recordFailure(ctx, attempt, "failed", problem)

  const body = buildIndiaPostBookingRequest({
    from: from!,
    to,
    weightGrams: shipment.weight_grams,
    dimensionsCm: shipment.dimensions_cm,
  })

  let ticket
  try {
    ticket = await (deps.start ?? startIndiaPostBooking)(config, body)
  } catch (e: any) {
    if (e instanceof IndiaPostProxyError) return recordFailure(ctx, attempt, e.outcome, e.message, e.jobId)
    return recordFailure(ctx, attempt, "unknown", String(e?.message || e))
  }
  await writeAttempt(ctx, { ...attempt, status: "running", job_id: ticket.jobId, run_id: ticket.runId })
  return { status: "queued", jobId: ticket.jobId }
}

/**
 * Read a running bot job once and record what it ended as. `running` means
 * ask again later. A job the bot no longer knows, or one past
 * INDIA_POST_JOB_GIVE_UP_MS, ends as "unknown" (check the portal).
 */
export async function checkIndiaPostAutoBooking(
  container: MedusaContainer,
  input: { orderId: string; shipmentId: string },
  deps: Deps = {}
): Promise<IndiaPostAutoBookOutcome> {
  const config = deps.config !== undefined ? deps.config : readIndiaPostProxyConfig()
  if (!config) return { status: "skipped", reason: "India Post bot is not configured" }
  const ctx = await loadCtx(container, input.orderId, input.shipmentId)
  const auto = ((ctx.shipment.metadata as any)?.auto_booking || {}) as Record<string, any>
  if (auto.status !== "running") return { status: "skipped", reason: `attempt is '${auto.status ?? "none"}'` }
  if (ctx.shipment.status !== "booking_pending") {
    return { status: "skipped", reason: `shipment is '${ctx.shipment.status}'` }
  }

  const age = (deps.now ?? Date.now)() - Date.parse(auto.started_at || "")
  const jobId = auto.job_id ? String(auto.job_id) : null
  if (!jobId) return recordFailure(ctx, auto, "unknown", "The bot attempt has no job id")

  let job: any
  try {
    job = await (deps.getJob ?? getIndiaPostJob)(config, jobId)
  } catch (e: any) {
    // The bot could not be asked this time. Give up only when it is old.
    if (age > INDIA_POST_JOB_GIVE_UP_MS) {
      return recordFailure(ctx, auto, "unknown", `Could not reach the India Post bot for 15 minutes (${e?.message || e})`, jobId)
    }
    return { status: "running" }
  }
  if (job === null) {
    return recordFailure(ctx, auto, "unknown", "The India Post bot no longer knows this job (it restarted)", jobId)
  }
  if (job.status === "queued" || job.status === "running") {
    if (age > INDIA_POST_JOB_GIVE_UP_MS) {
      return recordFailure(ctx, auto, "unknown", `The India Post bot did not finish in 15 minutes (still '${job.status}')`, jobId)
    }
    return { status: "running" }
  }
  let booking: IndiaPostBooking
  try {
    booking = parseIndiaPostJob(job)
  } catch (e: any) {
    if (e instanceof IndiaPostProxyError) return recordFailure(ctx, auto, e.outcome, e.message, jobId)
    return recordFailure(ctx, auto, "unknown", String(e?.message || e), jobId)
  }
  return recordBooked(ctx, auto, booking, String(auto.actor || INDIA_POST_BOT_ACTOR))
}

/* ------------------------------------------------------------- workflow */

/** 30 s × 40 = 20 min: past the 15-minute give-up, which ends it first. */
const WAIT_RETRY_INTERVAL_S = 30
const WAIT_MAX_RETRIES = 40

const startIndiaPostBotBookingStep = createStep(
  "start-india-post-bot-booking",
  async (input: IndiaPostAutoBookInput, { container }) => {
    const outcome = await autoBookIndiaPostShipment(container as any, input)
    return new StepResponse<IndiaPostAutoBookOutcome>(outcome)
  }
)

/**
 * Long-running wait: the engine re-runs this step every 30 s in the
 * background while the bot is still booking ("running" → a plain throw).
 */
const waitIndiaPostBotBookingStep = createStep(
  {
    name: "wait-india-post-bot-booking",
    maxRetries: WAIT_MAX_RETRIES,
    retryInterval: WAIT_RETRY_INTERVAL_S,
  },
  async (
    input: { orderId: string; shipmentId: string; started: IndiaPostAutoBookOutcome },
    { container }
  ) => {
    // Nothing was queued (skipped, or failed before the bot took it).
    if (input.started.status !== "queued") {
      return new StepResponse<IndiaPostAutoBookOutcome>(input.started)
    }
    const outcome = await checkIndiaPostAutoBooking(container as any, {
      orderId: input.orderId,
      shipmentId: input.shipmentId,
    })
    if (outcome.status === "running") {
      throw new Error("The India Post bot is still booking")
    }
    return new StepResponse<IndiaPostAutoBookOutcome>(outcome)
  }
)

export const indiaPostAutoBookWorkflow = createWorkflow(
  "india-post-auto-book",
  (input: IndiaPostAutoBookInput) => {
    const started = startIndiaPostBotBookingStep(input)
    const result = waitIndiaPostBotBookingStep({
      orderId: input.orderId,
      shipmentId: input.shipmentId,
      started,
    }).config({ backgroundExecution: true })
    return new WorkflowResponse(result)
  }
)
