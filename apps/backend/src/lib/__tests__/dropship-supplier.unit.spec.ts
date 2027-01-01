import { readDropshipDeclines, supplierShipmentFor, SupplierPoint } from "../dropship-supplier"

/**
 * #2732 "Ship for a seller" — the supplier sees what to ship and where, never
 * the seller's money, and only orders that really ship from their point.
 */
const SC = "sc_seller"
const POINT: SupplierPoint = { id: "sloc_point", name: "Woven · drop-ship", channel_ids: [SC] }
const productPoint = new Map([["prod_quilt", "sloc_point"]])

const order = (over: Record<string, any> = {}) => ({
  id: "order_1",
  display_id: 5024,
  status: "pending",
  created_at: "2026-12-03T10:00:00Z",
  sales_channel_id: SC,
  total: 6574.44,
  email: "buyer@example.com",
  items: [
    {
      id: "li_1",
      product_id: "prod_quilt",
      product_title: "Kantha Quilt",
      variant_title: "Queen",
      quantity: 1,
      unit_price: 11000,
      thumbnail: null,
    },
  ],
  shipping_address: {
    first_name: "Test",
    last_name: "Buyer",
    address_1: "1 Main Road",
    city: "Bengaluru",
    postal_code: "560049",
    country_code: "in",
    phone: "9999999999",
  },
  fulfillments: [],
  ...over,
})

describe("supplierShipmentFor", () => {
  it("shows the quilt order to Woven, ready to book, with no money or email in it", () => {
    const s = supplierShipmentFor(order(), productPoint, [POINT], "Silau")!
    expect(s).toMatchObject({
      order_id: "order_1",
      display_id: 5024,
      seller_name: "Silau",
      ship_from: { location_id: "sloc_point" },
      status: "new",
      accepted_at: null,
      can_accept: true,
      can_book: true,
      blocked_reason: null,
    })
    expect(s.items).toEqual([{ title: "Kantha Quilt", variant_title: "Queen", quantity: 1, thumbnail: null }])
    expect(s.ship_to).toMatchObject({ name: "Test Buyer", postal_code: "560049", phone: "9999999999" })
    const text = JSON.stringify(s)
    expect(text).not.toMatch(/11000|6574|buyer@example\.com|unit_price|total/)
  })

  it("is nobody's when the point is not linked to the order's channel", () => {
    expect(supplierShipmentFor(order(), productPoint, [{ ...POINT, channel_ids: ["sc_other"] }])).toBeNull()
  })

  it("is not shown when no line ships from this supplier", () => {
    expect(supplierShipmentFor(order(), new Map(), [POINT])).toBeNull()
  })

  it("a cancelled order disappears", () => {
    expect(supplierShipmentFor(order({ status: "canceled" }), productPoint, [POINT])).toBeNull()
  })

  it("the seller already fulfilled it from their own warehouse: not the supplier's", () => {
    const o = order({ fulfillments: [{ id: "ful_1", location_id: "sloc_own", created_at: "2026-12-03T11:00:00Z" }] })
    expect(supplierShipmentFor(o, productPoint, [POINT])).toBeNull()
  })

  it("a mixed order is shown but cannot be booked, and says why", () => {
    const o = order()
    o.items.push({ id: "li_2", product_id: "prod_own", product_title: "Shirt", variant_title: null, quantity: 1, unit_price: 900, thumbnail: null } as any)
    const s = supplierShipmentFor(o, productPoint, [POINT])!
    expect(s.items).toHaveLength(1)
    expect(s.can_book).toBe(false)
    expect(s.can_accept).toBe(false)
    expect(s.blocked_reason).toMatch(/split/)
  })

  it("an accepted order reads as accepted and can still be booked, not accepted again", () => {
    const s = supplierShipmentFor(
      order({ metadata: { dropship_supplier: { location_id: "sloc_point", accepted_at: "2026-12-04T09:00:00Z" } } }),
      productPoint,
      [POINT]
    )!
    expect(s).toMatchObject({ status: "accepted", accepted_at: "2026-12-04T09:00:00Z", can_accept: false, can_book: true })
  })

  it("an acceptance recorded for someone else's point is ignored", () => {
    const s = supplierShipmentFor(
      order({ metadata: { dropship_supplier: { location_id: "sloc_other", accepted_at: "2026-12-04T09:00:00Z" } } }),
      productPoint,
      [POINT]
    )!
    expect(s).toMatchObject({ status: "new", accepted_at: null, can_accept: true })
  })

  it("reads the booked label, then shipped and delivered", () => {
    const f = { id: "ful_1", location_id: "sloc_point", created_at: "2026-12-04T10:00:00Z", data: { carrier: "dtdc", waybill: "D123" } }
    const booked = supplierShipmentFor(order({ fulfillments: [f] }), productPoint, [POINT])!
    expect(booked.status).toBe("label_booked")
    expect(booked.can_book).toBe(false)
    expect(booked.can_accept).toBe(false)
    expect(booked.shipment).toMatchObject({ fulfillment_id: "ful_1", carrier: "dtdc", awb: "D123" })
    expect(supplierShipmentFor(order({ fulfillments: [{ ...f, shipped_at: "x" }] }), productPoint, [POINT])!.status).toBe("shipped")
    expect(
      supplierShipmentFor(order({ fulfillments: [{ ...f, shipped_at: "x", delivered_at: "y" }] }), productPoint, [POINT])!.status
    ).toBe("delivered")
  })

  it("a cancelled fulfilment from elsewhere does not hide the order", () => {
    const o = order({
      fulfillments: [{ id: "ful_0", location_id: "sloc_own", created_at: "2026-12-03T11:00:00Z", canceled_at: "2026-12-03T12:00:00Z" }],
    })
    expect(supplierShipmentFor(o, productPoint, [POINT])?.can_book).toBe(true)
  })
})

describe("#3096 a maker who declined no longer sees the order", () => {
  const decline = { partner_id: "partner_maker", location_id: "sloc_point", reason: "Out of indigo", declined_at: "2026-12-27T10:00:00Z" }
  it("declined at this point, nothing booked → gone from their list", () => {
    expect(supplierShipmentFor(order({ metadata: { dropship_declines: [decline] } }), productPoint, [POINT])).toBeNull()
  })
  it("a decline at ANOTHER point does not hide it", () => {
    const other = { ...decline, location_id: "sloc_elsewhere" }
    expect(supplierShipmentFor(order({ metadata: { dropship_declines: [other] } }), productPoint, [POINT])).not.toBeNull()
  })
  it("malformed decline entries are ignored", () => {
    expect(readDropshipDeclines({ dropship_declines: [null, { reason: "x" }, decline] })).toEqual([decline])
    expect(readDropshipDeclines({ dropship_declines: "nope" })).toEqual([])
  })
})
