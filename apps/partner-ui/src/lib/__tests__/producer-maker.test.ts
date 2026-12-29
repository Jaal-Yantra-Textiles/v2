import { describe, expect, it } from "vitest"

import { designNextStep, latestRound, nextStepActions, orderRounds, type NextStepRequest } from "../design-next-step"
import { canRevise } from "../design-versions"
import { againStages, askPatch, canChangeAsk, lastSteps, type AskFields } from "../estimate-request-draft"
import { addressGap, canCancelStock, stockQuantity, stockStep } from "../maker-stock"
import { failedCountOk } from "../run-quality"
import { offeredPay, payForGood } from "../run-pay"
import { countProblem, receiptNote, shortBy } from "../stage-count"

describe("counting in", () => {
  it("takes nothing above what was sent, no part pieces and no empty field", () => {
    expect(countProblem("", 10, true)).toBe("empty")
    expect(countProblem("11", 10, true)).toBe("range")
    expect(countProblem("-1", 10, true)).toBe("range")
    expect(countProblem("abc", 10, true)).toBe("range")
    expect(countProblem("9.5", 10, true)).toBe("whole")
    expect(countProblem("9.5", 10, false)).toBeNull()
    expect(countProblem("0", 10, true)).toBeNull()
    expect(countProblem("10", 10, true)).toBeNull()
  })
  it("says how much is missing without float dust, and reads the workshop's note back", () => {
    expect(shortBy(0.1, 0.4)).toBe(0.3)
    expect(shortBy(12, 10)).toBe(0)
    expect(receiptNote("Sent by van. Receipt: 2 torn")).toBe("2 torn")
    expect(receiptNote("Sent by van")).toBeNull()
  })
})

describe("what a maker is paid", () => {
  it("is known before accepting", () => {
    expect(offeredPay({ quantity: 10, partner_cost_estimate: 250, cost_type: "per_unit" })).toEqual({ total: 2500, pieces: 10 })
    expect(offeredPay({ quantity: 10, partner_cost_estimate: 2500, cost_type: "total" })).toEqual({ total: 2500, pieces: 10 })
    expect(offeredPay({ quantity: 10 })).toBeNull()
  })
  it("counts good pieces only, never more than ordered, and a total agreed with JYT stands", () => {
    const base = { cost: 100, costType: "per_unit" as const, ordered: 10 }
    expect(payForGood({ ...base, good: 8 })).toBe(800)
    expect(payForGood({ ...base, good: 12 })).toBe(1000)
    expect(payForGood({ ...base, good: 0 })).toBe(0)
    expect(payForGood({ cost: 1000, costType: "total", ordered: 10, good: 7, perPieceShare: true })).toBe(700)
    expect(payForGood({ cost: 1000, costType: "total", ordered: 10, good: 7 })).toBe(1000)
  })
  it("a failed count is whole, at least one, and within what is left", () => {
    expect(["", "0", "1.5", "4", "-1"].map((v) => failedCountOk(v, 3))).toEqual([false, false, false, false, false])
    expect(failedCountOk("3", 3)).toBe(true)
  })
})

const ask = (id: string, day: number, over: Record<string, any> = {}, bill: Record<string, any> | null = {}) => ({
  id,
  status: "open",
  created_at: `2026-03-${String(day).padStart(2, "0")}T10:00:00Z`,
  after_request_id: null as string | null,
  note: "Soft hand",
  reference_media_ids: ["m1", "gone"],
  facets: { technique: "stitching", quantity: 12, size: "M", finishes: ["press"] },
  estimates: [
    {
      response_id: `resp_${id}`,
      state: "accepted",
      submitted_at: "2026-03-01",
      maker: { id: "mk1", name: "Willow Workshop" },
      job: { maker_run_id: `m_${id}`, maker_run_status: "completed", producer_run_id: `p_${id}` },
      bill: bill && { id: `b_${id}`, quality_checked_at: `2026-03-${String(day + 1).padStart(2, "0")}T10:00:00Z`, ...bill },
    },
  ],
  ...over,
})
const reqs = (...r: any[]) => r as unknown as NextStepRequest[]

