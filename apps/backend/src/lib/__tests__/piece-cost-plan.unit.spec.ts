import { pickFabricMakers } from "../material-suppliers"
import { type PlanFabricInput, type PlanInput, type PlanMakerInput, pieceCostPlan } from "../piece-cost-plan"

/** What one piece costs. Invented names and figures. */
const terms = { fee_bps: 1000, gst_bps: 500 }
const fabric = (id: string, over: Partial<PlanFabricInput> = {}): PlanFabricInput => ({
  inventory_item_id: id, name: id, photo: null, unit: "Meter", per_piece: 2, in_piece: null, made_by: null, bought: null,
  offer: { from: "jyt", seller: "JYT", unit_price: 100, currency_code: "inr", available: 500 }, ...over,
})
const maker = (id: string, unit_price: number, over: Partial<PlanMakerInput> = {}): PlanMakerInput => ({
  response_id: id, request_id: "req", slot: "stitching#0", technique: "stitching", maker: { id: `m_${id}`, name: id }, kind: "firm",
  unit_price, setup_fee: 0, currency_code: "inr", for_quantity: 10, lead_time_days: 10, firm_until: null, ...over,
})
const plan = (over: Partial<PlanInput> = {}) =>
  pieceCostPlan({ pieces: 10, fabrics: [fabric("linen")], makers: [maker("a", 300)], own_work: null, ...terms, ...over })
const what = (p: ReturnType<typeof plan>) => p.missing.map((m) => m.what)

describe("one piece", () => {
  it("metres × price with JYT's fee and GST, plus the maker", () => {
    // 20 m × 100 = 2,000 + 200 + 110 = 2,310; + 3,000 making
    expect(plan()).toMatchObject({ total: 5310, per_piece: 531, complete: true, missing: [], currency_code: "inr" })
  })
  it("setup fees are spread over the pieces, on their own line", () => {
    expect(plan({ makers: [maker("a", 300, { setup_fee: 500 })] })).toMatchObject({ setup_fees: 500, setup_per_piece: 50, total: 5810, per_piece: 581 })
  })
  it("the smallest amount JYT hands out is paid whole", () => {
    const [f] = plan({ pieces: 1 }).fabrics
    expect(f).toMatchObject({ needed: 2, left_over: 1, buy: { quantity: 3, minimum: true, amount: 347 } })
  })
})

describe("fabrics are alternatives until ticked", () => {
  const two = [fabric("linen"), fabric("slub", { offer: { from: "jyt", seller: "JYT", unit_price: 200, currency_code: "inr", available: 500 } })]
  it("several unticked: none is counted, each says what a piece costs with it", () => {
    const p = plan({ fabrics: two })
    expect(p.fabrics.map((f) => f.counted)).toEqual([false, false])
    expect(what(p)).toEqual(["fabric_choice"])
    expect(p.total).toBe(3000)
    expect(p.fabrics.map((f) => f.instead?.per_piece)).toEqual([531, 762])
  })
  it("one ticked counts, the other is compared", () => {
    const p = plan({ fabrics: [{ ...two[0], in_piece: true }, two[1]] })
    expect(p.per_piece).toBe(531)
    expect(p.fabrics.map((f) => f.instead?.per_piece ?? null)).toEqual([null, 762])
  })
  it("two ticked are both in the piece, and nothing is swapped", () => {
    const p = plan({ fabrics: [...two.map((f) => ({ ...f, in_piece: true })), fabric("other")] })
    expect(p.total).toBe(2310 + 4620 + 3000)
    expect(p.fabrics[2].instead).toBeNull()
  })
  it("a lone fabric counts by itself, unless the producer said no", () => {
    expect(plan().fabrics[0].counted).toBe(true)
    expect(what(plan({ fabrics: [fabric("linen", { in_piece: false })] }))).toEqual(["fabric_choice"])
  })
  it("bought for the design means it is in the piece", () => {
    const p = plan({ fabrics: [fabric("linen", { bought: { quantity: 20, amount: 2310 } }), two[1]] })
    expect(p.fabrics.map((f) => f.counted)).toEqual([true, false])
    expect(p.fabrics[1].instead).toBeNull()
  })
})

