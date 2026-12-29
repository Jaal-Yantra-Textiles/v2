import { describe, expect, it } from "vitest"

import { chosenPrice, type DesignFabric, fabricRows, type FinishedQuote, startTicked } from "./finished-price"

const f = (key: string, amount: number, over: Partial<DesignFabric> = {}): DesignFabric => ({
  key,
  kind: "purchase",
  state: "unpaid",
  title: key,
  seller: { id: "p", name: "Loomhouse" },
  amount,
  material_ids: [],
  purchase_ids: [`o_${key}`],
  for_this_design: true,
  ...over,
})
const quote = (over: Partial<FinishedQuote> = {}): FinishedQuote => ({
  response_id: "r",
  request_id: "q",
  quantity: 40,
  making: 8000,
  first_stage: true,
  fabric: [],
  fabric_total: 0,
  fabric_elsewhere: 0,
  finished_total: 8000,
  per_piece: 200,
  ...over,
})
const fabric = [
  f("paid", 2000, { state: "paid" }),
  f("loose", 900, { for_this_design: false }),
  f("silk", 4800),
  f("mulmul", 5775, { kind: "jyt_material", material_ids: ["m1"], purchase_ids: [] }),
]
const q = quote({
  fabric: fabric.map((x) => ({ key: x.key, can_add: x.state === "unpaid", reason: x.state === "unpaid" ? null : "paid" })),
})

describe("finished price", () => {
  it("ticks this design's unpaid fabric, never the loose purchase or what is paid", () => {
    const rows = fabricRows(q, fabric)
    expect(rows.map((r) => r.key)).toEqual(["silk", "mulmul", "loose", "paid"])
    expect(startTicked(rows)).toEqual(["silk", "mulmul"])
  })

  it("deposit is all of the fabric and half of the making; paid fabric is in the piece price, not in what is asked", () => {
    const rows = fabricRows(q, fabric)
    const p = chosenPrice({ making: 8000, pieces: 40, rows, ticked: startTicked(rows) })
    expect(p).toMatchObject({ total: 18575, deposit_now: 14575, balance: 4000, elsewhere: 2000, per_piece: 514.38 })
    expect(p.ids).toEqual({ jyt_material_line_ids: ["m1"], purchase_ids: ["o_silk"] })
  })

  it("nothing ticked is the making alone, and sends no fabric", () => {
    const p = chosenPrice({ making: 8000, pieces: 40, rows: fabricRows(q, [fabric[2]]), ticked: [] })
    expect(p).toMatchObject({ total: 8000, deposit_now: 4000, balance: 4000, per_piece: 200, ids: {} })
  })

  it("something that cannot be added is never sent, even if ticked", () => {
    const p = chosenPrice({ making: 8000, pieces: 40, rows: fabricRows(q, fabric), ticked: ["paid"] })
    expect(p).toMatchObject({ total: 8000, ids: {} })
  })

  it("a later stage, or no quote, has no fabric; odd rupees round once", () => {
    expect(fabricRows(quote({ ...q, first_stage: false }), fabric)).toEqual([])
    expect(fabricRows(undefined, fabric)).toEqual([])
    expect(chosenPrice({ making: 999.99, pieces: 3, rows: [], ticked: [] })).toMatchObject({ total: 1000, deposit_now: 500, balance: 500, per_piece: 333.33 })
    expect(chosenPrice({ making: 999, pieces: null, rows: [], ticked: [] })).toMatchObject({ deposit_now: 500, balance: 499, per_piece: null })
  })
})
