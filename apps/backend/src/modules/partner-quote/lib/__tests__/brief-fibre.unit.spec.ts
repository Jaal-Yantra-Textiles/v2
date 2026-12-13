import { fibreView, perKg } from "../brief-fibre"

describe("brief fibre", () => {
  const yarn = {
    id: "rm_1",
    name: "Pashmina yarn, mill spun",
    composition: "100% pashmina",
    unit_cost: 18720,
    unit_of_measure: "Kilogram",
    cost_currency: "INR",
    metadata: { rate_source: "IndiaMART listing, Jammu" },
    updated_at: "2026-12-13T00:00:00.000Z",
  }

  it("turns a per-kg rate and grams into the fibre cost of one piece", () => {
    expect(fibreView(yarn, 115)).toEqual({
      material_id: "rm_1",
      name: "Pashmina yarn, mill spun",
      composition: "100% pashmina",
      per_kg: 18720,
      currency_code: "inr",
      grams: 115,
      cost: 2152.8,
      as_of: "2026-12-13T00:00:00.000Z",
      source: "IndiaMART listing, Jammu",
    })
  })

  it("reads a per-gram rate as per kg", () => {
    expect(perKg(18.72, "Gram")).toBe(18720)
  })

  it("names the fibre but gives no money when the material is not priced by weight", () => {
    const f = fibreView({ ...yarn, unit_of_measure: "Meter" }, 115)
    expect(f).toMatchObject({ name: "Pashmina yarn, mill spun", per_kg: null, cost: null })
  })

  it("shows nothing without a material or grams", () => {
    expect(fibreView(null, 115)).toBeNull()
    expect(fibreView(yarn, null)).toBeNull()
    expect(fibreView(yarn, 0)).toBeNull()
  })

  it("treats a zero cost as a price, not as missing", () => {
    expect(fibreView({ ...yarn, unit_cost: 0 }, 100)).toMatchObject({ per_kg: 0, cost: 0 })
  })
})
