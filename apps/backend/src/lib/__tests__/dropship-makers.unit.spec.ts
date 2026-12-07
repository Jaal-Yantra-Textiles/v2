import { courierCanCollect, makerRecord, makerTags, matchesMakerQuery } from "../dropship-makers"

describe("drop-ship maker directory rules", () => {
  it("lists only warehouses a courier can collect from", () => {
    const full = { address_1: "12 Bolpur Road", city: "Santiniketan", postal_code: "731235", phone: "+91900" }
    expect(courierCanCollect(full)).toBe(true)
    for (const k of ["address_1", "city", "postal_code", "phone"]) {
      expect(courierCanCollect({ ...full, [k]: "" })).toBe(false)
    }
    expect(courierCanCollect(null)).toBe(false)
  })

  it("tags: technique, material and product type, de-duplicated, capped", () => {
    expect(
      makerTags([
        { technique: "Kantha", material: "Cotton", product_type: "Quilt" },
        { technique: "kantha", material: "Silk" },
      ])
    ).toEqual(["Kantha", "Cotton", "Quilt", "Silk"])
    expect(makerTags([{ technique: "a", material: "b", product_type: "c" }, { technique: "d" }], 2)).toEqual(["a", "b"])
  })

  it("record: shipped parcels and mean days from order to pickup", () => {
    expect(
      makerRecord([
        { ordered_at: "2026-12-01T00:00:00Z", shipped_at: "2026-12-03T00:00:00Z" },
        { ordered_at: "2026-12-01T00:00:00Z", shipped_at: "2026-12-02T00:00:00Z" },
        { ordered_at: "2026-12-01T00:00:00Z", shipped_at: null },
        { ordered_at: "2026-12-01T00:00:00Z", shipped_at: "2026-12-09T00:00:00Z", canceled_at: "2026-12-10" },
      ])
    ).toEqual({ shipped: 2, avg_days_to_ship: 1.5 })
    expect(makerRecord([])).toEqual({ shipped: 0, avg_days_to_ship: null })
    expect(makerRecord([{ shipped_at: "2026-12-02" }])).toEqual({ shipped: 1, avg_days_to_ship: null })
  })

  it("search matches every word against name, place and craft", () => {
    const m = { name: "Bolpur Kantha Workshop", city: "Santiniketan", state: "West Bengal", tags: ["Kantha", "Cotton"] }
    expect(matchesMakerQuery(m, "")).toBe(true)
    expect(matchesMakerQuery(m, "kantha bengal")).toBe(true)
    expect(matchesMakerQuery(m, "SANTINIKETAN")).toBe(true)
    expect(matchesMakerQuery(m, "kantha silk")).toBe(false)
  })
})
