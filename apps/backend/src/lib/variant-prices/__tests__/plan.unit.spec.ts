import { conversionSources, planVariantPrices, type ExistingPrice } from "../plan"

const row = (id: string, currency_code: string, amount: number, extra: Partial<ExistingPrice> = {}): ExistingPrice => ({ id, currency_code, amount, ...extra })
const from = (base_currency: string, base_amount: number, id = "m") => ({ fx_price_meta: { id, base_currency, base_amount } })

describe("planVariantPrices", () => {
  it("🔴 changes only the currency named; every other price is kept", () => {
    const plan = planVariantPrices([row("a", "inr", 1000), row("b", "eur", 50)], [{ currency_code: "INR", amount: 1200 }])
    expect(plan.update).toEqual([{ id: "a", currency_code: "inr", from: 1000, to: 1200, clear_meta_id: null }])
    expect(plan.kept).toEqual([{ currency_code: "eur", amount: 50, converted: false }])
    expect(plan.add).toEqual([])
  })

  it("adds a first price to a variant that has none", () => {
    expect(planVariantPrices([], [{ currency_code: "inr", amount: 10 }]).add).toEqual([{ currency_code: "inr", amount: 10 }])
  })

  it("says which converted prices will follow, and which will not", () => {
    const plan = planVariantPrices(
      [row("a", "inr", 1000), row("b", "usd", 12, from("inr", 1000)), row("c", "gbp", 9, from("eur", 50))],
      [{ currency_code: "inr", amount: 2000 }]
    )
    expect(plan.will_reconvert).toEqual(["usd"])
    expect(plan.kept).toEqual([{ currency_code: "gbp", amount: 9, converted: true }])
  })

  it("makes a converted price a set one, even at the same amount", () => {
    const rows = [row("b", "usd", 12, from("inr", 1000, "meta1"))]
    expect(planVariantPrices(rows, [{ currency_code: "usd", amount: 12 }]).update).toEqual([
      { id: "b", currency_code: "usd", from: 12, to: 12, clear_meta_id: "meta1" },
    ])
  })

  it("never touches bulk steps, rule prices or price lists", () => {
    const rows = [row("t", "inr", 800, { min_quantity: "50" }), row("r", "inr", 900, { rules_count: 1 }), row("l", "inr", 700, { price_list_id: "pl" })]
    const plan = planVariantPrices(rows, [{ currency_code: "inr", amount: 1000 }])
    expect(plan).toEqual({ update: [], add: [{ currency_code: "inr", amount: 1000 }], unchanged: [], will_reconvert: [], kept: [] })
  })

  it("refuses when it cannot tell which price is meant", () => {
    expect(() => planVariantPrices([row("a", "inr", 1), row("b", "inr", 2)], [{ currency_code: "inr", amount: 3 }])).toThrow(/2 plain inr prices/)
    expect(() => planVariantPrices([], [{ currency_code: "inr", amount: 3 }, { currency_code: "INR", amount: 4 }])).toThrow(/given twice/)
  })
})

describe("conversionSources", () => {
  const rows = [{ id: "a", currency_code: "inr" }, { id: "b", currency_code: "usd" }]
  it("gives the job one source, so two cannot add the same missing currency", () => {
    expect(conversionSources(rows, [])).toEqual(["a"])
  })
  it("gives it the price the converted ones follow", () => {
    expect(conversionSources(rows, [row("c", "eur", 9, from("usd", 10))])).toEqual(["b"])
  })
})
