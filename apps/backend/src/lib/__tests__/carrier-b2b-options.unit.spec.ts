import {
  b2bRateRows,
  dtdcB2bServiceOptions,
  queryFlag,
  ShipmentLaneBlock,
} from "../carrier-b2b-options"
import { b2bOnlyChoices, withLaneRouting } from "../../modules/shipping-providers/lane-router"

/** Every amount here is made up. */
const quote = (service: string, total: number): any => ({
  carrier: "dtdc",
  service,
  lane: "b2b",
  zone: "metro",
  zone_assumed: false,
  chargeable_kg: 12,
  currency: "INR",
  freight: total,
  fuel_surcharge: 0,
  risk_surcharge: 0,
  total,
})

const block = (dtdcCards: any[], delhiveryRates: any[] = []): ShipmentLaneBlock =>
  ({
    lane: { lane: "b2b", routing_enabled: true },
    b2b_options: [
      {
        carrier: "dtdc",
        account: "b2b",
        label: "DTDC B2B",
        available: true,
        reason: null,
        service: "GROUND_EXPRESS",
        rates: [],
        card_estimates: dtdcCards,
        services: dtdcB2bServiceOptions(dtdcCards, "GROUND_EXPRESS"),
      },
      {
        carrier: "delhivery",
        account: "b2b",
        label: "Delhivery B2B",
        available: true,
        reason: null,
        rates: delhiveryRates,
        card_estimates: [],
      },
    ],
  }) as any

describe("dtdcB2bServiceOptions", () => {
  it("lists the three services, default first, each with its own row id", () => {
    const options = dtdcB2bServiceOptions([], "GROUND_EXPRESS")
    expect(options.map((o) => [o.courier_id, o.service_type, o.is_default])).toEqual([
      ["dtdc_b2b_ground_express", "GROUND_EXPRESS", true],
      ["dtdc_b2b_priority", "PRIORITY", false],
      ["dtdc_b2b_premium", "PREMIUM", false],
    ])
  })

  it("never invents a price: no card, no amount, and it says so", () => {
    for (const o of dtdcB2bServiceOptions([])) {
      expect(o.amount).toBeNull()
      expect(o.is_estimate).toBe(false)
      expect(o.note).toContain("No price")
      expect(o.note).toContain("It can still be booked.")
    }
  })

  it("prices a service only from a card that names that service", () => {
    const options = dtdcB2bServiceOptions([quote("Ground Express", 310), quote("PREMIUM", 905)])
    const by = Object.fromEntries(options.map((o) => [o.service_type, o]))
    expect(by.GROUND_EXPRESS).toMatchObject({ amount: 310, is_estimate: true, currency_code: "inr" })
    expect(by.PREMIUM).toMatchObject({ amount: 905, is_estimate: true })
    expect(by.PRIORITY).toMatchObject({ amount: null, is_estimate: false })
  })

  it("does not price anything from a card for another service", () => {
    const options = dtdcB2bServiceOptions([quote("B2C SMART EXPRESS", 99), quote("Surface", 120)])
    expect(options.every((o) => o.amount === null)).toBe(true)
  })

  it("puts the configured default first", () => {
    expect(dtdcB2bServiceOptions([], "PREMIUM").map((o) => o.service_type)).toEqual([
      "PREMIUM",
      "GROUND_EXPRESS",
      "PRIORITY",
    ])
  })
})

