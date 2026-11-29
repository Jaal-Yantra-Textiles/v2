import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import {
  bookViaIndiaPostProxy,
  buildIndiaPostBookingRequest,
  indiaPostAddressProblem,
  IndiaPostProxyError,
  parseIndiaPostJob,
  readIndiaPostProxyConfig,
  splitName,
} from "../lib/india-post-proxy"
import { autoBookIndiaPostShipment } from "../india-post-auto-booking"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"

jest.mock("../lib/record-inventory-order-activity", () => ({
  recordInventoryOrderActivity: jest.fn().mockResolvedValue(undefined),
}))
jest.mock("../lib/manual-booking-alert", () => ({
  sendManualBookingAlert: jest.fn().mockResolvedValue(undefined),
}))
import { recordInventoryOrderActivity } from "../lib/record-inventory-order-activity"
import { sendManualBookingAlert } from "../lib/manual-booking-alert"

const FROM = {
  name: "Kala Weavers Bhuj",
  phone: "+91 95867 57384",
  address_1: "Vankar society",
  city: "Bhuj",
  state: "Gujarat",
  pincode: "370020",
}
const TO = { ...FROM, name: "Dharamshala", phone: "7580067026", address_1: "Ram Nagar Road", pincode: "176215" }

describe("India Post bot client", () => {
  it("is off unless both env vars are set", () => {
    expect(readIndiaPostProxyConfig({})).toBeNull()
    expect(readIndiaPostProxyConfig({ INDIA_POST_PROXY_URL: "https://ip.x" })).toBeNull()
    expect(
      readIndiaPostProxyConfig({ INDIA_POST_PROXY_URL: "https://ip.x/", INDIA_POST_PROXY_API_KEY: "k" })
    ).toEqual({ url: "https://ip.x", apiKey: "k" })
  })

  it("builds a Speed Post, PO drop-off request with 10-digit mobiles and numeric pincodes", () => {
    const body = buildIndiaPostBookingRequest({ from: FROM, to: TO, weightGrams: 1200, dimensionsCm: { length: 40, width: 30, height: 10 } })
    expect(body.sender).toMatchObject({ firstName: "Kala", lastName: "Weavers Bhuj", mobile: "9586757384", pincode: 370020 })
    expect(body.recipient).toMatchObject({ firstName: "Dharamshala", lastName: "Dharamshala", pincode: 176215 })
    expect(body.articles[0]).toEqual({ weightGrams: 1200, length: 40, breadth: 30, height: 10, shape: "Box Type", service: "Speed Post Parcel" })
    expect(body.handover).toEqual({ mode: "PO Drop off", pincode: 370020 })
  })

  it("names what an address is missing", () => {
    expect(indiaPostAddressProblem({ ...FROM, phone: "123", pincode: "37002" }, "Ship-from")).toBe(
      "Ship-from address is missing 10-digit mobile, 6-digit pincode"
    )
    expect(indiaPostAddressProblem(FROM, "Ship-from")).toBeNull()
    expect(splitName("")).toEqual({ firstName: "Warehouse", lastName: "Warehouse" })
  })

  it("reads a finished job into the article number and booking reference", () => {
    const b = parseIndiaPostJob({
      id: "job_1", runId: "run_1", status: "done",
      result: { refs: [{ articleNumber: "EY751774445IN", bookingRef: "1584002829112643997", service: "SP_INLAND_PARCEL", chargedWeight: "1200" }] },
    })
    expect(b).toMatchObject({ articleNumber: "EY751774445IN", bookingRef: "1584002829112643997", jobId: "job_1" })
  })

  it("a failure before add-to-cart is 'failed'; after it, 'unknown'", () => {
    const early = () => parseIndiaPostJob({ id: "j", status: "failed", error: "pincode lookup did not resolve", activities: [{ activity: "login", status: "ok" }] })
    expect(early).toThrow(IndiaPostProxyError)
    try { early() } catch (e: any) { expect(e.outcome).toBe("failed") }
    try {
      parseIndiaPostJob({ id: "j", status: "failed", error: "spinner", activities: [{ activity: "addToCart", status: "ok" }] })
    } catch (e: any) { expect(e.outcome).toBe("unknown") }
  })

  it("a timeout or a non-JSON gateway page is 'unknown' (the bot may still be booking)", async () => {
    const timeout = jest.fn().mockRejectedValue(Object.assign(new Error("t"), { name: "TimeoutError" }))
    await expect(bookViaIndiaPostProxy({ url: "u", apiKey: "k" }, {} as any, { fetchImpl: timeout as any })).rejects.toMatchObject({ outcome: "unknown" })
    const gateway = jest.fn().mockResolvedValue({ status: 524, json: async () => { throw new Error("html") } })
    await expect(bookViaIndiaPostProxy({ url: "u", apiKey: "k" }, {} as any, { fetchImpl: gateway as any })).rejects.toMatchObject({ outcome: "unknown" })
  })

  it("posts to /bookings?wait=1 with the API key", async () => {
    const f = jest.fn().mockResolvedValue({ status: 200, json: async () => ({ id: "j", status: "done", result: { refs: [{ articleNumber: "EY1IN", bookingRef: "9" }] } }) })
    await bookViaIndiaPostProxy({ url: "https://ip.x", apiKey: "secret" }, { a: 1 } as any, { fetchImpl: f as any })
    expect(f.mock.calls[0][0]).toBe("https://ip.x/bookings?wait=1")
    expect(f.mock.calls[0][1].headers["x-api-key"]).toBe("secret")
  })
})

