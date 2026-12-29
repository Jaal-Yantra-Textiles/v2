const emailRun = jest.fn()
jest.mock("../../email/workflows/send-notification-email", () => ({
  sendNotificationEmailWorkflow: jest.fn(() => ({ run: emailRun })),
}))

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"
import {
  completeManualInventoryShipment,
  requestManualInventoryShipment,
} from "../manual-inventory-shipment"
import { isInlineOriginCarrier, isManualBookingCarrier } from "../lib/manual-carriers"
import { labelBase64 } from "../lib/store-label-pdf"
import { expectValidActivityRow } from "./activity-row-contract"

beforeEach(() => {
  emailRun.mockReset()
  emailRun.mockResolvedValue({ result: {} })
  delete process.env.OPS_ALERT_EMAIL
})

const makeContainer = (order: any) => {
  const created: any[] = []
  const updated: any[] = []
  const orderUpdates: any[] = []
  const activities: any[] = []
  const events: any[] = []
  const services: Record<string, any> = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity }: any) =>
        entity === "inventory_orders" ? { data: order ? [order] : [] } : { data: [] },
    },
    [FULLFILLED_ORDERS_MODULE]: {
      createInventoryShipments: async (row: any) => {
        created.push(row)
        return { id: "ishp_new", ...row }
      },
      updateInventoryShipments: async (row: any) => updated.push(row),
    },
    [ContainerRegistrationKeys.LINK]: { create: async () => undefined },
    [ORDER_INVENTORY_MODULE]: {
      createInventoryOrderActivities: async (a: any) => activities.push(a),
      updateInventoryOrders: async (o: any) => orderUpdates.push(o),
    },
    [Modules.EVENT_BUS]: { emit: async (e: any) => events.push(e) },
    [Modules.LOCKING]: { execute: async (_: string, fn: () => unknown) => fn() },
    // No India Post booking on any of these parcels.
    [ContainerRegistrationKeys.PG_CONNECTION]: { raw: async () => ({ rows: [] }) },
    [ContainerRegistrationKeys.LOGGER]: { warn: () => undefined, info: () => undefined },
  }
  return { container: { resolve: (k: string) => services[k] } as any, created, updated, orderUpdates, activities, events }
}

describe("carrier kinds", () => {
  it("knows which carriers are manual and which take an inline origin", () => {
    expect(isManualBookingCarrier("India_Post")).toBe(true)
    expect(isManualBookingCarrier("dtdc")).toBe(false)
    expect(isInlineOriginCarrier("DTDC")).toBe(true)
    expect(isInlineOriginCarrier("shiprocket")).toBe(false)
  })

  it("recognises a base64 PDF label and ignores links", () => {
    expect(labelBase64({ data: "J".repeat(200), format: "pdf" })).toBe("J".repeat(200))
    expect(labelBase64({ label_url: "https://x/y.pdf" })).toBeNull()
    expect(labelBase64({ data: "short", format: "pdf" })).toBeNull()
  })
})

describe("requestManualInventoryShipment", () => {
  it("stores a booking_pending row with no AWB and never touches metadata.shipment", async () => {
    const t = makeContainer({ id: "inv_1", inventory_shipments: [] })
    const out = await requestManualInventoryShipment(t.container, {
      orderId: "inv_1",
      carrier: "india_post",
      pickupStockLocationId: "sloc_a",
      weightGrams: 900,
      notes: "fragile",
      actingEmail: "p@x.com",
    })
    expect(out).toEqual({ id: "ishp_new", carrier: "india_post", status: "booking_pending", awb: null, pending: true, booking_stage: "requested" })
    expect(t.created[0]).toMatchObject({ carrier: "india_post", status: "booking_pending", awb: null, pickup_stock_location_id: "sloc_a", weight_grams: 900 })
    expect(t.created[0].metadata.manual_booking).toMatchObject({ requested_by: "p@x.com", notes: "fragile" })
    expect(t.orderUpdates).toHaveLength(0)
    expect(t.activities[0].kind).toBe("shipment_booking_requested")
    expectValidActivityRow(t.activities[0])
  })

  it("emails the ops inbox about the request", async () => {
    const t = makeContainer({ id: "inv_1", inventory_shipments: [] })
    await requestManualInventoryShipment(t.container, {
      orderId: "inv_1",
      carrier: "india_post",
      weightGrams: 900,
      dimensionsCm: { length: 30, breadth: 20, height: 10 },
      notes: "fragile",
      actingEmail: "p@x.com",
      partnerId: "partner_1",
    })
    expect(emailRun).toHaveBeenCalledTimes(1)
    const { input } = emailRun.mock.calls[0][0]
    expect(input).toMatchObject({ to: "admin@jaalyantra.com", template: "manual-booking-requested-admin" })
    expect(input.data).toMatchObject({
      order_id: "inv_1",
      shipment_id: "ishp_new",
      partner_id: "partner_1",
      carrier: "India Post",
      weight_grams: 900,
      dimensions: "30 × 20 × 10 cm",
      notes: "fragile",
      requested_by: "p@x.com",
      admin_url: expect.stringMatching(/\/app\/orders\/inventory\/inv_1$/),
    })
    expect(input.data.requested_at).toEqual(t.created[0].metadata.manual_booking.requested_at)
  })

  it("still saves the request when the email fails", async () => {
    emailRun.mockRejectedValue(new Error("Resend down"))
    const t = makeContainer({ id: "inv_1", inventory_shipments: [] })
    const out = await requestManualInventoryShipment(t.container, { orderId: "inv_1", carrier: "india_post" })
    expect(out.status).toBe("booking_pending")
    expect(t.created).toHaveLength(1)
  })

  it("still saves the request when the timeline write fails", async () => {
    const t = makeContainer({ id: "inv_1", inventory_shipments: [] })
    const services: any = (t.container as any)
    const inv = services.resolve(ORDER_INVENTORY_MODULE)
    inv.createInventoryOrderActivities = async () => {
      throw new Error("db refused")
    }
    const out = await requestManualInventoryShipment(t.container, { orderId: "inv_1", carrier: "india_post" })
    expect(out.status).toBe("booking_pending")
  })

  it("refuses a second open request and an API carrier", async () => {
    const t = makeContainer({ id: "inv_1", inventory_shipments: [{ id: "s1", status: "booking_pending", carrier: "india_post" }] })
    await expect(requestManualInventoryShipment(t.container, { orderId: "inv_1", carrier: "india_post" })).rejects.toThrow(/already waiting/)
    await expect(requestManualInventoryShipment(t.container, { orderId: "inv_1", carrier: "dtdc" })).rejects.toThrow(/not a manually booked/)
  })
})

