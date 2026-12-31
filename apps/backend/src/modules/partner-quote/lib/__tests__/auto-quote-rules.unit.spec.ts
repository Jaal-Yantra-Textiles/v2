import { autoQuoteProblems, hasOwnWords, priceVersion } from "../auto-quote-rules"
import { optionMargin } from "../brief-margin"
import { linesFromBrief } from "../brief-quote-lines"

const est = (low: number, more: any = {}) => ({
  low, high: low, currency_code: "inr", unit: "piece", qty_per_piece: 1, setup_fee: null, lead_days: null, rate_confirmed: true, stale: false, ...more,
})
const maker = (id: string, estimate: any, rate: any = {}, more: any = {}) => ({
  id, partner: { name: id }, estimate, rate: estimate && { kind: "sell", tax_basis: "gst_exclusive", min_qty: null, max_qty: null, ...rate }, ...more,
})
const step = (id: string, part_id: string | null, choices: any[], more: any = {}) => ({
  id, label: id, part_id, selected_choice_id: null, hidden: false, optional: false, included: false, per_order: false, choices, ...more,
})
const PART = { unit_weight_grams: 120, hs_code: "6214", handmade_shawl: true }
const PARTS = [
  { id: "a", title: "Plain", quantity: 12, ...PART },
  { id: "b", title: "Custom", quantity: 7, ...PART },
]
const colours = { id: "q", key: "c", label: "Colours", kind: "colours", part_id: "a", must_add_up: true, required: true, options: ["Red #aa3344"], answer: [{ hex: "#aa3344", name: "Red", quantity: 12 }] }
const STEPS = [step("Weave", "a", [maker("Asha", est(1000))]), step("Weave small", "b", [maker("Asha", est(1500))])]
const view = (steps: any[] = STEPS, more: any = {}) => ({
  currency_code: "inr", fx: { base_currency: "inr" }, gst_rate: 5, delivery_included: true, price_version: "v1:inr", questions: [colours],
  options: [{ id: "o", title: "Two sizes", hidden: false, buyer_selected: true, parts: PARTS, steps }],
  ...more,
})
const SET = {
  auto_quote_with_notes: false, auto_quote_max_total: 30000, buyer_email: "buyer@example.com", destination_postal_code: "400001", seen_price_version: "v1:inr",
}
const why = (v: any = view(), more: any = {}) => autoQuoteProblems(v, linesFromBrief(v), { ...SET, ...more })

