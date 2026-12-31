import { estimateChoice, estimateOption } from "../brief-view"
import { DEFAULT_BRIEF_QUESTIONS, missingRequired, validateBriefAnswer } from "../brief-answers"

const rate = (over: Partial<any> = {}) => ({
  id: "r",
  unit: "metre",
  currency_code: "inr",
  price_low: 150,
  price_high: null,
  setup_fee: null,
  min_qty: null,
  max_qty: null,
  lead_days: null,
  status: "confirmed",
  observed_at: new Date().toISOString(),
  ...over,
})

describe("estimateChoice (#2608)", () => {
  it("scales a per-metre fabric rate by the metres one piece uses", () => {
    const e = estimateChoice(rate(), 0.8)!
    expect(e.low).toBe(120)
    expect(e.high).toBe(120)
  })
  it("uses one unit per piece when qty_per_piece is not set", () => {
    expect(estimateChoice(rate({ unit: "piece", price_low: 500, price_high: 1500 }), null)).toMatchObject({ low: 500, high: 1500 })
  })
  it("has no estimate without a rate (we'll confirm), never 0", () => {
    expect(estimateChoice(null, 1)).toBeNull()
  })
  it("flags a proposed rate as unconfirmed", () => {
    expect(estimateChoice(rate({ status: "proposed" }), 1)!.rate_confirmed).toBe(false)
  })
})

describe("estimateOption (#2608)", () => {
  const fabric = { label: "Fabric", selected_choice_id: null, choices: [
    { id: "neelkala", estimate: estimateChoice(rate({ price_low: 150 }), 0.8) },
    { id: "wfs", estimate: estimateChoice(rate({ price_low: 281.82 }), 0.8) },
  ] }
  const paint = { label: "Hand painting", selected_choice_id: null, choices: [
    { id: "akshit", estimate: estimateChoice(rate({ unit: "piece", price_low: 500, price_high: 1500, setup_fee: 1000 }), null) },
  ] }
  const stitch = { label: "Stitching", selected_choice_id: null, choices: [{ id: "suryaloom", estimate: null }] }
  const leather = { label: "Leather work", selected_choice_id: null, choices: [] }

  it("ranges across partners until the buyer picks, and lists the steps still to confirm", () => {
    const e = estimateOption([fabric, paint, stitch, leather], "inr", null)
    expect(e.per_piece_low).toBe(120 + 500)
    expect(e.per_piece_high).toBe(225.46 + 1500)
    expect(e.pending_steps).toEqual(["Stitching", "Leather work"])
    expect(e.complete).toBe(false)
    expect(e.total_low).toBeNull()
  })
  it("uses the buyer's pick and adds setup once to the total for her quantity", () => {
    const e = estimateOption([{ ...fabric, selected_choice_id: "neelkala" }, paint], "inr", 4)
    expect(e.per_piece_low).toBe(620)
    expect(e.per_piece_high).toBe(1620)
    expect(e.total_low).toBe(620 * 4 + 1000)
    expect(e.total_high).toBe(1620 * 4 + 1000)
    expect(e.complete).toBe(true)
  })
  it("charges a per-order step once for the order, not once per piece", () => {
    const stole = { label: "Stole", selected_choice_id: null, choices: [{ id: "m", estimate: estimateChoice(rate({ price_low: 5000 }), null) }] }
    const colour = { label: "Your colour", per_order: true, selected_choice_id: null, choices: [{ id: "m", estimate: estimateChoice(rate({ unit: "colour", price_low: 500 }), 1) }] }
    const e = estimateOption([stole, colour], "inr", 5)
    expect(e.per_piece_low).toBe(5000)
    expect(e.once_low).toBe(500)
    expect(e.once_steps).toEqual(["Your colour"])
    expect(e.total_low).toBe(5000 * 5 + 500)
    // Two colours = two dye lots, still not per stole.
    const two = estimateOption([stole, { ...colour, choices: [{ id: "m", estimate: estimateChoice(rate({ unit: "colour", price_low: 500 }), 2) }] }], "inr", 5)
    expect(two.total_low).toBe(5000 * 5 + 1000)
  })
  it("leaves a rate in another currency out instead of converting it", () => {
    const usd = { label: "Print", selected_choice_id: null, choices: [{ id: "x", estimate: estimateChoice(rate({ currency_code: "usd" }), 1) }] }
    const e = estimateOption([usd], "inr", null)
    expect(e.pending_steps).toEqual(["Print"])
    expect(e.skipped_currency).toEqual(["usd"])
  })
})

