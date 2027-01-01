import { isOneShotDue, parseRunAt } from "../../../jobs/run-scheduled-visual-flows"
import {
  findLiveWaybill,
  normalizeDimensions,
  positiveNumber,
} from "../book-order-shipping-label"
import {
  buildScheduledLabelBookingFlow,
  isScheduledLabelBookingFor,
  toScheduledLabelBookingView,
} from "../scheduled-label-booking-flow"

describe("one-shot schedule (run_at)", () => {
  it("parses an ISO instant with offset to the same moment everywhere", () => {
    expect(parseRunAt("2026-12-19T10:00:00+05:30")!.toISOString()).toBe("2026-12-19T04:30:00.000Z")
  })

  it("ignores missing or garbage run_at (cron flows keep working)", () => {
    expect(parseRunAt(undefined)).toBeNull()
    expect(parseRunAt("")).toBeNull()
    expect(parseRunAt("tomorrow")).toBeNull()
    expect(parseRunAt(12345)).toBeNull()
  })

  const runAt = new Date("2026-12-19T04:30:00Z")

  it("is not due before its time", () => {
    expect(isOneShotDue(runAt, {}, new Date("2026-12-19T04:29:59Z"))).toBe(false)
  })

  it("is due at and after its time (a missed tick still fires)", () => {
    expect(isOneShotDue(runAt, {}, new Date("2026-12-19T04:30:00Z"))).toBe(true)
    expect(isOneShotDue(runAt, null, new Date("2026-12-20T00:00:00Z"))).toBe(true)
  })

  it("never fires twice", () => {
    expect(
      isOneShotDue(runAt, { schedule: { fired_at: "2026-12-19T04:30:10Z" } }, new Date("2026-12-19T05:00:00Z"))
    ).toBe(false)
  })
})

describe("findLiveWaybill — the never-book-twice guard", () => {
  it("finds a live waybill on a non-cancelled fulfillment", () => {
    expect(
      findLiveWaybill([
        { id: "ful_1", data: {} },
        { id: "ful_2", data: { waybill: "7D138870716", carrier: "dtdc" } },
      ])
    ).toEqual({ fulfillment_id: "ful_2", awb: "7D138870716", carrier: "dtdc" })
  })

  it("a voided waybill (nulled by cancel-shipment) does not count", () => {
    expect(findLiveWaybill([{ id: "ful_1", data: { waybill: null, carrier: null } }])).toBeNull()
  })

  it("a cancelled fulfillment does not count", () => {
    expect(
      findLiveWaybill([{ id: "ful_1", canceled_at: "2026-12-12", data: { waybill: "7D1" } }])
    ).toBeNull()
  })

  it("no fulfillments → none", () => {
    expect(findLiveWaybill(undefined)).toBeNull()
  })
})

describe("parcel inputs from a flow (strings)", () => {
  it("coerces positive numbers, rejects 0 / blanks", () => {
    expect(positiveNumber("1200")).toBe(1200)
    expect(positiveNumber(0)).toBeUndefined()
    expect(positiveNumber("")).toBeUndefined()
    expect(positiveNumber(null)).toBeUndefined()
  })

  it("dimensions are all three or none", () => {
    expect(normalizeDimensions({ length: "30", width: 20, height: 10 })).toEqual({ length: 30, width: 20, height: 10 })
    expect(normalizeDimensions({ length: 30, width: 20 })).toBeUndefined()
  })
})

describe("buildScheduledLabelBookingFlow", () => {
  const def = buildScheduledLabelBookingFlow({
    order_id: "order_5024",
    order_display_id: 5024,
    book_at: new Date("2026-12-19T10:00:00+05:30"),
    carrier: "DTDC",
    weight_grams: 1500,
    dimensions_cm: { length: 40, width: 30, height: 10 },
    preferred_courier_id: null,
    note: "after Woven packs",
  })

  it("is an active one-shot schedule flow, not a cron", () => {
    expect(def.status).toBe("active")
    expect(def.trigger_type).toBe("schedule")
    expect(def.trigger_config).toEqual({ run_at: "2026-12-19T04:30:00.000Z" })
  })

  it("calls book-order-shipping-label with the stored parcel", () => {
    expect(def.operations).toHaveLength(1)
    const op = def.operations[0]
    expect(op.operation_type).toBe("trigger_workflow")
    expect(op.options.workflow_name).toBe("book-order-shipping-label")
    expect(op.options.input).toEqual({
      order_id: "order_5024",
      carrier: "dtdc",
      weight_grams: 1500,
      dimensions_cm: { length: 40, width: 30, height: 10 },
    })
    expect(def.connections[0]).toMatchObject({ source_id: "trigger", target_id: "book_label" })
  })

  it("is findable by order and reads back as scheduled", () => {
    const flow = { ...def, id: "vflow_1" }
    expect(isScheduledLabelBookingFor(flow, "order_5024")).toBe(true)
    expect(isScheduledLabelBookingFor(flow, "order_other")).toBe(false)
    const view = toScheduledLabelBookingView(flow)
    expect(view.state).toBe("scheduled")
    expect(view.book_at).toBe("2026-12-19T04:30:00.000Z")
    expect(view.carrier).toBe("dtdc")
  })

  it("view states follow the scheduler's markers", () => {
    const base = { id: "vflow_1", trigger_config: def.trigger_config }
    const at = (status: string, schedule: any) =>
      toScheduledLabelBookingView({ ...base, status, metadata: { ...def.metadata, schedule } }).state
    expect(at("active", { fired_at: "x", last_status: "enqueued" })).toBe("running")
    expect(at("inactive", { fired_at: "x", last_status: "completed" })).toBe("done")
    expect(at("inactive", { fired_at: "x", last_status: "failed" })).toBe("failed")
    expect(at("inactive", { cancelled_at: "x" })).toBe("cancelled")
  })
})
