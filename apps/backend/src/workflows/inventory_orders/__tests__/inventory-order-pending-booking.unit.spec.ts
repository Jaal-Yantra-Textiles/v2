import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

const createShipment = jest.fn()
jest.mock("../../../modules/shipping-providers/resolver", () => ({
  resolveShippingProvider: jest.fn(async () => ({ createShipment })),
}))
const mockPlatformTaxId = jest.fn(async (): Promise<string | undefined> => undefined)
jest.mock("../../../modules/shipping-providers/seller-tax-id", () => ({
  resolvePlatformTaxIdForCountry: (...args: any[]) => (mockPlatformTaxId as any)(...args),
}))
jest.mock("../lib/record-inventory-order-activity", () => ({
  recordInventoryOrderActivity: jest.fn(async () => undefined),
}))
const ensureCarrierPickup = jest.fn(async () => "retail-registry-name")
jest.mock("../../../modules/shipping-providers/carrier-pickups", () => ({
  ...jest.requireActual("../../../modules/shipping-providers/carrier-pickups"),
  ensureCarrierPickup: (...args: any[]) => (ensureCarrierPickup as any)(...args),
}))

import {
  createInventoryOrderShipment,
  DELHIVERY_B2B_WAREHOUSE_METADATA_KEY,
  PENDING_CARRIER_BOOKING_KEY,
  pendingBookingToResume,
  withoutPendingBooking,
} from "../create-inventory-order-shipment"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"

/** Every name, phone and address here is made up. */
const location = (id: string, name: string, pincode: string, metadata: Record<string, any> = {}) => ({
  id,
  name,
  metadata,
  address: {
    address_1: "1 Test Road",
    city: "Testpur",
    province: "Himachal Pradesh",
    postal_code: pincode,
    country_code: "in",
    phone: "9000000000",
  },
})

function container(
  opts: {
    orderMetadata?: Record<string, any>
    fromMetadata?: Record<string, any>
    /** The partner that owns the destination location, if any. */
    toOwner?: { id: string; name: string; tax_id?: string | null }
  } = {}
) {
  const FROM = location("sloc_from", "Test Sender", "176215", opts.fromMetadata)
  const TO = location("sloc_to", "Test Receiver", "110001")
  const updateInventoryOrders = jest.fn(async () => undefined)
  const updateStockLocations = jest.fn(async () => undefined)
  const graph = jest.fn(async ({ entity, filters }: any) => {
    if (entity === "inventory_orders") return { data: [] }
    if (entity === "partners") return { data: opts.toOwner ? [opts.toOwner] : [] }
    if (filters?.stock_location_id) {
      return {
        data:
          opts.toOwner && filters.stock_location_id === "sloc_to"
            ? [{ partner_id: opts.toOwner.id, stock_location_id: "sloc_to" }]
            : [],
      }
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
        total_price: 4000,
        metadata: opts.orderMetadata ?? {},
        shipping_address: null,
        orderlines: [{ id: "line_1", quantity: 10, price: 400 }],
      }),
      updateInventoryOrders,
    },
    [FULLFILLED_ORDERS_MODULE]: { createInventoryShipments: async () => ({ id: "ship_1" }) },
    [Modules.STOCK_LOCATION]: { updateStockLocations },
    [Modules.EVENT_BUS]: { emit: async () => undefined },
    [ContainerRegistrationKeys.LINK]: { create: async () => undefined },
    [ContainerRegistrationKeys.QUERY]: { graph },
    [ContainerRegistrationKeys.LOGGER]: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
  }
  return { c: { resolve: (k: string) => services[k] } as any, updateInventoryOrders, updateStockLocations }
}

const booked = (refs: Record<string, any> = {}) => ({
  carrier: "delhivery",
  awb: "900000001",
  tracking_number: "900000001",
  provider_refs: { lrnum: "900000001", carrier_lane: "b2b", ...refs },
})

const pendingError = () =>
  Object.assign(new Error("Delhivery B2B has not returned an LR number yet (job job-7)."), {
    pending_booking: { carrier: "delhivery", account: "b2b", job_id: "job-7" },
  })

const savedRouting = process.env.CARRIER_B2B_ROUTING
beforeEach(() => {
  createShipment.mockReset()
  ensureCarrierPickup.mockClear()
  mockPlatformTaxId.mockReset()
  mockPlatformTaxId.mockResolvedValue(undefined)
  process.env.CARRIER_B2B_ROUTING = "1"
})
afterAll(() => {
  if (savedRouting === undefined) delete process.env.CARRIER_B2B_ROUTING
  else process.env.CARRIER_B2B_ROUTING = savedRouting
})

