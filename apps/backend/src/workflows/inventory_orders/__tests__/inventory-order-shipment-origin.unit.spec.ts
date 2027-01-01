import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

const createShipment = jest.fn()
jest.mock("../../../modules/shipping-providers/resolver", () => ({
  resolveShippingProvider: jest.fn(async () => ({ createShipment })),
}))
jest.mock("../../../modules/shipping-providers/seller-tax-id", () => ({
  resolvePlatformTaxIdForCountry: jest.fn(async () => undefined),
}))

import { createInventoryOrderShipment } from "../create-inventory-order-shipment"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"

// The real Devnath Handloom → Dharamshala order shape (inv_order_01FAKE9018…): the
// supplier's location is the from_location, our warehouse the to_location.
const FROM = {
  id: "sloc_from",
  name: "Girish Mohanlal Vadhera",
  metadata: { shiprocket_pickup_location: "warehouse-AATFMF00" },
  address: {
    address_1: "Weaver society Near Example Gram panchayat",
    address_2: "House no 1",
    city: "Bhuj",
    province: "Gujrat",
    postal_code: "370020",
    country_code: "in",
    phone: "9000000102",
  },
}
const TO = {
  id: "sloc_to",
  name: "Dharamshala",
  metadata: {},
  address: {
    address_1: "Fir Nagar Road, Ward 11",
    city: "Dharamshala",
    province: "Himachal Pradesh",
    postal_code: "176215",
    country_code: "in",
    phone: "9000000101",
  },
}

const STOP = new Error("stop after createShipment")

function container(opts: { partnerName?: string } = {}) {
  const graph = jest.fn(async ({ entity, filters }: any) => {
    if (entity === "inventory_orders") return { data: [] }
    // #2949: who the ship-from location belongs to (made-up partner).
    if (entity === "partners") {
      return { data: opts.partnerName ? [{ id: "partner_1", name: opts.partnerName }] : [] }
    }
    if (filters?.stock_location_id) {
      return { data: opts.partnerName ? [{ partner_id: "partner_1" }] : [] }
    }
    return {
      data: [
        { from_location: true, to_location: false, stock_location: FROM },
        { from_location: false, to_location: true, stock_location: TO },
      ],
    }
  })
  const services: Record<string, any> = {
    [ORDER_INVENTORY_MODULE]: {
      retrieveInventoryOrder: async () => ({
        id: "inv_order_1",
        total_price: 70000,
        metadata: {},
        shipping_address: null,
        orderlines: [{ id: "line_1", quantity: 10, price: 380 }],
      }),
    },
    [ContainerRegistrationKeys.QUERY]: { graph },
    [ContainerRegistrationKeys.LOGGER]: { warn: jest.fn(), info: jest.fn() },
  }
  return { resolve: (k: string) => services[k] } as any
}

describe("inventory order shipment ship-from address", () => {
  beforeEach(() => {
    createShipment.mockReset().mockRejectedValue(STOP)
  })

  it("sends the from_location's address as the carrier origin (DTDC refused an empty one)", async () => {
    await expect(
      createInventoryOrderShipment(container(), {
        orderId: "inv_order_1",
        carrier: "dtdc",
        weightGrams: 26000,
        // ₹70,000 order: above the e-way bill limit.
        ewayBill: "123456789012",
      } as any)
    ).rejects.toBe(STOP)

    const sent = createShipment.mock.calls[0][0]
    expect(sent.from).toEqual(
      expect.objectContaining({
        address_1: "Weaver society Near Example Gram panchayat",
        pincode: "370020",
        city: "Bhuj",
        state: "Gujrat",
        phone: "9000000102",
      })
    )
    // DTDC takes the origin inline and has no pickup registry, so it no longer
    // borrows the location's Shiprocket nickname (warehouse-AATFMF00): the
    // record names the source location itself, and Shiprocket is not involved.
    expect(sent.pickup_location_name).toBe(FROM.name)
    expect(sent.pickup_location_name).not.toBe("warehouse-AATFMF00")
  })
})

describe("inventory order shipment shipper (#2949)", () => {
  beforeEach(() => {
    createShipment.mockReset().mockRejectedValue(STOP)
  })
  const book = (c: any) =>
    createInventoryOrderShipment(c, {
      orderId: "inv_order_1",
      carrier: "dtdc",
      weightGrams: 26000,
      ewayBill: "123456789012",
    } as any)

  it("names the partner who owns the ship-from location as the shipper", async () => {
    await expect(book(container({ partnerName: "Made-Up Weavers" }))).rejects.toBe(STOP)
    const sent = createShipment.mock.calls[0][0]
    expect(sent.shipper_name).toBe("Made-Up Weavers")
    // The address itself is still the location's.
    expect(sent.from.pincode).toBe("370020")
  })

  it("sets no shipper when no partner owns the location (ours)", async () => {
    await expect(book(container())).rejects.toBe(STOP)
    expect(createShipment.mock.calls[0][0]).not.toHaveProperty("shipper_name")
  })
})

describe("inventory order shipment e-way bill (above ₹50,000)", () => {
  beforeEach(() => {
    createShipment.mockReset().mockRejectedValue(STOP)
  })

  it("refuses a ₹70,000 parcel with no e-way bill, before any carrier call", async () => {
    await expect(
      createInventoryOrderShipment(container(), {
        orderId: "inv_order_1",
        carrier: "dtdc",
        weightGrams: 26000,
      } as any)
    ).rejects.toMatchObject({
      type: "invalid_data",
      message: expect.stringContaining("needs an e-way bill"),
    })
    expect(createShipment).not.toHaveBeenCalled()
  })

  it("sends the e-way bill number to the carrier", async () => {
    await expect(
      createInventoryOrderShipment(container(), {
        orderId: "inv_order_1",
        carrier: "dtdc",
        weightGrams: 26000,
        ewayBill: "1234 5678 9012",
      } as any)
    ).rejects.toBe(STOP)
    expect(createShipment.mock.calls[0][0].eway_bill).toBe("123456789012")
  })

  it("books without one when the declared value is lowered to ₹50,000", async () => {
    await expect(
      createInventoryOrderShipment(container(), {
        orderId: "inv_order_1",
        carrier: "dtdc",
        weightGrams: 26000,
        declaredValue: 50000,
      } as any)
    ).rejects.toBe(STOP)
    const sent = createShipment.mock.calls[0][0]
    expect(sent.sub_total).toBe(50000)
    expect(sent.eway_bill).toBeUndefined()
  })
})
