import {
  carrierReference,
  linkBook,
  linkCancel,
  linkCodCheck,
  linkLabel,
  linkPickup,
  linkRates,
  linkTrack,
  noteLinkTracking,
  type LinkShipmentRow,
  type LinkShippingDeps,
} from "../jyt-link-shipping"
import { linkShipmentsForBill } from "../jyt-link-bill"

const SILA = { partner_id: "ptr_sila", audience: "sila-api.example.com", api_url: "https://sila-api.example.com" }
const OTHER = { partner_id: "ptr_other", audience: "other-api.example.com", api_url: "https://other-api.example.com" }

const SILA_FROM = {
  location_id: "sloc_sila",
  name: "Sila Studio",
  metadata: { shiprocket_pickup_location: "sila-studio" },
  address: {
    name: "Sila Studio",
    phone: "9000000001",
    address_1: "1 Loom Lane",
    city: "Jaipur",
    state: "RJ",
    pincode: "302001",
    country: "IN",
  },
}
const OTHER_FROM = { ...SILA_FROM, location_id: "sloc_other", address: { ...SILA_FROM.address, pincode: "110001" } }
const JYT_WAREHOUSE_PIN = "176215"

const BOOK = {
  carrier: "shiprocket",
  reference_id: "ful_1",
  to: {
    name: "Buyer",
    phone: "9000000002",
    address_1: "2 Road",
    city: "Pune",
    state: "MH",
    pincode: "411001",
  },
  items: [{ name: "Top", quantity: 1, unit_price: 2000 }],
  weight_grams: 600,
  payment_mode: "prepaid" as const,
}

function harness() {
  const rows: LinkShipmentRow[] = []
  const provider = {
    carrier: "shiprocket",
    getRates: jest.fn(async (q: any) => [{ amount: 90, currency_code: "INR", courier_name: "X", _origin: q.origin_pincode } as any]),
    createShipment: jest.fn(async (_input: any) => ({
      carrier: "shiprocket",
      awb: `AWB${rows.length + 1}`,
      tracking_number: `AWB${rows.length + 1}`,
      tracking_url: "https://t",
      label_url: "https://l",
      provider_refs: { shipment_id: 7, courier_rate: 85 },
    })),
    getLabel: jest.fn(async () => ({ label_url: "https://label", raw: { secret: 1 } })),
    track: jest.fn(async (ref: any) => ({ carrier: "shiprocket", awb: ref.awb, current_status: "IN TRANSIT", events: [], raw: {} })),
    cancelShipment: jest.fn(async () => ({ success: true })),
  }
  const shipFrom = jest.fn(async (partnerId: string) =>
    partnerId === "ptr_sila" ? SILA_FROM : partnerId === "ptr_other" ? OTHER_FROM : null
  )
  const ensurePickup = jest.fn(async (_c: string, locationId: string) => `pickup-${locationId}`)
  const deps: LinkShippingDeps = {
    provider: jest.fn(async () => provider as any),
    shipFrom,
    ensurePickup,
    shipments: {
      list: jest.fn(async (f: any) =>
        rows.filter((r) => Object.entries(f).every(([k, v]) => (r as any)[k] === v))
      ),
      create: jest.fn(async (row: any) => {
        const r = { ...row, id: `lshp_${rows.length + 1}` }
        rows.push(r)
        return r
      }),
      update: jest.fn(async (id: string, patch: any) => {
        const r = rows.find((x) => x.id === id)!
        Object.assign(r, patch)
        return r
      }),
    },
    env: {},
  }
  return { deps, rows, provider, shipFrom, ensurePickup }
}