describe("what is missing is said, never counted as 1 or 0", () => {
  it("no metres, no price, no pieces, no maker, no fabric", () => {
    const noMetres = plan({ fabrics: [fabric("linen", { per_piece: null })] })
    expect(noMetres).toMatchObject({ total: 3000, complete: false, missing: [{ what: "metres", name: "linen" }] })
    expect(noMetres.fabrics[0].amount).toBeNull()
    expect(what(plan({ fabrics: [fabric("linen", { per_piece: 0 })] }))).toEqual(["metres"])
    expect(what(plan({ fabrics: [fabric("linen", { offer: null })] }))).toEqual(["price"])
    expect(plan({ pieces: null })).toMatchObject({ total: null, per_piece: null, complete: false })
    expect(what(plan({ makers: [] }))).toEqual(["maker"])
    expect(what(plan({ fabrics: [] }))).toEqual(["fabric"])
    for (const pieces of [0, -3, NaN, 0.5]) expect(plan({ pieces }).total).toBeNull()
  })
  it("an alternative without metres has no figure to compare", () => {
    expect(plan({ fabrics: [fabric("a"), fabric("b", { per_piece: null })] }).fabrics[1].instead).toBeNull()
  })
  it("two currencies are never added", () => {
    const p = plan({ makers: [maker("a", 30, { currency_code: "aud" })] })
    expect(p).toMatchObject({ total: null, per_piece: null, complete: false })
    expect(what(p)).toContain("currency")
  })
})

describe("fabric already bought", () => {
  it("counts at what was asked for it, whatever the price is today", () => {
    const p = plan({ fabrics: [fabric("linen", { bought: { quantity: 20, amount: 1999 } })] })
    expect(p.fabrics[0]).toMatchObject({ amount: 1999, buy: null, left_over: 0 })
    expect(p.total).toBe(4999)
  })
  it("only the rest is priced; metres bought beyond the need are still paid for", () => {
    expect(plan({ fabrics: [fabric("linen", { bought: { quantity: 10, amount: 1155 } })] }).fabrics[0]).toMatchObject({ amount: 2310, buy: { quantity: 10 } })
    expect(plan({ fabrics: [fabric("linen", { bought: { quantity: 30, amount: 3465 } })] }).fabrics[0]).toMatchObject({ amount: 3465, left_over: 10 })
  })
  it("is counted even while the metres are not given, and the sum says it is incomplete", () => {
    expect(plan({ fabrics: [fabric("linen", { per_piece: null, bought: { quantity: 20, amount: 2310 } })] })).toMatchObject({ total: 5310, complete: false })
  })
})

describe("stock", () => {
  const at = (available: number, from: any = "jyt") => plan({ fabrics: [fabric("linen", { offer: { from, seller: "JYT", unit_price: 100, currency_code: "inr", available } })] }).fabrics[0]
  it("take what is there, ask JYT for what is not; the price is the same", () => {
    expect(at(20).buy).toMatchObject({ action: "take", in_stock: true, amount: 2310 })
    expect(at(19).buy).toMatchObject({ action: "ask", in_stock: false, amount: 2310 })
    expect(at(0, "jyt_ask").buy).toMatchObject({ action: "ask", amount: 2310 })
  })
  it("another partner's fabric: their price, no JYT fee, nothing to take from JYT", () => {
    expect(at(0, "partner").buy).toMatchObject({ amount: 2000, action: null })
  })
})

