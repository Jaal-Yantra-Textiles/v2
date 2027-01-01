import { inMakersFabric, ownFabricProblem, replacedItems, withoutReplaced } from "../../../design_inquiry/lib/own-fabric-offer"
import { ownFabricView, partOfOwnFabric, priceOwnFabric } from "../own-fabric"
import { makerOwedForJob, makerOwedOnJob } from "../purchase-bill-job"
import { samplePriceOnJob } from "../sample-price"

/** Invented figures: a maker's fabric at 250 a metre, 1.7 m a piece. */
const priced = (pieces: number) => priceOwnFabric({ price_per_metre: 250, metres_per_piece: 1.7, pieces, gst_bps: 500 })
const own = (pieces: number) => ({ offer_id: "dinqfo_1", name: "Test twill", metres_per_piece: 1.7, ...priced(pieces) })

describe("a maker's own fabric on their job", () => {
  it("is billed for the metres it uses, with GST on top and nothing of JYT's", () => {
    expect(priced(2)).toEqual({ metres: 3.4, price_per_metre: 250, cost: 850, fee: 0, gst: 42.5, amount: 893, maker: 850 })
    // As a database float gives it back.
    expect(priceOwnFabric({ price_per_metre: 250, metres_per_piece: 1.7000000476837158, pieces: 60, gst_bps: 500 }).metres).toBe(102)
  })

  it("pays the maker all of its cost: JYT's share is on the work only", () => {
    const o = own(60) // 25,500 and 1,275 GST
    const job = { amount: 21000 + o.amount, commission_bps: 1500, own_fabric: o }
    expect(makerOwedOnJob(job, []).total).toBe(21000 * 0.85 + 25500)
    // Nothing changes for a job without one.
    expect(makerOwedForJob(21000, [], 1500)).toBe(17850)
    // Credits beyond the work come off the fabric, and never below nothing.
    expect(makerOwedForJob(100, [], 1500, o)).toBe(0)
  })

  it("leaves a sample's own lines as they were agreed", () => {
    const o = own(1)
    const work = { making_amount: 400, maker_extra_amount: 40, pattern_amount: 1000, jyt_fee_amount: 40, jyt_fee_gst_amount: 2 }
    const job: any = { ...work, amount: 1482 + o.amount, maker_amount: 1440 + o.maker, own_fabric: o }
    expect(samplePriceOnJob(job)).toMatchObject({ ...work, maker_amount: 1440, rounding: 0, amount: 1482 })
    expect(makerOwedOnJob(job, [])).toEqual({ total: 1440 + 425, fixed: 1000, pieces: 440 + 425 })
    expect(JSON.stringify(ownFabricView(job))).not.toMatch(/offer_id|"maker"/)
    expect(ownFabricView({})).toBeNull()
  })

  it("remakes part of the pieces with part of the fabric", () => {
    expect(partOfOwnFabric(own(60), 0.5)).toMatchObject({ metres: 51, cost: 12750, maker: 12750, amount: 13387.5 })
    expect(partOfOwnFabric(null, 0.5)).toBeNull()
  })
})

const jyt = { inventory_item_id: "iitem_a", name: "Plain", metres_per_piece: 2, source: "jyt" as const }
const lining = { inventory_item_id: "iitem_b", name: "Lining", metres_per_piece: 1, source: "jyt" as const }
const ask = (materials: any[], over: any = {}) => ({ kind: "estimate", fabric_mode: "all", picked_fabric_id: null as string | null, facets: { technique: "stitching", quantity: 1, materials }, ...over })

describe("in place of the request's fabric", () => {
  it("says which one it replaces, and is refused where it makes no sense", () => {
    expect(ownFabricProblem(ask([jyt, lining]), 1)).toBeNull()
    expect(ownFabricProblem(ask([]), null)).toBeNull()
    expect(ownFabricProblem(ask([jyt, lining], { fabric_mode: "pick_one" }), null)).toBeNull()
    expect(ownFabricProblem(ask([jyt, lining], { fabric_mode: "pick_one" }), 0)).toMatch(/would pick/)
    expect(ownFabricProblem(ask([jyt, lining]), null)).toMatch(/which of the materials/)
    expect(ownFabricProblem(ask([jyt]), 1)).toMatch(/not on this request/)
    expect(ownFabricProblem(ask([jyt], { fabric_mode: "each" }), 0)).toMatch(/each of their own/)
    expect(ownFabricProblem(ask([jyt], { after_inquiry_id: "dinq_1" }), 0)).toMatch(/another maker sends/)
    expect(ownFabricProblem(ask([jyt], { kind: "questions" }), 0)).toMatch(/request for a price/)
  })

  it("leaves the other materials in the price, and carries the maker's into the full order", () => {
    const both = ask([jyt, lining])
    expect(withoutReplaced(both, { replaces_option: 0 }).facets.materials).toEqual([lining])
    expect(replacedItems(both, { replaces_option: 0 })).toEqual(["iitem_a"])
    const choice = ask([jyt, lining], { fabric_mode: "pick_one", picked_fabric_id: "iitem_a" })
    expect(withoutReplaced(choice, { replaces_option: null })).toMatchObject({ fabric_mode: "all", picked_fabric_id: null, facets: { materials: [] } })
    expect(replacedItems(choice, { replaces_option: null })).toEqual(["iitem_a", "iitem_b"])

    const on = inMakersFabric(both, { name: "Test twill", metres_per_piece: 1.7, replaces_option: 0 })
    expect(on.inquiry.facets!.materials).toEqual([{ inventory_item_id: null, name: "Test twill", metres_per_piece: 1.7, source: "maker" }, lining])
    // From there on it is the maker's own that is replaced by itself, and JYT's lining stays on the bill.
    expect(replacedItems(on.inquiry, { replaces_option: on.option })).toEqual([])
  })
})