describe("validateBriefAnswer (#2608)", () => {
  const q = (kind: string, options?: string[]) => ({ key: "k", label: "Q", kind, options })
  it("accepts and refuses by kind", () => {
    expect(validateBriefAnswer(q("number"), "4")).toBe(4)
    expect(() => validateBriefAnswer(q("number"), "four")).toThrow(/number/)
    expect(validateBriefAnswer(q("choice", ["Leather", "Non-leather"]), "Leather")).toBe("Leather")
    expect(() => validateBriefAnswer(q("choice", ["Leather"]), "Vinyl")).toThrow(/pick one/)
    expect(validateBriefAnswer(q("multi_choice", ["Front", "Back"]), ["Front", "Front"])).toEqual(["Front"])
    expect(() => validateBriefAnswer(q("link"), "javascript:alert(1)")).toThrow()
    expect(validateBriefAnswer(q("date"), "2027-02-01")).toBe("2027-02-01")
    expect(validateBriefAnswer(q("text"), "")).toBeNull()
  })
  it("lists unanswered required questions", () => {
    expect(missingRequired([{ key: "quantity", label: "How many?", kind: "number", required: true, answer: null }])).toEqual(["How many?"])
  })
})

import { convertBriefMoney } from "../brief-view"
import { summariseBrief } from "../brief-crm"

describe("convertBriefMoney (#2608)", () => {
  it("converts every estimate figure and leaves nulls null", () => {
    const view = {
      currency_code: "inr",
      options: [{
        steps: [{ choices: [{ estimate: { low: 100, high: 200, setup_fee: null, currency_code: "inr" } }, { estimate: null }] }],
        estimate: { currency_code: "inr", per_piece_low: 100, per_piece_high: 200, setup_total: 0, total_low: null, total_high: null },
      }],
    }
    convertBriefMoney(view, 0.018, "aud")
    expect(view.currency_code).toBe("aud")
    expect(view.options[0].steps[0].choices[0].estimate).toMatchObject({ low: 1.8, high: 3.6, setup_fee: null, currency_code: "aud" })
    expect(view.options[0].steps[0].choices[1].estimate).toBeNull()
    expect(view.options[0].estimate).toMatchObject({ per_piece_low: 1.8, per_piece_high: 3.6, total_low: null, currency_code: "aud" })
  })
})

describe("file answers (#2608)", () => {
  const q = { key: "artwork", label: "Artwork", kind: "file" }
  const stored = [
    { url: "https://cdn/x/a.png", name: "a.png", type: "image/png", size: 1, uploaded_at: "t" },
    { url: "https://cdn/x/b.pdf", name: "b.pdf", type: "application/pdf", size: 1, uploaded_at: "t" },
  ]
  it("lets the buyer remove a file", () => {
    expect(validateBriefAnswer(q, [stored[1]], stored)).toEqual([stored[1]])
  })
  it("refuses a URL she typed: files are only added by uploading", () => {
    expect(() => validateBriefAnswer(q, ["https://evil.example/x.png"], stored)).toThrow(/uploading/)
  })
})

describe("summariseBrief (#2608)", () => {
  it("lists her picks, open steps and answers for the CRM note", () => {
    const text = summariseBrief({
      title: "Bags",
      recipient_name: "A buyer",
      options: [{
        title: "Hand-painted", buyer_selected: true,
        steps: [
          { label: "Fabric", state: "estimated", selected_choice_id: "c1", choices: [{ id: "c1", partner: { name: "Neelkala" } }] },
          { label: "Stitching", state: "ask", selected_choice_id: null, choices: [{ id: "c2", partner: { name: "Devdaru" } }, { id: "c3", partner: { name: "Suryaloom" } }] },
          { label: "Leather", state: "exploring", selected_choice_id: null, choices: [] },
        ],
        estimate: { currency_code: "aud", per_piece_low: 10, per_piece_high: 30, complete: false, quantity: 40, total_low: 400, total_high: 1200, pending_steps: ["Stitching"] },
      }, { title: "Not picked", buyer_selected: false, steps: [], estimate: {} }],
      questions: [{ label: "How many?", kind: "number", answer: 40 }],
    })
    expect(text).toContain("Hand-painted")
    expect(text).not.toContain("Not picked")
    expect(text).toContain("Fabric: Neelkala")
    expect(text).toContain("Stitching: open: Devdaru / Suryaloom")
    expect(text).toContain("Leather: no partner yet")
    expect(text).toContain("AUD 10–30/piece so far, 40 pcs 400–1200")
    expect(text).toContain("How many? 40")
  })
})