describe("link couriers: ship-from is always the partner's own location", () => {
  it("rates quote from the partner's pincode, never JYT's warehouse", async () => {
    const h = harness()
    const out = await linkRates(h.deps, SILA, { destination_pincode: "411001", weight_grams: 500, carriers: ["shiprocket"] })
    expect(h.provider.getRates).toHaveBeenCalledWith(expect.objectContaining({ origin_pincode: "302001" }))
    expect(h.provider.getRates).not.toHaveBeenCalledWith(expect.objectContaining({ origin_pincode: JYT_WAREHOUSE_PIN }))
    expect(out.origin).toEqual({ location_id: "sloc_sila", pincode: "302001" })
    expect(out.rates[0]).toMatchObject({ carrier: "shiprocket", amount: 90 })
  })

  it("a booking ships from the partner's location (pickup + inline from), ignoring any from the body", async () => {
    const h = harness()
    await linkBook(h.deps, SILA, {
      ...BOOK,
      // A body trying to ship from somewhere else: the schema strips/refuses
      // it at the route; here we prove the lib never reads it either.
      ...({ from: { ...SILA_FROM.address, pincode: JYT_WAREHOUSE_PIN }, from_location_id: "sloc_jyt" } as any),
    })
    expect(h.shipFrom).toHaveBeenCalledWith("ptr_sila")
    expect(h.ensurePickup).toHaveBeenCalledWith("shiprocket", "sloc_sila", expect.objectContaining({ lane: "b2c" }))
    const input = h.provider.createShipment.mock.calls[0][0]
    expect(input.from).toEqual(SILA_FROM.address)
    expect(input.pickup_location_name).toBe("pickup-sloc_sila")
    expect(input.reference_id).toBe(carrierReference("ptr_sila", "ful_1"))
  })

  it("refuses to book when the partner has no ship-from on JYT (never falls back to someone else's)", async () => {
    const h = harness()
    await expect(
      linkBook(h.deps, { ...SILA, partner_id: "ptr_nowhere" }, BOOK)
    ).rejects.toThrow(/no ship-from location/)
    expect(h.provider.createShipment).not.toHaveBeenCalled()
  })

  it("B2B lane is decided on JYT (CARRIER_B2B_ROUTING) and passed to the pickup", async () => {
    const h = harness()
    h.deps.env = { CARRIER_B2B_ROUTING: "1" }
    await linkBook(h.deps, SILA, { ...BOOK, weight_grams: 25_000 })
    expect(h.ensurePickup).toHaveBeenCalledWith("shiprocket", "sloc_sila", expect.objectContaining({ lane: "b2b" }))
  })
})

describe("link couriers: every booking is recorded against the partner", () => {
  it("records partner, instance, AWB, location and the courier cost", async () => {
    const h = harness()
    const { shipment, reused } = await linkBook(h.deps, SILA, BOOK)
    expect(reused).toBe(false)
    expect(shipment).toMatchObject({
      partner_id: "ptr_sila",
      instance_audience: "sila-api.example.com",
      reference_id: "ful_1",
      awb: "AWB1",
      from_location_id: "sloc_sila",
      amount: 85,
      currency_code: "inr",
      status: "booked",
    })
  })

  it("no carrier rate → the cost is priced with a quote for the same parcel", async () => {
    const h = harness()
    h.provider.createShipment.mockResolvedValueOnce({ carrier: "delhivery", awb: "D1", tracking_number: "D1" } as any)
    const { shipment } = await linkBook(h.deps, SILA, BOOK)
    expect(shipment.amount).toBe(90)
  })

  it("a retry of the same parcel returns the same booking, never a second AWB", async () => {
    const h = harness()
    await linkBook(h.deps, SILA, BOOK)
    const again = await linkBook(h.deps, SILA, BOOK)
    expect(again.reused).toBe(true)
    expect(h.provider.createShipment).toHaveBeenCalledTimes(1)
  })

  it("the same reference from ANOTHER partner is its own booking (no cross-partner reuse)", async () => {
    const h = harness()
    await linkBook(h.deps, SILA, BOOK)
    const other = await linkBook(h.deps, OTHER, BOOK)
    expect(other.reused).toBe(false)
    expect(other.shipment.partner_id).toBe("ptr_other")
    expect(other.shipment.from_location_id).toBe("sloc_other")
  })

  it("the bill picks up booked, priced link parcels once, as seller-collected", () => {
    const rows = [
      { id: "lshp_1", status: "booked", amount: 85, currency_code: "inr", reference_id: "ful_1", weight_grams: 600, created_at: "2027-01-05T00:00:00Z" },
      { id: "lshp_2", status: "canceled", amount: 85, reference_id: "ful_2" },
      { id: "lshp_3", status: "booked", amount: null, reference_id: "ful_3" },
      { id: "lshp_4", status: "booked", amount: 40, reference_id: "ful_4" },
    ]
    const out = linkShipmentsForBill(rows, new Set(["lshp_4"]))
    expect(out).toEqual([
      expect.objectContaining({ fulfillment_id: "lshp_1", amount: 85, weight_kg: 0.6, collected_by: "seller" }),
    ])
  })
})

