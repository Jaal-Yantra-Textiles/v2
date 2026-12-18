/**
 * "Book the courier on <date/time>" as a VISUAL FLOW (#2900).
 *
 * One schedule-triggered flow per booking: a one-shot `trigger_config.run_at`
 * (see run-scheduled-visual-flows) and a single `trigger_workflow` step that
 * calls `book-order-shipping-label` with the parcel stored on the step's input.
 * It shows up at /app/visual-flows like any other flow, with its run log, and
 * switches itself off after it runs.
 *
 * The flow's `metadata.kind` + `metadata.order_id` are how the order routes find
 * their bookings again. They are written only by this file's builder.
 */

export const SCHEDULED_LABEL_BOOKING_KIND = "scheduled_label_booking"
export const BOOK_LABEL_WORKFLOW = "book-order-shipping-label"
export const SCHEDULABLE_CARRIERS = ["dtdc", "delhivery", "shiprocket", "bluedart"] as const
/** How far ahead a booking may be scheduled. */
export const MAX_SCHEDULE_AHEAD_DAYS = 60

export type ScheduledLabelBookingParams = {
  order_id: string
  order_display_id?: number | string | null
  book_at: Date
  carrier: string
  weight_grams: number
  dimensions_cm?: { length: number; width: number; height: number } | null
  preferred_courier_id?: string | number | null
  note?: string | null
  requested_by?: string | null
}

export function buildScheduledLabelBookingFlow(p: ScheduledLabelBookingParams) {
  const runAt = p.book_at.toISOString()
  const label = p.order_display_id ? `#${p.order_display_id}` : p.order_id
  const carrier = p.carrier.toLowerCase()
  const workflowInput: Record<string, any> = {
    order_id: p.order_id,
    carrier,
    weight_grams: p.weight_grams,
    ...(p.dimensions_cm ? { dimensions_cm: p.dimensions_cm } : {}),
    ...(p.preferred_courier_id !== null && p.preferred_courier_id !== undefined && p.preferred_courier_id !== ""
      ? { preferred_courier_id: p.preferred_courier_id }
      : {}),
  }

  return {
    name: `Book ${carrier.toUpperCase()} courier — order ${label} — ${runAt}`,
    description:
      `One-time: at ${runAt} book the ${carrier.toUpperCase()} shipment + label for order ${label} ` +
      `(${p.weight_grams} g${p.dimensions_cm ? `, ${p.dimensions_cm.length}×${p.dimensions_cm.width}×${p.dimensions_cm.height} cm` : ""}). ` +
      "Skips if the order already has a live waybill. Switches itself off after it runs." +
      (p.note ? ` Note: ${p.note}` : ""),
    status: "active" as const,
    trigger_type: "schedule" as const,
    trigger_config: { run_at: runAt },
    metadata: {
      kind: SCHEDULED_LABEL_BOOKING_KIND,
      order_id: p.order_id,
      carrier,
      weight_grams: p.weight_grams,
      dimensions_cm: p.dimensions_cm ?? null,
      preferred_courier_id: p.preferred_courier_id ?? null,
      note: p.note ?? null,
      requested_by: p.requested_by ?? null,
    },
    canvas_state: {
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [
        {
          id: "trigger",
          type: "trigger",
          position: { x: 400, y: 0 },
          data: {
            label: `Once at ${runAt}`,
            triggerType: "schedule",
            triggerConfig: { run_at: runAt },
          },
        },
        {
          id: "book_label",
          type: "operation",
          position: { x: 400, y: 160 },
          data: {
            label: `Book ${carrier.toUpperCase()} label`,
            operationKey: "book_label",
            operationType: "trigger_workflow",
          },
        },
      ],
      edges: [
        { id: "e-0", source: "trigger", sourceHandle: "default", target: "book_label", targetHandle: "default" },
      ],
    },
    operations: [
      {
        operation_key: "book_label",
        operation_type: "trigger_workflow",
        name: `Book ${carrier.toUpperCase()} label`,
        sort_order: 0,
        position_x: 400,
        position_y: 160,
        options: {
          workflow_name: BOOK_LABEL_WORKFLOW,
          wait_for_completion: true,
          input: workflowInput,
        },
      },
    ],
    connections: [
      { source_id: "trigger", source_handle: "default", target_id: "book_label", connection_type: "default" as const },
    ],
  }
}

export type ScheduledLabelBookingState = "scheduled" | "running" | "done" | "failed" | "cancelled"

/** What the admin sees for one booking flow. */
export function toScheduledLabelBookingView(flow: any) {
  const meta = flow?.metadata || {}
  const schedule = meta.schedule || {}
  let state: ScheduledLabelBookingState
  if (schedule.cancelled_at) state = "cancelled"
  else if (!schedule.fired_at) state = flow?.status === "active" ? "scheduled" : "cancelled"
  else if (schedule.last_status === "failed") state = "failed"
  else if (schedule.last_status === "completed") state = "done"
  else state = "running"

  return {
    id: flow.id,
    state,
    order_id: meta.order_id ?? null,
    book_at: flow?.trigger_config?.run_at ?? null,
    carrier: meta.carrier ?? null,
    weight_grams: meta.weight_grams ?? null,
    dimensions_cm: meta.dimensions_cm ?? null,
    preferred_courier_id: meta.preferred_courier_id ?? null,
    note: meta.note ?? null,
    requested_by: meta.requested_by ?? null,
    flow_status: flow?.status ?? null,
    fired_at: schedule.fired_at ?? null,
    last_status: schedule.last_status ?? null,
    last_error: schedule.last_error ?? null,
    last_execution_id: schedule.last_execution_id ?? null,
    cancelled_at: schedule.cancelled_at ?? null,
    created_at: flow?.created_at ?? null,
  }
}

export function isScheduledLabelBookingFor(flow: any, orderId?: string) {
  const meta = flow?.metadata || {}
  return meta.kind === SCHEDULED_LABEL_BOOKING_KIND && (!orderId || meta.order_id === orderId)
}
