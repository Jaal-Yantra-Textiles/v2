const mockResolveShippingProvider = jest.fn()

jest.mock("../../modules/shipping-providers/resolver", () => ({
  isSupportedCarrier: (c?: string | null) =>
    ["delhivery", "shiprocket", "bluedart", "dtdc", "shipglobal", "starfleet"].includes(
      String(c || "").toLowerCase()
    ),
  resolveShippingProvider: (...args: any[]) => mockResolveShippingProvider(...args),
}))

import {
  buildPublicTrackingResponse,
  findStoredShipment,
  getPublicTracking,
  normalizeAwb,
  parseCarrierTime,
  publicStatusFromTracking,
  trackingKeyAccepted,
  sanitizePublicText,
  sanitizeTrackingEvents,
  storedEventsToPublic,
} from "../public-tracking"

type Opts = {
  inventory?: any[]
  fulfillments?: any[]
  cache?: Map<string, any> | null
}

function makeContainer(opts: Opts = {}) {
  const listInventoryShipments = jest.fn(async (_filters?: any): Promise<any[]> => opts.inventory || [])
  const graph = jest.fn(async () => ({ data: opts.fulfillments || [] }))
  const store = opts.cache === undefined ? new Map<string, any>() : opts.cache
  const cache = store
    ? {
        get: jest.fn(async ({ key }: any) => store.get(key) ?? null),
        set: jest.fn(async ({ key, data }: any) => {
          store.set(key, data)
        }),
      }
    : null
  const container: any = {
    resolve: (name: string) => {
      if (name === "fullfilled_orders") return { listInventoryShipments }
      if (name === "query") return { graph }
      if (name === "caching") {
        if (!cache) throw new Error("no caching module")
        return cache
      }
      if (name === "logger") return { warn: jest.fn(), info: jest.fn() }
      throw new Error(`unexpected resolve ${name}`)
    },
  }
  return { container, listInventoryShipments, graph, cache, store }
}

const LIVE_DTDC = {
  carrier: "dtdc",
  awb: "D12345678",
  current_status: "In Transit",
  current_status_code: "IT",
  estimated_delivery: "2026-12-02",
  origin: "Dharamshala, 176215, Arun Kumar",
  destination: "12 MG Road, Bengaluru",
  events: [
    { timestamp: "28112026 1030", status: "Reached hub", location: "DELHI HUB", scan_type: "in_transit" },
    { timestamp: "27112026 0915", status: "Picked up", location: "DHARAMSHALA", scan_type: "picked_up" },
  ],
  raw: { consignee: { name: "Priya Sharma", phone: "9876543210", address: "12 MG Road" } },
}

beforeEach(() => {
  mockResolveShippingProvider.mockReset()
})

describe("normalizeAwb", () => {
  it("accepts 6-30 alphanumerics and trims", () => {
    expect(normalizeAwb(" D1234567 ")).toBe("D1234567")
    expect(normalizeAwb("EK123456789IN")).toBe("EK123456789IN")
  })
  it("rejects anything else", () => {
    expect(normalizeAwb("12345")).toBeNull()
    expect(normalizeAwb("A".repeat(31))).toBeNull()
    expect(normalizeAwb("D123-4567")).toBeNull()
    expect(normalizeAwb("D123 4567")).toBeNull()
    expect(normalizeAwb("../../etc")).toBeNull()
    expect(normalizeAwb(undefined)).toBeNull()
  })
})

describe("sanitizePublicText", () => {
  it("drops the receiver from a delivery line", () => {
    expect(sanitizePublicText("Delivered to ARUN KUMAR (self)")).toBe("Delivered")
    expect(sanitizePublicText("Shipment received by Priya at door")).toBe("Shipment received")
  })
  it("redacts phones and emails, keeps pincodes", () => {
    const out = sanitizePublicText("Call 98765 43210 or a@b.com — arrived 176215")
    expect(out).not.toMatch(/98765|43210|a@b\.com/)
    expect(out).toContain("176215")
  })
  it("cuts contact tails and truncates", () => {
    expect(sanitizePublicText("Out for delivery. Contact: 9876543210 Ramesh")).toBe("Out for delivery.")
    expect(sanitizePublicText("x".repeat(300)).length).toBeLessThanOrEqual(140)
  })
})

