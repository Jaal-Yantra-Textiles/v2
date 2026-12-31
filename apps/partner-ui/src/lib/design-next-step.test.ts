import { describe, expect, it } from "vitest"

import {
  NextStepEstimate,
  NextStepRequest,
  designMilestones,
  designNextStep,
  orderStages,
  stageStep,
} from "./design-next-step"

const est = (state: string, over: Partial<NextStepEstimate> = {}): NextStepEstimate => ({
  response_id: `resp_${Math.random().toString(36).slice(2, 8)}`,
  maker: { id: "maker_1", name: "Maker One" },
  state,
  total: state === "firm" || state === "accepted" ? 6000 : null,
  job: null,
  bill: null,
  ...over,
})

let clock = 0
const req = (id: string, estimates: NextStepEstimate[], over: Partial<NextStepRequest> = {}): NextStepRequest => ({
  id,
  created_at: new Date(2026, 0, 1, 0, clock++).toISOString(),
  after_request_id: null,
  facets: { technique: "stitching", quantity: 6 },
  estimates,
  ...over,
})

const job = (status: string) => ({ maker_run_id: "run_m", maker_run_status: status, producer_run_id: "run_p" })
const bill = (over: Record<string, unknown> = {}) => ({
  id: "pbill_1",
  job_status: "sent",
  due_now: null,
  balance_on_hold: false,
  quality_check_task_id: null,
  quality_checked_at: null,
  rework_task_id: null,
  pay_link: null,
  ...over,
})

describe("designNextStep — before anyone is asked", () => {
  it("a design with no materials: add materials first", () => {
    const s = designNextStep({ materials: 0, requests: [] })
    expect(s).toMatchObject({ key: "add_materials", kind: "act", stage: null, stages: 0 })
  })

  it("materials are on the design: ask makers", () => {
    expect(designNextStep({ materials: 2, requests: [] })).toMatchObject({ key: "ask_makers", kind: "act" })
  })

  it("unpaid JYT fabric does not come before asking makers", () => {
    const s = designNextStep({
      materials: 1,
      jytLines: [{ id: "jml_1", status: "awaiting_payment", pay_link: "https://pay" }],
      requests: [],
    })
    expect(s.key).toBe("ask_makers")
  })
})