describe("b2bRateRows — DTDC B2B services", () => {
  it("gives one row per priced service, in the usual row shape plus additive fields", () => {
    const rows = b2bRateRows(block([quote("GROUND_EXPRESS", 310), quote("PRIORITY", 640)]))
    expect(rows).toEqual([
      {
        courier_id: "dtdc_b2b_ground_express",
        courier_name: "DTDC B2B Ground Express",
        amount: 310,
        currency_code: "inr",
        carrier: "dtdc",
        account: "b2b",
        is_estimate: true,
        service_type: "GROUND_EXPRESS",
        is_recommended: true,
      },
      {
        courier_id: "dtdc_b2b_priority",
        courier_name: "DTDC B2B Priority",
        amount: 640,
        currency_code: "inr",
        carrier: "dtdc",
        account: "b2b",
        is_estimate: true,
        service_type: "PRIORITY",
        is_recommended: false,
      },
    ])
  })

  it("gives an unpriced service no row (every row keeps a numeric amount)", () => {
    const rows = b2bRateRows(block([]))
    expect(rows).toEqual([])
    const withDelhivery = b2bRateRows(
      block([], [{ courier_id: "delhivery_b2b", courier_name: "Delhivery B2B", amount: 500, currency_code: "inr" }])
    )
    expect(withDelhivery.map((r) => r.courier_id)).toEqual(["delhivery_b2b"])
    expect(withDelhivery.every((r) => typeof r.amount === "number")).toBe(true)
  })

  it("sorts the carriers' rows together, cheapest first", () => {
    const rows = b2bRateRows(
      block(
        [quote("PREMIUM", 900), quote("GROUND_EXPRESS", 300)],
        [{ courier_id: "delhivery_b2b", courier_name: "Delhivery B2B", amount: 450, currency_code: "inr" }]
      )
    )
    expect(rows.map((r) => [r.courier_id, r.is_recommended])).toEqual([
      ["dtdc_b2b_ground_express", true],
      ["delhivery_b2b", false],
      ["dtdc_b2b_premium", false],
    ])
  })
})

describe("queryFlag", () => {
  it("reads 1 / true, and nothing else", () => {
    expect(queryFlag("1")).toBe(true)
    expect(queryFlag("TRUE")).toBe(true)
    expect(queryFlag(["1"])).toBe(true)
    expect(queryFlag("0")).toBe(false)
    expect(queryFlag(undefined)).toBe(false)
  })
})

describe("B2B-only booking choices never fall through to the retail account", () => {
  const parcel = (over: Record<string, any> = {}) =>
    ({
      reference_id: "REF-1",
      payment_mode: "prepaid",
      pickup_location_name: "Test Warehouse",
      to: { name: "T", phone: "9", address_1: "a", city: "c", state: "s", pincode: "110001" },
      items: [{ name: "Fabric", quantity: 1, unit_price: 100 }],
      weight_grams: 2000,
      ...over,
    }) as any

  it("names what was asked for", () => {
    expect(b2bOnlyChoices(parcel())).toEqual([])
    expect(b2bOnlyChoices(parcel({ insurance: true, freight_mode: "fod" }))).toEqual([
      "freight paid by the consignee or at pickup",
      "insurance",
    ])
    // Collect on delivery exists on retail accounts too.
    expect(b2bOnlyChoices(parcel({ payment_mode: "cod", cod_amount: 10 }))).toEqual([])
  })

  it("refuses an insured 2 kg order label instead of booking it uninsured on retail", async () => {
    const b2c: any = { carrier: "delhivery", createShipment: jest.fn(async () => ({ awb: "B2C1" })) }
    const b2b: any = { carrier: "delhivery", createShipment: jest.fn(async () => ({ awb: "B2B1" })) }
    const routed = withLaneRouting(b2c, { label: "Delhivery", b2b, routingEnabled: true, env: {} })
    await expect(routed.createShipment(parcel({ insurance: true }))).rejects.toThrow(
      "Delhivery: insurance can only be booked on the B2B account, and this parcel is going on the retail account. Nothing was booked."
    )
    expect(b2c.createShipment).not.toHaveBeenCalled()
    // The same parcel without it books on retail as always.
    await routed.createShipment(parcel())
    expect(b2c.createShipment).toHaveBeenCalledTimes(1)
    // And as an inventory order it goes B2B, insurance and all.
    await routed.createShipment(parcel({ insurance: true, shipment_kind: "inventory_order" }))
    expect(b2b.createShipment).toHaveBeenCalledTimes(1)
  })
})
