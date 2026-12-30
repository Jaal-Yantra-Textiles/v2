import { questionProblem, validateBriefAnswer } from "../brief-answers"
import { askedQuestions, buildBriefOrder, colourProblems, estimateFromOrder, partQuantity, pieceCount, type OrderStep } from "../brief-parts"

const est = (low: number, more: any = {}) => ({
  low,
  high: low,
  currency_code: "inr",
  unit: "piece",
  qty_per_piece: 1,
  setup_fee: null,
  lead_days: null,
  rate_confirmed: true,
  stale: false,
  ...more,
})
const step = (id: string, part_id: string | null, estimates: any[], more: Partial<OrderStep> = {}): OrderStep => ({
  id,
  label: id,
  part_id,
  selected_choice_id: null,
  choices: estimates.map((e, i) => ({ id: `${id}-${i}`, estimate: e })),
  ...more,
})
const A = { id: "a", option_id: "o", title: "Plain", quantity: 20 }
const B = { id: "b", option_id: "o", title: "Custom", quantity: 3 }
const inr = { currency: "inr" }

describe("an order made of parts", () => {
  it("adds up each part, the lines for every piece, the lines charged once, and GST", () => {
    const order = buildBriefOrder(
      [
        step("weave", "a", [est(1000)]),
        step("logo", "a", [est(0)]),
        step("weave3", "b", [est(1500)]),
        step("box", null, [est(10)]),
        step("setup", null, [est(400)], { per_order: true }),
      ],
      [A, B],
      { ...inr, gstRate: 5 }
    )
    expect(order.parts.map((p) => [p.quantity, p.total_low, p.complete])).toEqual([[20, 20000, true], [3, 4500, true]])
    expect(order.parts[0].lines.map((l) => [l.state, l.total_low])).toEqual([["priced", 20000], ["included", 0]])
    expect(order.lines.map((l) => [l.charge, l.quantity, l.total_low])).toEqual([["piece", 23, 230], ["once", 1, 400]])
    expect(order).toMatchObject({ quantity: 23, subtotal_low: 25130, gst_low: 1256.5, total_low: 26386.5, complete: true, pending: [] })
    expect(estimateFromOrder(order)).toMatchObject({
      per_piece_low: 1010, per_piece_high: 1510, once_low: 400, once_steps: ["setup"], total_low: 25130, quantity: 23, complete: true,
    })
  })

  it("shows the difference between makers, and a range until one is picked", () => {
    const logo = step("logo", "a", [est(0), est(200), null])
    const open = buildBriefOrder([logo], [A], inr).parts[0].lines[0]
    expect(open).toMatchObject({ state: "priced", unit_low: 0, unit_high: 200, total_low: 0, total_high: 4000 })
    expect(open.choices.map((c) => c.extra)).toEqual([0, 200, null])
    const dear = buildBriefOrder([{ ...logo, selected_choice_id: "logo-1" }], [A], inr)
    expect(dear.parts[0]).toMatchObject({ total_low: 4000, total_high: 4000 })
    const cheap = buildBriefOrder([{ ...logo, selected_choice_id: "logo-0" }], [A], inr)
    expect(cheap.parts[0].lines[0].state).toBe("included")
    // The maker with no price is not free, also when another one has a price.
    const unknown = buildBriefOrder([{ ...logo, selected_choice_id: "logo-2" }], [A], inr)
    expect(unknown.parts[0]).toMatchObject({ complete: false, lines: [{ state: "pending", total_low: null }] })
  })

  it("never counts a missing price as zero", () => {
    const order = buildBriefOrder(
      [step("weave", "a", [est(1000)]), step("usd", "a", [est(5, { currency_code: "usd" })]), step("none", null, [])],
      [A, B],
      inr
    )
    expect(order.complete).toBe(false)
    expect(order.pending).toEqual(["Plain: usd", "Custom", "none"])
    expect(order.parts[1]).toMatchObject({ lines: [], complete: false })
    expect(order).toMatchObject({ total_low: 20000, gst_rate: null, gst_low: null })
  })

  it("counts an extra only when it was added, and shows its price before", () => {
    const extra = step("card", "b", [est(50)], { optional: true, included: false })
    const off = buildBriefOrder([step("weave", "b", [est(100)]), extra], [B], inr)
    expect(off).toMatchObject({ total_low: 300, complete: true })
    expect(off.parts[0].lines[1]).toMatchObject({ state: "left_out", unit_low: 50 })
    expect(buildBriefOrder([step("weave", "b", [est(100)]), { ...extra, included: true }], [B], inr).total_low).toBe(450)
  })

  it("keeps every line adding up after conversion", () => {
    const order = buildBriefOrder([step("weave", "a", [est(1000)]), step("weave3", "b", [est(333)])], [A, B], {
      ...inr,
      display: "USD",
      fxRate: 0.01187,
    })
    expect(order.currency_code).toBe("usd")
    for (const p of order.parts) for (const l of p.lines) expect(l.total_low).toBe(Math.round(l.unit_low! * l.quantity * 100) / 100)
    expect(order.total_low).toBeCloseTo(order.parts.reduce((n, p) => n + p.total_low, 0), 2)
  })

  it("adds a setup fee once", () => {
    const order = buildBriefOrder([step("print", "b", [est(100, { setup_fee: 250 })])], [B], inr)
    expect(order.parts[0].lines[0]).toMatchObject({ setup: 250, total_low: 550 })
  })
})