const book = (c: any, over: Record<string, any> = {}) =>
  createInventoryOrderShipment(c, {
    orderId: "inv_order_1",
    carrier: "delhivery",
    weightGrams: 12000,
    ...over,
  } as any)

describe("pending booking helpers", () => {
  it("resumes a pending booking only on the carrier that holds it", () => {
    const metadata = { [PENDING_CARRIER_BOOKING_KEY]: { carrier: "delhivery", job_id: "job-7" } }
    expect(pendingBookingToResume(metadata, "delhivery")).toBe("job-7")
    expect(pendingBookingToResume({}, "delhivery")).toBeUndefined()
    expect(pendingBookingToResume(null, "delhivery")).toBeUndefined()
    expect(pendingBookingToResume({ [PENDING_CARRIER_BOOKING_KEY]: { carrier: "delhivery" } }, "dtdc")).toBeUndefined()
  })

  it("refuses to book on another courier while one is pending", () => {
    const metadata = { [PENDING_CARRIER_BOOKING_KEY]: { carrier: "delhivery", job_id: "job-7" } }
    expect(() => pendingBookingToResume(metadata, "dtdc")).toThrow(
      "A delhivery booking for this order was accepted but not confirmed yet (job job-7)."
    )
    expect(() => pendingBookingToResume(metadata, "dtdc")).toThrow("Nothing was booked.")
  })

  it("drops only the marker", () => {
    expect(withoutPendingBooking({ a: 1, [PENDING_CARRIER_BOOKING_KEY]: { job_id: "x" } })).toEqual({ a: 1 })
    expect(withoutPendingBooking(null)).toEqual({})
  })
})

describe("inventory order booking — a carrier job that is not confirmed in time", () => {
  it("saves the job on the order and says a second attempt will not book twice", async () => {
    const { c, updateInventoryOrders } = container({ orderMetadata: { keep: "me" } })
    createShipment.mockRejectedValue(pendingError())
    const attempt = book(c)
    await expect(attempt).rejects.toThrow("has not returned an LR number yet (job job-7)")
    await expect(attempt).rejects.toThrow(
      "The job is saved on this order: booking again on delhivery picks it up and does not make a second booking."
    )
    const saved = (updateInventoryOrders.mock.calls[0] as any)[0]
    expect(saved.id).toBe("inv_order_1")
    expect(saved.metadata.keep).toBe("me")
    expect(saved.metadata[PENDING_CARRIER_BOOKING_KEY]).toMatchObject({
      carrier: "delhivery",
      account: "b2b",
      job_id: "job-7",
    })
    expect(saved.metadata[PENDING_CARRIER_BOOKING_KEY].reference_id).toBeTruthy()
  })

  it("hands the saved job back to the carrier on the next attempt, then clears it", async () => {
    const { c, updateInventoryOrders } = container({
      orderMetadata: { keep: "me", [PENDING_CARRIER_BOOKING_KEY]: { carrier: "delhivery", job_id: "job-7" } },
    })
    createShipment.mockResolvedValue(booked())
    const result = await book(c)
    expect(result.awb).toBe("900000001")
    expect(createShipment).toHaveBeenCalledTimes(1)
    expect(createShipment.mock.calls[0][0].pending_booking_ref).toBe("job-7")
    const last = (updateInventoryOrders.mock.calls.at(-1) as any)[0]
    expect(last.metadata).not.toHaveProperty(PENDING_CARRIER_BOOKING_KEY)
    expect(last.metadata.keep).toBe("me")
    expect(last.metadata.shipment.awb).toBe("900000001")
  })

  it("clears a saved job that turned out to have failed, so the next attempt books afresh", async () => {
    const { c, updateInventoryOrders } = container({
      orderMetadata: { keep: "me", [PENDING_CARRIER_BOOKING_KEY]: { carrier: "delhivery", job_id: "job-7" } },
    })
    createShipment.mockRejectedValue(new Error("Delhivery B2B refused the booking: wallet."))
    const attempt = book(c)
    await expect(attempt).rejects.toThrow("The earlier booking (job job-7) did not go through")
    await expect(attempt).rejects.toThrow("It has been cleared. Book again to make a new one.")
    expect((updateInventoryOrders.mock.calls[0] as any)[0].metadata).toEqual({ keep: "me" })
  })

  it("will not book on DTDC while a Delhivery job is pending", async () => {
    const { c } = container({
      orderMetadata: { [PENDING_CARRIER_BOOKING_KEY]: { carrier: "delhivery", job_id: "job-7" } },
    })
    await expect(book(c, { carrier: "dtdc" })).rejects.toThrow("Nothing was booked.")
    expect(createShipment).not.toHaveBeenCalled()
  })

  it("sends no pending ref on an ordinary booking", async () => {
    const { c } = container()
    createShipment.mockResolvedValue(booked())
    await book(c)
    expect(createShipment.mock.calls[0][0]).not.toHaveProperty("pending_booking_ref")
  })
})