import { timelineOption } from "../brief-timeline"

describe("timelineOption (#2608)", () => {
  const now = new Date("2026-11-25T00:00:00Z")
  const step = (label: string, lead: number | null, choiceLeads: (number | null)[], state: any = "estimated", picked: string | null = null) => ({
    label, state, lead_days: lead, selected_choice_id: picked,
    choices: choiceLeads.map((d, i) => ({ id: `${label}${i}`, estimate: d == null ? null : { lead_days: d } })),
  })

  it("adds steps in sequence and ranges across partners until she picks", () => {
    const t = timelineOption([step("Fabric", 7, [null, null]), step("Paint", null, [10, 14])], 14, null, now)
    expect([t.production_low, t.production_high]).toEqual([17, 21])
    expect(t.ready_low).toBe("2026-12-26")
    expect(t.ready_high).toBe("2026-12-30")
    expect(t.verdict).toBeNull()
  })
  it("uses her pick", () => {
    const t = timelineOption([step("Paint", null, [10, 14], "estimated", "Paint1")], 14, null, now)
    expect([t.production_low, t.production_high]).toEqual([14, 14])
  })
  it("never says on track while a step is unknown", () => {
    const t = timelineOption([step("Fabric", 7, [null]), step("Leather", null, [], "exploring")], 14, "2027-06-01", now)
    expect(t.unknown_steps).toEqual(["Leather"])
    expect(t.verdict).toBe("unknown")
    expect(t.ready_high).toBeNull()
  })
  it("says too soon when even the known part misses her date", () => {
    const t = timelineOption([step("Fabric", 20, [null]), step("Leather", null, [], "exploring")], 14, "2026-12-10", now)
    expect(t.verdict).toBe("too_soon")
  })
  it("on track with a week to spare, tight without", () => {
    expect(timelineOption([step("F", 10, [null])], 14, "2027-01-10", now).verdict).toBe("on_track")
    expect(timelineOption([step("F", 10, [null])], 14, "2026-12-22", now).verdict).toBe("tight")
  })
})

import { countedSteps } from "../brief-view"

describe("countedSteps (brief extras)", () => {
  const step = (label: string, low: number, extra: { optional?: boolean; included?: boolean } = {}) => ({
    label,
    selected_choice_id: null,
    choices: [{ id: `c-${label}`, estimate: { low, high: low, currency_code: "inr", unit: "piece", qty_per_piece: 1, setup_fee: null, lead_days: null, rate_confirmed: true, stale: false } }],
    ...extra,
  })

  it("counts required steps and only the extras she turned on", () => {
    const steps = [step("Stole", 5000), step("Colour", 500, { optional: true, included: false }), step("GI", 500, { optional: true, included: true })]
    expect(countedSteps(steps).map((s) => s.label)).toEqual(["Stole", "GI"])
    expect(estimateOption(countedSteps(steps), "inr", 5)).toMatchObject({ per_piece_low: 5500, total_low: 27500, complete: true })
  })

  it("never lists an extra she left off as a step still to price", () => {
    const unpriced = { label: "Colour", selected_choice_id: null, choices: [], optional: true, included: false }
    expect(estimateOption(countedSteps([step("Stole", 5000), unpriced]), "inr", null).pending_steps).toEqual([])
  })
})

import { briefAnswerText } from "../../../../lib/brief-answer-text"
import { answerFits, questionProblem } from "../brief-answers"

