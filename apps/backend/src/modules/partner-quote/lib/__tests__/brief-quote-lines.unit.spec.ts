import { briefFingerprint, linesFromBrief } from "../brief-quote-lines"
import { buildBriefOrder } from "../brief-parts"

const est = (low: number, more: any = {}) => ({
  low, high: low, currency_code: "inr", unit: "piece", qty_per_piece: 1, setup_fee: null, lead_days: null, rate_confirmed: true, stale: false, ...more,
})
const step = (id: string, part_id: string | null, estimates: any[], more: any = {}) => ({
  id, label: id, part_id, selected_choice_id: null, hidden: false, optional: false, included: true, per_order: false,
  choices: estimates.map((e, i) => ({ id: `${id}-${i}`, partner: { name: `Maker ${i + 1}` }, estimate: e })),
  ...more,
})
const PARTS = [
  { id: "a", title: "Plain", quantity: 20, size: "70 x 200 cm" },
  { id: "b", title: "Custom", quantity: 3, size: "55 x 180 cm" },
]
const view = (steps: any[], more: any = {}) => ({
  currency_code: "inr",
  fx: { base_currency: "inr" },
  options: [{ id: "o", title: "Two sizes", hidden: false, buyer_selected: true, parts: PARTS, steps, ...more.option }],
  questions: more.questions ?? [],
})
const total = (lines: any[]) => lines.reduce((n, l) => n + l.agreed_unit_amount * l.quantity, 0)

