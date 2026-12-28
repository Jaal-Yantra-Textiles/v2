import { summarizeRunCost } from "../cost-summary"

const AT = new Date("2026-12-29T00:00:00Z")
const RATES = [
  { id: "lab", name: "Weaving", energy_type: "labor", rate_per_unit: 250, effective_from: "2025-04-01", region: "India - General", is_active: true },
  { id: "lab-od", name: "Odisha skilled", energy_type: "labor", rate_per_unit: 71.5, effective_from: "2026-10-01", region: "Odisha", is_active: true },
  { id: "el", name: "Electricity", energy_type: "energy_electricity", rate_per_unit: 9.5, effective_from: "2025-04-01", region: "India - General", is_active: true },
  { id: "el-mh", name: "Electricity MH", energy_type: "energy_electricity", rate_per_unit: 10.08, effective_from: "2025-04-01", region: "Maharashtra", is_active: true },
]
const BOM = [{ inventory_item_id: "iitem_1", planned_quantity: "1", consumed_quantity: "1", inventory_item: { raw_materials: { unit_cost: 3800 } } }]
const run = (o: Record<string, any> = {}) => ({ design_id: "d1", status: "completed", quantity: 1, produced_quantity: 1, cost_currency: "inr", ...o })
const sum = (i: Partial<Parameters<typeof summarizeRunCost>[0]>) =>
  summarizeRunCost({ run: run(), logs: [], rates: RATES, at: AT, ...i } as any)

describe("summarizeRunCost — unknown is not zero (#1965)", () => {
  it("the Flowy Skirt: energy + labour logged, material in the BOM but never logged", () => {
    const s = sum({
      run: run({ snapshot: { inventory_links: BOM } }),
      logs: [
        { consumption_type: "energy_electricity", quantity: 30, unit_cost: 9.5 },
        { consumption_type: "labor", quantity: 20, unit_cost: 250 },
      ],
    })
    expect(s.material.total).toBeNull()
    expect(s.material.expected).toBe(true)
    expect(s.unknown).toEqual(["material"])
    // The partial figure is still shown, under a name that says what it is…
    expect(s.grand_total).toBe(5285)
    expect(s.known_cost_per_unit).toBe(5285)
    // …but is NOT offered as the cost of a piece.
    expect(s.cost_per_unit).toBeNull()
  })

  it("material logged and priced: a whole figure", () => {
    const s = sum({
      run: run({ snapshot: { inventory_links: BOM } }),
      logs: [
        { consumption_type: "production", quantity: 1, unit_cost: 3800 },
        { consumption_type: "energy_electricity", quantity: 30, unit_cost: 9.5 },
        { consumption_type: "labor", quantity: 20, unit_cost: 250 },
      ],
    })
    expect(s.material.total).toBe(3800)
    expect(s.unknown).toEqual([])
    expect(s.cost_per_unit).toBe(9085)
    expect(s.known_cost_per_unit).toBe(9085)
  })

  it("one unpriced material line makes the material total unknown, not a floor", () => {
    const s = sum({
      logs: [
        { consumption_type: "production", quantity: 2, unit_cost: 100 },
        { consumption_type: "production", quantity: 3, unit_cost: null },
      ],
    })
    expect(s.material.total).toBeNull()
    expect(s.material.unpriced_lines).toBe(1)
    expect(s.material.items[1].line_total).toBeNull()
    expect(s.cost_per_unit).toBeNull()
    expect(s.known_cost_per_unit).toBeNull()
  })

  it("a line logged without a price takes its material's own cost, and says so", () => {
    const s = sum({
      materialCostByItem: new Map([["iitem_1", 300]]),
      logs: [
        { consumption_type: "production", quantity: 3, unit_cost: null, inventory_item_id: "iitem_1" },
        { consumption_type: "production", quantity: 1, unit_cost: 50, inventory_item_id: "iitem_1" },
      ],
    })
    expect(s.material.total).toBe(950)
    expect(s.material.items.map((i: any) => i.cost_source)).toEqual(["raw_material", "log"])
    expect(s.material.unpriced_lines).toBe(0)
    expect(s.cost_per_unit).toBe(950)
  })

  it("a material with no cost of its own (or a zero one) leaves the line unknown", () => {
    for (const listed of [new Map<string, number>(), new Map([["iitem_1", 0]])]) {
      const s = sum({
        materialCostByItem: listed,
        logs: [{ consumption_type: "production", quantity: 3, unit_cost: null, inventory_item_id: "iitem_1" }],
      })
      expect(s.material.total).toBeNull()
      expect(s.material.items[0].cost_source).toBe("none")
    }
  })

  it("a job priced by the maker with no material of ours: still costed, material flagged unknown", () => {
    const s = sum({ run: run({ quantity: 6, produced_quantity: 6, partner_cost_estimate: 4080, cost_type: "total" }) })
    expect(s.material.total).toBeNull()
    expect(s.material.expected).toBe(false)
    expect(s.unknown).toEqual(["material"])
    expect(s.cost_per_unit).toBe(680)
  })

  it("nothing recorded at all: every figure is null, none is zero-as-a-claim", () => {
    const s = sum({})
    expect(s.material.total).toBeNull()
    expect(s.grand_total).toBeNull()
    expect(s.cost_per_unit).toBeNull()
  })

  it("a material that genuinely cost nothing (unit cost 0) is known, and is 0", () => {
    const s = sum({ logs: [{ consumption_type: "production", quantity: 2, unit_cost: 0 }, { consumption_type: "labor", quantity: 1, unit_cost: 100 }] })
    expect(s.material.total).toBe(0)
    expect(s.unknown).toEqual([])
    expect(s.cost_per_unit).toBe(100)
  })
})