describe("inventory order booking — the Delhivery B2B warehouse", () => {
  it("does not touch Delhivery's retail warehouse list when the booking goes B2B", async () => {
    const { c } = container()
    createShipment.mockResolvedValue(booked())
    await book(c)
    expect(ensureCarrierPickup).not.toHaveBeenCalled()
  })

  it("still uses the retail list when B2B routing is off", async () => {
    delete process.env.CARRIER_B2B_ROUTING
    const { c } = container()
    createShipment.mockResolvedValue(booked())
    await book(c)
    expect(ensureCarrierPickup).toHaveBeenCalledTimes(1)
    expect(createShipment.mock.calls[0][0].pickup_location_name).toBe("retail-registry-name")
  })

  it("records the B2B warehouse name on the location after the first booking", async () => {
    const { c, updateStockLocations } = container({ fromMetadata: { other: "kept" } })
    createShipment.mockResolvedValue(booked({ b2b_warehouse_name: "Test Sender Testpur" }))
    await book(c)
    expect(createShipment.mock.calls[0][0]).not.toHaveProperty("b2b_pickup_location_name")
    expect(updateStockLocations).toHaveBeenCalledWith("sloc_from", {
      metadata: { other: "kept", [DELHIVERY_B2B_WAREHOUSE_METADATA_KEY]: "Test Sender Testpur" },
    })
  })

  it("passes the recorded name next time, and does not write it again", async () => {
    const { c, updateStockLocations } = container({
      fromMetadata: { [DELHIVERY_B2B_WAREHOUSE_METADATA_KEY]: "Test Sender Testpur" },
    })
    createShipment.mockResolvedValue(booked({ b2b_warehouse_name: "Test Sender Testpur" }))
    await book(c)
    expect(createShipment.mock.calls[0][0].b2b_pickup_location_name).toBe("Test Sender Testpur")
    expect(updateStockLocations).not.toHaveBeenCalled()
  })
})

