/**
 * #2745 — booking a customer order with DTDC (first case: a drop-shipped quilt,
 * order #5024, collected at the maker's workshop).
 *
 * DTDC reads the ship-from ADDRESS inline. The order flow used to register a
 * SHIPROCKET pickup first whatever the carrier, an external call that can fail
 * the booking. And DTDC's label comes back as PDF bytes, which the order flow
 * dropped.
 */
const registerShiprocketPickup = jest.fn(async () => {
  throw new Error("Shiprocket must not be touched for a DTDC booking")
})
const resolveOrderShipFromLocation = jest.fn(async () => {
  throw new Error("partner-origin lookup must not run for a DTDC booking")
})
const createShipment = jest.fn(async (_input: any) => ({ awb: "D123", provider_refs: {} }))
const getLabel = jest.fn(async () => ({ base64: "JVBERi0=" }))

jest.mock("../../../modules/shipping-providers/pickup-locations", () => ({
  SHIPROCKET_PICKUP_METADATA_KEY: "shiprocket_pickup_location",
  chooseRegisteredPickup: () => null,
  registerShiprocketPickup: (...a: any[]) => (registerShiprocketPickup as any)(...a),
}))
jest.mock("../../../modules/shipping-providers/order-partner-origin", () => ({
  resolveOrderShipFromLocation: (...a: any[]) => (resolveOrderShipFromLocation as any)(...a),
}))
jest.mock("../../../modules/shipping-providers/resolver", () => ({
  resolveShippingProvider: async () => ({ createShipment, getLabel, listPickupLocations: async () => [] }),
}))
jest.mock("../../../modules/shipping-providers/origin-address", () => ({
  resolveOriginAddress: async (_c: any, id: string) => ({
    name: `point ${id}`,
    address_1: "Vill, Post",
    city: "Murshidabad",
    state: "West Bengal",
    pincode: "742304",
    phone: "+919000000000",
    country: "IN",
  }),
  resolveShipFromCountryCode: async () => "IN",
}))
jest.mock("../../../modules/shipping-providers/seller-tax-id", () => ({ resolveSellerTaxIdForOrder: async () => undefined }))
jest.mock("../../inventory_orders/lib/store-label-pdf", () => ({
  labelBase64: (l: any) => l?.base64 ?? null,
  storeLabelPdf: async (_c: any, { awb }: any) => `https://files.example.com/labels/${awb}.pdf`,
}))

import { createShiprocketShipmentForFulfillment } from "../shiprocket-shipment"

const order = {
  id: "order_1",
  currency_code: "inr",
  metadata: {},
  total: 6574.44,
  item_subtotal: 9322.03,
  shipping_address: {
    first_name: "Buyer",
    last_name: "Example",
    address_1: "1 Road",
    city: "Bangalore",
    postal_code: "560049",
    country_code: "in",
    phone: "9000000000",
  },
  items: [{ id: "li_1", title: "Quilt", quantity: 1, unit_price: 11000, detail: { quantity: 1 }, variant: { weight: 6000 } }],
  fulfillments: [{ id: "ful_1", location_id: "sloc_point", data: {}, items: [{ line_item_id: "li_1", quantity: 1 }] }],
}

const updateFulfillment = jest.fn(async () => ({}))
const container: any = {
  resolve: (key: string) => {
    if (key === "query") return { graph: async () => ({ data: [order] }) }
    if (key === "logger") return { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
    if (key === "fulfillment") return { updateFulfillment }
    if (key === "partner_billing") return { recordShippingChargeForOrder: async () => null }
    throw new Error(`unexpected resolve ${key}`)
  },
}

beforeEach(() => jest.clearAllMocks())

describe("customer-order label with DTDC (#2745)", () => {
  it("books prepaid from the fulfilment's location without touching Shiprocket, and keeps the PDF label", async () => {
    const out = await createShiprocketShipmentForFulfillment(container, {
      orderId: "order_1",
      fulfillmentId: "ful_1",
      carrier: "dtdc",
      // The partner label route passes the drop-ship point; it must NOT be registered with Shiprocket.
      pickupStockLocationId: "sloc_point",
    } as any)

    expect(registerShiprocketPickup).not.toHaveBeenCalled()
    expect(resolveOrderShipFromLocation).not.toHaveBeenCalled()
    const sent = (createShipment.mock.calls[0] as any)[0]
    expect(sent.from.pincode).toBe("742304")
    expect(sent.payment_mode).toBe("prepaid") // paid online: the courier must not collect cash
    expect(sent.preferred_courier_id).toBeDefined() // a DTDC service is chosen, not left blank
    expect(out.awb).toBe("D123")
    expect(out.label_url).toBe("https://files.example.com/labels/D123.pdf")
    const saved = (updateFulfillment.mock.calls[0] as any)[1]
    expect(saved.data.carrier).toBe("dtdc")
    expect(saved.labels[0].label_url).toBe("https://files.example.com/labels/D123.pdf")
  })

  it("Shiprocket still registers the pickup (unchanged)", async () => {
    await createShiprocketShipmentForFulfillment(container, {
      orderId: "order_1",
      fulfillmentId: "ful_1",
      carrier: "shiprocket",
      pickupStockLocationId: "sloc_point",
    } as any).catch(() => undefined)
    expect(registerShiprocketPickup).toHaveBeenCalled()
  })
})