describe("link couriers: an instance only sees its own partner's parcels", () => {
  it("track / label / cancel on another partner's AWB answer not found and never reach the carrier", async () => {
    const h = harness()
    const { shipment } = await linkBook(h.deps, SILA, BOOK)
    h.provider.track.mockClear()
    await expect(linkTrack(h.deps, OTHER, shipment.awb!)).rejects.toThrow(/No shipment with that AWB/)
    await expect(linkLabel(h.deps, OTHER, shipment.awb!)).rejects.toThrow(/No shipment with that AWB/)
    await expect(linkCancel(h.deps, OTHER, shipment.awb!)).rejects.toThrow(/No shipment with that AWB/)
    expect(h.provider.track).not.toHaveBeenCalled()
    expect(h.provider.getLabel).not.toHaveBeenCalled()
    expect(h.provider.cancelShipment).not.toHaveBeenCalled()
    expect(h.rows[0].status).toBe("booked")
  })

  it("the owner can track (raw carrier payload stripped), label and cancel", async () => {
    const h = harness()
    const { shipment } = await linkBook(h.deps, SILA, BOOK)
    const t = await linkTrack(h.deps, SILA, shipment.awb!)
    expect(t.tracking).toMatchObject({ awb: "AWB1", current_status: "IN TRANSIT" })
    expect((t.tracking as any).raw).toBeUndefined()
    expect(h.provider.track).toHaveBeenCalledWith({ awb: "AWB1", provider_refs: { shipment_id: 7, courier_rate: 85 } })
    const l = await linkLabel(h.deps, SILA, shipment.awb!)
    expect(l.label).toEqual({ label_url: "https://label" })
    expect(await linkCancel(h.deps, SILA, shipment.awb!)).toEqual({ canceled: true, already: false })
    expect(h.rows[0].status).toBe("canceled")
    expect(await linkCancel(h.deps, SILA, shipment.awb!)).toEqual({ canceled: true, already: true })
  })

  it("a carrier that refuses to cancel leaves the booking live", async () => {
    const h = harness()
    const { shipment } = await linkBook(h.deps, SILA, BOOK)
    h.provider.cancelShipment.mockResolvedValueOnce({ success: false })
    await expect(linkCancel(h.deps, SILA, shipment.awb!)).rejects.toThrow(/did not cancel/)
    expect(h.rows[0].status).toBe("booked")
  })
})

