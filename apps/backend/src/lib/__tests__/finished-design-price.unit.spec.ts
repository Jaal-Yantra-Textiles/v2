import type { DesignFabric } from "../../modules/inventory_orders/lib/clubbed-bill"
import { quoteFinishedDesign } from "../finished-design-price"

const fabric = (over: Partial<DesignFabric>): DesignFabric => ({
  key: "jyt:1", kind: "jyt_material", state: "unpaid", title: "Mulmul", seller: { id: null, name: "JYT" }, amount: 5775,
  bill_id: "b1", material_ids: ["1"], purchase_ids: [], maker: null, for_this_design: true, ...over,
})
const estimate = { response_id: "r", request_id: "q", maker: { id: "mk", name: "Neem Stitch" }, quantity: 10, total: 8000 }

describe("quoteFinishedDesign", () => {
  it("adds the design's unpaid fabric to the making and says what is due now", () => {
    const q = quoteFinishedDesign(estimate, [fabric({}), fabric({ key: "bill:2", kind: "purchase", amount: 1225, seller: { id: "wv", name: "W" } })], true)
    expect(q).toMatchObject({ making: 8000, fabric_total: 7000, finished_total: 15000, per_piece: 1500, to_pay: 15000, deposit: { pct: 50, due_now: 11000, balance: 4000 } })
  })

  it("shows paid fabric in the finished price but never charges it again", () => {
    const q = quoteFinishedDesign(estimate, [fabric({ state: "paid", amount: 2000 }), fabric({ key: "x", state: "on_account", amount: 1000 })], true)
    expect(q).toMatchObject({ fabric_total: 0, fabric_elsewhere: 3000, finished_total: 11000, per_piece: 1100, to_pay: 8000 })
    expect(q.fabric.every((f) => !f.can_add && f.reason)).toBe(true)
  })

  it("offers a purchase nothing ties to this design, without counting it", () => {
    const q = quoteFinishedDesign(estimate, [fabric({ key: "p", kind: "purchase", for_this_design: false })], true)
    expect(q.fabric).toEqual([{ key: "p", can_add: true, reason: null }])
    expect(q).toMatchObject({ finished_total: 8000, to_pay: 8000 })
  })

  it("a later stage is the work only", () => {
    const q = quoteFinishedDesign(estimate, [fabric({})], false)
    expect(q).toMatchObject({ first_stage: false, fabric: [], finished_total: 8000, deposit: { due_now: 4000 } })
  })
})