describe("whole packs", () => {
  const packed = (per_piece: number, available = 500, over: Partial<PlanFabricInput> = {}) =>
    plan({ fabrics: [fabric("linen", { per_piece, offer: { from: "jyt", seller: "JYT", unit_price: 100, currency_code: "inr", available, pack: { size: 12, discount_percent: 10 } }, ...over })] })
  it("beside the exact need, with what is left over and which is cheaper", () => {
    const [f] = packed(3).fabrics
    expect(f.buy).toMatchObject({ quantity: 30, amount: 3465, packs: 0 })
    expect(f.whole_packs).toEqual({ packs: 3, quantity: 36, left_over: 6, in_stock: true, amount: 3742, per_piece: 374.2, saves: -277 })
    expect(packed(3.5).fabrics[0].whole_packs).toMatchObject({ quantity: 36, saves: 301 })
  })
  it("the sum never takes the packs by itself", () => {
    expect(packed(3.5).total).toBe(4043 + 3000)
  })
  it("a need of exactly whole packs already pays the pack price", () => {
    expect(packed(3.6).fabrics[0]).toMatchObject({ whole_packs: null, buy: { packs: 3, amount: 3742 } })
  })
  it("packs not in stock are something to ask for", () => {
    expect(packed(3, 31).fabrics[0].whole_packs).toMatchObject({ in_stock: false, quantity: 36, amount: 3742 })
  })
})

describe("one maker per kind of work", () => {
  const pick = (makers: PlanMakerInput[], chosen_makers?: string[]) =>
    plan({ makers, chosen_makers }).work.flatMap((w) => w.makers.filter((m) => m.counted).map((m) => m.response_id))
  it("answers to the same ask are alternatives: the cheapest for these pieces", () => {
    const p = plan({ makers: [maker("a", 300), maker("b", 250), maker("c", 200, { setup_fee: 900 })] })
    expect(p.work).toHaveLength(1)
    expect(p.total).toBe(2310 + 2500)
    expect(pick([maker("a", 300), maker("b", 200, { setup_fee: 5000 })])).toEqual(["a"])
  })
  it("the producer's pick wins, and an accepted maker wins over everything", () => {
    expect(pick([maker("a", 300), maker("b", 250)], ["a"])).toEqual(["a"])
    expect(pick([maker("a", 300, { kind: "accepted" }), maker("b", 250)], ["b"])).toEqual(["a"])
  })
  it("a rate card only stands in while nobody has answered", () => {
    expect(pick([maker("card", 100, { kind: "estimate" }), maker("a", 300)])).toEqual(["a"])
    expect(pick([maker("card", 100, { kind: "estimate" })])).toEqual(["card"])
  })
  it("two kinds of work are both counted, and own work is a line beside a maker", () => {
    const p = plan({ makers: [maker("a", 300), maker("d", 50, { slot: "dyeing#0", technique: "dyeing" })], own_work: { per_piece: 20, currency_code: "inr" } })
    expect(p.total).toBe(2310 + 3000 + 500 + 200)
    expect(plan({ makers: [], own_work: { per_piece: 20, currency_code: "inr" } })).toMatchObject({ complete: true, total: 2510 })
  })
})

describe("who makes the fabric", () => {
  const order = (id: string, partner: string | null, over = {}) => ({ id, status: "Delivered", partner: partner ? { id: partner, name: partner } : null, ...over })
  const read = (...orders: any[]) => pickFabricMakers({ ordersByMaterial: { rm: orders.map((o) => o.id) }, orders, producerId: "me" }).rm?.name ?? null
  it("one partner on orders really placed", () => {
    expect(read(order("1", "Loom"), order("2", "Loom"))).toBe("Loom")
  })
  it("not known with two, or with only a draft, a cancelled or another buyer's order", () => {
    expect(read(order("1", "Loom"), order("2", "Weft"))).toBeNull()
    expect(read(order("1", "Loom", { status: "Pending" }))).toBeNull()
    expect(read(order("1", "Loom", { status: "Cancelled" }))).toBeNull()
    expect(read(order("1", "Loom", { status: null }))).toBeNull()
    expect(read(order("1", "Loom", { buyer_partner_id: "someone" }))).toBeNull()
    expect(read(order("1", "Loom", { buyer_partner_id: "me" }))).toBe("Loom")
    expect(read(order("1", null))).toBeNull()
  })
})