describe("cash on delivery parcels: what JYT holds is written down", () => {
  const COD = { ...BOOK, carrier: "delhivery", payment_mode: "cod" as const, cod_amount: 2000 }
  const says = (current_status: string) => ({ carrier: "delhivery", awb: "AWB1", current_status, events: [] }) as any

  it("the cash is on the row only for a cash parcel, and once per parcel", async () => {
    const h = harness()
    const { shipment } = await linkBook(h.deps, SILA, COD)
    expect(shipment).toMatchObject({ partner_id: "ptr_sila", cod_amount: 2000, metadata: { pickup_location_name: "pickup-sloc_sila" } })
    expect((await linkBook(h.deps, SILA, COD)).reused).toBe(true)
    expect(h.rows).toHaveLength(1)
    expect((await linkBook(h.deps, SILA, { ...BOOK, reference_id: "ful_2" })).shipment.cod_amount).toBeNull()
  })

  it.each([
    ["Delivered", true],
    ["In Transit", false],
    ["RTO In Transit", false],
    ["RTO Delivered", false],
    ["Returned to origin", false],
    ["Undelivered", false],
  ])("%s → cash collected: %s", async (status, collected) => {
    const h = harness()
    await linkBook(h.deps, SILA, COD)
    await noteLinkTracking(h.deps, h.rows[0], says(status))
    expect(!!h.rows[0].delivered_at).toBe(collected)
  })

  it("delivered is written once, never on a cancelled parcel, and such a parcel can't be cancelled", async () => {
    const h = harness()
    await linkBook(h.deps, SILA, COD)
    await noteLinkTracking(h.deps, h.rows[0], says("Delivered"))
    const first = h.rows[0].delivered_at
    await noteLinkTracking(h.deps, h.rows[0], says("Delivered"))
    expect(h.rows[0].delivered_at).toBe(first)
    await expect(linkCancel(h.deps, SILA, "AWB1")).rejects.toThrow(/already delivered/)
    expect(h.provider.cancelShipment).not.toHaveBeenCalled()

    const c = harness()
    await linkBook(c.deps, SILA, COD)
    await linkCancel(c.deps, SILA, "AWB1")
    await noteLinkTracking(c.deps, c.rows[0], says("Delivered"))
    expect(c.rows[0].delivered_at).toBeUndefined()
  })

  it("collection: from where it was booked, and never another partner's parcel", async () => {
    const h = harness()
    const schedulePickup = jest.fn(async (_i: any) => ({ raw: { pickup_id: 7 } }))
    Object.assign(h.provider, { schedulePickup })
    await linkBook(h.deps, SILA, COD)
    h.shipFrom.mockResolvedValue({ ...SILA_FROM, location_id: "sloc_moved" })
    const when = { awb: "AWB1", pickup_date: "2026-12-30", pickup_time: "14:00" }
    await expect(linkPickup(h.deps, OTHER, when)).rejects.toThrow(/No shipment with that AWB/)
    expect(schedulePickup).not.toHaveBeenCalled()
    expect((await linkPickup(h.deps, SILA, when)).pickup.pickup_id).toBe(7)
    expect(schedulePickup.mock.calls[0][0]).toMatchObject({ pickup_location_name: "pickup-sloc_sila" })
    expect(schedulePickup.mock.calls[0][0].from).toBeUndefined()
  })

  it("may they take cash: no address to send from is a no", async () => {
    const h = harness()
    Object.assign(h.provider, { checkPinCode: jest.fn(async () => ({ serviceable: true, cod: true })) })
    expect(await linkCodCheck(h.deps, SILA, "411001")).toEqual({ ready: true, serviceable: true, cod: true })
    expect(await linkCodCheck(h.deps, SILA)).toEqual({ ready: true, serviceable: null, cod: null })
    const no = { ready: false, serviceable: false, cod: false }
    expect(await linkCodCheck(h.deps, { ...SILA, partner_id: "ptr_nowhere" }, "411001")).toEqual(no)
    // No phone and never registered: the courier would refuse the booking.
    const from = { ...SILA_FROM, address: { ...SILA_FROM.address, phone: "" }, metadata: { delhivery_warehouse_name: "sila-studio" } }
    expect((await linkCodCheck({ ...h.deps, shipFrom: async () => from }, SILA, "411001")).ready).toBe(true)
    expect(await linkCodCheck({ ...h.deps, shipFrom: async () => ({ ...from, metadata: null }) }, SILA, "411001")).toEqual(no)
  })
})
