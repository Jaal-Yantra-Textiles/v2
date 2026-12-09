import pollDtdcTracking, { config, openDtdcFulfillmentAwbs } from "../poll-dtdc-tracking"

/**
 * #2732 — a drop-ship customer order booked on DTDC (order #182, AWB
 * 7D138870716) sat at "fulfilled" forever: the DTDC poll only ever looked at
 * inventory-order shipments. These pin that customer-order parcels are polled,
 * that the order sync is asked to email the buyer and close the order, and that
 * a supplier parcel still goes to the inventory sync.
 */

const mockResolveProvider = jest.fn()
const mockTrack = jest.fn()
const mockInventoryRun = jest.fn()
const mockOrderRun = jest.fn()

jest.mock("../../modules/shipping-providers/resolver", () => ({
  resolveShippingProvider: (...args: any[]) => mockResolveProvider(...args),
}))
jest.mock("../../workflows/inventory_orders/sync-inventory-shipment-tracking", () => ({
  syncInventoryShipmentTrackingWorkflow: () => ({ run: mockInventoryRun }),
}))
jest.mock("../../workflows/orders/sync-order-shipment-tracking", () => ({
  syncOrderShipmentTrackingWorkflow: () => ({ run: mockOrderRun }),
}))

const logger = () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })

const containerWith = (fulfillments: any[], inventoryShipments: any[] = []) => {
  const log = logger()
  const container = {
    resolve: (key: string) => {
      if (key === "logger") return log
      if (key === "query") return { graph: jest.fn().mockResolvedValue({ data: fulfillments }) }
      if (key === "fullfilled_orders") return { listInventoryShipments: jest.fn().mockResolvedValue(inventoryShipments) }
      throw new Error(`unexpected resolve(${key})`)
    },
  } as any
  return { container, log }
}

const geetha = {
  id: "ful_01M9824WYN1MW61V5JX32Q39B7",
  data: { carrier: "dtdc", waybill: "7D138870716", tracking_number: "7D138870716" },
  delivered_at: null,
  canceled_at: null,
}

describe("openDtdcFulfillmentAwbs", () => {
  it("picks open DTDC parcels only, case-blind on the carrier", () => {
    expect(
      openDtdcFulfillmentAwbs([
        geetha,
        { id: "ful_2", data: { carrier: "DTDC", waybill: " D1 " } },
        { id: "ful_3", data: { carrier: "delhivery", waybill: "X" } },
        { id: "ful_4", data: { carrier: "dtdc" } },
        { id: "ful_5", data: { carrier: "dtdc", waybill: "D5" }, delivered_at: "2026-12-01" },
        { id: "ful_6", data: { external_attachment: { carrier: "Dtdc" }, waybill: "D6" } },
      ])
    ).toEqual([
      ["7D138870716", geetha.id],
      ["D1", "ful_2"],
      ["D6", "ful_6"],
    ])
  })
})

describe("poll-dtdc-tracking", () => {
  beforeEach(() => {
    for (const m of [mockResolveProvider, mockTrack, mockInventoryRun, mockOrderRun]) m.mockReset()
    mockResolveProvider.mockResolvedValue({ carrier: "dtdc", track: mockTrack })
  })

  it("stays hourly", () => {
    expect(config.schedule).toBe("15 * * * *")
  })

  it("polls a customer-order parcel and asks the sync to email the buyer and close the order", async () => {
    const tracking = { carrier: "dtdc", awb: "7D138870716", current_status: "Picked Up" }
    mockTrack.mockResolvedValue(tracking)
    mockOrderRun.mockResolvedValue({ result: { matched: true, status_changed: true } })
    const { container } = containerWith([geetha])

    await pollDtdcTracking(container)

    expect(mockTrack).toHaveBeenCalledWith({ awb: "7D138870716" })
    expect(mockInventoryRun).not.toHaveBeenCalled()
    expect(mockOrderRun).toHaveBeenCalledWith({
      input: {
        tracking,
        fulfillment_id: geetha.id,
        notify_customer: true,
        complete_when_delivered: true,
      },
    })
  })

  it("still sends a supplier parcel to the inventory sync, not the order sync", async () => {
    mockTrack.mockResolvedValue({ carrier: "dtdc", awb: "INV1", current_status: "In Transit" })
    mockInventoryRun.mockResolvedValue({ result: { matched: true, shipment_status_changed: true } })
    const { container } = containerWith([], [{ awb: "INV1" }])

    await pollDtdcTracking(container)

    expect(mockInventoryRun).toHaveBeenCalledTimes(1)
    expect(mockOrderRun).not.toHaveBeenCalled()
  })

  it("one failing AWB does not stop the batch", async () => {
    mockTrack.mockRejectedValueOnce(new Error("DTDC 500")).mockResolvedValueOnce({ awb: "D2" })
    mockOrderRun.mockResolvedValue({ result: { matched: true } })
    const { container, log } = containerWith([
      { id: "ful_1", data: { carrier: "dtdc", waybill: "D1" } },
      { id: "ful_2", data: { carrier: "dtdc", waybill: "D2" } },
    ])

    await pollDtdcTracking(container)

    expect(mockOrderRun).toHaveBeenCalledTimes(1)
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("D1"))
  })
})
