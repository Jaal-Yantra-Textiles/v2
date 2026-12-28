import { isDefaultRegion, pickEnergyRates } from "../energy-rate-pick"

const AT = new Date("2026-12-29T00:00:00Z")
const rate = (o: Record<string, any>) => ({
  energy_type: "labor",
  rate_per_unit: 250,
  effective_from: "2025-04-01T00:00:00Z",
  effective_to: null,
  region: null,
  is_active: true,
  ...o,
})

describe("pickEnergyRates (#1975)", () => {
  it("a state's rate never becomes the platform rate, however recent", () => {
    const rates = [
      rate({ id: "general", region: "India - General", rate_per_unit: 250 }),
      rate({ id: "odisha", region: "Odisha", rate_per_unit: 71.5, effective_from: "2026-10-01T00:00:00Z" }),
    ]
    expect(pickEnergyRates(rates, { at: AT }).get("labor")).toMatchObject({
      id: "general",
      rate_per_unit: 250,
      matched: "default",
      region: null,
    })
  })

  it("work in that state gets the state's rate", () => {
    const rates = [
      rate({ id: "general", region: null }),
      rate({ id: "odisha", region: "Odisha", rate_per_unit: 71.5 }),
    ]
    expect(pickEnergyRates(rates, { region: " odisha ", at: AT }).get("labor")).toMatchObject({
      id: "odisha",
      rate_per_unit: 71.5,
      matched: "region",
      region: "Odisha",
    })
  })

  it("a state with no rate of its own falls back to the default", () => {
    const rates = [rate({ id: "general" }), rate({ id: "mh", region: "Maharashtra", rate_per_unit: 300 })]
    expect(pickEnergyRates(rates, { region: "Kashmir", at: AT }).get("labor")?.id).toBe("general")
  })

  it("only regional rates and no region asked: no rate, not somebody else's", () => {
    const rates = [rate({ id: "mh", region: "Maharashtra" })]
    expect(pickEnergyRates(rates, { at: AT }).has("labor")).toBe(false)
  })

  it("the live prod pair: General 9.50 beats Maharashtra 10.08 whatever the row order", () => {
    const general = rate({ id: "g", energy_type: "energy_electricity", region: "India - General", rate_per_unit: 9.5 })
    const mh = rate({ id: "m", energy_type: "energy_electricity", region: "Maharashtra", rate_per_unit: 10.08 })
    for (const rows of [[general, mh], [mh, general]]) {
      expect(pickEnergyRates(rows, { at: AT }).get("energy_electricity")?.rate_per_unit).toBe(9.5)
    }
  })

  it("within a tier the latest started rate wins; future and ended rates price nothing", () => {
    const rates = [
      rate({ id: "old", rate_per_unit: 200 }),
      rate({ id: "new", rate_per_unit: 260, effective_from: "2026-06-01T00:00:00Z" }),
      rate({ id: "future", rate_per_unit: 999, effective_from: "2027-06-01T00:00:00Z" }),
      rate({ id: "ended", rate_per_unit: 888, effective_from: "2026-09-01T00:00:00Z", effective_to: "2026-10-01T00:00:00Z" }),
    ]
    expect(pickEnergyRates(rates, { at: AT }).get("labor")?.id).toBe("new")
  })

  it("two default rates with the same start: the pick does not depend on row order", () => {
    const a = rate({ id: "a", rate_per_unit: 1 })
    const b = rate({ id: "b", rate_per_unit: 2 })
    expect(pickEnergyRates([a, b], { at: AT }).get("labor")?.id).toBe("a")
    expect(pickEnergyRates([b, a], { at: AT }).get("labor")?.id).toBe("a")
  })

  it("ignores inactive rows, rows with no type, and unreadable prices", () => {
    const rates = [
      rate({ id: "off", is_active: false }),
      rate({ id: "nan", rate_per_unit: "abc" }),
      rate({ id: "neg", rate_per_unit: -5 }),
      { rate_per_unit: 9 } as any,
    ]
    expect(pickEnergyRates(rates, { at: AT }).size).toBe(0)
    expect(pickEnergyRates(null, { at: AT }).size).toBe(0)
  })

  it("isDefaultRegion: blank and 'General' are defaults; a state is not", () => {
    expect(isDefaultRegion(null)).toBe(true)
    expect(isDefaultRegion("  ")).toBe(true)
    expect(isDefaultRegion("India - General")).toBe(true)
    expect(isDefaultRegion("Odisha")).toBe(false)
    // A place whose name merely contains the letters is still a place.
    expect(isDefaultRegion("Generalganj")).toBe(false)
  })
})