describe("ordering the same design again", () => {
  it("starts a new round only after every earlier stage was finished and checked", () => {
    const one = ask("a", 1)
    expect(orderRounds(reqs(one, ask("b", 5))).map((r) => r.map((x) => x.id))).toEqual([["a"], ["b"]])
    const unchecked = ask("a", 1, {}, { quality_checked_at: null })
    expect(orderRounds(reqs(unchecked, ask("b", 5))).map((r) => r.map((x) => x.id))).toEqual([["a", "b"]])
    expect(latestRound(reqs(one, ask("b", 5))).map((x) => x.id)).toEqual(["b"])
    expect(latestRound([])).toEqual([])
  })
  it("a finished design offers it, pointing at the round just made", () => {
    const step = designNextStep({ materials: 1, requests: reqs(ask("a", 1)) } as any)
    expect(step.key).toBe("done")
    expect(nextStepActions(step, "d1")).toEqual([
      { type: "link", to: "/designs/d1/estimate-request?again=a", label: "action", primary: false },
    ])
  })
  it("fills in the work and the maker, but no price, and only photos the design still has", () => {
    const [stage] = againStages([[ask("a", 1)]] as any, "p_a", ["m1", "m2"])!
    expect(stage).toMatchObject({
      technique: "stitching",
      quantity: "12",
      size: "M",
      finishes: "press",
      note: "Soft hand",
      makers: [{ id: "mk1", name: "Willow Workshop" }],
      photoIds: ["m1"],
      waitsForPrevious: false,
    })
    expect(JSON.stringify(stage)).not.toMatch(/price|total|bill/)
    expect(againStages([[ask("a", 1)]] as any, "someone-elses-run", [])).toBeNull()
  })
  it("a job takes its own stage; a request takes the whole order, still in sequence", () => {
    const round = [ask("a", 1), ask("b", 2, { after_request_id: "a" })]
    expect(againStages([round] as any, "p_b", [])!.map((s) => s.waitsForPrevious)).toEqual([false])
    expect(againStages([round] as any, "a", [])!.map((s) => s.waitsForPrevious)).toEqual([false, true])
  })
  it("offers the steps picked last time for that work only", () => {
    const old = ask("a", 1, {}, { task_template_ids: ["old"] })
    const recent = ask("b", 9, {}, { task_template_ids: ["cut", "sew"] })
    expect(lastSteps([old, recent] as any, "stitching")).toEqual(["cut", "sew"])
    expect(lastSteps([old] as any, "weaving")).toBeNull()
    expect(lastSteps([ask("a", 1, {}, { task_template_ids: [] })] as any, "stitching")).toBeNull()
  })
})

describe("changing a sent ask", () => {
  const f: AskFields = { size: "M", material: "", complexity: "", finishes: "press", style: "", note: "Hi", photoIds: ["m1"] }
  it("sends only what changed; emptied means cleared; spaces are not a change", () => {
    expect(askPatch(f, { ...f })).toBeNull()
    expect(askPatch(f, { ...f, size: " M ", finishes: "press, " })).toBeNull()
    expect(askPatch(f, { ...f, note: "" })).toEqual({ note: null })
    expect(askPatch(f, { ...f, finishes: "press, wash", photoIds: [] })).toEqual({
      finishes: ["press", "wash"],
      reference_media_ids: [],
    })
  })
  it("closes with the first answer", () => {
    const waiting = { submitted_at: null, state: "awaiting" }
    expect(canChangeAsk({ status: "open", estimates: [waiting] })).toBe(true)
    expect(canChangeAsk({ status: "open", estimates: [waiting, { submitted_at: "2026-03-01", state: "firm" }] })).toBe(false)
    expect(canChangeAsk({ status: "open", estimates: [{ submitted_at: null, state: "declined" }] })).toBe(false)
    expect(canChangeAsk({ status: "closed", estimates: [waiting] })).toBe(false)
  })
})

describe("stock from a maker", () => {
  const o = (status: string, more = {}) =>
    ({ status, maker_paid_by: "jyt", maker_paid_confirmed_at: null, declined_at: null, ...more }) as any
  it("says who has to do something", () => {
    expect(stockStep(o("awaiting_funds"))).toBe("needs_money")
    expect(stockStep(o("released"))).toBe("with_maker")
    expect(stockStep(o("released", { maker_paid_by: "partner" }))).toBe("pay_maker")
    expect(stockStep(o("released", { maker_paid_by: "partner", maker_paid_confirmed_at: "2026-03-01" }))).toBe("with_maker")
    expect(stockStep(o("canceled"))).toBe("cancelled")
    expect(stockStep(o("canceled", { declined_at: "2026-03-01" }))).toBe("declined")
  })
  it("can be cancelled only until the courier is booked", () => {
    expect(["awaiting_funds", "released", "accepted"].every((s) => canCancelStock(o(s)))).toBe(true)
    expect(["label_booked", "shipped", "delivered", "returned", "canceled"].some((s) => canCancelStock(o(s)))).toBe(false)
  })
  it("needs a whole address and whole pieces", () => {
    const to = { name: "A", phone: "90000", address_1: "1 Road", city: "X", state: "Y", pincode: "110001" }
    expect(addressGap(to)).toBeNull()
    expect(addressGap({ ...to, city: "  " })).toBe("city")
    expect(addressGap({ ...to, phone: "12" })).toBe("phone")
    expect(["", "0", "-2", "1.5", "10001", "x"].map(stockQuantity)).toEqual([0, 0, 0, 0, 0, 0])
    expect(stockQuantity("12")).toBe(12)
  })
})

it("a design is versioned only from the states the server takes", () => {
  expect(canRevise("Approved")).toBe(true)
  expect(["Conceptual", "Superseded", "", null, undefined].some(canRevise)).toBe(false)
})