describe("parseCarrierTime", () => {
  it("reads DTDC DDMMYYYY HHMM as IST", () => {
    expect(parseCarrierTime("28112026 1030")).toBe("2026-11-28T05:00:00.000Z")
  })
  it("reads DD-MM-YYYY HH:mm and naive ISO as IST", () => {
    expect(parseCarrierTime("28-11-2026 10:30")).toBe("2026-11-28T05:00:00.000Z")
    expect(parseCarrierTime("2026-11-28 10:30:00")).toBe("2026-11-28T05:00:00.000Z")
  })
  it("keeps zoned ISO and rejects junk", () => {
    expect(parseCarrierTime("2026-11-28T10:30:00Z")).toBe("2026-11-28T10:30:00.000Z")
    expect(parseCarrierTime("soon")).toBeNull()
    expect(parseCarrierTime("")).toBeNull()
  })
})

describe("sanitizeTrackingEvents", () => {
  it("returns newest first with only time/status/location", () => {
    const out = sanitizeTrackingEvents([
      { timestamp: "27112026 0915", status: "Picked up", location: "DHARAMSHALA", scan_type: "picked_up", extra: "x" },
      { timestamp: "28112026 1030", status: "Delivered to Priya 9876543210", location: "BENGALURU", scan_type: "delivered" },
      { timestamp: "28112026 1100", status: "", location: "nowhere" },
    ])
    expect(out).toEqual([
      { time: "2026-11-28T05:00:00.000Z", time_text: null, status: "Delivered", location: "BENGALURU" },
      { time: "2026-11-27T03:45:00.000Z", time_text: null, status: "Picked up", location: "DHARAMSHALA" },
    ])
  })
  it("keeps the carrier's time text when it can't be parsed", () => {
    expect(sanitizeTrackingEvents([{ timestamp: "Thursday", status: "Booked", location: "" }])).toEqual([
      { time: null, time_text: "Thursday", status: "Booked", location: null },
    ])
  })
})

describe("publicStatusFromTracking", () => {
  it("maps the headline status through the shared sync mapping", () => {
    expect(publicStatusFromTracking({ current_status: "OUT FOR DELIVERY", events: [] }, "booked")).toBe("out_for_delivery")
    expect(publicStatusFromTracking({ current_status: "RTO Delivered", events: [] }, "booked")).toBe("rto")
    expect(publicStatusFromTracking({ current_status: "Delivered", events: [] }, "booked")).toBe("delivered")
  })
  it("falls back to the newest event's scan type, then the stored status", () => {
    expect(
      publicStatusFromTracking(
        {
          current_status: "Softdata upload",
          events: [
            { timestamp: "27112026 0915", status: "x", location: "", scan_type: "created" },
            { timestamp: "28112026 1030", status: "y", location: "", scan_type: "shipped" },
          ],
        },
        "booked"
      )
    ).toBe("in_transit")
    expect(publicStatusFromTracking({ current_status: "Weird", events: [] }, "picked_up")).toBe("picked_up")
  })
})

