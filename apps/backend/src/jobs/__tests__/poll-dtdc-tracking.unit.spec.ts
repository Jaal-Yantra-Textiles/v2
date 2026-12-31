import pollDtdcTracking, { config, dtdcPollLane, openDtdcFulfillmentAwbs } from "../poll-dtdc-tracking"

/**
 * #2732 — a drop-ship customer order booked on DTDC (order #5024, AWB
 * 7D138870716) sat at "fulfilled" forever: the DTDC poll only ever looked at
 * inventory-order shipments. These pin that customer-order parcels are polled,
 * that the order sync is asked to email the buyer and close the order, and that
 * a supplier parcel still goes to the inventory sync.
 */

const mockResolveProvider = jest.fn()
const mockResolveB2b = jest.fn()
const mockTrack = jest.fn()
const mockB2bTrack = jest.fn()
const mockInventoryRun = jest.fn()
const mockOrderRun = jest.fn()

jest.mock("../../modules/shipping-providers/resolver", () => ({
  resolveShippingProvider: (...args: any[]) => mockResolveProvider(...args),
  resolveB2bProvider: (...args: any[]) => mockResolveB2b(...args),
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

const kamala = {
  id: "ful_01FAKE01700000000000000170",
  data: { carrier: "dtdc", waybill: "7D138870716", tracking_number: "7D138870716" },
  delivered_at: null,
  canceled_at: null,
}

describe("openDtdcFulfillmentAwbs", () => {
  it("picks open DTDC parcels only, case-blind on the carrier", () => {
    expect(
      openDtdcFulfillmentAwbs([
        kamala,
        { id: "ful_2", data: { carrier: "DTDC", waybill: " D1 " } },
        { id: "ful_3", data: { carrier: "delhivery", waybill: "X" } },
        { id: "ful_4", data: { carrier: "dtdc" } },
        { id: "ful_5", data: { carrier: "dtdc", waybill: "D5" }, delivered_at: "2026-12-01" },
        { id: "ful_6", data: { external_attachment: { carrier: "Dtdc" }, waybill: "D6" } },
      ])
    ).toEqual([
      ["7D138870716", kamala.id],
      ["D1", "ful_2"],
      ["D6", "ful_6"],
    ])
  })
})

describe("poll-dtdc-tracking", () => {
  beforeEach(() => {
    for (const m of [mockResolveProvider, mockResolveB2b, mockTrack, mockB2bTrack, mockInventoryRun, mockOrderRun]) m.mockReset()
    mockResolveProvider.mockResolvedValue({ carrier: "dtdc", track: mockTrack })
    mockResolveB2b.mockReturnValue({ provider: { carrier: "dtdc", track: mockB2bTrack } })
  })

  it("stays hourly", () => {
    expect(config.schedule).toBe("15 * * * *")
  })

  it("polls a customer-order parcel and asks the sync to email the buyer and close the order", async () => {
    const tracking = { carrier: "dtdc", awb: "7D138870716", current_status: "Picked Up" }
    mockTrack.mockResolvedValue(tracking)
    mockOrderRun.mockResolvedValue({ result: { matched: true, status_changed: true } })
    const { container } = containerWith([kamala])

    await pollDtdcTracking(container)

    expect(mockTrack).toHaveBeenCalledWith({ awb: "7D138870716" })
    expect(mockInventoryRun).not.toHaveBeenCalled()
    expect(mockOrderRun).toHaveBeenCalledWith({
      input: {
        tracking,
        fulfillment_id: kamala.id,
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

/**
 * #2949 / #3027 — the retail tracking login answers "Not Authorized" for a B2B
 * waybill. A row stamped carrier_lane=b2b is tracked on the B2B account's own
 * track call (pxapi), even when the retail account is not set up.
 */
describe("poll-dtdc-tracking — B2B waybills", () => {
  beforeEach(() => {
    for (const m of [mockResolveProvider, mockResolveB2b, mockTrack, mockB2bTrack, mockInventoryRun, mockOrderRun]) m.mockReset()
    mockResolveProvider.mockResolvedValue({ carrier: "dtdc", track: mockTrack })
    mockResolveB2b.mockReturnValue({ provider: { carrier: "dtdc", track: mockB2bTrack } })
    mockInventoryRun.mockResolvedValue({ result: { matched: true } })
  })

  it("reads the lane off the booking's stamp", () => {
    expect(dtdcPollLane({ carrier_lane: "b2b" })).toBe("b2b")
    expect(dtdcPollLane({ carrier_lane: " B2B " })).toBe("b2b")
    expect(dtdcPollLane({ carrier_lane: "b2c" })).toBe("retail")
    expect(dtdcPollLane(undefined)).toBe("retail")
  })

  it("tracks a B2B row on the B2B account and a retail row on retail", async () => {
    mockB2bTrack.mockResolvedValue({ carrier: "dtdc", awb: "B1", current_status: "Pickup Scheduled" })
    mockTrack.mockResolvedValue({ carrier: "dtdc", awb: "R1", current_status: "In Transit" })
    const { container } = containerWith([], [
      { awb: "B1", provider_refs: { carrier_lane: "b2b" } },
      { awb: "R1", provider_refs: {} },
    ])

    await pollDtdcTracking(container)

    expect(mockB2bTrack).toHaveBeenCalledTimes(1)
    expect(mockB2bTrack).toHaveBeenCalledWith({ awb: "B1", provider_refs: { carrier_lane: "b2b" } })
    expect(mockTrack).toHaveBeenCalledTimes(1)
    expect(mockTrack).toHaveBeenCalledWith({ awb: "R1", provider_refs: {} })
    expect(mockInventoryRun).toHaveBeenCalledTimes(2)
  })

  it("still tracks B2B rows when the retail account is not set up", async () => {
    mockResolveProvider.mockRejectedValue(new Error("DTDC credentials not configured"))
    mockB2bTrack.mockResolvedValue({ carrier: "dtdc", awb: "B1", current_status: "Pickup Scheduled" })
    const { container, log } = containerWith([], [
      { awb: "B1", provider_refs: { carrier_lane: "b2b" } },
      { awb: "R1", provider_refs: {} },
    ])

    await pollDtdcTracking(container)

    expect(mockB2bTrack).toHaveBeenCalledTimes(1)
    expect(mockTrack).not.toHaveBeenCalled()
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining("skipped_retail=1"))
  })

  it("skips a B2B row with the reason when the B2B account is not set up", async () => {
    mockResolveB2b.mockReturnValue({ provider: null, reason: "The DTDC B2B account is not set up (missing DTDC_B2B_API_KEY)." })
    mockTrack.mockResolvedValue({ carrier: "dtdc", awb: "R1", current_status: "In Transit" })
    const { container, log } = containerWith([], [
      { awb: "B1", provider_refs: { carrier_lane: "b2b" } },
      { awb: "R1", provider_refs: {} },
    ])

    await pollDtdcTracking(container)

    // Never asks the retail login about a B2B waybill.
    expect(mockTrack).toHaveBeenCalledTimes(1)
    expect(mockTrack).toHaveBeenCalledWith({ awb: "R1", provider_refs: {} })
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining("skipped_b2b=1"))
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining("DTDC_B2B_API_KEY"))
  })
})
