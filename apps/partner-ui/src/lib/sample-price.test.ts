import { describe, expect, it } from "vitest"

import type { SampleFabricLine, SamplePrice } from "../hooks/api/partner-estimate-requests"
import type { MakerSamplePrice } from "../hooks/api/partner-inquiries"
import { chosenPrice, startTicked, type FabricRow } from "./finished-price"
import { fabricGoesWithSample, makerSample, optionRange, priceFor, sampleLines, sampleRows, withoutPrice } from "./sample-price"

const rule = { maker_bps: 1000, jyt_bps: 1000, pattern_fee: 1000 }
const cloth = (over: Partial<SampleFabricLine> = {}): SampleFabricLine => ({
  inventory_item_id: "i1", name: "Plain cloth", metres_used: 2, metres_billed: 3, price_per_metre: 600, cost: 1800, fee: 180, gst: 99, amount: 2079,
  taken: false, line_id: null, location_id: "l1", earmark_id: null, at_maker: false, ...over,
})
const job = { making_amount: 400, maker_extra_amount: 220, pattern_amount: 1000, maker_amount: 1620, jyt_fee_amount: 40, jyt_fee_gst_amount: 2, rounding: 0, amount: 1662 }
const one: SamplePrice = { rule, fabric: [cloth()], fabric_not_priced: [], pattern_made_before: false, job, total: 3741, options: null }
const slub = cloth({ inventory_item_id: "i2", name: "Slub", cost: 2100, fee: 210, gst: 115.5, amount: 2426 })
const choice: SamplePrice = {
  ...one, fabric: [], job: null, total: null,
  options: [
    { ...one, inventory_item_id: "i1", name: "Plain cloth", picked: false },
    { ...one, fabric: [slub], total: 4088, inventory_item_id: "i2", name: "Slub", picked: false },
  ],
}
const row = (over: Partial<FabricRow>): FabricRow => ({
  key: "k", kind: "jyt_material", state: "unpaid", title: "x", seller: { id: null, name: "JYT" }, amount: 100, material_ids: [], purchase_ids: [], for_this_design: true, can_add: true, reason: null, ...over,
})

describe("a sample's price", () => {
  it("shows every line, and they add up to the total to the paisa", () => {
    const lines = sampleLines(one)
    expect(lines.map((l) => [l.key, l.amount])).toEqual([
      ["fabric", 1800], ["stitching", 400], ["maker_extra", 220], ["jyt_extra", 220], ["pattern", 1000], ["gst", 101],
    ])
    expect(lines[0]).toMatchObject({ values: { metres: 3, price: 600 }, metres_used: 2 })
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(one.total)
  })

  it("says the minimum once, and tells fabric that waits from fabric without a price", () => {
    const two = { ...one, fabric: [cloth({ metres_used: 6, taken: true }), cloth({ metres_used: 0 })] }
    expect(sampleLines(two).slice(0, 2).map((l) => l.metres_used)).toEqual([undefined, undefined])
    const w = { inventory_item_id: "i1", name: "Plain cloth", metres_needed: 2, metres_ready: 0, price_per_metre: 600, cost: 1800, wait_days: 25 }
    expect(withoutPrice({ fabric_not_priced: ["Plain cloth", "Slub"], fabric_waiting: [w] })).toEqual(["Slub"])
    expect(withoutPrice({ fabric_not_priced: ["Slub"] })).toEqual(["Slub"])
  })

  it("puts what was rounded on a line of its own", () => {
    const lines = sampleLines(choice.options![1])
    expect(lines[lines.length - 1]).toEqual({ key: "rounding", amount: 0.5 })
    expect(Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100).toBe(4088)
  })

  it("with a choice there is no price until one is picked, and never one for all", () => {
    expect(priceFor(choice, null)).toBeNull()
    expect(priceFor(choice, "i2")?.total).toBe(4088)
    expect(priceFor(one, null)?.total).toBe(3741)
    expect(optionRange({ sample_price: choice })).toEqual([3741, 4088])
    expect(optionRange({ sample_price: one })).toBeNull()
  })

  it("pays for the picked fabric and the work, with the deposit on the work only", () => {
    const rows = sampleRows([], choice, priceFor(choice, "i2"))
    const sum = chosenPrice({ making: job.amount, pieces: 1, rows, ticked: startTicked(rows) })
    expect(sum).toMatchObject({ fabric: 2426, total: 4088, deposit_now: 2426 + 831, balance: 831, ids: {} })
  })

  it("does not take fabric twice, nor bill fabric of a choice that was not picked", () => {
    const taken: SamplePrice = {
      ...choice,
      options: [{ ...choice.options![0], fabric: [cloth({ taken: true, line_id: "line1" })] }, choice.options![1]],
    }
    const rows = [row({ key: "a", material_ids: ["line1"], amount: 2079 }), row({ key: "b", kind: "purchase", purchase_ids: ["p1"] })]
    expect(sampleRows(rows, taken, priceFor(taken, "i1")).map((r) => r.key)).toEqual(["a", "b"])
    expect(sampleRows(rows, taken, priceFor(taken, "i2")).map((r) => r.key)).toEqual(["b", "take:i2"])
  })

  it("the maker gets their price, 10% of it and of the fabric, and the whole pattern", () => {
    const p: MakerSamplePrice = { extra_percent: 10, pattern_usual: 1000, pattern_made_before: false, extra_on_fabric: 120, your_price: null, your_extra: null, pattern: null, you_receive: null, options: null }
    expect(makerSample(p, { making: 400, pattern: 1000 })).toEqual({ making: 400, extra: 160, pattern: 1000, receive: 1560 })
    expect(makerSample({ ...p, pattern_made_before: true }, { making: 400, pattern: 1000 })).toMatchObject({ pattern: 0, receive: 560 })
    expect(makerSample(p, { making: 400, pattern: 0, option: { ...p, extra_on_fabric: 140 } })).toMatchObject({ extra: 180 })
  })
})

describe("JYT fabric taken now, paid with the sample", () => {
  const ask = (over: any = {}, estimate: any = {}): any => ({
    purpose: "sample", cancelled_at: null, after_request_id: null,
    facets: { materials: [{ name: "Plain cloth", source: "jyt", inventory_item_id: "i1" }] },
    estimates: [{ state: "firm", accepted_at: null, sample_price: one, ...estimate }],
    ...over,
  })

  it("while a sample of that fabric has a price to accept", () => {
    expect(fabricGoesWithSample([ask()], "i1")).toBe(true)
    expect(fabricGoesWithSample([ask({ fabric_pick: { picked_id: "i1" } })], "i1")).toBe(true)
  })

  it("not otherwise: then it has a bill of its own", () => {
    expect(fabricGoesWithSample([], "i1")).toBe(false)
    expect(fabricGoesWithSample([ask()], "i2")).toBe(false)
    for (const over of [{ purpose: "production" }, { cancelled_at: "2031-01-01" }, { after_request_id: "q0" }, { fabric_pick: { picked_id: "i2" } }]) {
      expect(fabricGoesWithSample([ask(over)], "i1")).toBe(false)
    }
    for (const e of [{ state: "awaiting" }, { state: "accepted", accepted_at: "2031-01-01" }]) expect(fabricGoesWithSample([ask({}, e)], "i1")).toBe(false)
  })
})
