import { DelhiveryProviderAdapter } from "../../modules/shipping-providers/delhivery/adapter"
import pollDelhiveryTracking, { config } from "../poll-delhivery-tracking"

/**
 * #1758 — the hourly Delhivery poll had never run once.
 *
 * The job resolved its provider through `resolveShippingProvider`, which
 * returns a `ShippingProviderClient` adapter whose tracking method is
 * `track(ref)` — but the capability guard tested `trackShipment`, a method
 * that only exists on the RAW DelhiveryClient. The guard tripped on every
 * run, the job returned before querying anything, and a Delhivery parcel sat
 * at "Awaiting shipping" forever no matter what the carrier knew — while the
 * scheduler showed a healthy, quiet hourly job.
 *
 * These cases pin the properties that decide whether that can recur: the
 * poll must actually CALL the adapter and feed its result to the tracking
 * sync, and a provider that cannot track must be reported as the
 * misconfiguration it is rather than swallowed as a no-op.
 */

const mockResolveProvider = jest.fn()
const mockTrack = jest.fn()
const mockInventoryRun = jest.fn()
const mockOrderRun = jest.fn()

jest.mock("../../modules/shipping-providers/resolver", () => ({
  resolveShippingProvider: (...args: any[]) => mockResolveProvider(...args),
}))

jest.mock(
  "../../workflows/inventory_orders/sync-inventory-shipment-tracking",
  () => ({
    syncInventoryShipmentTrackingWorkflow: () => ({ run: mockInventoryRun }),
  })
)

jest.mock("../../workflows/orders/sync-order-shipment-tracking", () => ({
  syncOrderShipmentTrackingWorkflow: () => ({ run: mockOrderRun }),
}))

const logger = () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
})

/** What DelhiveryProviderAdapter.track returns for a parcel mid-journey. */
const trackingResult = () => ({
  carrier: "delhivery",
  awb: "10053849125307",
  current_status: "In Transit",
  current_status_code: "UD",
  estimated_delivery: "2026-09-05 23:00:00",
  origin: "New Delhi (OKHLA)",
  destination: "Bengaluru (Bommasandra)",
  events: [
    {
      timestamp: "2026-09-01T21:41:00+05:30",
      status: "Shipment booked",
      location: "Gurgaon_Bilaspur_H (Haryana)",
      scan_type: "PP",
    },
  ],
  raw: {
    ShipmentData: [
      {
        Shipment: {
          AWB: "10053849125307",
          Status: { Status: "In Transit", StatusType: "UD", StatusCode: "UD" },
          Scans: [],
        },
      },
    ],
  },
})

const fulfillment = (over: Record<string, any> = {}) => ({
  id: "ful_1",
  data: { carrier: "delhivery", waybill: "10053849125307" },
  shipped_at: "2026-09-01T16:08:00Z",
  delivered_at: null,
  canceled_at: null,
  ...over,
})

const containerWith = (
  fulfillments: any[],
  log = logger(),
  inventoryShipments: any[] = [],
  accounts: any[] = []
) => {
  const graph = jest.fn().mockResolvedValue({ data: fulfillments })
  const listInventoryShipments = jest.fn().mockResolvedValue(inventoryShipments)
  const socials = {
    listSocialPlatforms: jest.fn(async (f: any) =>
      accounts.filter((r) => Object.entries(f).every(([k, v]) => r[k] === v))
    ),
    deleteSocialPlatforms: jest.fn(async () => undefined),
  }
  const container = {
    resolve: (key: string) => {
      if (key === "logger") return log
      if (key === "query") return { graph }
      if (key === "fullfilled_orders") return { listInventoryShipments }
      if (key === "socials") return socials
      if (key === "encryption") return { decrypt: (v: string) => v }
      throw new Error(`unexpected resolve(${key})`)
    },
  } as any
  return { container, log, graph, listInventoryShipments, socials }
}

const providerWithTrack = () => ({
  carrier: "delhivery",
  track: mockTrack,
})