describe("may a quote send itself", () => {
  it("yes, when every rule holds, up to the limit with GST", () => {
    expect(why()).toEqual([])
    // 12 x 1,000 and 7 x 1,500, and 5% on top.
    expect(why(view(), { auto_quote_max_total: 23625 })).toEqual([])
    expect(why(view(), { auto_quote_max_total: 23624.99 })).toEqual(["The total is 23625 INR, above the highest total of 23624.99."])
    for (const none of [0, -1, "x", null]) expect(why(view(), { auto_quote_max_total: none })).toEqual(["The brief has no highest total for sending by itself."])
  })

  it("looks at every maker the price could come from", () => {
    const logo = (other: any, more: any = {}) => view([...STEPS, step("Logo", "a", [maker("Asha", est(10)), other], more)])
    expect(why(logo(maker("Ravi", est(10))))).toEqual([])
    expect(why(logo(maker("Ravi", est(10), { kind: null })))).toEqual(["Logo, Ravi: the rate is not marked as what we sell at."])
    expect(why(logo(maker("Ravi", est(10, { currency_code: "usd" }))))).toEqual(["Logo, Ravi: the price is in USD."])
    expect(why(logo(maker("Ravi", null)))).toEqual(["Logo: Ravi has given no price.", "Logo, Ravi: no price."])
    expect(why(logo(maker("Ravi", est(20))))).toEqual(["Plain, Logo: the price depends on the maker, and none is picked.", "Plain: fill in the price."])
    // Picked: the other maker no longer matters.
    expect(why(logo(maker("Ravi", null), { selected_choice_id: "Asha" }))).toEqual([])
  })

  it("does not ask about what is not in the order", () => {
    const bad = [maker("Ravi", null)]
    expect(why(view([...STEPS, step("Gift card", "a", bad, { optional: true }), step("Old", "a", bad, { hidden: true }), step("Gone", "hidden", bad)]))).toEqual([])
    expect(why(view([...STEPS, step("Gift card", "a", bad, { optional: true, included: true })]))).toContain("Gift card, Ravi: no price.")
  })

  it("reads a rate's quantity against the pieces it is for", () => {
    const from = (n: number, part: string | null, more: any = {}) => view([...STEPS, step("Box", part, [maker("Asha", est(10), { min_qty: n })], more)])
    expect(why(from(12, "a"))).toEqual([])
    expect(why(from(13, "a"))).toEqual(["Box, Asha: the rate is not for 12 pieces."])
    expect(why(from(19, null))).toEqual([])
    expect(why(from(20, null))).toEqual(["Box, Asha: the rate is not for 19 pieces."])
    // Once for the order: a number of pieces says nothing about it.
    expect(why(from(20, null, { per_order: true }))).toEqual([])
  })

  it("waits when staff changed the pieces after the colours were given, or a needed answer is not there", () => {
    const asked = (q: any) => view(STEPS, { questions: [{ ...colours, ...q }] })
    expect(why(asked({ answer: [{ hex: "#aa3344", name: "Red", quantity: 11 }] }))).toEqual(["Plain: the colours add up to 11 of 12 pieces"])
    expect(why(asked({ answer: null }))).toEqual(["Not answered: Colours"])
    expect(why(asked({ answer: null, required: false }))).toEqual(["Not answered: Colours"])
    expect(why(view(STEPS, { questions: [colours, { id: "f", key: "art", label: "Your logo", kind: "file", required: true, answer: null }] }))).toEqual(["Not answered: Your logo"])
  })

  it("waits when the buyer picked two styles, or a style nobody described in parts", () => {
    const one = view().options[0]
    expect(why({ ...view(), options: [one, { ...one, id: "p", parts: [], steps: [] }] })).toContain("The buyer picked more than one style.")
    expect(why({ ...view(), options: [{ ...one, parts: [] }], questions: [{ id: "n", key: "quantity", label: "How many?", kind: "number", answer: 5 }] })).toContain(
      "Two sizes: it has no parts, so the weight and HSN are not known."
    )
  })

  it("knows the buyer's own words from a pick", () => {
    const q = (kind: string, answer: any, options?: string[]) => hasOwnWords({ kind, answer, options })
    expect([q("text", "size L"), q("long_text", "x"), q("link", "https://example.com")]).toEqual([true, true, true])
    expect([q("choice", "Front"), q("choice", { value: "Front", note: "small" }), q("multi_choice", ["Front", { other: "Hem" }])]).toEqual([false, true, true])
    expect([q("colours", "navy please"), q("colours", [{ hex: "#112233", name: null }]), q("colours", [{ hex: "#112233", name: "like my scarf" }])]).toEqual([true, false, true])
    expect(q("colours", [{ hex: "#aa3344", name: "red" }], ["Red #aa3344"])).toBe(false)
    expect([q("number", 5), q("date", "2027-01-01"), q("boolean", true), q("file", [{ name: "a" }]), q("text", null), q("multi_choice", [])]).toEqual(Array(6).fill(false))
  })
})

describe("the prices a page showed", () => {
  const shown = (more: any = {}) => ({
    currency_code: "inr", gst_rate: 5, delivery_included: true,
    options: [{ id: "o", parts: [{ id: "a", title: "Plain", quantity: "12" }, { id: "b", title: "Custom", quantity: 7 }], steps: STEPS, ...more }],
  })
  it("read the same whatever order the rows come in and whatever the buyer picks", () => {
    const v = priceVersion(shown())
    expect(priceVersion(shown({ steps: [...STEPS].reverse().map((s) => ({ ...s, selected_choice_id: "Asha", included: true })) }))).toBe(v)
    expect(priceVersion({ ...shown(), gst_rate: 12 })).not.toBe(v)
    expect(priceVersion(shown({ steps: [STEPS[0], step("Weave small", "b", [maker("Asha", est(1500.01))])] }))).not.toBe(v)
    expect(priceVersion(shown({ steps: [STEPS[0], { ...STEPS[1], per_order: true }] }))).not.toBe(v)
    expect(priceVersion(shown({ parts: [{ id: "a", title: "Plain", quantity: 13 }, { id: "b", title: "Custom", quantity: 7 }] }))).not.toBe(v)
  })
})

describe("the margin", () => {
  const parts = PARTS.map((p) => ({ ...p, option_id: "o" }))
  const costs = (a: any, b: any) => [step("Weave", "a", [maker("Asha", est(1000), {}, { cost: a })]), step("Weave small", "b", [maker("Asha", est(1500), {}, { cost: b })])]
  const of = (steps: any[]) => optionMargin(steps, parts, { currency: "inr", quantity: null })
  it("is the price less what the makers ask, and says what is not known", () => {
    expect(of(costs(est(750), est(1350)))).toEqual({
      currency_code: "inr", cost_low: 18450, cost_high: 18450, margin_low: 4050, margin_high: 4050, percent_low: 18, percent_high: 18, missing: [],
    })
    expect(of(costs(est(750), null))!.missing).toEqual(["Custom: Weave small"])
    expect(of(costs(null, null))).toBeNull()
    // A loss is shown as one.
    expect(of(costs(est(1200), est(1500)))!.margin_low).toBe(-2400)
  })
})
