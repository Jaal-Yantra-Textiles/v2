jest.mock("../../api/partners/helpers", () => ({ getPartnerFromAuthContext: jest.fn() }))

import {
  ownedLocationIdsFrom,
  ownsLocation,
  pageFrom,
  presentItem,
  scopedLocationFilter,
} from "../partner-inventory-scope"

describe("partner inventory scope (#3062 slice 6)", () => {
  it("a partner's locations: linked + store default, minus pickup-only and JYT's core", () => {
    const ids = ownedLocationIdsFrom({
      linked: [
        { id: "sloc_wh", metadata: null },
        { id: "sloc_pickup", metadata: { partner_location_role: "pickup" } },
        { id: "sloc_jyt", metadata: null },
        null,
      ],
      storeDefaults: ["sloc_store", null, "sloc_wh"],
      core: ["sloc_jyt"],
    })
    expect(ids).toEqual(["sloc_store", "sloc_wh"])
  })

  it("list filters never widen past the partner's locations", () => {
    const scope = { locationIds: ["a", "b"], open: false }
    expect(scopedLocationFilter(scope, undefined)).toEqual(["a", "b"])
    expect(scopedLocationFilter(scope, "b")).toEqual(["b"])
    expect(scopedLocationFilter(scope, ["b", "zz"])).toEqual(["b"])
    expect(scopedLocationFilter(scope, "zz")).toEqual([])
    expect(ownsLocation(scope, "zz")).toBe(false)
    expect(ownsLocation(scope, null)).toBe(false)
  })

  it("a dedicated store is open: every location is the partner's", () => {
    const scope = { locationIds: null, open: true }
    expect(scopedLocationFilter(scope, undefined)).toBeNull()
    expect(scopedLocationFilter(scope, "x")).toEqual(["x"])
    expect(ownsLocation(scope, "anything")).toBe(true)
  })

  it("an item shows only the partner's levels, and totals from those", () => {
    const item = presentItem({ id: "iitem_1", stocked_quantity: null }, [
      { location_id: "a", stocked_quantity: 10, reserved_quantity: 3, incoming_quantity: 1 },
      { location_id: "b", stocked_quantity: 5, reserved_quantity: 0, incoming_quantity: 0 },
    ])
    expect(item).toMatchObject({ stocked_quantity: 15, reserved_quantity: 3, incoming_quantity: 1, available_quantity: 12 })
    expect(item.location_levels).toHaveLength(2)
  })

  it("paging: defaults, a cap, and a safe order field", () => {
    expect(pageFrom({})).toEqual({ limit: 20, offset: 0, order: { created_at: "DESC" } })
    expect(pageFrom({ limit: "999", offset: "5", order: "-title" })).toEqual({ limit: 200, offset: 5, order: { title: "DESC" } })
    expect(pageFrom({ order: "title; drop table x" }).order).toEqual({ created_at: "DESC" })
  })
})
