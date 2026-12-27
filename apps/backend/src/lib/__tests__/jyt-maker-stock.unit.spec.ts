import { stockTargetOf } from "../jyt-maker-stock"
import { makerOrdersIncludedIn } from "../partner-bill-run"

const variant = (levels: string[], over: Record<string, unknown> = {}) => ({
  id: "v1",
  manage_inventory: true,
  inventory_items: [{ inventory_item_id: "iitem_1", inventory: { location_levels: levels.map((location_id) => ({ location_id })) } }],
  ...over,
})
const product = (variants: any[], id = "prod_1") => ({ id, title: "Quilt", variants })

describe("where bought stock goes (#3062)", () => {
  it("one product, one variant, one location: that is where", () => {
    expect(stockTargetOf([product([variant(["sloc_1"])])])).toEqual({
      ok: true,
      inventory_item_id: "iitem_1",
      location_id: "sloc_1",
      product_id: "prod_1",
    })
  })

  it("never guesses: no product, two products, sizes, two locations, uncounted stock", () => {
    const note = (products: any[]) => {
      const t = stockTargetOf(products)
      return t.ok ? "ADDED" : t.note
    }
    expect(note([])).toMatch(/No product here is marked/)
    expect(note([product([variant(["a"])]), product([variant(["a"])], "prod_2")])).toMatch(/2 products are marked/)
    expect(note([product([variant(["a"]), variant(["a"])])])).toMatch(/has 2 variants/)
    expect(note([product([])])).toMatch(/has 0 variants/)
    expect(note([product([variant(["a", "b"])])])).toMatch(/stocked in 2 locations/)
    expect(note([product([variant([])])])).toMatch(/stocked in 0 locations/)
    expect(note([product([variant(["a"], { manage_inventory: false })])])).toMatch(/does not count stock/)
    expect(note([product([variant(["a"], { inventory_items: [] })])])).toMatch(/no single stock item/)
  })
})

describe("included parcels are one count (#3062)", () => {
  const period = { start: new Date("2027-01-01T00:00:00Z"), end: new Date("2027-02-01T00:00:00Z") }
  it("counts the month's included maker orders, not cancelled ones or other months", () => {
    const row = (created_at: string, over: Record<string, unknown> = {}) => ({ courier_included: true, status: "shipped", created_at, ...over })
    expect(
      makerOrdersIncludedIn(
        [
          row("2027-01-05T00:00:00Z"),
          row("2027-01-31T23:59:59Z"),
          row("2027-02-01T00:00:00Z"),
          row("2026-12-31T23:59:59Z"),
          row("2027-01-10T00:00:00Z", { status: "canceled" }),
          row("2027-01-10T00:00:00Z", { courier_included: false }),
        ],
        period
      )
    ).toBe(2)
    expect(makerOrdersIncludedIn([], period)).toBe(0)
  })
})