describe("autoBookIndiaPostShipment", () => {
  const config = { url: "https://ip.x", apiKey: "k" }
  let shipment: any
  let updates: any[]

  const container = () => {
    const graph = jest.fn(async ({ entity }: any) => {
      if (entity === "inventory_orders") {
        return { data: [{ id: "inv_1", shipping_address: null, inventory_shipments: [shipment] }] }
      }
      if (entity === "inventory_shipment") return { data: [{ id: shipment.id, metadata: shipment.metadata }] }
      // stock-location links
      return {
        data: [
          { from_location: true, stock_location: { id: "sloc_from", name: FROM.name, address: { address_1: FROM.address_1, postal_code: FROM.pincode, phone: FROM.phone, city: "Bhuj", province: "GJ", country_code: "in" } } },
          { to_location: true, stock_location: { id: "sloc_to", name: "Dharamshala", address: { address_1: TO.address_1, postal_code: TO.pincode, phone: TO.phone, city: "Dharamshala", province: "HP", country_code: "in" } } },
        ],
      }
    })
    const services: Record<string, any> = {
      [ContainerRegistrationKeys.QUERY]: { graph },
      [FULLFILLED_ORDERS_MODULE]: {
        updateInventoryShipments: jest.fn(async (u: any) => {
          updates.push(u)
          shipment = { ...shipment, ...u }
        }),
      },
      [Modules.EVENT_BUS]: { emit: jest.fn() },
    }
    return { resolve: (k: string) => services[k] } as any
  }

  beforeEach(() => {
    updates = []
    shipment = {
      id: "ishp_1", carrier: "india_post", status: "booking_pending", pickup_stock_location_id: null,
      weight_grams: 800, dimensions_cm: null, metadata: { manual_booking: { requested_by: "p@x.in" } },
    }
    ;(sendManualBookingAlert as jest.Mock).mockClear()
    ;(recordInventoryOrderActivity as jest.Mock).mockClear()
  })

  it("does nothing when the bot is not configured", async () => {
    const book = jest.fn()
    const out = await autoBookIndiaPostShipment(container(), { orderId: "inv_1", shipmentId: "ishp_1" }, { config: null, book })
    expect(out.status).toBe("skipped")
    expect(book).not.toHaveBeenCalled()
  })

  it("on success saves the AWB + reference but KEEPS the request waiting for payment and the label", async () => {
    const book = jest.fn().mockResolvedValue({ articleNumber: "EY751774445IN", bookingRef: "1584", service: "SP", chargedWeight: "1200", jobId: "j", runId: "r" })
    const out = await autoBookIndiaPostShipment(container(), { orderId: "inv_1", shipmentId: "ishp_1" }, { config, book })
    expect(out).toEqual({ status: "booked", awb: "EY751774445IN", bookingRef: "1584" })
    expect(book.mock.calls[0][1].sender.pincode).toBe(370020)
    expect(book.mock.calls[0][1].recipient.pincode).toBe(176215)
    expect(shipment.status).toBe("booking_pending")
    expect(updates.some((u) => "awb" in u || "status" in u)).toBe(false)
    expect(shipment.metadata.auto_booking).toMatchObject({ status: "booked", article_number: "EY751774445IN", booking_ref: "1584" })
    expect(shipment.metadata.manual_booking).toEqual({ requested_by: "p@x.in" })
    const alert = (sendManualBookingAlert as jest.Mock).mock.calls[0]
    expect(alert[1]).toBe("requested")
    expect(alert[2].notes).toMatch(/pay booking reference 1584.*upload/)
  })

  it("never books twice: an earlier booking blocks even a retry", async () => {
    shipment.metadata.auto_booking = { status: "booked", article_number: "EY1IN" }
    const book = jest.fn()
    const out = await autoBookIndiaPostShipment(container(), { orderId: "inv_1", shipmentId: "ishp_1", retry: true }, { config, book })
    expect(out.status).toBe("skipped")
    expect(book).not.toHaveBeenCalled()
  })

  it("an earlier failed attempt is only retried when an admin asks", async () => {
    shipment.metadata.auto_booking = { status: "failed", attempts: 1 }
    const book = jest.fn().mockResolvedValue({ articleNumber: "EY2IN", bookingRef: "2" })
    expect((await autoBookIndiaPostShipment(container(), { orderId: "inv_1", shipmentId: "ishp_1" }, { config, book })).status).toBe("skipped")
    expect((await autoBookIndiaPostShipment(container(), { orderId: "inv_1", shipmentId: "ishp_1", retry: true }, { config, book })).status).toBe("booked")
    expect(shipment.metadata.auto_booking.attempts).toBe(2)
  })

  it("an unknown outcome tells the team to check the portal before booking by hand", async () => {
    const book = jest.fn().mockRejectedValue(new IndiaPostProxyError("No answer from the India Post bot (timed out)", "unknown"))
    const out = await autoBookIndiaPostShipment(container(), { orderId: "inv_1", shipmentId: "ishp_1" }, { config, book })
    expect(out.status).toBe("unknown")
    expect(shipment.status).toBe("booking_pending")
    expect(shipment.metadata.auto_booking.status).toBe("unknown")
    expect((sendManualBookingAlert as jest.Mock).mock.calls[0][2].notes).toMatch(/check Pending booking references/)
  })

  it("an address the portal would refuse fails before calling the bot", async () => {
    const c = container()
    const graph = c.resolve(ContainerRegistrationKeys.QUERY).graph
    graph.mockImplementation(async ({ entity }: any) =>
      entity === "inventory_orders"
        ? { data: [{ id: "inv_1", shipping_address: null, inventory_shipments: [shipment] }] }
        : entity === "inventory_shipment"
          ? { data: [{ id: shipment.id, metadata: shipment.metadata }] }
          : { data: [] }
    )
    const book = jest.fn()
    const out = await autoBookIndiaPostShipment(c, { orderId: "inv_1", shipmentId: "ishp_1" }, { config, book })
    expect(out.status).toBe("failed")
    expect(book).not.toHaveBeenCalled()
  })
})
