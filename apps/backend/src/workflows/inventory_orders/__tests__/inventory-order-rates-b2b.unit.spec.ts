import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { clearDelhiveryB2bTokenCache } from "../../../modules/shipping-providers/delhivery-b2b/client"
import { resetDelhiveryB2bStub } from "../../../modules/shipping-providers/delhivery-b2b/stub-fetch"
import { getShiprocketRatesForInventoryOrder } from "../shiprocket-rates"

/**
 * #2949 — what the inventory-order rate route returns, routing off vs on.
 * The chosen carrier is a fake; Delhivery B2B is the stub. Made-up values.
 */
const carrierCalls: any[] = []
jest.mock("../../../modules/shipping-providers/resolver", () => {
  const actual = jest.requireActual("../../../modules/shipping-providers/resolver")
  return {
    ...actual,
    resolveShippingProvider: jest.fn(async (_c: any, carrier: string) => ({
      carrier,
      listPickupLocations: async () => [],
      getRates: async (q: any) => {
        carrierCalls.push({ carrier, ...q })
        return [{ courier_id: 24, courier_name: "Fake Courier", amount: 55, currency_code: "inr" }]
      },
    })),
  }
})

const address = (city: string, province: string, postal_code: string) => ({
  address_1: "1 Test Road",
  city,
  province,
  postal_code,
  country_code: "in",
  phone: "9000000000",
})

const container = {
  resolve(key: string) {
    if (key !== ContainerRegistrationKeys.QUERY) throw new Error(`module unavailable: ${key}`)
    return {
      graph: async ({ entity }: any) => {
        if (entity === "inventory_orders") {
          return { data: [{ id: "inv_order_test", metadata: {}, shipping_address: null }] }
        }
        return {
          data: [
            {
              from_location: true,
              stock_location: {
                name: "Test Supplier",
                metadata: {},
                address: address("Testpur", "Himachal Pradesh", "176215"),
              },
            },
            {
              to_location: true,
              stock_location: {
                name: "Test Workshop",
                metadata: {},
                address: address("Delhi", "Delhi", "110001"),
              },
            },
          ],
        }
      },
    }
  },
} as any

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
  carrierCalls.length = 0
  resetDelhiveryB2bStub()
  clearDelhiveryB2bTokenCache()
  process.env.DELHIVERY_B2B_USERNAME = "tester"
  process.env.DELHIVERY_B2B_PASSWORD = "not-a-real-password"
  process.env.DELHIVERY_B2B_STUB = "1"
})

const rates = (over: Record<string, any> = {}) =>
  getShiprocketRatesForInventoryOrder(container, {
    orderId: "inv_order_test",
    weightGrams: 2000,
    ...over,
  })

describe("inventory-order rates — routing off", () => {
  it("returns exactly today's response: the chosen carrier's rows, no new keys", async () => {
    const result = await rates()
    expect(result).toEqual({
      origin_pincode: "176215",
      destination_pincode: "110001",
      weight_grams: 2000,
      cod: false,
      rates: [{ courier_id: 24, courier_name: "Fake Courier", amount: 55, currency_code: "inr" }],
    })
    expect(carrierCalls).toHaveLength(1)
    expect(carrierCalls[0].carrier).toBe("shiprocket")
  })

  it("with include_lane, keeps those rows and adds the B2B block beside them", async () => {
    const result = await rates({ includeLane: true })
    expect(result.rates).toEqual([
      { courier_id: 24, courier_name: "Fake Courier", amount: 55, currency_code: "inr" },
    ])
    expect(result.lane).toMatchObject({
      lane: "b2b",
      decided_by: "inventory_order",
      routing_enabled: false,
    })
    expect(result.b2b_options!.map((o) => o.carrier)).toEqual(["dtdc", "delhivery"])
  })
})

describe("inventory-order rates — routing on", () => {
  beforeEach(() => {
    process.env.CARRIER_B2B_ROUTING = "1"
  })

  it("lists the B2B options by default, in the usual row shape, for a 2 kg parcel", async () => {
    const result = await rates()
    expect(result.rates).toEqual([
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
    expect(result.origin_pincode).toBe("176215")
    expect(result.lane).toMatchObject({ lane: "b2b", decided_by: "inventory_order", routing_enabled: true })
    // The retail aggregator is not asked at all.
    expect(carrierCalls).toEqual([])
  })

  it("says why when no B2B account can quote, instead of listing retail rows", async () => {
    delete process.env.DELHIVERY_B2B_USERNAME
    const result = await rates()
    expect(result.rates).toEqual([])
    expect(result.rates_error).toContain("Delhivery B2B: The Delhivery B2B account is not set up")
    expect(result.rates_error).toContain("DTDC B2B:")
    expect(carrierCalls).toEqual([])
  })

  it("still quotes a carrier that was asked for by name, and tells it the parcel is an inventory order", async () => {
    const result = await rates({ carrier: "shiprocket" })
    expect(result.rates).toEqual([
      { courier_id: 24, courier_name: "Fake Courier", amount: 55, currency_code: "inr" },
    ])
    expect(carrierCalls[0]).toMatchObject({ carrier: "shiprocket", shipment_kind: "inventory_order" })
    expect(result.lane!.lane).toBe("b2b")
  })
})