describe("buildPublicTrackingResponse", () => {
  const stored = { source: "inventory_shipment" as const, carrier: "dtdc", status: "booked" as const, events: [] }

  it("exposes only the allowlisted fields — no raw, origin or destination", () => {
    const out = buildPublicTrackingResponse({
      awb: "D12345678",
      stored,
      live: { tracking: LIVE_DTDC as any, checked_at: "2026-11-29T00:00:00.000Z" },
    })
    expect(Object.keys(out).sort()).toEqual(
      ["awb", "carrier", "carrier_name", "carrier_status", "checked_at", "estimated_delivery", "events", "live", "status", "status_label"].sort()
    )
    const json = JSON.stringify(out)
    expect(json).not.toMatch(/Priya|9876543210|MG Road|Arun|176215/)
    expect(out).toMatchObject({
      carrier: "dtdc",
      carrier_name: "DTDC",
      status: "in_transit",
      status_label: "In transit",
      carrier_status: "In Transit",
      estimated_delivery: "2026-12-01T18:30:00.000Z",
      live: true,
    })
    expect(out.events).toHaveLength(2)
  })

  it("never lets a live answer reopen a cancelled or delivered row", () => {
    const out = buildPublicTrackingResponse({
      awb: "D12345678",
      stored: { ...stored, status: "cancelled" },
      live: { tracking: LIVE_DTDC as any, checked_at: "x" },
    })
    expect(out.status).toBe("cancelled")
  })

  it("serves stored status with live:false when there is no live answer", () => {
    const out = buildPublicTrackingResponse({ awb: "D12345678", stored: { ...stored, status: "picked_up" } })
    expect(out).toMatchObject({ status: "picked_up", live: false, checked_at: null, carrier_status: null })
  })
})

describe("findStoredShipment — lookup order", () => {
  it("checks inventory shipments first and never queries fulfillments on a hit", async () => {
    const t = makeContainer({
      inventory: [
        { id: "s_old", awb: "D12345678", carrier: "DTDC", status: "cancelled" },
        { id: "s_new", awb: "D12345678", carrier: "DTDC", status: "in_transit", metadata: { tracking_events: [{ received_at: "2026-11-28T05:00:00Z", status: "In Transit" }] } },
      ],
    })
    const out = await findStoredShipment(t.container, "D12345678")
    expect(t.listInventoryShipments).toHaveBeenCalledWith({ awb: "D12345678" })
    expect(t.graph).not.toHaveBeenCalled()
    expect(out).toMatchObject({ source: "inventory_shipment", carrier: "dtdc", status: "in_transit" })
    expect(out!.events[0]).toMatchObject({ status: "In Transit" })
  })

  it("falls through to fulfillment labels and derives status from timestamps", async () => {
    const t = makeContainer({
      fulfillments: [
        { id: "ful_1", provider_id: "shiprocket_shiprocket", data: {}, shipped_at: "2026-11-27", delivered_at: null, canceled_at: null, labels: [{ tracking_number: "SR998877" }] },
      ],
    })
    const out = await findStoredShipment(t.container, "SR998877")
    expect(t.graph).toHaveBeenCalledWith(expect.objectContaining({ entity: "fulfillment", filters: { labels: { tracking_number: "SR998877" } } }))
    expect(out).toMatchObject({ source: "fulfillment", carrier: "shiprocket", status: "picked_up" })
  })

  it("ignores a fulfillment the filter over-returned", async () => {
    const t = makeContainer({
      fulfillments: [{ id: "ful_x", data: { carrier: "dtdc" }, labels: [{ tracking_number: "OTHER123" }] }],
    })
    expect(await findStoredShipment(t.container, "D12345678")).toBeNull()
  })
})