describe("completeManualInventoryShipment", () => {
  const pending = { id: "s1", carrier: "india_post", status: "booking_pending", awb: null, metadata: { manual_booking: { requested_by: "p@x.com" } } }

  it("fills the AWB + label on the pending row, moves it to created and emits the event", async () => {
    const t = makeContainer({ id: "inv_1", metadata: { keep: 1 }, inventory_shipments: [pending] })
    const out = await completeManualInventoryShipment(t.container, {
      orderId: "inv_1",
      shipmentId: "s1",
      awb: " EK123456789IN ",
      labelUrl: "https://files/label.pdf",
      actingEmail: "admin@x.com",
    })
    expect(out).toMatchObject({ id: "s1", awb: "EK123456789IN", status: "created", label_url: "https://files/label.pdf" })
    expect(t.updated[0]).toMatchObject({ id: "s1", awb: "EK123456789IN", tracking_number: "EK123456789IN", status: "created", label_url: "https://files/label.pdf" })
    expect(t.updated[0].metadata.manual_booking).toMatchObject({ requested_by: "p@x.com", booked_by: "admin@x.com" })
    expect(t.orderUpdates[0].metadata).toMatchObject({ keep: 1, partner_tracking_number: "EK123456789IN" })
    expect(t.events[0].data).toMatchObject({ previous_status: "booking_pending", status: "created", order_id: "inv_1" })
    expect(t.activities[0].kind).toBe("shipment_booked_manually")
    expectValidActivityRow(t.activities[0])
  })

  it("emails the ops inbox that it is booked, with AWB and label", async () => {
    process.env.OPS_ALERT_EMAIL = "ops@x.com"
    const t = makeContainer({
      id: "inv_1",
      inventory_shipments: [
        { ...pending, weight_grams: 1200, metadata: { manual_booking: { requested_by: "p@x.com", requested_by_partner_id: "partner_1", notes: "fragile", requested_at: "2026-11-29T10:00:00.000Z" } } },
      ],
    })
    await completeManualInventoryShipment(t.container, {
      orderId: "inv_1",
      shipmentId: "s1",
      awb: "EK123456789IN",
      labelUrl: "https://files/label.pdf",
      actingEmail: "admin@x.com",
    })
    const { input } = emailRun.mock.calls[0][0]
    expect(input).toMatchObject({ to: "ops@x.com", template: "manual-booking-booked-admin" })
    expect(input.data).toMatchObject({
      awb: "EK123456789IN",
      label_url: "https://files/label.pdf",
      booked_by: "admin@x.com",
      partner_id: "partner_1",
      notes: "fragile",
      weight_grams: 1200,
      requested_at: "2026-11-29T10:00:00.000Z",
    })
  })

  it("a failing email does not fail the booking", async () => {
    emailRun.mockRejectedValue(new Error("Resend down"))
    const t = makeContainer({ id: "inv_1", inventory_shipments: [pending] })
    const out = await completeManualInventoryShipment(t.container, { orderId: "inv_1", shipmentId: "s1", awb: "A9" })
    expect(out.status).toBe("created")
  })

  it("refuses a row that is not pending, and a duplicate AWB", async () => {
    const t1 = makeContainer({ id: "inv_1", inventory_shipments: [{ ...pending, status: "created" }] })
    await expect(completeManualInventoryShipment(t1.container, { orderId: "inv_1", shipmentId: "s1", awb: "A1" })).rejects.toThrow(/not waiting/)
    const t2 = makeContainer({ id: "inv_1", inventory_shipments: [pending, { id: "s2", awb: "A1", status: "created" }] })
    await expect(completeManualInventoryShipment(t2.container, { orderId: "inv_1", shipmentId: "s1", awb: "A1" })).rejects.toThrow(/already on this order/)
  })
})