describe("a brief as the lines of a quote", () => {
  it("comes to the same sum the buyer saw", () => {
    const steps = [
      step("Weave", "a", [est(1000)]),
      step("Logo", "a", [est(0, { setup_fee: 300 })]),
      step("Weave small", "b", [est(1500.5)]),
      step("Box", null, [est(10)]),
      step("Dye lot", null, [est(400, { setup_fee: 50 })], { per_order: true }),
      step("Gift card", null, [est(99)], { optional: true, included: false }),
    ]
    const { lines, to_check } = linesFromBrief(view(steps))
    expect(to_check).toEqual([])
    expect(lines.map((l) => [l.title, l.quantity, l.agreed_unit_amount, l.charged_once])).toEqual([
      ["Plain", 20, 1010, false],
      ["Custom", 3, 1510.5, false],
      ["Plain, Logo, setup", 1, 300, true],
      ["Dye lot", 1, 450, true],
    ])
    expect(total(lines)).toBe(buildBriefOrder(steps as any, PARTS.map((p) => ({ ...p, option_id: "o" })), { currency: "inr" }).subtotal_low)
    expect(lines[0].note).toBe("Weave: Maker 1\nLogo: Maker 1\nBox: Maker 1")
  })

  it("never picks a maker's price for staff", () => {
    const two = step("Logo", "a", [est(0), est(200)])
    const open = linesFromBrief(view([step("Weave", "a", [est(1000)]), two, step("Weave small", "b", [est(1500)])]))
    expect(open.lines.map((l) => l.agreed_unit_amount)).toEqual([null, 1500])
    expect(open.to_check).toEqual(["Plain, Logo: the price depends on the maker, and none is picked."])
    const picked = linesFromBrief(view([step("Weave", "a", [est(1000)]), { ...two, selected_choice_id: "Logo-1" }, step("Weave small", "b", [est(1500)])]))
    expect(picked.lines[0]).toMatchObject({ agreed_unit_amount: 1200, note: "Weave: Maker 1\nLogo: Maker 2" })
    const setups = linesFromBrief(view([step("Weave", "a", [est(1000, { setup_fee: 100 }), est(1000, { setup_fee: 900 })]), step("Weave small", "b", [est(1500)])]))
    expect(setups.lines[2]).toMatchObject({ title: "Plain, Weave, setup", agreed_unit_amount: null })
    expect(setups.to_check).toEqual(["Plain, Weave: the setup depends on the maker, and none is picked."])
  })

  it("leaves a price open that is missing, zero, unconfirmed or old", () => {
    const { lines, to_check } = linesFromBrief(
      view([step("Weave", "a", [null]), step("Weave small", "b", [est(1500, { rate_confirmed: false })]), step("Box", null, [est(5, { stale: true })])])
    )
    expect(lines.map((l) => l.agreed_unit_amount)).toEqual([null, 1505])
    expect(to_check).toEqual([
      "Weave small: Maker 1 has not confirmed this price.",
      "Box: the price of Maker 1 is old.",
      "Plain, Weave: no price yet.",
    ])
    expect(linesFromBrief(view([step("Weave", "a", [est(0)]), step("Weave small", "b", [est(1)])])).lines[0].agreed_unit_amount).toBeNull()
    expect(linesFromBrief(view([])).to_check).toEqual(["Plain: no price yet.", "Custom: no price yet."])
  })

  it("leaves out hidden parts with their steps, and what the buyer did not pick", () => {
    const v = view([step("Weave", "a", [est(1000)]), step("Weave small", "b", [est(1500)])], {
      option: { parts: [PARTS[0], { ...PARTS[1], hidden: true }] },
    })
    v.options.push({ ...v.options[0], id: "p", title: "Not picked", buyer_selected: false } as any)
    expect(linesFromBrief(v).lines.map((l) => l.title)).toEqual(["Plain"])
    v.options.forEach((o: any) => (o.buyer_selected = false))
    expect(linesFromBrief(v)).toMatchObject({ lines: [], to_check: ["The buyer picked no style, so there are no lines yet."] })
  })

  it("puts an answer on its own part, and one about the whole order in the message", () => {
    const q = (key: string, part_id: string | null, kind: string, answer: any) => ({ id: key, key, part_id, option_id: null, kind, label: `${key}?`, answer, required: false })
    const questions = [
      q("Colours", "a", "colours", [{ hex: "#112233", name: "Navy", quantity: 20 }]),
      q("Logo", "a", "file", [{ name: "logo.svg", url: "https://files.example.test/x" }]),
      q("Budget", null, "text", "4000 each"),
    ]
    const steps = [step("Weave", "a", [est(1000)]), step("Weave small", "b", [est(1500)])]
    const out = linesFromBrief(view(steps, { questions }))
    expect(out.lines[0].note).toBe("Colours: Navy (#112233) × 20\nLogo: logo.svg\nWeave: Maker 1")
    expect(out.lines[1].note).toBe("Weave small: Maker 1")
    expect(out.message).toBe("Budget: 4000 each")

    // The fingerprint follows what the buyer asked for, not the price.
    const dearer = linesFromBrief(view([step("Weave", "a", [est(1100)]), steps[1]], { questions }))
    expect(briefFingerprint(dearer)).toBe(briefFingerprint(out))
    const red = [{ ...questions[0], answer: [{ hex: "#aa0000", name: "Red", quantity: 20 }] }, ...questions.slice(1)]
    expect(briefFingerprint(linesFromBrief(view(steps, { questions: red })))).not.toBe(briefFingerprint(out))
  })

  it("uses the number of pieces the buyer gave on a brief without parts", () => {
    const steps = [step("Weave", null, [est(1000)])]
    const v = view(steps, { option: { parts: undefined }, questions: [{ id: "q", key: "quantity", part_id: null, option_id: null, kind: "number", label: "How many", answer: 12 }] })
    expect(linesFromBrief(v).lines).toEqual([
      { title: "Two sizes", size: null, quantity: 12, agreed_unit_amount: 1000, charged_once: false, note: "Weave: Maker 1", quoted_unit_weight_grams: null, hs_code: null, handmade_shawl: false },
    ])
    v.questions = []
    expect(linesFromBrief(v).to_check).toEqual(["Two sizes: the buyer gave no number of pieces."])
  })
})
