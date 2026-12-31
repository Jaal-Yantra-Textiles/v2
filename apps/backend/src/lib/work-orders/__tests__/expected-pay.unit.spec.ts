import { expectedPayForRun, sumExpectedPay, type PayDesign, type PayRun } from "../expected-pay"

const now = new Date("2026-06-01T00:00:00Z")
const ago = (days: number) => new Date(now.getTime() - days * 864e5)
const ME = "partner_me"

const open = (o: Partial<PayRun> = {}): PayRun => ({
  id: "run_open", status: "in_progress", run_type: "production", role: "stitching", quantity: 20,
  design_id: "d_kurta", partner_id: ME, partner_cost_estimate: null, cost_type: null, ...o,
})
let n = 0
const done = (o: Partial<PayRun> = {}): PayRun =>
  open({ id: `run_${++n}`, status: "completed", quantity: 10, partner_cost_estimate: 450, cost_type: "per_unit", completed_at: ago(10), ...o })
const rate = (o: any = {}) => ({
  id: "r1", partner_id: ME, technique: "stitching", unit: "piece", price_low: 300, price_high: null, setup_fee: null,
  currency_code: "inr", status: "confirmed", observed_at: ago(30), ...o,
})
const designs = new Map<string, PayDesign>([
  ["d_kurta", { id: "d_kurta", product_type: "kurta" }],
  ["d_kurta2", { id: "d_kurta2", product_type: "kurta" }],
  ["d_shirt", { id: "d_shirt", product_type: "shirt" }],
  ["d_rev", { id: "d_rev", product_type: "kurta", revised_from_id: "d_kurta" }],
  ["d_aud", { id: "d_aud", product_type: "kurta", cost_currency: "aud" }],
  ["d_blank", { id: "d_blank" }],
])
const pay = (o: any = {}) =>
  expectedPayForRun({ run: open(), partnerId: ME, history: [], rates: [], designs, rollups: new Set(), now, ...o })

