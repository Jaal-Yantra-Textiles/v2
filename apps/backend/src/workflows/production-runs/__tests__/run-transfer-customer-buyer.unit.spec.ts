import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * #2949 (founder 2026-12-25) — a run's "Send onwards" to a CUSTOMER: the lane
 * follows the buyer's type, and a to-pay booking bills the freight to a
 * business buyer's own GSTIN, never JYT's. Every name, number and address
 * here is made up.
 */
const createShipment = jest.fn()
jest.mock("../../../modules/shipping-providers/resolver", () => ({
  resolveShippingProvider: jest.fn(async () => ({ createShipment })),
}))
const JYT_GST = "02ZZZZZ9999Z1Z9"
jest.mock("../../../modules/shipping-providers/seller-tax-id", () => ({
  resolvePlatformTaxIdForCountry: jest.fn(async () => JYT_GST),
}))
const mockEnsurePickup = jest.fn(async (..._a: any[]) => "Test Weaver Unit")
jest.mock("../../../modules/shipping-providers/carrier-pickups", () => ({
  ...jest.requireActual("../../../modules/shipping-providers/carrier-pickups"),
  ensureCarrierPickup: (...a: any[]) => mockEnsurePickup(...a),
}))

import { createProductionRunTransfer } from "../create-production-run-transfer"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"

const BUYER_GST = "07PQRST6789K1Z2"

const FROM = {
  id: "sloc_from",
  name: "Test Weaver Unit",
  metadata: {},
  address: {
    address_1: "1 Test Road",
    city: "Testpur",
    province: "Himachal Pradesh",
    postal_code: "176215",
    country_code: "in",
    phone: "9000000000",
  },
}

const orderRow = (metadata: Record<string, unknown> | null, customer: any = null) => ({
  id: "order_1",
  display_id: 5024,
  metadata,
  customer,
  shipping_address: {
    first_name: "Test",
    last_name: "Buyer",
    address_1: "9 Loom Street",
    city: "Bhuj",
    province: "Gujarat",
    postal_code: "370001",
    country_code: "in",
    phone: "9111111111",
  },
})

function container(order: any) {
  const services: Record<string, any> = {
    [ContainerRegistrationKeys.LOGGER]: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
    [ContainerRegistrationKeys.QUERY]: {
      graph: jest.fn(async ({ entity }: any) => {
        if (entity === "order") return { data: [order] }
        if (entity === "stock_location") return { data: [FROM] }
        return { data: [] }
      }),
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

const BILLING = {
  name: "Test Buyer",
  company: "Acme Textiles",
  consignor: "JYT",
  address: "9 Loom Street",
  city: "Bhuj",
  state: "Gujarat",
  pincode: "370001",
  phone: "9111111111",
}

const send = (c: any, extra: Record<string, unknown> = {}) =>
  createProductionRunTransfer(c, {
    productionRunId: "prod_run_1",
    fromLocationId: "sloc_from",
    toOrderId: "order_1",
    carrier: "delhivery",
    weightGrams: 2000,
    ...extra,
  } as any)

const savedRouting = process.env.CARRIER_B2B_ROUTING
beforeEach(() => {
  process.env.CARRIER_B2B_ROUTING = "1"
  createShipment.mockReset()
  mockEnsurePickup.mockClear()
  createShipment.mockResolvedValue({ carrier: "delhivery", awb: "W1", tracking_number: "W1" })
})
afterEach(() => {
  if (savedRouting === undefined) delete process.env.CARRIER_B2B_ROUTING
  else process.env.CARRIER_B2B_ROUTING = savedRouting
})

describe("run sent to a customer: lane by buyer type", () => {
  it("a business buyer goes B2B (kind set, B2B pickup)", async () => {
    await send(container(orderRow({ customer_type: "business", gstin: BUYER_GST })))
    expect(createShipment.mock.calls[0][0].shipment_kind).toBe("production_run_transfer")
    expect(mockEnsurePickup.mock.calls[0][3]).toMatchObject({ lane: "b2b" })
  })

  it("a business recorded only on the customer record also goes B2B", async () => {
    await send(container(orderRow({}, { metadata: { customer_type: "business" } })))
    expect(createShipment.mock.calls[0][0].shipment_kind).toBe("production_run_transfer")
  })

  it("an individual buyer goes by weight: 2 kg is retail", async () => {
    await send(container(orderRow({ customer_type: "individual" })))
    expect(createShipment.mock.calls[0][0].shipment_kind).toBeUndefined()
    expect(mockEnsurePickup.mock.calls[0][3]).toMatchObject({ lane: "b2c" })
  })

  it("an untyped buyer is treated as individual; above 10 kg goes B2B by weight", async () => {
    await send(container(orderRow(null)))
    expect(createShipment.mock.calls[0][0].shipment_kind).toBeUndefined()
    expect(mockEnsurePickup.mock.calls[0][3]).toMatchObject({ lane: "b2c" })

    await send(container(orderRow(null)), { weightGrams: 12000 })
    expect(mockEnsurePickup.mock.calls[1][3]).toMatchObject({ lane: "b2b" })
  })
})

describe("run sent to a customer: to-pay GST", () => {
  it("bills a business buyer's own GSTIN", async () => {
    await send(container(orderRow({ customer_type: "business", gstin: BUYER_GST, company_name: "Acme Textiles" })), {
      freightMode: "fod",
      billingAddress: BILLING,
    })
    const input = createShipment.mock.calls[0][0]
    expect(input.freight_mode).toBe("fod")
    expect(input.billing_address.gst_number).toBe(BUYER_GST)
  })

  it("refuses (never JYT's GSTIN) for a business buyer with none, or an individual", async () => {
    await expect(
      send(container(orderRow({ customer_type: "business" })), { freightMode: "fod", billingAddress: BILLING })
    ).rejects.toThrow("is a business buyer with no valid GST number")
    await expect(
      send(container(orderRow({ customer_type: "individual" })), { freightMode: "fod", billingAddress: BILLING })
    ).rejects.toThrow("is an individual")
    expect(createShipment).not.toHaveBeenCalled()
  })

  it("keeps a GST number the operator typed", async () => {
    await send(container(orderRow({ customer_type: "individual" })), {
      freightMode: "fod",
      billingAddress: { ...BILLING, gst_number: BUYER_GST },
    })
    expect(createShipment.mock.calls[0][0].billing_address.gst_number).toBe(BUYER_GST)
  })
})