describe("colours answers (#2608)", () => {
  const q = { key: "colours", label: "Colours", kind: "colours" }
  const one = (c: any) => validateBriefAnswer(q, [c])

  it("keeps a shade, a typed name, or both, with pieces", () => {
    expect(
      validateBriefAnswer(q, [
        { hex: "#6B1F2A", name: "  deep maroon ", quantity: 8 },
        { name: "Pantone 19-1557" },
        { hex: "#ffffff" },
      ])
    ).toEqual([
      { hex: "#6b1f2a", name: "deep maroon", quantity: 8 },
      { hex: null, name: "Pantone 19-1557", quantity: null },
      { hex: "#ffffff", name: null, quantity: null },
    ])
  })
  it("drops rows left blank, and an all-blank list is no answer", () => {
    expect(validateBriefAnswer(q, [{ hex: "", name: " ", quantity: "" }, { name: "Ink" }])).toHaveLength(1)
    expect(validateBriefAnswer(q, [{ hex: null, name: "" }])).toBeNull()
    expect(missingRequired([{ ...q, required: true, answer: validateBriefAnswer(q, []) }])).toEqual(["Colours"])
  })
  it.each<[string, unknown, RegExp]>([
    ["a short hex", { hex: "#abc" }, /colour code/],
    ["CSS smuggled in the hex", { hex: "#6b1f2a;background:url(x)" }, /colour code/],
    ["a trailing newline in the hex", { hex: "#6b1f2a\n" }, /colour code/],
    ["a hex that is an object", { hex: { toString: "#6b1f2a" } }, /colour code/],
    ["markup in the name", { name: "<img src=x onerror=alert(1)>" }, /< or >/],
    ["a very long name", { name: "x".repeat(121) }, /too long/],
    ["a name that is an object", { name: { a: 1 } }, /text/],
    ["pieces with no colour", { quantity: 3 }, /pick or name/],
    ["zero pieces", { name: "Ink", quantity: 0 }, /whole number/],
    ["part of a piece", { name: "Ink", quantity: 1.5 }, /whole number/],
    ["endless pieces", { name: "Ink", quantity: 1e9 }, /whole number/],
    ["pieces as text", { name: "Ink", quantity: "3" }, /whole number/],
    ["a bare string", "maroon", /picker/],
    ["a nested list", ["#6b1f2a"], /picker/],
  ])("refuses %s", (_name, colour, why) => {
    expect(() => one(colour)).toThrow(why)
  })
  it("refuses more than 20 colours, and an answer that is no list", () => {
    expect(() => validateBriefAnswer(q, Array(21).fill({ name: "Ink" }))).toThrow(/20/)
    expect(() => validateBriefAnswer(q, { hex: "#6b1f2a" })).toThrow(/list/)
  })
  it("stores nothing but the three known fields, without control characters", () => {
    expect(one({ name: "In\u0000k\nblue", admin: true })).toEqual([{ hex: null, name: "In k blue", quantity: null }])
  })
})

describe("her own words on a choice (#2608)", () => {
  const multi = { key: "spots", label: "Spots", kind: "multi_choice", options: ["Front", "Back"], allow_custom: true }
  const single = { ...multi, kind: "choice" }

  it("takes a note per pick and one Other, and stays plain without a note", () => {
    expect(validateBriefAnswer(multi, ["Front", { value: "Back", note: "small, low" }, { other: "Inside hem" }])).toEqual([
      "Front",
      { value: "Back", note: "small, low" },
      { other: "Inside hem" },
    ])
    expect(validateBriefAnswer(multi, [{ value: "Front", note: "  " }, { other: "" }])).toEqual(["Front"])
    expect(validateBriefAnswer(single, { value: "Back", note: "low" })).toEqual({ value: "Back", note: "low" })
    expect(validateBriefAnswer(single, { other: " " })).toBeNull()
  })
  it("one option is one pick, however often it is sent", () => {
    expect(validateBriefAnswer(multi, ["Front", { value: "Front", note: "a" }, { other: "x" }, { other: "y" }])).toEqual([
      { value: "Front", note: "a" },
      { other: "y" },
    ])
  })
  it("refuses extra text when the question does not ask for it", () => {
    for (const x of [{ value: "Front", note: "a" }, { other: "x" }]) {
      expect(() => validateBriefAnswer({ ...multi, allow_custom: false }, [x])).toThrow(/no extra text/)
      expect(() => validateBriefAnswer({ ...single, allow_custom: undefined }, x)).toThrow(/no extra text/)
    }
  })
  it("refuses an unknown option, markup, long text and wrong shapes", () => {
    expect(() => validateBriefAnswer(multi, [{ value: "Roof", note: "a" }])).toThrow(/pick one/)
    expect(() => validateBriefAnswer(multi, [{ value: "Front", note: "<b>x</b>" }])).toThrow(/< or >/)
    expect(() => validateBriefAnswer(multi, [{ other: "x".repeat(301) }])).toThrow(/too long/)
    expect(() => validateBriefAnswer(multi, [{ note: "x" }])).toThrow(/pick one/)
    expect(() => validateBriefAnswer(single, ["Front", "Back"])).toThrow(/only one/)
  })
})

