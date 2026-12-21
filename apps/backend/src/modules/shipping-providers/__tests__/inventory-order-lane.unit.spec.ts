import { b2bRateRows, buildShipmentLaneBlock } from "../../../lib/carrier-b2b-options"
import { clearDelhiveryB2bTokenCache } from "../delhivery-b2b/client"
import { delhiveryB2bStubState, resetDelhiveryB2bStub } from "../delhivery-b2b/stub-fetch"
import { withLaneRouting } from "../lane-router"
import type { ShippingProviderClient } from "../provider-interface"
import { carrierForB2bCourierId, laneForShipment } from "../shipment-lane"

/**
 * #2949 — an inventory order is B2B whatever it weighs (founder, 2026-12-21).
 * Everything else still goes by weight. Made-up values; stub transports only.
 */
describe("laneForShipment — inventory orders", () => {
  it("a 2 kg inventory-order parcel is B2B", () => {
    const info = laneForShipment({ weight_grams: 2000, shipment_kind: "inventory_order" }, {})
    expect(info.lane).toBe("b2b")
    expect(info.decided_by).toBe("inventory_order")
    expect(info.chargeable_kg).toBe(2)
  })

  it("a 2 kg order label is B2C", () => {
    const info = laneForShipment({ weight_grams: 2000 }, {})
    expect(info.lane).toBe("b2c")
    expect(info.decided_by).toBe("weight")
  })

  it("a heavy order label is still B2B by weight", () => {
    expect(laneForShipment({ weight_grams: 12000 }, {})).toMatchObject({
      lane: "b2b",
      decided_by: "weight",
    })
  })

  it("an inventory order with no weight at all is still B2B", () => {
    expect(laneForShipment({ shipment_kind: "inventory_order" }, {}).lane).toBe("b2b")
  })
})

describe("B2B rate rows book on their own carrier", () => {
  it("maps the row's courier id to its carrier", () => {
    expect(carrierForB2bCourierId("delhivery_b2b")).toBe("delhivery")
    expect(carrierForB2bCourierId("dtdc_b2b")).toBe("dtdc")
    expect(carrierForB2bCourierId("DTDC_B2B")).toBe("dtdc")
  })

  it("leaves every other courier id alone", () => {
    expect(carrierForB2bCourierId(24)).toBeNull()
    expect(carrierForB2bCourierId("B2C SMART EXPRESS")).toBeNull()
    expect(carrierForB2bCourierId(undefined)).toBeNull()
  })
})

const fake = (name: string) => {
  const calls: string[] = []
  const client: any = {
    carrier: "dtdc",
    calls,
    getRates: async () => {
      calls.push("getRates")
      return [{ amount: 1, currency_code: "inr", courier_name: name }]
    },
    createShipment: async () => {
      calls.push("createShipment")
      return { carrier: "dtdc", awb: `${name}-awb`, tracking_number: `${name}-awb` }
    },
    getLabel: async () => ({}),
    track: async () => ({ carrier: "dtdc", awb: "x", current_status: "Booked", events: [] }),
    cancelShipment: async () => ({ success: true }),
  }
  return client as ShippingProviderClient & { calls: string[] }
}

const parcel = (over: Record<string, any> = {}) =>
  ({
    reference_id: "ref",
    payment_mode: "prepaid",
    pickup_location_name: "WH",
    to: {} as any,
    items: [],
    weight_grams: 2000,
    ...over,
  }) as any

const quote = (over: Record<string, any> = {}) => ({
  origin_pincode: "110001",
  destination_pincode: "400001",
  weight_grams: 2000,
  ...over,
})