describe("expected pay", () => {
  it("shows the agreed price as agreed, whole or per piece, and never an estimate beside it", () => {
    const history = [done()]
    expect(pay({ run: open({ partner_cost_estimate: 5000, cost_type: "total" }), history })).toMatchObject({
      kind: "agreed", basis: "agreed_price", amount: 5000, unit_amount: null,
    })
    expect(pay({ run: open({ partner_cost_estimate: 250, cost_type: "per_unit" }), history })).toMatchObject({
      kind: "agreed", amount: 5000, unit_amount: 250, basis_text: "Agreed: ₹250 a piece × 20 pieces",
    })
  })

  it("uses the maker's latest price for this design, or the version it was revised from", () => {
    const history = [done({ partner_cost_estimate: 400, completed_at: ago(90) }), done()]
    const want = {
      kind: "estimate", basis: "same_design", amount: 9000, unit_amount: 450, jobs: 1, currency_code: "inr",
      basis_text: "Your last price for this design: ₹450 a piece × 20 pieces",
    }
    expect(pay({ history })).toMatchObject(want)
    expect(pay({ run: open({ design_id: "d_rev" }), history })).toMatchObject(want)
    // A whole-job price is brought back to a piece first.
    expect(pay({ history: [done({ partner_cost_estimate: 4500, cost_type: "total" })] })).toMatchObject({ amount: 9000 })
  })

  it("needs three agreeing jobs of the same kind of garment and work", () => {
    const like = (price: number, o = {}) => done({ design_id: "d_kurta2", partner_cost_estimate: price, ...o })
    expect(pay({ history: [like(400), like(440), like(500)] })).toMatchObject({ basis: "similar_jobs", unit_amount: 440, jobs: 3 })
    expect(pay({ history: [like(400), like(440)] })).toBeNull()
    expect(pay({ history: [like(400), like(440), like(700)] })).toBeNull()
    expect(pay({ history: [like(400), like(440), like(450, { role: "embroidery" })] })).toBeNull()
    expect(pay({ history: [400, 410, 420].map((p) => done({ design_id: "d_shirt", partner_cost_estimate: p })) })).toBeNull()
    expect(pay({ run: open({ design_id: "d_blank" }), history: [1, 2, 3].map(() => done({ design_id: "d_blank2" })) })).toBeNull()
  })

  it("a rate given for another garment is not this job's price", () => {
    const rates = [rate({ price_low: 3900, sample_id: "s_jacket" }), rate({ price_low: 350, sample_id: "s_kurta" })]
    const rate_products = new Map([["s_jacket", "Jacket"], ["s_kurta", "Kurta"]])
    expect(pay({ rates, rate_products })).toMatchObject({ basis: "own_rate", amount: 7000 })
    expect(pay({ rates: rates.slice(0, 1), rate_products })).toBeNull()
  })

  it("falls back to the maker's own rate, as up to its top, only when it fits the job", () => {
    expect(pay({ rates: [rate({ price_high: 450, setup_fee: 500 })] })).toMatchObject({
      basis: "own_rate", amount: 9500, amount_max: null, amount_is_max: true,
      basis_text: "From your own rate: up to ₹450 a piece × 20 pieces + ₹500 set-up",
    })
    // A card with one price, or a top below its bottom, uses that one price.
    expect(pay({ rates: [rate()] })).toMatchObject({ amount: 6000, amount_is_max: true })
    expect(pay({ rates: [rate({ price_high: 100 })] })).toMatchObject({ amount: 6000 })
    for (const bad of [
      { partner_id: "partner_other" }, { status: "proposed" }, { unit: "metre" }, { unit: "set" }, { currency_code: "aud" },
      { min_qty: 21 }, { max_qty: 19 }, { price_low: 0 }, { observed_at: ago(400) }, { technique: "hand_embroidery" },
    ]) expect(pay({ rates: [rate(bad)] })).toBeNull()
    expect(pay({ run: open({ role: "Sampling" }), rates: [rate({ technique: "pattern_making" })] })).toBeNull()
    expect(pay({ run: open({ run_type: "sample" }), rates: [rate()] })).toBeNull()
  })

  it("never reads another partner's job, an old one, their own production or a sale-share job", () => {
    for (const bad of [
      { partner_id: "partner_other" }, { sub_partner_id: "partner_other" }, { status: "cancelled" }, { completed_at: ago(400) },
      { completed_at: null }, { run_type: "sample" }, { metadata: { source: "partner.self_serve" } },
      { metadata: { source: "order.fulfillment_created" } }, { partner_cost_estimate: 0 }, { role: "embroidery" },
    ]) expect(pay({ history: [done(bad)] })).toBeNull()
    const grouped = done()
    expect(pay({ history: [grouped], rollups: new Set([grouped.id]) })).toBeNull()
  })

  it("says nothing for a job that is not this partner's paid, open work", () => {
    const history = [done()]
    for (const bad of [
      { status: "cancelled" }, { status: "completed" }, { status: "awaiting_reassignment" }, { status: "draft" },
      { partner_id: "partner_other" }, { sub_partner_id: "partner_x" }, { quantity: 0 }, { quantity: null }, { quantity: -4 },
      { design_id: null }, { metadata: { source: "partner.self_serve" } }, { profit_share_percent: 20 },
    ]) expect(pay({ run: open(bad), history, rates: [rate()] })).toBeNull()
    expect(pay({ history, rollups: new Set(["run_open"]) })).toBeNull()
  })

  it("never mixes currencies: past prices count only in the job's own", () => {
    const aud = open({ design_id: "d_aud" })
    expect(pay({ run: aud, history: [done({ design_id: "d_aud", cost_currency: "inr" })] })).toBeNull()
    expect(pay({ run: aud, history: [done({ design_id: "d_aud" })] })).toMatchObject({ currency_code: "aud", amount: 9000 })
    expect(pay({ run: open({ cost_currency: "AUD", partner_cost_estimate: 90, cost_type: "total" }) })).toMatchObject({ currency_code: "aud" })
  })

  it("adds an order up only when every job has a figure in one currency", () => {
    const agreed = pay({ run: open({ partner_cost_estimate: 5000, cost_type: "total" }) })!
    const guess = pay({ rates: [rate({ price_high: 450 })] })!
    expect(sumExpectedPay([agreed, guess])).toMatchObject({ kind: "estimate", basis: "mixed", amount: 14000, amount_max: null, amount_is_max: true })
    const ranged = { ...agreed, kind: "estimate" as const, amount: 4000, amount_max: 5000 }
    expect(sumExpectedPay([agreed, ranged])).toMatchObject({ amount: 9000, amount_max: 10000, amount_is_max: false })
    expect(sumExpectedPay([ranged, guess])).toMatchObject({ amount: 14000, amount_max: null, amount_is_max: true })
    expect(sumExpectedPay([agreed, agreed])).toMatchObject({ kind: "agreed", amount: 10000, amount_max: null })
    expect(sumExpectedPay([agreed, null])).toBeNull()
    expect(sumExpectedPay([agreed, { ...guess, currency_code: "aud" }])).toBeNull()
    expect(sumExpectedPay([])).toBeNull()
  })

  it("shows what jobs like it paid only after the maker's own past, and before the rate card", () => {
    const paid = ["a", "b", "c"].flatMap((maker, i) =>
      [1, 2].map((k) => ({
        run_id: `${maker}${k}`, maker, unit: 400 + i * 20, quantity: 15, sample: false, technique: "stitching",
        product_type: "kurta", currency: "inr", completed_at: ago(60).getTime(),
      }))
    )
    const rates = [rate({ price_high: 900 })]
    const out = pay({ paid, rates })!
    expect(out).toMatchObject({
      kind: "estimate", basis: "platform_jobs", unit_amount: 400, unit_amount_max: 440, amount: 8000, amount_max: 8800, amount_is_max: false,
      basis_text: "Jobs like this usually paid ₹400 to ₹440 a piece", currency_code: "inr", jobs: null,
    })
    expect(pay({ paid, rates, history: [done()] })).toMatchObject({ basis: "same_design" })
    const own = [430, 440, 450].map((p) => done({ design_id: "d_kurta2", partner_cost_estimate: p }))
    expect(pay({ paid, rates, history: own })).toMatchObject({ basis: "similar_jobs" })
    expect(pay({ paid: paid.slice(2), rates })).toMatchObject({ basis: "own_rate" })
    // Asking with another quantity in the same band never gives a second equation.
    expect(pay({ run: open({ quantity: 6 }), paid })).toMatchObject({ unit_amount: 400, unit_amount_max: 440 })
    // Without a garment type nothing is "like this".
    expect(pay({ run: open({ design_id: "d_blank" }), paid })).toBeNull()
  })
})
