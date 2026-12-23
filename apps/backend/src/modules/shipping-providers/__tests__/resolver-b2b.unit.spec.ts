import { types } from "util"

import { buildShipmentLaneBlock, wantsLaneBlock } from "../../../lib/carrier-b2b-options"
import { clearDelhiveryB2bTokenCache } from "../delhivery-b2b/client"
import { delhiveryB2bStubState, resetDelhiveryB2bStub } from "../delhivery-b2b/stub-fetch"
import { dtdcB2bStubState, resetDtdcB2bStub } from "../dtdc-b2b-stub-fetch"
import { resolveB2bProvider, resolveShippingProvider, shipmentRefFromFulfillment } from "../resolver"

/**
 * #2949 — the resolver end to end, on the stub transports. Every value is
 * made up. Nothing here reaches DTDC or Delhivery: the B2C clients are only
 * ever asked for parcels the router must refuse or send to B2B.
 */
const isProxy = (v: unknown) => types.isProxy(v)

const throwingContainer = {
  resolve() {
    throw new Error("module unavailable")
  },
} as any

const KEYS = [
  "CARRIER_B2B_ROUTING",
  "CARRIER_B2B_THRESHOLD_KG",
  "CARRIER_VOLUMETRIC_DIVISOR",
  "DTDC_CUSTOMER_CODE",
  "DTDC_API_KEY",
  "DTDC_B2B_CUSTOMER_CODE",
  "DTDC_B2B_API_KEY",
  "DTDC_B2B_SERVICE_TYPE",
  "DTDC_B2B_STUB",
  "DTDC_B2B_SANDBOX",
  "DTDC_DEFAULT_SERVICE_TYPE",
  "DELHIVERY_API_TOKEN",
  "DELHIVERY_B2B_USERNAME",
  "DELHIVERY_B2B_PASSWORD",
  "DELHIVERY_B2B_STUB",
  "DELHIVERY_B2B_FREIGHT_MODE",
  "DELHIVERY_STUB",
] as const
const saved: Record<string, string | undefined> = {}

beforeAll(() => {
  for (const k of KEYS) saved[k] = process.env[k]
})
afterAll(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})
beforeEach(() => {
  for (const k of KEYS) delete process.env[k]
  resetDtdcB2bStub()
  resetDelhiveryB2bStub()
  clearDelhiveryB2bTokenCache()
  // The retail accounts, as every deployment has them.
  process.env.DTDC_CUSTOMER_CODE = "TESTB2C"
  process.env.DTDC_API_KEY = "test-b2c-key"
  process.env.DELHIVERY_API_TOKEN = "test-b2c-token"
  process.env.DELHIVERY_STUB = "1"
})

const withDtdcB2b = () => {
  process.env.DTDC_B2B_CUSTOMER_CODE = "TESTB2B"
  process.env.DTDC_B2B_API_KEY = "test-b2b-key"
  process.env.DTDC_B2B_STUB = "1"
}
const withDelhiveryB2b = () => {
  process.env.DELHIVERY_B2B_USERNAME = "tester"
  process.env.DELHIVERY_B2B_PASSWORD = "not-a-real-password"
  process.env.DELHIVERY_B2B_STUB = "1"
}

const address = (pincode: string, state: string) => ({
  name: "Test Party",
  phone: "9000000000",
  address_1: "1 Test Road",
  city: "Testpur",
  state,
  pincode,
})

const parcel = (weight_grams: number, over: Record<string, any> = {}) =>
  ({
    reference_id: "INV-TEST-1",
    payment_mode: "prepaid",
    pickup_location_name: "Test Warehouse",
    from: address("176215", "Himachal Pradesh"),
    to: address("110001", "Delhi"),
    items: [{ name: "Cotton fabric", quantity: 40, unit_price: 250 }],
    weight_grams,
    ...over,
  }) as any