describe("withLaneRouting — inventory orders", () => {
  const setup = (opts: { routingEnabled?: boolean; b2b?: boolean } = {}) => {
    const b2c = fake("b2c")
    const b2b = fake("b2b")
    const routed = withLaneRouting(b2c, {
      label: "DTDC",
      b2b: opts.b2b === false ? null : b2b,
      b2bUnavailableReason: "The DTDC B2B account is not set up (missing DTDC_B2B_API_KEY).",
      routingEnabled: opts.routingEnabled !== false,
      env: {},
    })
    return { b2c, b2b, routed }
  }

  it("quotes and books a 2 kg inventory-order parcel on the B2B account", async () => {
    const { b2c, b2b, routed } = setup()
    await routed.getRates!(quote({ shipment_kind: "inventory_order" }))
    const result = await routed.createShipment(parcel({ shipment_kind: "inventory_order" }))
    expect(b2b.calls).toEqual(["getRates", "createShipment"])
    expect(b2c.calls).toEqual([])
    expect(result.provider_refs).toMatchObject({ carrier_lane: "b2b" })
  })

  it("quotes and books a 2 kg order label on the retail account", async () => {
    const { b2c, b2b, routed } = setup()
    await routed.getRates!(quote())
    const result = await routed.createShipment(parcel())
    expect(b2c.calls).toEqual(["getRates", "createShipment"])
    expect(b2b.calls).toEqual([])
    expect(result.provider_refs).toBeUndefined()
  })

  it("refuses an inventory-order parcel when the B2B account is missing", async () => {
    const { b2c, routed } = setup({ b2b: false })
    const attempt = routed.createShipment(parcel({ shipment_kind: "inventory_order" }))
    await expect(attempt).rejects.toThrow("Inventory orders go B2B, whatever the weight.")
    await expect(attempt).rejects.toThrow("missing DTDC_B2B_API_KEY")
    await expect(attempt).rejects.toThrow("not sent on the retail account")
    await expect(routed.getRates!(quote({ shipment_kind: "inventory_order" }))).rejects.toThrow(
      "Inventory orders go B2B"
    )
    expect(b2c.calls).toEqual([])
  })

  it("keeps an inventory-order parcel on the retail account while routing is off", async () => {
    const { b2c, b2b, routed } = setup({ routingEnabled: false })
    await routed.createShipment(parcel({ shipment_kind: "inventory_order" }))
    expect(b2c.calls).toEqual(["createShipment"])
    expect(b2b.calls).toEqual([])
  })
})

describe("rate block for an inventory order", () => {
  const KEYS = [
    "CARRIER_B2B_ROUTING",
    "DTDC_API_KEY",
    "DTDC_CUSTOMER_CODE",
    "DTDC_B2B_API_KEY",
    "DTDC_B2B_CUSTOMER_CODE",
    "DELHIVERY_B2B_USERNAME",
    "DELHIVERY_B2B_PASSWORD",
    "DELHIVERY_B2B_STUB",
  ] as const
  const saved: Record<string, string | undefined> = {}
  const container = {
    resolve() {
      throw new Error("module unavailable")
    },
  } as any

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
    resetDelhiveryB2bStub()
    clearDelhiveryB2bTokenCache()
    process.env.DELHIVERY_B2B_USERNAME = "tester"
    process.env.DELHIVERY_B2B_PASSWORD = "not-a-real-password"
    process.env.DELHIVERY_B2B_STUB = "1"
  })

  const block = (shipment_kind?: "inventory_order") =>
    buildShipmentLaneBlock(container, {
      origin_pincode: "176215",
      destination_pincode: "110001",
      weight_grams: 2000,
      shipment_kind,
    })

  it("lists the B2B accounts for a 2 kg inventory-order parcel", async () => {
    const b = await block("inventory_order")
    expect(b.lane).toMatchObject({ lane: "b2b", decided_by: "inventory_order", chargeable_kg: 2 })
    expect(b.b2b_options.map((o) => o.carrier)).toEqual(["dtdc", "delhivery"])
    expect(delhiveryB2bStubState.lastEstimateBody.weight_g).toBe(2000)
  })

  it("lists nothing extra for a 2 kg order label", async () => {
    const b = await block()
    expect(b.lane).toMatchObject({ lane: "b2c", decided_by: "weight" })
    expect(b.b2b_options).toEqual([])
    expect(delhiveryB2bStubState.logins).toBe(0)
  })

  it("turns the options into ordinary rate rows, cheapest first", async () => {
    const rows = b2bRateRows(await block("inventory_order"))
    // DTDC B2B is not set up here and has no rate API: no row for it.
    expect(rows).toEqual([
      {
        courier_id: "delhivery_b2b",
        courier_name: "Delhivery B2B",
        amount: 140,
        currency_code: "inr",
        estimated_days: 4,
        is_recommended: true,
        carrier: "delhivery",
        account: "b2b",
      },
    ])
  })

  it("uses our rate-card estimate as the DTDC row, and skips accounts that are not set up", () => {
    const rows = b2bRateRows({
      lane: {} as any,
      b2b_options: [
        {
          carrier: "dtdc",
          account: "b2b",
          label: "DTDC B2B",
          available: true,
          reason: null,
          rates: [],
          card_estimates: [{ total: 90, currency: "INR" } as any],
        },
        {
          carrier: "delhivery",
          account: "b2b",
          label: "Delhivery B2B",
          available: false,
          reason: "not set up",
          rates: [{ amount: 1, currency_code: "inr" }],
          card_estimates: [],
        },
      ],
    })
    expect(rows).toEqual([
      {
        courier_id: "dtdc_b2b",
        courier_name: "DTDC B2B",
        amount: 90,
        currency_code: "inr",
        carrier: "dtdc",
        account: "b2b",
        is_estimate: true,
        is_recommended: true,
      },
    ])
  })
})
