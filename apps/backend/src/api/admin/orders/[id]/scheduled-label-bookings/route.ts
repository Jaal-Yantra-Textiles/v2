import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { VISUAL_FLOWS_MODULE } from "../../../../../modules/visual_flows"
import { readOrderBookingState } from "../../../../../workflows/orders/book-order-shipping-label"
import {
  buildScheduledLabelBookingFlow,
  isScheduledLabelBookingFor,
  MAX_SCHEDULE_AHEAD_DAYS,
  toScheduledLabelBookingView,
} from "../../../../../workflows/orders/scheduled-label-booking-flow"
import { createVisualFlowWorkflow } from "../../../../../workflows/visual-flows/create-visual-flow"
import type { ScheduleLabelBookingBody } from "./validators"

/**
 * /admin/orders/:id/scheduled-label-bookings (#2900)
 *
 * Book this order's courier LATER, at a set date and time. Each booking is a
 * one-shot visual flow (see scheduled-label-booking-flow.ts) that calls the
 * `book-order-shipping-label` workflow when its time comes. The workflow skips
 * an order that already has a live waybill, so a booking can never buy a second
 * label.
 */

/** An offset or Z is required: "10:00" alone would be read in the SERVER's zone. */
const HAS_ZONE = /(Z|[+-]\d{2}:?\d{2})$/i

export async function listOrderLabelBookings(scope: any, orderId: string) {
  const flows: any = scope.resolve(VISUAL_FLOWS_MODULE)
  const all = await flows.listVisualFlows({ trigger_type: "schedule" } as any, {
    order: { created_at: "DESC" },
  })
  return (all || [])
    .filter((f: any) => isScheduledLabelBookingFor(f, orderId))
    .map(toScheduledLabelBookingView)
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const orderId = req.params.id
  const { order, liveWaybill } = await readOrderBookingState(req.scope, orderId)
  const bookings = await listOrderLabelBookings(req.scope, orderId)
  res.json({
    order_id: order.id,
    display_id: order.display_id,
    live_waybill: liveWaybill,
    scheduled_label_bookings: bookings,
  })
}

const resolveActorEmail = async (req: MedusaRequest): Promise<string | undefined> => {
  try {
    const actorId = (req as any).auth_context?.actor_id
    if (!actorId) return undefined
    const user = await (req.scope.resolve(Modules.USER) as any).retrieveUser(actorId)
    return user?.email
  } catch {
    return undefined
  }
}

export const POST = async (req: MedusaRequest<ScheduleLabelBookingBody>, res: MedusaResponse) => {
  const orderId = req.params.id
  const body = req.validatedBody

  if (!HAS_ZONE.test(body.book_at.trim())) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `book_at needs a time zone, e.g. "2026-12-19T10:00:00+05:30" for 10 am India time. Got "${body.book_at}".`
    )
  }
  const bookAt = new Date(body.book_at)
  if (!Number.isFinite(bookAt.getTime())) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `book_at "${body.book_at}" is not a date-time`)
  }
  const now = Date.now()
  if (bookAt.getTime() <= now) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `book_at ${bookAt.toISOString()} is in the past. To book now, use the fulfillment label instead.`
    )
  }
  if (bookAt.getTime() > now + MAX_SCHEDULE_AHEAD_DAYS * 24 * 60 * 60 * 1000) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `book_at is more than ${MAX_SCHEDULE_AHEAD_DAYS} days ahead.`
    )
  }

  const { order, liveWaybill } = await readOrderBookingState(req.scope, orderId)
  if (order.status === "canceled") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Order ${orderId} is cancelled.`)
  }
  if (liveWaybill) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Order ${orderId} already has a live ${liveWaybill.carrier || ""} waybill ${liveWaybill.awb}. Void it first (cancel_order_shipment) if a new booking is really wanted.`
    )
  }
  const pending = (await listOrderLabelBookings(req.scope, orderId)).filter(
    (b: any) => b.state === "scheduled" || b.state === "running"
  )
  if (pending.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Order ${orderId} already has a courier booking scheduled (${pending[0].id}, ${pending[0].carrier} at ${pending[0].book_at}). Cancel it first to change the time.`
    )
  }

  const def = buildScheduledLabelBookingFlow({
    order_id: orderId,
    order_display_id: order.display_id,
    book_at: bookAt,
    carrier: body.carrier,
    weight_grams: body.weight_grams,
    dimensions_cm: body.dimensions_cm ?? null,
    preferred_courier_id: body.preferred_courier_id ?? null,
    note: body.note ?? null,
    requested_by: (await resolveActorEmail(req)) ?? null,
  })

  const { result: flow } = await createVisualFlowWorkflow(req.scope).run({
    input: {
      name: def.name,
      description: def.description,
      status: def.status,
      trigger_type: def.trigger_type,
      trigger_config: def.trigger_config,
      canvas_state: def.canvas_state,
      metadata: def.metadata,
      operations: def.operations,
      connections: def.connections,
    } as any,
  })

  res.status(201).json({ scheduled_label_booking: toScheduledLabelBookingView(flow) })
}