describe("getPublicTracking", () => {
  it("returns null for a malformed AWB without touching the DB", async () => {
    const t = makeContainer()
    expect(await getPublicTracking(t.container, "bad awb!")).toBeNull()
    expect(t.listInventoryShipments).not.toHaveBeenCalled()
  })

  it("returns null for an unknown AWB", async () => {
    const t = makeContainer()
    expect(await getPublicTracking(t.container, "ZZ999999")).toBeNull()
  })

  it("tracks live once and serves the cached copy after", async () => {
    const track = jest.fn(async () => LIVE_DTDC)
    mockResolveShippingProvider.mockResolvedValue({ track })
    const t = makeContainer({ inventory: [{ awb: "D12345678", carrier: "dtdc", status: "picked_up" }] })

    const first = await getPublicTracking(t.container, "D12345678")
    const second = await getPublicTracking(t.container, "D12345678")
    expect(track).toHaveBeenCalledTimes(1)
    expect(track).toHaveBeenCalledWith({ awb: "D12345678" })
    expect(first).toMatchObject({ live: true, status: "in_transit" })
    expect(second).toEqual(first)
    expect(t.cache!.set).toHaveBeenCalledWith(expect.objectContaining({ key: "public-track:v1:dtdc:D12345678", ttl: 600 }))
    // the cache holds the reduced answer, never the carrier's raw payload
    expect(JSON.stringify([...t.store!.values()])).not.toMatch(/Priya|9876543210/)
  })

  it("falls back to stored status with live:false when the carrier call fails", async () => {
    mockResolveShippingProvider.mockResolvedValue({ track: jest.fn(async () => { throw new Error("DTDC 500") }) })
    const t = makeContainer({ inventory: [{ awb: "D12345678", carrier: "dtdc", status: "picked_up" }] })
    const out = await getPublicTracking(t.container, "D12345678")
    expect(out).toMatchObject({ live: false, status: "picked_up", status_label: "Picked up" })
    expect(t.cache!.set).toHaveBeenCalledWith(expect.objectContaining({ ttl: 60 }))
  })

  it("does not call a carrier we cannot track (India Post) or a cancelled waybill", async () => {
    const t = makeContainer({ inventory: [{ awb: "EK123456789IN", carrier: "india_post", status: "created" }] })
    const out = await getPublicTracking(t.container, "EK123456789IN")
    expect(mockResolveShippingProvider).not.toHaveBeenCalled()
    expect(out).toMatchObject({ carrier_name: "India Post", status: "booked", live: false })

    const t2 = makeContainer({ inventory: [{ awb: "D12345678", carrier: "dtdc", status: "cancelled" }] })
    expect(await getPublicTracking(t2.container, "D12345678")).toMatchObject({ status: "cancelled", live: false })
    expect(mockResolveShippingProvider).not.toHaveBeenCalled()
  })

  it("uses the in-memory cache when the caching module is missing", async () => {
    const track = jest.fn(async () => LIVE_DTDC)
    mockResolveShippingProvider.mockResolvedValue({ track })
    const t = makeContainer({ inventory: [{ awb: "MEM1234567", carrier: "dtdc", status: "created" }], cache: null })
    await getPublicTracking(t.container, "MEM1234567")
    await getPublicTracking(t.container, "MEM1234567")
    expect(track).toHaveBeenCalledTimes(1)
  })

  it("retries a lower-case AWB in upper case", async () => {
    const t = makeContainer({ inventory: [] })
    t.listInventoryShipments.mockImplementation(async ({ awb }: any) =>
      awb === "EK123456789IN" ? [{ awb, carrier: "india_post", status: "created" }] : []
    )
    const out = await getPublicTracking(t.container, "ek123456789in")
    expect(out).toMatchObject({ awb: "EK123456789IN" })
  })
})

describe("publicStatusFromTracking — DTDC parcel never collected (Kamala #5024)", () => {
  // The DTDC plugin tags every pickup-ish event `picked_up`, including
  // "Not Picked". The page showed "Picked up" for a parcel still at the seller.
  const events = [
    { timestamp: "08122026 1323", status: "Not Picked", location: "ISLAMPUR (MSD)", scan_type: "picked_up" },
    { timestamp: "08122026 1216", status: "Pickup Rescheduled", location: "ISLAMPUR (MSD)", scan_type: "picked_up" },
    { timestamp: "07122026 1622", status: "Pickup Awaited", location: "BAHARAMPORE BRANCH", scan_type: "picked_up" },
  ]

  it("an unplaceable headline + 'Not Picked' newest event reads as booked", () => {
    expect(publicStatusFromTracking({ current_status: "SOMETHING NEW", events }, "booked")).toBe("booked")
  })

  it("a 'Not Picked' headline reads as booked", () => {
    expect(publicStatusFromTracking({ current_status: "Not Picked", events }, "booked")).toBe("booked")
  })

  it("a real 'Picked Up' event still reads as picked up", () => {
    expect(
      publicStatusFromTracking(
        { current_status: "SOMETHING NEW", events: [{ ...events[0], status: "Picked Up", timestamp: "09122026 1000" }, ...events] },
        "booked"
      )
    ).toBe("picked_up")
  })
})