describe("DTDC — account by weight", () => {
  it("books a heavy parcel on the B2B account: its code, its key, Ground Express", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    // The inventory flow's default service is a B2C one; it must not survive.
    const result = await dtdc.createShipment(parcel(18000, { preferred_courier_id: "B2C SMART EXPRESS" }))

    expect(result.awb).toBe("B2BSTUB000001")
    expect(result.carrier).toBe("dtdc")
    expect(result.provider_refs).toMatchObject({ carrier_lane: "b2b", chargeable_kg: 18 })
    expect(dtdcB2bStubState.consignments).toHaveLength(1)
    // The LIVE host wants the space; the underscore is refused there.
    expect(dtdcB2bStubState.consignments[0]).toMatchObject({
      customer_code: "TESTB2B",
      service_type_id: "GROUND EXPRESS",
      weight: "18",
    })
    expect(dtdcB2bStubState.apiKeys).toEqual(["test-b2b-key"])
  })

  it("keeps the underscore spelling on the sandbox host", async () => {
    withDtdcB2b()
    process.env.DTDC_B2B_SANDBOX = "true"
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    await dtdc.createShipment(parcel(18000))
    expect(dtdcB2bStubState.consignments[0].service_type_id).toBe("GROUND_EXPRESS")
  })

  it("books each of the three B2B services under its live wire name", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    const stored: any[] = []
    // By name, in any spelling, or by the rate row's own id.
    for (const chosen of ["PRIORITY", "premium", "dtdc_b2b_premium", "Ground Express", "dtdc_b2b"]) {
      const r = await dtdc.createShipment(parcel(18000, { preferred_courier_id: chosen }))
      stored.push(r.provider_refs?.service_type)
    }
    expect(dtdcB2bStubState.consignments.map((c) => c.service_type_id)).toEqual([
      "PRIORITY",
      // The published plugin has no PREMIUM: it is set on the way out.
      "PREMIUM",
      "PREMIUM",
      "GROUND EXPRESS",
      "GROUND EXPRESS",
    ])
    // What the shipment row remembers.
    expect(stored).toEqual(["PRIORITY", "PREMIUM", "PREMIUM", "GROUND_EXPRESS", "GROUND_EXPRESS"])
  })

  it("puts a service the B2B account does not book on the default, never on the wire", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    for (const chosen of ["B2C PRIORITY", "EXPRESS", "SMART EXPRESS", "nonsense"]) {
      await dtdc.createShipment(parcel(18000, { preferred_courier_id: chosen }))
    }
    expect(new Set(dtdcB2bStubState.consignments.map((c) => c.service_type_id))).toEqual(
      new Set(["GROUND EXPRESS"])
    )
  })

  it("uses DTDC_B2B_SERVICE_TYPE as the default, and refuses a value the account does not book", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    process.env.DTDC_B2B_SERVICE_TYPE = "premium"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    await dtdc.createShipment(parcel(18000))
    expect(dtdcB2bStubState.consignments[0].service_type_id).toBe("PREMIUM")
    expect(resolveB2bProvider("dtdc").service).toBe("PREMIUM")

    for (const bad of ["B2C PRIORITY", "EXPRESS", "GROUND ECONOMY", "typo"]) {
      process.env.DTDC_B2B_SERVICE_TYPE = bad
      const off = resolveB2bProvider("dtdc")
      expect(off.provider).toBeNull()
      expect(off.reason).toContain(`"${bad}" is not a service the DTDC B2B account books`)
      expect(off.reason).toContain("GROUND_EXPRESS, PRIORITY, PREMIUM")
    }
  })

  it("two bookings at once on one client keep their own services", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    const results = await Promise.all(
      ["PREMIUM", "PRIORITY", "GROUND_EXPRESS", "PREMIUM"].map((s, i) =>
        dtdc.createShipment(parcel(18000, { preferred_courier_id: s, reference_id: `REF-${i}` }))
      )
    )
    const byRef = Object.fromEntries(
      dtdcB2bStubState.consignments.map((c) => [c.customer_reference_number, c.service_type_id])
    )
    expect(byRef).toEqual({
      "REF-0": "PREMIUM",
      "REF-1": "PRIORITY",
      "REF-2": "GROUND EXPRESS",
      "REF-3": "PREMIUM",
    })
    expect(results.map((r) => r.provider_refs?.service_type)).toEqual([
      "PREMIUM",
      "PRIORITY",
      "GROUND_EXPRESS",
      "PREMIUM",
    ])
  })

  it("refuses insurance or to-pay freight on DTDC B2B instead of dropping them", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    await expect(dtdc.createShipment(parcel(18000, { insurance: true }))).rejects.toThrow(
      "DTDC B2B: insurance cannot be booked on DTDC from here; it is a Delhivery B2B option. Nothing was booked."
    )
    await expect(dtdc.createShipment(parcel(18000, { freight_mode: "fod" }))).rejects.toThrow(
      "freight paid by the consignee or at pickup cannot be booked on DTDC"
    )
    expect(dtdcB2bStubState.consignments).toHaveLength(0)
  })

  it("says a short wallet in plain words, with the amount, on the B2B account", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    dtdcB2bStubState.walletShortBy = 412.5
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    const attempt = dtdc.createShipment(parcel(18000))
    await expect(attempt).rejects.toThrow(
      "The DTDC wallet is short by ₹412.5 for this booking, so nothing was booked."
    )
    await expect(attempt).rejects.toThrow("Add money to the DTDC wallet, then book again.")
    // One request: no quiet second try on another service.
    expect(dtdcB2bStubState.consignments).toHaveLength(1)
  })

  it("serves that booking's label and cancellation from the B2B account", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    const result = await dtdc.createShipment(parcel(18000))
    const ref = { awb: result.awb, provider_refs: result.provider_refs }

    expect((await dtdc.getLabel(ref)).data).toBeTruthy()
    expect((await dtdc.cancelShipment(ref)).success).toBe(true)
    expect(dtdcB2bStubState.cancelled).toEqual(["B2BSTUB000001"])
    expect((await dtdc.track(ref)).current_status).toBe("Booked")
  })

  it("refuses a heavy parcel when the B2B account is missing, and books nothing", async () => {
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    const attempt = dtdc.createShipment(parcel(18000))
    await expect(attempt).rejects.toThrow("missing DTDC_B2B_API_KEY")
    await expect(attempt).rejects.toThrow("not sent on the retail account")
    expect(dtdcB2bStubState.consignments).toHaveLength(0)
  })

  it("#3027: with the B2B key but no B2B customer code, refuses and books nothing (no retail code borrowed)", async () => {
    process.env.CARRIER_B2B_ROUTING = "1"
    process.env.DTDC_B2B_API_KEY = "test-b2b-key"
    process.env.DTDC_B2B_STUB = "1"
    // DTDC_CUSTOMER_CODE (retail) IS set, by beforeEach.
    expect(resolveB2bProvider("dtdc").provider).toBeNull()
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    const attempt = dtdc.createShipment(parcel(18000))
    await expect(attempt).rejects.toThrow("missing DTDC_B2B_CUSTOMER_CODE")
    await expect(attempt).rejects.toThrow("not sent on the retail account")
    expect(dtdcB2bStubState.consignments).toHaveLength(0)
  })

  it("#3027: names the likely cause when DTDC answers WRONG_INPUT / UNAUTHORIZED", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    dtdcB2bStubState.unauthorized = true
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    const attempt = dtdc.createShipment(parcel(18000))
    await expect(attempt).rejects.toThrow("DTDC refused this booking as not authorised, so nothing was booked.")
    await expect(attempt).rejects.toThrow("Check that DTDC_B2B_CUSTOMER_CODE is the customer code DTDC issued with the B2B key")
    // The code and the key themselves are never put in the message.
    await attempt.catch((e) => {
      expect(String(e.message)).not.toContain("TESTB2B")
      expect(String(e.message)).not.toContain("test-b2b-key")
    })
  })

  it("#3027: tracks a B2B waybill on the booking host with the B2B key, not the tracking login", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    const result = await dtdc.createShipment(parcel(18000))
    const ref = { awb: result.awb, provider_refs: result.provider_refs }
    dtdcB2bStubState.trackEvents = [
      { type: "softdata_upload", event_time: 1767261600000 },
      { type: "pickup_scheduled", event_time: 1767265200000 },
    ]
    const t = await dtdc.track(ref)
    expect(t).toMatchObject({ carrier: "dtdc", awb: "B2BSTUB000001", current_status: "Pickup Scheduled" })
    expect(dtdcB2bStubState.trackCalls).toEqual([
      {
        url: "https://pxapi.dtdc.in/api/customer/integration/consignment/track?reference_number=B2BSTUB000001",
        apiKey: "test-b2b-key",
      },
    ])
  })

  it("#3027: a waybill with no account stamp is found on the B2B account when retail does not know it", async () => {
    withDtdcB2b()
    const provider = resolveB2bProvider("dtdc").provider!
    dtdcB2bStubState.trackEvents = [{ type: "cancelled", event_time: 1767265200000 }]
    expect((await provider.track({ awb: "B2BSTUB000009" })).current_status).toBe("Cancelled")
  })

  it("#3027: a partner shipping from their own place is the named sender on the DTDC B2B booking", async () => {
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const dtdc = await resolveShippingProvider(throwingContainer, "dtdc")
    await dtdc.createShipment(parcel(18000, { shipper_name: "Made-Up Weavers" }))
    await dtdc.createShipment(parcel(18000))
    expect(dtdcB2bStubState.consignments[0].origin_details).toMatchObject({
      name: "Made-Up Weavers",
      pincode: "176215",
    })
    // No partner: the ship-from keeps its own name.
    expect(dtdcB2bStubState.consignments[1].origin_details.name).toBe("Test Party")
  })

  it("with routing off and no B2B account, hands back the plain B2C client", async () => {
    const dtdc: any = await resolveShippingProvider(throwingContainer, "dtdc")
    expect(isProxy(dtdc)).toBe(false)
    expect(resolveB2bProvider("dtdc").provider).toBeNull()

    process.env.CARRIER_B2B_ROUTING = "1"
    expect(isProxy(await resolveShippingProvider(throwingContainer, "dtdc"))).toBe(true)
  })
})

