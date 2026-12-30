import { describe, expect, it } from "vitest"

import { buildPriceSave, pricesByCell } from "./variant-price-grid"

const plain = { id: "p_inr", amount: 1000, currency_code: "inr", rules: {} }
const bulk = { id: "p_inr_50", amount: 800, currency_code: "inr", min_quantity: 50, max_quantity: null, rules: {} }
const region = { id: "p_reg", amount: 30, currency_code: "eur", rules: { region_id: "reg_eu" } }
const group = { id: "p_group", amount: 900, currency_code: "inr", rules: { "customer.groups.id": "cg_1" } }
const all = [plain, bulk, region, group]
const values = (prices = all) => Object.fromEntries(Object.entries(pricesByCell(prices)).map(([k, p]) => [k, p.amount]))

describe("variant price grid", () => {
  it("🔴 a quantity or group price never takes the plain price's cell, whichever comes first", () => {
    expect(values()).toEqual({ inr: 1000, reg_eu: 30 })
    expect(values([...all].reverse())).toEqual({ inr: 1000, reg_eu: 30 })
  })

  it("🔴 saving one edit sends every price back, those without a cell unchanged", () => {
    const rows = buildPriceSave(all, { ...values(), inr: "1200,5" }, {})
    expect(rows).toEqual([
      { id: "p_inr", currency_code: "inr", amount: 1200.5 },
      { id: "p_reg", currency_code: "eur", amount: 30 },
      { id: "p_inr_50", currency_code: "inr", amount: 800 },
      { id: "p_group", currency_code: "inr", amount: 900 },
    ])
  })

  it("emptying a cell removes that price only", () => {
    expect(buildPriceSave(all, { ...values(), inr: "" }, {}).map((r) => r.id)).toEqual(["p_reg", "p_inr_50", "p_group"])
  })

  it("adds a new currency and a new region price", () => {
    expect(buildPriceSave([bulk], { inr: 5, reg_us: 7 }, { reg_us: "usd" })).toEqual([
      { currency_code: "inr", amount: 5 },
      { currency_code: "usd", amount: 7, rules: { region_id: "reg_us" } },
      { id: "p_inr_50", currency_code: "inr", amount: 800 },
    ])
  })

  it("copes with a variant that has no prices", () => {
    expect(buildPriceSave(undefined, undefined, {})).toEqual([])
  })
})