describe("summarizeRunCost — the rate follows where the work was done (#1975)", () => {
  const regions = new Map<string, string | null>([["sloc_od", "Odisha"], ["sloc_ks", "Jammu and Kashmir"]])

  it("labour with no location takes the default rate, not the newer state rate", () => {
    const s = sum({ logs: [{ consumption_type: "labor", quantity: 10 }] })
    expect(s.labor.total).toBe(2500)
    expect(s.labor.rate_per_hour).toBe(250)
    expect(s.labor.rate_region).toBeNull()
  })

  it("woven in Kashmir, stitched in Odisha: each log priced by its own state", () => {
    const s = sum({
      regionByLocation: regions,
      logs: [
        { consumption_type: "labor", quantity: 10, location_id: "sloc_ks" },
        { consumption_type: "labor", quantity: 10, location_id: "sloc_od" },
      ],
    })
    expect(s.labor.total).toBe(10 * 250 + 10 * 71.5)
    // Two rates were used, so no single hourly rate is claimed.
    expect(s.labor.rate_per_hour).toBeNull()
  })

  it("a log's own unit cost still beats every rate", () => {
    const s = sum({ regionByLocation: regions, logs: [{ consumption_type: "labor", quantity: 10, unit_cost: 40, location_id: "sloc_od" }] })
    expect(s.labor.total).toBe(400)
  })

  it("electricity: General by default, Maharashtra only for work located there", () => {
    const mh = new Map<string, string | null>([["sloc_mh", "Maharashtra"]])
    const s = sum({
      regionByLocation: mh,
      logs: [
        { consumption_type: "energy_electricity", quantity: 100 },
        { consumption_type: "energy_electricity", quantity: 100, location_id: "sloc_mh" },
      ],
    })
    expect(s.energy.total).toBeCloseTo(950 + 1008, 5)
    expect(s.energy.breakdown[0].rates_used.map((r: any) => r.region).sort()).toEqual(["Maharashtra", null].sort())
  })

  it("no rate and no unit cost: the hours are counted and cost nothing is NOT invented", () => {
    const s = sum({ rates: [], logs: [{ consumption_type: "labor", quantity: 5 }] })
    expect(s.labor.total).toBe(0)
    expect(s.labor.total_hours).toBe(5)
    expect(s.labor.rate_per_hour).toBeNull()
  })
})