describe("Delhivery — account by weight", () => {
  it("books a heavy parcel as a B2B LR and keeps the carrier id", async () => {
    withDelhiveryB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const delhivery = await resolveShippingProvider(throwingContainer, "delhivery")
    const result = await delhivery.createShipment(parcel(15000))

    expect(result.carrier).toBe("delhivery")
    expect(result.awb).toBe("900000001")
    expect(result.provider_refs).toMatchObject({ carrier_lane: "b2b", lrnum: "900000001" })
    // Booked from a warehouse registered on the B2B account, by name.
    expect(delhiveryB2bStubState.lastManifest).toMatchObject({
      weight: "15000",
      pickup_location_name: "Test Party Testpur",
    })
    expect(delhiveryB2bStubState.registeredWarehouses.has("Test Party Testpur")).toBe(true)
    expect(delhiveryB2bStubState.lastManifest).not.toHaveProperty("freight_mode")
    expect(delhiveryB2bStubState.lastManifest).not.toHaveProperty("pickup_location_detail")

    const ref = { awb: result.awb, provider_refs: result.provider_refs }
    expect((await delhivery.track(ref)).current_status).toBe("MANIFESTED")
    expect((await delhivery.cancelShipment(ref)).success).toBe(true)
  })

  it("tracks a B2B LR from a fulfillment row, where the refs sit under data", async () => {
    withDelhiveryB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const delhivery = await resolveShippingProvider(throwingContainer, "delhivery")
    const result = await delhivery.createShipment(parcel(15000))
    const ref = shipmentRefFromFulfillment({
      carrier: "delhivery",
      waybill: result.awb,
      provider_refs: result.provider_refs,
    })
    expect(ref.provider_refs?.carrier_lane).toBe("b2b")
    expect((await delhivery.track(ref)).awb).toBe("900000001")
  })

  it("quotes a heavy parcel from the B2B freight estimate", async () => {
    withDelhiveryB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const delhivery = await resolveShippingProvider(throwingContainer, "delhivery")
    const rates = await delhivery.getRates!({
      origin_pincode: "176215",
      destination_pincode: "110001",
      weight_grams: 30000,
    })
    expect(rates).toHaveLength(1)
    expect(rates[0]).toMatchObject({ courier_id: "delhivery_b2b", amount: 210, currency_code: "inr" })
  })

  it("refuses a heavy parcel when the B2B login is missing", async () => {
    process.env.CARRIER_B2B_ROUTING = "1"
    const delhivery = await resolveShippingProvider(throwingContainer, "delhivery")
    await expect(delhivery.createShipment(parcel(15000))).rejects.toThrow(
      "missing DELHIVERY_B2B_USERNAME, DELHIVERY_B2B_PASSWORD"
    )
    expect(delhiveryB2bStubState.logins).toBe(0)
  })
})

