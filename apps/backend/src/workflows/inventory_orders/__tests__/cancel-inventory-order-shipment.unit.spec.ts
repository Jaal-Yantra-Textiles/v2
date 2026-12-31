const emailRun = jest.fn()
jest.mock("../../email/workflows/send-notification-email", () => ({
  sendNotificationEmailWorkflow: jest.fn(() => ({ run: emailRun })),
}))
const cancelShipment = jest.fn()
jest.mock("../../../modules/shipping-providers/resolver", () => ({
  isSupportedCarrier: (c: string) => ["dtdc", "shiprocket", "delhivery"].includes(c),
  resolveShippingProvider: jest.fn(async () => ({ cancelShipment })),
}))

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"
import { cancelInventoryOrderShipment } from "../cancel-inventory-order-shipment"
import { expectValidActivityRow } from "./activity-row-contract"

const makeContainer = (shipment: any, opts: { activityFails?: boolean } = {}) => {
  const activities: any[] = []
  const updated: any[] = []
  const warn = jest.fn()
  const order = {
    id: "inv_order_01FAKE01660000000000000166",
    metadata: {},
    partner: { id: "partner_1", name: "Chikankala" },
    inventory_shipments: [shipment],
  }
  const services: Record<string, any> = {
    [ContainerRegistrationKeys.QUERY]: { graph: async () => ({ data: [order] }) },
    [FULLFILLED_ORDERS_MODULE]: { updateInventoryShipments: async (r: any) => updated.push(r) },
    [ORDER_INVENTORY_MODULE]: {
      updateInventoryOrders: async () => undefined,
      createInventoryOrderActivities: async (a: any) => {
        if (opts.activityFails) throw new Error("Value for InventoryOrderActivity.occurred_at is required")
        activities.push(a)
      },
    },
    [ContainerRegistrationKeys.PG_CONNECTION]: { raw: async () => ({ rows: [] }) },
    [ContainerRegistrationKeys.LOGGER]: { warn, info: jest.fn() },
  }
  return { container: { resolve: (k: string) => services[k] } as any, activities, updated, warn, order }
}

const pendingIndiaPost = {
  id: "ishp_ip",
  carrier: "india_post",
  awb: null,
  status: "booking_pending",
  weight_grams: 900,
  dimensions_cm: { length: 30, breadth: 20, height: 10 },
  metadata: {
    manual_booking: {
      requested_by: "p@x.com",
      requested_by_partner_id: "partner_1",
      requested_at: "2026-11-29T10:00:00.000Z",
      notes: "fragile",
    },
  },
}

beforeEach(() => {
  emailRun.mockReset().mockResolvedValue({ result: {} })
  cancelShipment.mockReset().mockResolvedValue({ raw: { ok: true } })
  delete process.env.OPS_ALERT_EMAIL
})

describe("cancelInventoryOrderShipment", () => {
  it("DTDC (the prod case): writes a timeline row the DB accepts, and sends no India Post email", async () => {
    const t = makeContainer({ id: "ishp_dtdc", carrier: "dtdc", awb: "7X118428138", status: "created", metadata: {} })
    await cancelInventoryOrderShipment(t.container, { orderId: t.order.id, shipmentId: "ishp_dtdc", reason: "test" })
    expect(cancelShipment).toHaveBeenCalled()
    expect(t.activities).toHaveLength(1)
    expect(t.activities[0]).toMatchObject({ kind: "shipment_cancelled", inventory_order_id: t.order.id })
    expectValidActivityRow(t.activities[0])
    expect(emailRun).not.toHaveBeenCalled()
  })

  it("India Post request still pending: emails the ops inbox with the reason", async () => {
    const t = makeContainer(pendingIndiaPost)
    const out = await cancelInventoryOrderShipment(t.container, {
      orderId: t.order.id,
      shipmentId: "ishp_ip",
      reason: "partner sent it themselves",
      actingEmail: "admin@x.com",
    })
    expect(out.status).toBe("cancelled")
    expect(cancelShipment).not.toHaveBeenCalled()
    expectValidActivityRow(t.activities[0])
    const { input } = emailRun.mock.calls[0][0]
    expect(input).toMatchObject({ to: "admin@jaalyantra.com", template: "manual-booking-cancelled-admin" })
    expect(input.data).toMatchObject({
      reason: "partner sent it themselves",
      cancelled_by: "admin@x.com",
      previous_status: "booking_pending",
      was_booked: false,
      partner_name: "Chikankala",
      notes: "fragile",
      weight_grams: 900,
      order_id: t.order.id,
    })
  })

  it("India Post after booking: the email says it was booked and carries the AWB", async () => {
    const t = makeContainer({ ...pendingIndiaPost, status: "created", awb: "EK123456789IN" })
    await cancelInventoryOrderShipment(t.container, { orderId: t.order.id, shipmentId: "ishp_ip" })
    expect(emailRun.mock.calls[0][0].input.data).toMatchObject({ was_booked: true, awb: "EK123456789IN", reason: null })
  })

  it("neither a failed email nor a refused timeline row fails the cancel", async () => {
    emailRun.mockRejectedValue(new Error("Resend down"))
    const t = makeContainer(pendingIndiaPost, { activityFails: true })
    const out = await cancelInventoryOrderShipment(t.container, { orderId: t.order.id, shipmentId: "ishp_ip" })
    expect(out.status).toBe("cancelled")
    expect(t.updated[0]).toMatchObject({ id: "ishp_ip", status: "cancelled" })
    expect(t.warn).toHaveBeenCalledWith(expect.stringContaining("shipment_cancelled on inv_order_01FAKE01660000000000000166 NOT recorded"))
    expect(t.warn).toHaveBeenCalledWith(expect.stringContaining("NOT sent to admin@jaalyantra.com: Resend down"))
  })
})