describe("briefAnswerText (#2608)", () => {
  it.each<[string, unknown, string | null]>([
    ["text", "Round", "Round"],
    ["number", 0, "0"],
    ["boolean", false, "No"],
    ["multi_choice", ["Front", "Back"], "Front, Back"],
    ["multi_choice", [{ value: "Front", note: "small" }, { other: "Hem" }], "Front (small), Other: Hem"],
    ["choice", { value: "Leather", note: "soft" }, "Leather (soft)"],
    ["colours", [{ hex: "#6b1f2a", name: "Maroon", quantity: 8 }, { hex: null, name: "Ink", quantity: null }], "Maroon (#6b1f2a) × 8, Ink"],
    ["file", [{ name: "a.png", url: "u" }], "a.png"],
    ["multi_choice", [], null],
    ["text", null, null],
  ])("%s: %j reads as words", (kind, answer, text) => {
    expect(briefAnswerText({ kind, answer })).toBe(text)
  })

  it("never shows an object as [object Object], whatever is stored", () => {
    for (const kind of ["text", "choice", "multi_choice", "colours", "date", "later_kind"]) {
      for (const answer of [{ a: "x" }, [{ a: { b: 1 } }], [{}], { value: 3 }, { value: "x", note: { y: 1 } }, [{ hex: {}, name: {} }], [[{ x: 1 }]]]) {
        const inNote = summariseBrief({ title: "T", questions: [{ label: "Q", kind, answer }] })
        expect(`${briefAnswerText({ kind, answer })} ${inNote}`).not.toContain("[object")
      }
    }
  })
})

describe("changing a question that has an answer (#2608)", () => {
  const q = (over: any) => ({ key: "k", label: "Q", kind: "text", ...over })
  it("fits only when the stored answer stays exactly as it is", () => {
    expect(answerFits(q({ kind: "long_text" }), "maroon")).toBe(true)
    expect(answerFits(q({ kind: "colours" }), "maroon")).toBe(true)
    expect(answerFits(q({ kind: "colours" }), null)).toBe(true)
    expect(answerFits(q({ kind: "colours" }), [])).toBe(true)
    expect(answerFits(q({ kind: "text" }), 7)).toBe(false)
    expect(answerFits(q({ kind: "file" }), ["Front"])).toBe(false)
    expect(answerFits(q({ kind: "multi_choice", options: ["Front"] }), ["Front", "Back"])).toBe(false)
    expect(answerFits(q({ kind: "multi_choice", options: ["Front"] }), [{ value: "Front", note: "a" }])).toBe(false)
    expect(answerFits(q({ kind: "multi_choice", options: ["Front"], allow_custom: true }), ["Front"])).toBe(true)
  })
  it("keeps the answers other code reads by key in a kind it can read", () => {
    expect(questionProblem(q({ key: "quantity", kind: "colours" }))).toMatch(/number/)
    expect(questionProblem(q({ key: "email", kind: "long_text" }))).toMatch(/text/)
    expect(questionProblem(q({ kind: "choice", options: [] }))).toMatch(/options/)
    expect(questionProblem(q({ allow_custom: true }))).toMatch(/allow_custom/)
    expect(questionProblem(q({ kind: "colours", options: ["Maroon #6b1"] }))).toMatch(/Preset/)
    expect(questionProblem(q({ kind: "colours", options: ["Maroon #6b1f2a", "Undyed", "#ffffff"] }))).toBeNull()
  })
})

describe("a new brief", () => {
  it("asks for the colours with the colour picker", () => {
    expect(DEFAULT_BRIEF_QUESTIONS.find((q) => q.key === "colours")).toMatchObject({ kind: "colours" })
  })
})