describe("DTDC B2B stub — the service matrix seen live", () => {
  const post = async (service: string, sandbox = false) => {
    const { createDtdcB2bStubFetch } = require("../dtdc-b2b-stub-fetch")
    const host = sandbox ? "https://alphademodashboardapi.shipsy.io" : "https://dtdc.invalid"
    const res = await createDtdcB2bStubFetch()(`${host}/api/customer/integration/consignment/softdata`, {
      method: "POST",
      headers: { "api-key": "test-b2b-key" },
      body: JSON.stringify({
        consignments: [
          {
            service_type_id: service,
            weight: "12",
            customer_reference_number: "REF-1",
            origin_details: { pincode: "176215" },
            destination_details: { pincode: "110001" },
          },
        ],
      }),
    })
    return (await res.json()).data[0]
  }

  it("books PRIORITY, PREMIUM and GROUND EXPRESS, with the live reply keys", async () => {
    for (const service of ["PRIORITY", "PREMIUM", "GROUND EXPRESS"]) {
      const entry = await post(service)
      expect(entry.success).toBe(true)
      expect(Object.keys(entry).sort()).toEqual(
        [
          "barCodeData",
          "chargeable_weight",
          "courier_account",
          "courier_partner",
          "courier_partner_reference_number",
          "customer_reference_number",
          "pieces",
          "reference_number",
          "self_pickup_enabled",
          "success",
        ].sort()
      )
      expect(entry.chargeable_weight).toBe(12)
    }
  })

  it("refuses the others the way the account did", async () => {
    for (const service of ["EXPRESS", "STD EXP-A"]) {
      expect((await post(service)).message).toBe("NO_SERIES_AVAILABLE")
    }
    for (const service of ["GROUND ECONOMY", "SMART EXPRESS", "GROUND_EXPRESS"]) {
      expect((await post(service)).message).toContain("NOT APPLICABLE FOR THIS PINCODE PAIR")
    }
    for (const service of ["B2C PRIORITY", "B2C SMART EXPRESS", "B2C PREMIUM", "B2C GROUND ECONOMY"]) {
      const entry = await post(service)
      expect(entry.success).toBe(false)
      expect(entry.message).toContain("TAT data not found for source pincode 176215, destination pincode 110001")
    }
    // The sandbox is the one host that takes the underscore.
    expect((await post("GROUND_EXPRESS", true)).success).toBe(true)
  })
})