describe("inventory order booking — the booking choices and the DTDC service", () => {
  it("passes collect on delivery, who pays the freight and insurance to the carrier", async () => {
    const { c } = container()
    createShipment.mockResolvedValue(booked())
    const billingAddress = {
      name: "Test Payer",
      company: "Test Co",
      consignor: "Test Sender",
      address: "3 Bill Road",
      city: "Delhi",
      state: "Delhi",
      pincode: "110001",
      phone: "9222222222",
    }
    // The operator typed the payer's GST number: it goes through as given.
    const withGst = { ...billingAddress, gst_number: "07AAAAA0000A1Z5" }
    await book(c, { codAmount: 1500, freightMode: "fod", billingAddress: withGst, insurance: true })
    expect(createShipment.mock.calls[0][0]).toMatchObject({
      payment_mode: "cod",
      cod_amount: 1500,
      freight_mode: "fod",
      billing_address: withGst,
      insurance: true,
      shipment_kind: "inventory_order",
    })
  })

  /**
   * #2949 / #3027: Delhivery refuses a to-pay booking with no GSTIN or PAN
   * ("Either PAN or GSTIN must be provided in the billing address"). When the
   * operator gave neither, the paying consignee's GSTIN is read from our records.
   */
  describe("to-pay: the payer's GST number", () => {
    const billing = {
      name: "Test Payer",
      company: "Test Co",
      consignor: "Test Sender",
      address: "3 Bill Road",
      city: "Delhi",
      state: "Delhi",
      pincode: "110001",
      phone: "9222222222",
    }

    it("fills in our own GST number when the goods come to our location", async () => {
      mockPlatformTaxId.mockResolvedValue("02ZZZZZ9999Z1Z9")
      const { c } = container()
      createShipment.mockResolvedValue(booked())
      await book(c, { freightMode: "fod", billingAddress: billing })
      expect(createShipment.mock.calls[0][0].billing_address).toEqual({
        ...billing,
        gst_number: "02ZZZZZ9999Z1Z9",
      })
    })

    it("fills in the partner's own GST number when the goods go to their location", async () => {
      mockPlatformTaxId.mockResolvedValue("02ZZZZZ9999Z1Z9")
      const { c } = container({ toOwner: { id: "partner_1", name: "Test Weaver", tax_id: "29ABCDE1234F1Z5" } })
      createShipment.mockResolvedValue(booked())
      await book(c, { freightMode: "fod", billingAddress: billing })
      expect(createShipment.mock.calls[0][0].billing_address.gst_number).toBe("29ABCDE1234F1Z5")
    })

    it("refuses, with the reason, when the paying partner has no GST number; never uses ours", async () => {
      mockPlatformTaxId.mockResolvedValue("02ZZZZZ9999Z1Z9")
      const { c } = container({ toOwner: { id: "partner_1", name: "Test Weaver", tax_id: null } })
      await expect(book(c, { freightMode: "fod", billingAddress: billing })).rejects.toThrow(
        "Test Weaver has no GST number on their partner profile"
      )
      expect(createShipment).not.toHaveBeenCalled()
    })

    it("leaves a PAN the operator gave alone", async () => {
      const { c } = container()
      createShipment.mockResolvedValue(booked())
      await book(c, { freightMode: "fod", billingAddress: { ...billing, pan: "ABCDE1234F" } })
      expect(createShipment.mock.calls[0][0].billing_address).toEqual({ ...billing, pan: "ABCDE1234F" })
    })

    it("asks for nothing extra when the freight is paid at pickup", async () => {
      const { c } = container()
      createShipment.mockResolvedValue(booked())
      await book(c, { freightMode: "fop", billingAddress: billing })
      expect(createShipment.mock.calls[0][0].billing_address).toEqual(billing)
    })
  })

  it("refuses insurance or to-pay freight on any courier but Delhivery", async () => {
    const { c } = container()
    for (const carrier of ["dtdc", "shiprocket"]) {
      await expect(book(c, { carrier, insurance: true })).rejects.toThrow(
        `insurance can only be booked on Delhivery B2B, and this booking is on ${carrier}. Nothing was booked.`
      )
    }
    await expect(book(c, { preferredCourierId: "dtdc_b2b_premium", freightMode: "fod" })).rejects.toThrow(
      "this booking is on dtdc"
    )
    expect(createShipment).not.toHaveBeenCalled()
  })

  it("sends none of them unless asked", async () => {
    const { c } = container()
    createShipment.mockResolvedValue(booked())
    await book(c)
    const sent = createShipment.mock.calls[0][0]
    expect(sent.payment_mode).toBe("prepaid")
    for (const k of ["freight_mode", "billing_address", "insurance"]) expect(sent).not.toHaveProperty(k)
  })

  it("a DTDC B2B service row books that service on DTDC, whatever carrier was sent", async () => {
    const { c } = container()
    const cases: [string, string][] = [
      ["dtdc_b2b_premium", "PREMIUM"],
      ["dtdc_b2b_priority", "PRIORITY"],
      ["dtdc_b2b_ground_express", "GROUND_EXPRESS"],
    ]
    const { resolveShippingProvider } = require("../../../modules/shipping-providers/resolver")
    for (const [courierId, service] of cases) {
      createShipment.mockReset().mockResolvedValue({ ...booked(), carrier: "dtdc" })
      resolveShippingProvider.mockClear()
      await book(c, { carrier: "shiprocket", preferredCourierId: courierId })
      expect(resolveShippingProvider.mock.calls[0][1]).toBe("dtdc")
      expect(createShipment.mock.calls[0][0].preferred_courier_id).toBe(service)
    }
  })

  it("the plain dtdc_b2b row leaves the service to the account default", async () => {
    const { c } = container()
    createShipment.mockResolvedValue({ ...booked(), carrier: "dtdc" })
    await book(c, { preferredCourierId: "dtdc_b2b" })
    // The inventory default: a retail name, which the B2B account replaces.
    expect(createShipment.mock.calls[0][0].preferred_courier_id).toBe("B2C SMART EXPRESS")
  })
})
