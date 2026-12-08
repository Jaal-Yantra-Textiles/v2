/**
 * #2732 — three properties of the core-order tracking sync:
 *  1. marking shipped KEEPS the AWB label (core's create-shipment replaces the
 *     labels collection; the old `labels: []` deleted it, so the "delivered"
 *     scan could never find the parcel again and the shipped mail refused);
 *  2. the buyer is emailed only when the caller asks (`notify_customer`);
 *  3. a fully delivered order is closed when the caller asks.
 */
const mockShipRun = jest.fn()
const mockDeliverRun = jest.fn()
const mockCompleteRun = jest.fn()

jest.mock("@medusajs/medusa/core-flows", () => ({
  createOrderShipmentWorkflow: () => ({ run: mockShipRun }),
  markOrderFulfillmentAsDeliveredWorkflow: () => ({ run: mockDeliverRun }),
  completeOrderWorkflow: () => ({ run: mockCompleteRun }),
}))

import {
  shouldCompleteDeliveredOrder,
  syncOrderShipmentTracking,
} from "../sync-order-shipment-tracking"

const AWB = "7D138870716"

const fulfillment = (over: Record<string, any> = {}) => ({
  id: "ful_1",
  data: { carrier: "dtdc", waybill: AWB, tracking_url: "https://cicilabel.com/track/" + AWB },
  shipped_at: null,
  delivered_at: null,
  canceled_at: null,
  labels: [{ id: "flabel_1", tracking_number: AWB, tracking_url: "", label_url: "" }],
  order: { id: "order_1", items: [{ id: "ordli_1", quantity: 1, detail: { quantity: 1 } }] },
  ...over,
})

const containerWith = (opts: { byLabel?: any[]; byId?: any[]; orderAfter?: any }) => {
  const graph = jest.fn(async (q: any) => {
    if (q.entity === "order") return { data: [opts.orderAfter] }
    if (q.filters?.labels) return { data: opts.byLabel ?? [] }
    return { data: opts.byId ?? [] }
  })
  const updateFulfillment = jest.fn()
  const container = {
    resolve: (key: string) => {
      if (key === "query") return { graph }
      if (key === "fulfillment") return { updateFulfillment }
      if (key === "logger") return { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
      throw new Error(`unexpected resolve(${key})`)
    },
  } as any
  return { container, graph }
}

beforeEach(() => {
  mockShipRun.mockReset().mockResolvedValue({})
  mockDeliverRun.mockReset().mockResolvedValue({})
  mockCompleteRun.mockReset().mockResolvedValue({})
})

describe("syncOrderShipmentTracking", () => {
  it("ships WITH the existing AWB label, and emails the buyer when asked", async () => {
    const { container } = containerWith({ byLabel: [fulfillment()] })
    const r = await syncOrderShipmentTracking(container, {
      tracking: { carrier: "dtdc", awb: AWB, current_status: "Picked Up" } as any,
      notify_customer: true,
    })
    expect(r.status_changed).toBe(true)
    const input = mockShipRun.mock.calls[0][0].input
    expect(input.labels).toEqual([{ id: "flabel_1", tracking_url: "https://cicilabel.com/track/" + AWB }])
    expect(input.no_notification).toBe(false)
  })

  it("stays silent by default (the Shiprocket webhook path)", async () => {
    const { container } = containerWith({ byLabel: [fulfillment()] })
    await syncOrderShipmentTracking(container, {
      tracking: { carrier: "shiprocket", awb: AWB, current_status: "In Transit" } as any,
    })
    expect(mockShipRun.mock.calls[0][0].input.no_notification).toBe(true)
  })

  it("matches by the caller's fulfillment hint when the label row is gone, and writes it back", async () => {
    const { container } = containerWith({ byLabel: [], byId: [fulfillment({ labels: [] })] })
    const r = await syncOrderShipmentTracking(container, {
      tracking: { carrier: "dtdc", awb: AWB, current_status: "In Transit" } as any,
      fulfillment_id: "ful_1",
    })
    expect(r.matched).toBe(true)
    expect(mockShipRun.mock.calls[0][0].input.labels).toEqual([
      { tracking_number: AWB, tracking_url: "https://cicilabel.com/track/" + AWB, label_url: "" },
    ])
  })

  it("ignores a hint whose fulfillment carries a different AWB", async () => {
    const other = fulfillment({ data: { carrier: "dtdc", waybill: "OTHER" }, labels: [] })
    const { container } = containerWith({ byLabel: [], byId: [other] })
    const r = await syncOrderShipmentTracking(container, {
      tracking: { carrier: "dtdc", awb: AWB, current_status: "Delivered" } as any,
      fulfillment_id: "ful_1",
    })
    expect(r.matched).toBe(false)
    expect(mockShipRun).not.toHaveBeenCalled()
  })

  it("delivers and closes the order once every item is delivered", async () => {
    const { container } = containerWith({
      byLabel: [fulfillment({ shipped_at: "2026-12-08" })],
      orderAfter: { id: "order_1", status: "pending", items: [{ quantity: 1, detail: { quantity: 1, delivered_quantity: 1 } }] },
    })
    const r = await syncOrderShipmentTracking(container, {
      tracking: { carrier: "dtdc", awb: AWB, current_status: "Delivered" } as any,
      notify_customer: true,
      complete_when_delivered: true,
    })
    expect(mockDeliverRun.mock.calls[0][0].input.no_notification).toBe(false)
    expect(mockCompleteRun).toHaveBeenCalledWith({ input: { orderIds: ["order_1"] } })
    expect(r.order_completed).toBe(true)
  })

  it("does not close the order unless asked", async () => {
    const { container } = containerWith({
      byLabel: [fulfillment({ shipped_at: "2026-12-08" })],
      orderAfter: { id: "order_1", status: "pending", items: [{ quantity: 1, detail: { quantity: 1, delivered_quantity: 1 } }] },
    })
    await syncOrderShipmentTracking(container, {
      tracking: { carrier: "dtdc", awb: AWB, current_status: "Delivered" } as any,
    })
    expect(mockCompleteRun).not.toHaveBeenCalled()
  })
})

describe("shouldCompleteDeliveredOrder", () => {
  const item = (q: number, d: number) => ({ quantity: q, detail: { quantity: q, delivered_quantity: d } })
  it("closes only a live order with every item delivered in full", () => {
    expect(shouldCompleteDeliveredOrder({ status: "pending", items: [item(1, 1), item(2, 2)] })).toBe(true)
    expect(shouldCompleteDeliveredOrder({ status: "pending", items: [item(1, 1), item(2, 1)] })).toBe(false)
    expect(shouldCompleteDeliveredOrder({ status: "completed", items: [item(1, 1)] })).toBe(false)
    expect(shouldCompleteDeliveredOrder({ status: "canceled", items: [item(1, 1)] })).toBe(false)
    expect(shouldCompleteDeliveredOrder({ status: "pending", items: [] })).toBe(false)
    expect(shouldCompleteDeliveredOrder(null)).toBe(false)
  })
})