describe("designNextStep — one stage", () => {
  it("asked, nobody has answered: wait, and say how many", () => {
    const s = designNextStep({ materials: 1, requests: [req("r1", [est("awaiting"), est("awaiting")])] })
    expect(s).toMatchObject({ key: "wait_for_estimates", kind: "wait", stage: 1, count: 2, requestId: "r1" })
  })

  it("while waiting for prices, unpaid JYT fabric is the thing to do", () => {
    const s = designNextStep({
      materials: 1,
      jytLines: [{ id: "jml_1", status: "awaiting_payment", pay_link: "https://pay" }],
      requests: [req("r1", [est("awaiting")])],
    })
    expect(s).toMatchObject({ key: "pay_material", kind: "act", jytLine: { id: "jml_1" } })
  })

  it("a JYT line with no pay link (on account, paid) is not a step", () => {
    const s = designNextStep({
      materials: 1,
      jytLines: [
        { id: "a", status: "active", pay_link: null },
        { id: "b", status: "awaiting_payment", pay_link: null },
      ],
      requests: [req("r1", [est("awaiting")])],
    })
    expect(s.key).toBe("wait_for_estimates")
  })

  it("one maker sent a firm price: choose (one still waiting does not hide it)", () => {
    const s = designNextStep({ materials: 1, requests: [req("r1", [est("firm"), est("awaiting")])] })
    expect(s).toMatchObject({ key: "choose_estimate", kind: "act", stage: 1, count: 1 })
  })

  it("everyone said no or ran out: ask again", () => {
    const s = designNextStep({
      materials: 1,
      requests: [req("r1", [est("declined"), est("expired"), est("turned_down")])],
    })
    expect(s).toMatchObject({ key: "ask_again", kind: "act", stage: 1 })
  })

  it("accepted, deposit not paid: pay the deposit", () => {
    const e = est("accepted", {
      bill: bill({ job_status: "awaiting_payment", due_now: { kind: "deposit", amount: 3000 } }),
    })
    const s = designNextStep({ materials: 1, requests: [req("r1", [e, est("firm")])] })
    expect(s).toMatchObject({ key: "pay_deposit", kind: "act", stage: 1 })
    expect(s.estimate?.response_id).toBe(e.response_id)
  })

  it("accepted, nothing due and no job yet: the payment is being confirmed", () => {
    const e = est("accepted", { bill: bill({ job_status: "awaiting_payment", due_now: null }) })
    expect(designNextStep({ materials: 1, requests: [req("r1", [e])] })).toMatchObject({
      key: "confirming_payment",
      kind: "wait",
    })
  })

  it.each([
    ["sent_to_partner", "wait_for_maker"],
    ["approved", "wait_for_pieces"],
    ["in_progress", "in_production"],
  ])("the maker's job is %s → %s (waiting)", (status, key) => {
    const hold = bill({ due_now: { kind: "balance", amount: 3000 }, balance_on_hold: true })
    const s = designNextStep({
      materials: 1,
      requests: [req("r1", [est("accepted", { job: job(status), bill: hold })])],
    })
    expect(s).toMatchObject({ key, kind: "wait", stage: 1 })
  })

  it("the maker turned the job down after it was sent: ask again", () => {
    const s = designNextStep({
      materials: 1,
      requests: [req("r1", [est("accepted", { job: job("awaiting_reassignment"), bill: bill() })])],
    })
    expect(s).toMatchObject({ key: "ask_again", kind: "act" })
  })

  it("maker finished, check task exists: check the work (the held balance is NOT the step)", () => {
    const b = bill({
      due_now: { kind: "balance", amount: 3000 },
      balance_on_hold: true,
      quality_check_task_id: "task_1",
    })
    const s = designNextStep({
      materials: 1,
      requests: [req("r1", [est("accepted", { job: job("completed"), bill: b })])],
    })
    expect(s).toMatchObject({ key: "check_work", kind: "act" })
    expect(s.estimate?.bill?.quality_check_task_id).toBe("task_1")
  })

  it("maker finished, no check task yet: wait for it", () => {
    const b = bill({ due_now: { kind: "balance", amount: 3000 }, balance_on_hold: true })
    const s = designNextStep({
      materials: 1,
      requests: [req("r1", [est("accepted", { job: job("completed"), bill: b })])],
    })
    expect(s).toMatchObject({ key: "wait_for_check", kind: "wait" })
  })

  it("the check failed and the maker is reworking: wait", () => {
    const b = bill({
      due_now: { kind: "balance", amount: 3000 },
      balance_on_hold: true,
      quality_check_task_id: "task_1",
      rework_task_id: "task_2",
    })
    const s = designNextStep({
      materials: 1,
      requests: [req("r1", [est("accepted", { job: job("completed"), bill: b })])],
    })
    expect(s).toMatchObject({ key: "wait_for_rework", kind: "wait" })
  })

  it("checked, balance released: pay the balance", () => {
    const b = bill({
      due_now: { kind: "balance", amount: 3000 },
      balance_on_hold: false,
      quality_checked_at: "2026-01-05",
    })
    const s = designNextStep({
      materials: 1,
      requests: [req("r1", [est("accepted", { job: job("completed"), bill: b })])],
    })
    expect(s).toMatchObject({ key: "pay_balance", kind: "act" })
  })

  it("checked and nothing due: done", () => {
    const b = bill({ quality_checked_at: "2026-01-05" })
    const s = designNextStep({
      materials: 1,
      requests: [req("r1", [est("accepted", { job: job("completed"), bill: b })])],
    })
    expect(s).toMatchObject({ key: "done", kind: "done", stage: null, stages: 1 })
  })
})

describe("designNextStep — two stages (stitching, then embroidery)", () => {
  const stitch = (estimates: NextStepEstimate[]) => req("r1", estimates)
  const embroider = (estimates: NextStepEstimate[]) =>
    req("r2", estimates, { after_request_id: "r1", facets: { technique: "hand_embroidery", quantity: 6 } })

  it("something to DO on stage 2 comes before something to WAIT for on stage 1", () => {
    const working = est("accepted", { job: job("in_progress"), bill: bill() })
    const s = designNextStep({ materials: 1, requests: [stitch([working]), embroider([est("firm")])] })
    expect(s).toMatchObject({ key: "choose_estimate", stage: 2, technique: "hand_embroidery", stages: 2 })
  })

  it("stage 2 has a price but stage 1 is not a paid job yet: stage 2 cannot be chosen, stage 1 leads", () => {
    const s = designNextStep({ materials: 1, requests: [stitch([est("awaiting")]), embroider([est("firm")])] })
    expect(s).toMatchObject({ key: "wait_for_estimates", stage: 1, kind: "wait" })
  })

  it("both have prices: stage 1 is chosen first", () => {
    const s = designNextStep({ materials: 1, requests: [stitch([est("firm")]), embroider([est("firm")])] })
    expect(s).toMatchObject({ key: "choose_estimate", stage: 1, technique: "stitching" })
  })

  it("stage 1 finished and paid, stage 2 still being made: not done", () => {
    const finished = est("accepted", { job: job("completed"), bill: bill({ quality_checked_at: "2026-01-05" }) })
    const working = est("accepted", { job: job("in_progress"), bill: bill() })
    const s = designNextStep({ materials: 1, requests: [stitch([finished]), embroider([working])] })
    expect(s).toMatchObject({ key: "in_production", stage: 2, kind: "wait" })
  })

  it("orderStages numbers a later stage after the one it follows, whatever the creation order", () => {
    const a = req("a", [])
    const b = req("b", [])
    const afterA = req("c", [], { after_request_id: "a" })
    expect(orderStages([afterA, b, a]).map((s) => [s.request.id, s.stage, s.after])).toEqual([
      ["a", 1, null],
      ["c", 2, 1],
      ["b", 3, null],
    ])
  })
})

