import { assertPurchaseAllowed } from "../create-partner-purchase"
import { isPlanFeatureOn } from "../../../lib/partner-plan-features"

const ok = {
  is_producer: true,
  buyer_partner_id: "p_buyer",
  buyer_location_id: "sloc_buyer",
  supplier: { id: "p_supplier", status: "active" },
  supplier_location_id: "sloc_supplier",
  lines: [{ inventory_item_id: "iitem_1", quantity: 10, price: 250 }],
  stocked_item_ids: new Set(["iitem_1"]),
}

describe("#2732 assertPurchaseAllowed", () => {
  it("allows a producer buying stocked material from an active supplier", () => {
    expect(assertPurchaseAllowed(ok)).toEqual({
      to_location_id: "sloc_buyer",
      from_location_id: "sloc_supplier",
    })
  })

  it("refuses a partner without the producer plan", () => {
    expect(() => assertPurchaseAllowed({ ...ok, is_producer: false })).toThrow(/producer plan/)
  })

  it("refuses buying from yourself", () => {
    expect(() =>
      assertPurchaseAllowed({ ...ok, supplier: { id: "p_buyer", status: "active" } })
    ).toThrow(/yourself/)
  })

  it("refuses a missing or inactive supplier", () => {
    expect(() => assertPurchaseAllowed({ ...ok, supplier: null })).toThrow(/not found/)
    expect(() =>
      assertPurchaseAllowed({ ...ok, supplier: { id: "p_supplier", status: "pending" } })
    ).toThrow(/not taking orders/)
  })

  it("refuses when either warehouse is unknown or they are the same", () => {
    expect(() => assertPurchaseAllowed({ ...ok, buyer_location_id: null })).toThrow(/your warehouse/)
    expect(() => assertPurchaseAllowed({ ...ok, supplier_location_id: null })).toThrow(/no warehouse/)
    expect(() =>
      assertPurchaseAllowed({ ...ok, supplier_location_id: "sloc_buyer" })
    ).toThrow(/same/)
  })

  it("refuses material the supplier does not stock, and duplicate lines", () => {
    expect(() =>
      assertPurchaseAllowed({ ...ok, stocked_item_ids: new Set<string>() })
    ).toThrow(/not stocked/)
    expect(() =>
      assertPurchaseAllowed({ ...ok, lines: [ok.lines[0], ok.lines[0]] })
    ).toThrow(/twice/)
  })
})

describe("#2732 isPlanFeatureOn", () => {
  it("is on only for a literal true", () => {
    expect(isPlanFeatureOn({ producer: true }, "producer")).toBe(true)
    expect(isPlanFeatureOn({ producer: "true" }, "producer")).toBe(false)
    expect(isPlanFeatureOn({ producer: 1 }, "producer")).toBe(false)
    expect(isPlanFeatureOn({}, "producer")).toBe(false)
    expect(isPlanFeatureOn(null, "producer")).toBe(false)
  })
})