describe("trackingKeyAccepted (Turnstile-gated page)", () => {
  it("is open while no key is configured", () => {
    expect(trackingKeyAccepted(undefined, undefined)).toBe(true)
    expect(trackingKeyAccepted("", "anything")).toBe(true)
  })
  it("refuses a missing or wrong key once one is set", () => {
    expect(trackingKeyAccepted("s3cret-key", undefined)).toBe(false)
    expect(trackingKeyAccepted("s3cret-key", "wrong")).toBe(false)
    expect(trackingKeyAccepted("s3cret-key", "s3cret-kez")).toBe(false)
  })
  it("accepts the right key (header may arrive as an array)", () => {
    expect(trackingKeyAccepted("s3cret-key", "s3cret-key")).toBe(true)
    expect(trackingKeyAccepted("s3cret-key", ["s3cret-key"])).toBe(true)
  })
})

describe("a delivery India Post reported but has not confirmed stays off the buyer's page", () => {
  const confirmedScan = { at: "2026-12-30T05:00:00Z", received_at: "2026-12-30T05:01:00Z", scan: "Bag Close", status: "In transit" }
  const unconfirmedScan = {
    at: "2026-12-31T09:00:00Z",
    received_at: "2026-12-31T09:01:00Z",
    scan: "Item Delivered",
    status: "Reported by India Post, not yet confirmed",
    unconfirmed: true,
  }

  it("drops the unconfirmed line and keeps the confirmed ones", () => {
    const out = storedEventsToPublic([confirmedScan, unconfirmedScan])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ status: "In transit" })
    expect(JSON.stringify(out)).not.toMatch(/not yet confirmed|Item Delivered/i)
  })

  it("drops the line by its wording too, when the flag is missing", () => {
    const { unconfirmed: _flag, ...noFlag } = unconfirmedScan
    const summary = { received_at: "2026-12-31T09:01:00Z", status: "Item Delivered (Reported by India Post, not yet confirmed)" }
    expect(storedEventsToPublic([confirmedScan, noFlag, summary])).toHaveLength(1)
  })

  it("an inventory parcel shows no unconfirmed line and is not delivered", async () => {
    const t = makeContainer({
      inventory: [
        { id: "s_ip", awb: "ZZ000000001IN", carrier: "india_post", status: "in_transit", metadata: { tracking_events: [confirmedScan, unconfirmedScan] } },
      ],
    })
    const out = await findStoredShipment(t.container, "ZZ000000001IN")
    expect(out!.status).toBe("in_transit")
    expect(out!.events).toHaveLength(1)
    expect(JSON.stringify(out!.events)).not.toMatch(/not yet confirmed|delivered/i)
  })

  it("a shop-order parcel shows no unconfirmed line either", async () => {
    const t = makeContainer({
      fulfillments: [
        {
          id: "ful_ip",
          provider_id: "manual_manual",
          data: { carrier: "india_post", tracking_events: [confirmedScan, unconfirmedScan] },
          shipped_at: "2026-12-29",
          delivered_at: null,
          canceled_at: null,
          labels: [{ tracking_number: "ZZ000000001IN" }],
        },
      ],
    })
    const out = await findStoredShipment(t.container, "ZZ000000001IN")
    expect(out!.status).toBe("picked_up")
    expect(out!.events).toHaveLength(1)
    expect(JSON.stringify(out!.events)).not.toMatch(/not yet confirmed|delivered/i)
  })
})