describe("stageStep", () => {
  it("a firm price with no total is not something to choose", () => {
    expect(stageStep(req("r", [est("firm", { total: null }), est("awaiting")])).key).toBe("wait_for_estimates")
  })
})

describe("designMilestones", () => {
  it("nothing yet: materials is the current one", () => {
    expect(designMilestones({ materials: 0, requests: [] })).toEqual([
      { key: "materials", done: false, current: true },
      { key: "ask", done: false, current: false },
      { key: "accept", done: false, current: false },
      { key: "make", done: false, current: false },
      { key: "check", done: false, current: false },
    ])
  })

  it("accept is done only when EVERY stage is a paid job", () => {
    const paid = est("accepted", { job: job("in_progress"), bill: bill() })
    const one = designMilestones({ materials: 1, requests: [req("r1", [paid]), req("r2", [est("firm")])] })
    expect(one.find((m) => m.key === "accept")).toMatchObject({ done: false, current: true })
    const both = designMilestones({ materials: 1, requests: [req("r1", [paid]), req("r2", [paid])] })
    expect(both.find((m) => m.key === "accept")).toMatchObject({ done: true })
    expect(both.find((m) => m.key === "make")).toMatchObject({ done: false, current: true })
  })
})

describe("a sample before the full order", () => {
  const checked = "2026-01-02T00:00:00.000Z"
  const passed = () => est("accepted", { job: job("completed"), bill: bill({ quality_checked_at: checked }) })
  const sample = (over: Partial<NextStepRequest> = {}) => req("s1", [passed()], { purpose: "sample", sample: { can_decide: true }, ...over })

  it("the sample passed: decide, before anything else is done", () => {
    expect(designNextStep({ materials: 1, requests: [sample()] })).toMatchObject({ key: "decide_sample", kind: "act", requestId: "s1" })
    expect(designNextStep({ materials: 1, requests: [sample({ sample: { can_decide: false } })] }).key).toBe("done")
  })

  it("approved: the full order is a new round, and its price is the next step", () => {
    const full = req("f1", [est("firm")], { created_at: "2026-01-03T00:00:00.000Z", purpose: "production" })
    expect(designNextStep({ materials: 1, requests: [sample({ sample: { can_decide: false } }), full] })).toMatchObject({
      key: "choose_estimate", requestId: "f1", stage: 1, stages: 1,
    })
  })

  it("a cancelled request is no longer part of the plan", () => {
    const gone = req("c1", [est("firm")], { cancelled_at: checked })
    expect(designNextStep({ materials: 1, requests: [gone] }).key).toBe("ask_makers")
    expect(designNextStep({ materials: 1, requests: [gone, req("r2", [est("awaiting")])] })).toMatchObject({ key: "wait_for_estimates", stages: 1 })
  })
})

describe("a sample before the full order", () => {
  it("the full order waits for it, and the sample is the next step", () => {
    const order = req("order", [est("waiting_sample", { total: 6000 })])
    expect(stageStep(order)).toMatchObject({ key: "wait_for_sample", kind: "wait" })
    const sample = req("sample", [est("firm")], { purpose: "sample" })
    expect(designNextStep({ materials: 1, requests: [order, sample] })).toMatchObject({ key: "choose_estimate", requestId: "sample" })
  })

  it("an order whose price was given again leaves the plan", () => {
    const old = req("old", [est("replaced"), est("declined")])
    const now = req("now", [est("firm")])
    expect(designNextStep({ materials: 1, requests: [old, now] })).toMatchObject({ stages: 1, requestId: "now" })
  })

  it("a failed sample waits for an answer, it is not checked again", () => {
    for (const job_state of ["fault_asked", "fault_with_jyt"]) {
      const e = est("accepted", { job: job("completed"), bill: bill({ job_state, quality_check_task_id: "task_1", balance_on_hold: true, due_now: { kind: "balance", amount: 10 } }) })
      expect(stageStep(req("s", [e], { purpose: "sample" }))).toMatchObject({ key: "wait_for_answer", kind: "wait" })
    }
  })
})