describe("the number of pieces in a part", () => {
  it("is staff's unless the buyer may change it, and never under the least", () => {
    expect(partQuantity({ quantity: 20, buyer_quantity: 2 })).toBe(20)
    expect(partQuantity({ quantity: 3, min_quantity: 3 })).toBe(3)
    expect(partQuantity({ quantity: 3, min_quantity: 3, buyer_quantity: 7 })).toBe(7)
    expect(partQuantity({ quantity: 6, min_quantity: 5, buyer_quantity: 4 })).toBe(5)
  })
})

describe("colours of a part", () => {
  const q = { part_id: "b", must_add_up: true }
  const c = (quantity: number | null) => ({ hex: null, name: "Sage", quantity })
  it("must add up, with a number on every colour", () => {
    expect(pieceCount({ ...q, answer: [c(1), c(2)] }, B)).toEqual({ given: 3, needed: 3, ok: true })
    expect(colourProblems([{ ...q, answer: [c(1), c(2)] }], [A, B])).toEqual([])
    expect(colourProblems([{ ...q, answer: [c(1)] }], [A, B])).toEqual(["Custom: the colours add up to 1 of 3 pieces"])
    expect(colourProblems([{ ...q, answer: [c(4)] }], [A, B])).toEqual(["Custom: the colours add up to 4 of 3 pieces"])
    expect(colourProblems([{ ...q, answer: [c(3), c(null)] }], [A, B])).toEqual(["Custom: say how many pieces for each colour"])
    expect(colourProblems([{ ...q, answer: null }, { part_id: "b", answer: [c(9)] }], [A, B])).toEqual([])
  })

  it("only the listed ones, when staff said so", () => {
    const listed = { key: "c", label: "Colour", kind: "colours", options: ["Sage #7d8f69", "Undyed"], only_listed: true }
    expect(validateBriefAnswer(listed, [{ name: "sage", quantity: 1 }, { hex: "#7D8F69", quantity: 1 }, { name: "Undyed", quantity: 1 }])).toEqual([
      { hex: "#7d8f69", name: "Sage", quantity: 2 },
      { hex: null, name: "Undyed", quantity: 1 },
    ])
    for (const bad of [{ name: "Red" }, { hex: "#ff0000" }, { hex: "#ff0000", name: "Sage" }, { hex: "#7d8f69", name: "Undyed" }, { hex: "#7d8f69", name: "Undyed blue" }]) {
      expect(() => validateBriefAnswer(listed, [bad])).toThrow("listed colours")
    }
    // "Undyed" has no code, so a code beside it is another colour.
    expect(() => validateBriefAnswer(listed, [{ hex: "#abcdef", name: "Undyed" }])).toThrow("listed colours")
  })

  it("refuses a rule that cannot be checked", () => {
    const base = { key: "c", label: "Colour", kind: "colours" }
    expect(questionProblem({ ...base, only_listed: true })).toContain("preset colours")
    expect(questionProblem({ ...base, must_add_up: true })).toContain("inside a part")
    expect(questionProblem({ key: "quantity", label: "n", kind: "number", part_id: "a" })).toContain("own number of pieces")
  })
})

describe("who is asked what", () => {
  const ask = (q: any, parts: any[] = [A, B], shown = ["o", "x"]) => askedQuestions([q], parts, shown).map((r) => r.option_ids)
  it("a part's question goes to the part's style, and to nobody while it is hidden", () => {
    expect(ask({ key: "size", part_id: "b" })).toEqual([["o"]])
    expect(ask({ key: "size", part_id: "b" }, [A, { ...B, hidden: true }])).toEqual([])
    expect(ask({ key: "size", part_id: "b" }, [A, B], ["x"])).toEqual([])
    expect(ask({ key: "size", part_id: "gone" })).toEqual([])
  })
  it("the general number of pieces is not asked where the parts have theirs", () => {
    expect(ask({ key: "quantity" })).toEqual([["x"]])
    expect(ask({ key: "quantity" }, [A], ["o"])).toEqual([])
    expect(ask({ key: "quantity" }, [{ ...A, hidden: true }])).toEqual([null])
    expect(ask({ key: "quantity" }, [])).toEqual([null])
    expect(ask({ key: "deadline" })).toEqual([null])
  })
})