describe("poll-delhivery-tracking", () => {
  beforeEach(() => {
    mockResolveProvider.mockReset()
    mockTrack.mockReset()
    mockInventoryRun.mockReset()
    mockOrderRun.mockReset()
  })

  it("is scheduled hourly — a poll that never runs is the whole defect", () => {
    expect(config.name).toBe("poll-delhivery-tracking")
    expect(config.schedule).toBe("0 * * * *")
  })

  it("tracks the carrier and feeds the result to the inventory tracking sync", async () => {
    const tracking = trackingResult()
    mockResolveProvider.mockResolvedValue(providerWithTrack())
    mockTrack.mockResolvedValue(tracking)
    mockInventoryRun.mockResolvedValue({
      result: { matched: true, shipment_status_changed: true },
    })

    // Noise the in-memory narrowing must skip: another carrier, and a
    // delhivery row with no waybill yet.
    const { container, log } = containerWith([
      fulfillment(),
      fulfillment({
        id: "ful_2",
        data: { carrier: "shiprocket", waybill: "SR-9" },
      }),
      fulfillment({ id: "ful_3", data: { carrier: "delhivery" } }),
    ])

    await pollDelhiveryTracking(container)

    expect(mockTrack).toHaveBeenCalledTimes(1)
    expect(mockTrack).toHaveBeenCalledWith({ awb: "10053849125307" })
    expect(mockInventoryRun).toHaveBeenCalledTimes(1)
    expect(mockInventoryRun).toHaveBeenCalledWith({ input: { tracking } })
    expect(mockOrderRun).not.toHaveBeenCalled()
    expect(log.info).toHaveBeenCalledWith(
      expect.stringContaining("checked=1/1 advanced=1")
    )
  })

  it("falls through to the core-order sync when no inventory shipment matches", async () => {
    const tracking = trackingResult()
    mockResolveProvider.mockResolvedValue(providerWithTrack())
    mockTrack.mockResolvedValue(tracking)
    mockInventoryRun.mockResolvedValue({ result: { matched: false } })
    mockOrderRun.mockResolvedValue({
      result: { matched: true, status_changed: true },
    })

    const { container } = containerWith([fulfillment()])

    await pollDelhiveryTracking(container)

    expect(mockInventoryRun).toHaveBeenCalledTimes(1)
    expect(mockOrderRun).toHaveBeenCalledTimes(1)
    expect(mockOrderRun).toHaveBeenCalledWith({ input: { tracking } })
  })

  it("warns and polls nothing when the configured provider has no track method", async () => {
    mockResolveProvider.mockResolvedValue({ carrier: "delhivery" })

    const { container, log, graph } = containerWith([fulfillment()])

    await pollDelhiveryTracking(container)

    expect(log.warn).toHaveBeenCalledWith(
      "[delhivery-poll] configured delhivery provider lacks a track method — misconfiguration, skipping poll"
    )
    expect(graph).not.toHaveBeenCalled()
    expect(mockTrack).not.toHaveBeenCalled()
    expect(mockInventoryRun).not.toHaveBeenCalled()
    expect(mockOrderRun).not.toHaveBeenCalled()
  })

  it("stays at debug when delhivery is simply not configured — a no-op, not a misconfiguration", async () => {
    mockResolveProvider.mockRejectedValue(
      new Error("Delhivery credentials not configured")
    )

    const { container, log, graph } = containerWith([fulfillment()])

    await pollDelhiveryTracking(container)

    expect(log.debug).toHaveBeenCalledWith(
      "[delhivery-poll] provider unavailable: Delhivery credentials not configured"
    )
    expect(log.warn).not.toHaveBeenCalled()
    // It still looks (a parcel may be on a partner's own account), asks nobody.
    expect(graph).toHaveBeenCalled()
    expect(mockTrack).not.toHaveBeenCalled()
  })

  it("keeps polling when one AWB fails — one dead waybill must not stop the batch", async () => {
    const tracking = trackingResult()
    mockResolveProvider.mockResolvedValue(providerWithTrack())
    mockTrack
      .mockRejectedValueOnce(new Error("Delhivery tracking failed (502)"))
      .mockResolvedValueOnce(tracking)
    mockInventoryRun.mockResolvedValue({
      result: { matched: true, shipment_status_changed: false },
    })

    const { container, log } = containerWith([
      fulfillment({
        id: "ful_a",
        data: { carrier: "delhivery", waybill: "111" },
      }),
      fulfillment({
        id: "ful_b",
        data: { carrier: "delhivery", waybill: "222" },
      }),
    ])

    await pollDelhiveryTracking(container)

    expect(mockTrack).toHaveBeenCalledTimes(2)
    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining("AWB 111 failed")
    )
    expect(mockInventoryRun).toHaveBeenCalledTimes(1)
    expect(mockInventoryRun).toHaveBeenCalledWith({ input: { tracking } })
  })

  it("polls open Delhivery INVENTORY shipments too — Neelkala's parcel was never polled", async () => {
    // Nov 2026: a supplier parcel booked straight with Delhivery lives in
    // inventory_shipment, not in a core fulfillment. Every push was dropped
    // and the poll only looked at fulfillments, so it stayed "created" after
    // delivery.
    const tracking = { ...trackingResult(), awb: "41712510000125" }
    mockResolveProvider.mockResolvedValue(providerWithTrack())
    mockTrack.mockResolvedValue(tracking)
    mockInventoryRun.mockResolvedValue({
      result: { matched: true, shipment_status_changed: true },
    })

    const { container, log, listInventoryShipments } = containerWith(
      [fulfillment({ data: { carrier: "delhivery", waybill: "41712510000125" } })],
      logger(),
      [
        { id: "ish_1", carrier: "delhivery", awb: "41712510000125", status: "created" },
        { id: "ish_2", carrier: "delhivery", awb: null, status: "created" },
      ]
    )

    await pollDelhiveryTracking(container)

    expect(listInventoryShipments).toHaveBeenCalledWith({
      carrier: "delhivery",
      status: ["created", "pickup_scheduled", "picked_up", "in_transit", "out_for_delivery"],
    })
    // The same AWB on a fulfillment and a shipment is ONE carrier call; the
    // shipment with no AWB yet is skipped.
    expect(mockTrack).toHaveBeenCalledTimes(1)
    expect(mockTrack).toHaveBeenCalledWith({ awb: "41712510000125" })
    expect(mockInventoryRun).toHaveBeenCalledWith({ input: { tracking } })
    expect(log.info).toHaveBeenCalledWith(
      expect.stringContaining("checked=1/1 advanced=1")
    )
  })

  it("still polls core fulfillments when listing inventory shipments fails", async () => {
    mockResolveProvider.mockResolvedValue(providerWithTrack())
    mockTrack.mockResolvedValue(trackingResult())
    mockInventoryRun.mockResolvedValue({ result: { matched: false } })
    mockOrderRun.mockResolvedValue({ result: { matched: true, status_changed: false } })

    const { container, log, listInventoryShipments } = containerWith([fulfillment()])
    listInventoryShipments.mockRejectedValue(new Error("db down"))

    await pollDelhiveryTracking(container)

    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining("could not list inventory shipments: db down")
    )
    expect(mockTrack).toHaveBeenCalledWith({ awb: "10053849125307" })
  })

  describe("parcels on a partner's own account", () => {
    const account = (id: string, over: any = {}) => ({
      id,
      category: "shipping",
      status: "active",
      api_config: { provider: "delhivery", api_key_encrypted: `TOKEN_${id}` },
      metadata: { partner_id: "partner_a" },
      ...over,
    })
    const marked = (id: string) =>
      fulfillment({ data: { carrier: "delhivery", waybill: "77001", provider_refs: { partner_account_id: id } } })
    const retired = (id: string) =>
      account(id, { status: "inactive", metadata: { partner_id: "partner_a", retired_at: "2026-12-01T00:00:00Z" } })

    it("are asked about there, even when JYT's Delhivery is not set up; one gone account stops nothing", async () => {
      const ownTrack = jest.spyOn(DelhiveryProviderAdapter.prototype, "track").mockResolvedValue(trackingResult() as any)
      mockResolveProvider.mockRejectedValue(new Error("Delhivery credentials not configured"))
      mockInventoryRun.mockResolvedValue({ result: { matched: false } })
      mockOrderRun.mockResolvedValue({ result: { matched: true, status_changed: true } })
      const gone = marked("sp_gone")
      gone.data.waybill = "77002"
      const { container } = containerWith([gone, marked("sp_a")], logger(), [], [account("sp_a")])

      await pollDelhiveryTracking(container)

      expect(mockTrack).not.toHaveBeenCalled()
      expect(ownTrack).toHaveBeenCalledTimes(1)
      expect((ownTrack.mock.contexts[0] as any).client.token).toBe("TOKEN_sp_a")
      expect(mockOrderRun).toHaveBeenCalledTimes(1)
      ownTrack.mockRestore()
    })

    it("a removed account's key goes once none of its parcels is open; JYT's rows and open ones stay", async () => {
      mockResolveProvider.mockResolvedValue(providerWithTrack())
      const rows = [
        retired("sp_done"),
        retired("sp_open"),
        account("sp_paused", { status: "inactive" }),
        { ...retired("sp_jyt"), metadata: { retired_at: "2026-12-01T00:00:00Z" } },
      ]
      const { container, socials } = containerWith([marked("sp_open")], logger(), [], rows)
      await pollDelhiveryTracking(container)
      expect(socials.deleteSocialPlatforms.mock.calls).toEqual([[["sp_done"]]])
    })
  })
})
