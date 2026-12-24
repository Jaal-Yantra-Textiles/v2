import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * #2949 — a run's "Send onwards" booked on DTDC (the partner apps send
 * `carrier: "dtdc"`). Two things stopped it:
 *  - the pickup step registered a SHIPROCKET pickup for a DTDC booking;
 *  - the booking carried no `from`, and DTDC reads the origin from there.
 * Every name, phone and address here is made up.
 */
const createShipment = jest.fn()
jest.mock("../../../modules/shipping-providers/resolver", () => ({
  resolveShippingProvider: jest.fn(async () => ({ createShipment })),
}))
jest.mock("../../../modules/shipping-providers/seller-tax-id", () => ({
  resolvePlatformTaxIdForCountry: jest.fn(async () => undefined),
}))
const mockShiprocketPickup = jest.fn(async () => ({ name: "shiprocket-nickname" }))
jest.mock("../../../modules/shipping-providers/pickup-locations", () => ({
  ...jest.requireActual("../../../modules/shipping-providers/pickup-locations"),
  registerShiprocketPickup: (...a: any[]) => (mockShiprocketPickup as any)(...a),
}))

import { createProductionRunTransfer } from "../create-production-run-transfer"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"

const location = (id: string, name: string, address: Record<string, any> | null) => ({
  id,
  name,
  metadata: {},
  address,
})
const FROM = location("sloc_from", "Test Weaver Unit", {
  address_1: "1 Test Road",
  city: "Testpur",
  province: "Himachal Pradesh",
  postal_code: "176215",
  country_code: "in",
  phone: "9000000000",
})
const TO = location("sloc_to", "Test Finishing Unit", {
  address_1: "9 Loom Street",
  city: "Bhuj",
  province: "Gujarat",
  postal_code: "370001",
  country_code: "in",
  phone: "9111111111",
})

function container(from = FROM) {
  const locations: Record<string, any> = { sloc_from: from, sloc_to: TO }
  const services: Record<string, any> = {
    [ContainerRegistrationKeys.LOGGER]: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    [ContainerRegistrationKeys.QUERY]: {
      graph: jest.fn(async ({ filters }: any) => ({ data: [locations[filters?.id]].filter(Boolean) })),
    },
    [PRODUCTION_RUNS_MODULE]: {
      retrieveProductionRun: async () => ({
        id: "prod_run_1",
        design_id: "design_1",
        quantity: 3,
        partner_cost_estimate: 900,
        cost_type: "total",
        snapshot: { design_name: "Test Quilt" },
      }),
      createProductionRunActivities: jest.fn(async () => undefined),
    },
    [FULLFILLED_ORDERS_MODULE]: {
      createGoodsTransfers: jest.fn(async () => ({ id: "gtrf_1" })),
      updateGoodsTransfers: jest.fn(async () => undefined),
      createInventoryShipments: jest.fn(async () => ({ id: "ship_1" })),
    },
  }
  return { resolve: (k: string) => services[k] } as any
}

const send = (c: any) =>
  createProductionRunTransfer(c, {
    productionRunId: "prod_run_1",
    fromLocationId: "sloc_from",
    toLocationId: "sloc_to",
    carrier: "dtdc",
    weightGrams: 2000,
  } as any)

const savedRouting = process.env.CARRIER_B2B_ROUTING
beforeEach(() => {
  createShipment.mockReset()
  mockShiprocketPickup.mockClear()
  createShipment.mockResolvedValue({
    carrier: "dtdc",
    awb: "D0000001",
    tracking_number: "D0000001",
    provider_refs: { carrier_lane: "b2b" },
  })
})
afterEach(() => {
  if (savedRouting === undefined) delete process.env.CARRIER_B2B_ROUTING
  else process.env.CARRIER_B2B_ROUTING = savedRouting
})

describe("run transfer booked on DTDC", () => {
  it("sends the ship-from inline and never registers a Shiprocket pickup", async () => {
    const out = await send(container())
    expect(mockShiprocketPickup).not.toHaveBeenCalled()
    const input = createShipment.mock.calls[0][0]
    expect(input.from).toMatchObject({
      name: "Test Weaver Unit",
      address_1: "1 Test Road",
      pincode: "176215",
      state: "Himachal Pradesh",
      country: "IN",
    })
    expect(input.pickup_location_name).toBe("Test Weaver Unit")
    expect(input.shipment_kind).toBe("production_run_transfer")
    expect(out.awb).toBe("D0000001")
  })

  it("refuses, before booking, when the source location has no usable address", async () => {
    const bare = location("sloc_from", "Test Weaver Unit", { city: "Testpur" })
    await expect(send(container(bare))).rejects.toThrow(
      'The source location "Test Weaver Unit" has no complete address'
    )
    expect(createShipment).not.toHaveBeenCalled()
  })
})