describe("buildShipmentLaneBlock (the opt-in block on the rate routes)", () => {
  const quote = (weight_grams: number) =>
    buildShipmentLaneBlock(throwingContainer, {
      origin_pincode: "176215",
      destination_pincode: "110001",
      weight_grams,
    })

  it("offers nothing extra at or below 10 kg", async () => {
    withDelhiveryB2b()
    withDtdcB2b()
    const block = await quote(10000)
    expect(block.lane).toMatchObject({ lane: "b2c", chargeable_kg: 10, routing_enabled: false })
    expect(block.b2b_options).toEqual([])
    expect(delhiveryB2bStubState.logins).toBe(0)
  })

  it("above 10 kg lists both B2B accounts with the live Delhivery quote", async () => {
    withDelhiveryB2b()
    withDtdcB2b()
    process.env.CARRIER_B2B_ROUTING = "1"
    const block = await quote(10010)
    expect(block.lane).toMatchObject({ lane: "b2b", chargeable_kg: 10.01, routing_enabled: true })
    expect(block.b2b_options.map((o) => o.carrier)).toEqual(["dtdc", "delhivery"])

    const [dtdc, delhivery] = block.b2b_options
    expect(dtdc).toMatchObject({
      account: "b2b",
      available: true,
      service: "GROUND_EXPRESS",
      rates: [],
      reason: "No live rate API, and no B2B rate card is loaded for this carrier.",
    })
    expect(delhivery).toMatchObject({ account: "b2b", available: true, reason: null })
    expect(delhivery.rates).toHaveLength(1)
    expect(delhivery.rates[0].amount).toBe(140)
  })

  it("says why an account is not offered instead of dropping it silently", async () => {
    withDelhiveryB2b()
    const block = await quote(20000)
    const dtdc = block.b2b_options.find((o) => o.carrier === "dtdc")!
    expect(dtdc.available).toBe(false)
    expect(dtdc.rates).toEqual([])
    expect(dtdc.reason).toContain("DTDC_B2B_API_KEY")
  })

  it("reports a carrier's refusal as the reason", async () => {
    withDelhiveryB2b()
    process.env.DELHIVERY_B2B_FREIGHT_MODE = "fop"
    const block = await quote(20000)
    const delhivery = block.b2b_options.find((o) => o.carrier === "delhivery")!
    expect(delhivery.available).toBe(true)
    expect(delhivery.rates).toEqual([])
    expect(delhivery.reason).toContain("FoP not allowed")
  })

  it("is asked for with include_lane=1 or true only", () => {
    expect(wantsLaneBlock("1")).toBe(true)
    expect(wantsLaneBlock("true")).toBe(true)
    expect(wantsLaneBlock(undefined)).toBe(false)
    expect(wantsLaneBlock("0")).toBe(false)
  })
})
