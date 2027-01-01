import {
  chooseOrderShipFrom,
  dropshipProfileName,
  isDropshipPoint,
  pickDropshipPoint,
  pickDropshipProfile,
  readDropshipState,
} from "../dropship"

describe("#2745 drop-ship from a supplier", () => {
  describe("chooseOrderShipFrom (where the label is booked from)", () => {
    const own = "sloc_own"
    it("every line drop-shipped from one point → the supplier's point (order #5024)", () => {
      expect(
        chooseOrderShipFrom({ own_location_id: own, existing_fulfillment_location_id: null, line_points: ["sloc_point"] })
      ).toEqual({ location_id: "sloc_point", source: "dropship" })
    })
    it("no drop-ship line → the partner's own warehouse", () => {
      expect(
        chooseOrderShipFrom({ own_location_id: own, existing_fulfillment_location_id: null, line_points: [null, null] })
      ).toEqual({ location_id: own, source: "own" })
    })
    it("an existing fulfilment decides, so the label matches where the stock moved", () => {
      expect(
        chooseOrderShipFrom({ own_location_id: own, existing_fulfillment_location_id: "sloc_point", line_points: [null] })
      ).toEqual({ location_id: "sloc_point", source: "fulfillment" })
    })
    it("a mixed order is refused: one label cannot come from two places", () => {
      const out = chooseOrderShipFrom({
        own_location_id: own,
        existing_fulfillment_location_id: null,
        line_points: ["sloc_point", null],
      })
      expect("error" in out && out.error).toMatch(/more than one place/)
      const two = chooseOrderShipFrom({ own_location_id: own, existing_fulfillment_location_id: null, line_points: ["a", "b"] })
      expect("error" in two).toBe(true)
    })
    it("own goods with no own warehouse → the actionable 400, never a supplier's address", () => {
      const out = chooseOrderShipFrom({ own_location_id: null, existing_fulfillment_location_id: null, line_points: [null] })
      expect("error" in out && out.error).toMatch(/No stock location/)
    })
  })

  it("finds the supplier's profile and point, not another supplier's", () => {
    const profiles = [
      { id: "sp_partner", type: "custom", metadata: null },
      { id: "sp_other", type: "dropship", metadata: { supplier_partner_id: "B" } },
      { id: "sp_woven", type: "dropship", metadata: { supplier_partner_id: "A" } },
    ]
    expect(pickDropshipProfile(profiles, "A")?.id).toBe("sp_woven")
    expect(pickDropshipProfile(profiles, "C")).toBeNull()

    const locations = [
      { id: "sloc_home", metadata: null },
      { id: "sloc_b", metadata: { dropship_supplier_partner_id: "B" } },
      { id: "sloc_a2", created_at: "2026-12-04", metadata: { dropship_supplier_partner_id: "A" } },
      { id: "sloc_a1", created_at: "2026-12-03", metadata: { dropship_supplier_partner_id: "A" } },
    ]
    expect(pickDropshipPoint(locations, "A")?.id).toBe("sloc_a1")
    expect(isDropshipPoint(locations[0])).toBe(false)
    expect(isDropshipPoint(locations[1])).toBe(true)
  })

  it("profile names stay unique across two suppliers with the same name", () => {
    expect(dropshipProfileName("Studio", "01ABCDEF123456")).toBe("Drop-ship · Studio (123456)")
  })

  it("reads the drop-ship state only when it is complete; a cleared one is off", () => {
    expect(readDropshipState({ dropship: { supplier_partner_id: "A", location_id: "sloc" } })).not.toBeNull()
    expect(readDropshipState({ dropship: null })).toBeNull()
    expect(readDropshipState({ dropship: { supplier_partner_id: "A" } })).toBeNull()
    expect(readDropshipState(null)).toBeNull()
  })
})

import { filterOptionsForDropship } from "../dropship-checkout-options"

describe("#2745 checkout lists only options that can ship the cart", () => {
  const own = { id: "so_own", shipping_profile_id: "sp_partner" }
  const maker = { id: "so_maker", shipping_profile_id: "sp_drop" }
  const drop = new Set(["sp_drop"])

  it("a drop-ship-only cart hides the store's own option (would fail at payment)", () => {
    expect(filterOptionsForDropship([own, maker], ["sp_drop"], drop)).toEqual([maker])
  })
  it("the store's own items hide the maker's option", () => {
    expect(filterOptionsForDropship([own, maker], ["sp_partner"], drop)).toEqual([own])
  })
  it("a mixed cart keeps both (one per part)", () => {
    expect(filterOptionsForDropship([own, maker], ["sp_partner", "sp_drop"], drop)).toEqual([own, maker])
  })
  it("no drop-ship option in the list → untouched, so other stores never change", () => {
    const other = { id: "so_x", shipping_profile_id: "sp_other" }
    expect(filterOptionsForDropship([own, other], ["sp_partner"], drop)).toEqual([own, other])
  })
  it("an unreadable cart keeps everything rather than hiding all options", () => {
    expect(filterOptionsForDropship([own, maker], [], drop)).toEqual([own, maker])
  })
})
