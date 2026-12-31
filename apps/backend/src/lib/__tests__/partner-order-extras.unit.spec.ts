jest.mock("../../api/partners/lib/incoming-deliveries", () => ({ readIncomingDeliveries: jest.fn() }))
jest.mock("../../api/partners/lib/partner-home-location", () => ({
  resolvePartnerHomeLocationById: jest.fn(),
}))
jest.mock("../dropship-supplier", () => ({ loadSupplierShipments: jest.fn() }))
jest.mock("../jyt-link-maker-shipments", () => ({ loadLinkMakerShipments: jest.fn() }))
jest.mock("../design-thumbnail", () => ({ resolveDesignThumbnail: () => "thumb.jpg" }))

import {
  designDraftRow,
  dropshipRow,
  extrasApply,
  incomingRow,
  matchesQ,
  unorderedDesigns,
} from "../partner-order-extras"

describe("#2948 extra rows in the one Orders list", () => {
  it("a Ship-for-sellers shipment opens its own screen and counts pieces", () => {
    const row = dropshipRow({
      order_id: "order_1",
      display_id: 5024,
      created_at: "2026-12-03T10:00:00Z",
      seller_name: "Cici Label",
      status: "label_booked",
      items: [{ quantity: 1 }, { quantity: 2 }],
    })
    expect(row).toMatchObject({
      id: "order_1",
      display_id: 5024,
      order_kind: "dropship",
      link: "/orders/ship-for-sellers/order_1",
      title: "For Cici Label · 3 pieces",
      unified_order_status: { partner_status: "label_booked" },
      total: null,
    })
  })

  it("an incoming delivery is on the way, part received, or received", () => {
    const base = { id: "inv_1", from: "JYT", created_at: "2026-12-01T00:00:00Z" }
    expect(incomingRow({ ...base, lines: [{ received: 0 }] }).unified_order_status.partner_status).toBe("on_the_way")
    expect(incomingRow({ ...base, lines: [{ received: 2 }, { received: 0 }] }).unified_order_status.partner_status).toBe("partial")
    expect(incomingRow({ ...base, fully_received: true, lines: [{ received: 5 }] })).toMatchObject({
      order_kind: "incoming",
      link: "/orders/incoming/inv_1/receive",
      title: "From JYT · 1 item",
      unified_order_status: { partner_status: "received" },
    })
  })

  it("a design not ordered yet opens the design, with its picture", () => {
    expect(designDraftRow({ id: "d1", name: "Marlo top", created_at: "x" })).toMatchObject({
      order_kind: "design_draft",
      link: "/designs/d1",
      title: "Marlo top",
      unified_order_status: { partner_status: "not_ordered" },
      designs: [{ id: "d1", name: "Marlo top", thumbnail: "thumb.jpg" }],
    })
  })

  it("only designs with no run, on no order, and not closed are 'not ordered yet'", () => {
    const owned = [
      { id: "free", status: "Conceptual" },
      { id: "has_run", status: "Conceptual" },
      { id: "on_order", status: "Approved" },
      { id: "rejected", status: "Rejected" },
      { id: "superseded", status: "Superseded" },
    ]
    expect(
      unorderedDesigns(owned, new Set(["has_run"]), new Set(["on_order"])).map((d) => d.id)
    ).toEqual(["free"])
  })

  it("#3062: an order from a seller's own server shows the seller's order number", () => {
    const row = dropshipRow({
      order_id: "lmo_1",
      display_id: null,
      display_ref: "#42",
      seller_name: "Sila",
      status: "new",
      items: [{ quantity: 2 }],
    })
    expect(row).toMatchObject({
      id: "lmo_1",
      display_id: null,
      link: "/orders/ship-for-sellers/lmo_1",
      title: "For Sila · order #42 · 2 pieces",
    })
    expect(matchesQ(row, "#42")).toBe(true)
  })

  it("search matches title, number or id", () => {
    const row = dropshipRow({ order_id: "order_9", display_id: 77, seller_name: "Cici", items: [] })
    expect(matchesQ(row, "")).toBe(true)
    expect(matchesQ(row, "cici")).toBe(true)
    expect(matchesQ(row, "77")).toBe(true)
    expect(matchesQ(row, "nomatch")).toBe(false)
  })

  it("a chosen status or date filter leaves extra rows out; search and the hide-cancelled default do not", () => {
    expect(extrasApply(undefined)).toBe(true)
    expect(extrasApply({ q: "x" })).toBe(true)
    expect(extrasApply({ status: { $ne: "canceled" } })).toBe(true)
    expect(extrasApply({ status: "pending" })).toBe(false)
    expect(extrasApply({ status: ["canceled"] })).toBe(false)
    expect(extrasApply({ created_at: { $gte: "2026-01-01" } })).toBe(false)
  })
})
