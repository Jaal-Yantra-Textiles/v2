import { describe, expect, it } from "vitest"

import type { RunQuality } from "../../hooks/api/partner-run-quality"
import type { PartnerTaskTemplate } from "../../hooks/api/partner-task-templates"
import { canCancelTransfer, canReceiveTransfer, isStageHandover, receivedCount } from "../goods-transfer-view"
import { canAnswerFault, openReworkTaskId, qualityRows, showQuality } from "../run-quality"
import { addableSteps, resolveRunSteps, stepsPayload } from "../run-steps"

const step = (id: string, over: Partial<PartnerTaskTemplate> = {}) =>
  ({ id, name: id, description: null, owner: "jyt", editable: false, done_by: "partner", category: { id: "c", name: "Production" }, ...over }) as PartnerTaskTemplate

const cut = step("cut")
const sew = step("sew")
const pre = step("pre", { category: { id: "p", name: "Pre Production" } as any })
const mine = step("mine", { owner: "partner", editable: true, category: null as any })
const qc = step("jytqc", { done_by: "jyt" })
const all = [cut, sew, pre, mine, qc]

describe("run steps", () => {
  it("untouched shows the usual steps with JYT's check apart, and sends nothing", () => {
    const r = resolveRunSteps(all, ["cut", "sew", "jytqc"], null)
    expect(r.steps.map((s) => s.id)).toEqual(["cut", "sew"])
    expect(r.jytCheck?.id).toBe("jytqc")
    expect(stepsPayload(null)).toEqual({})
  })
  it("keeps the picked order, drops deleted ids, and never lets JYT's check be picked", () => {
    const r = resolveRunSteps(all, ["cut", "sew", "jytqc"], ["mine", "gone", "jytqc", "cut"])
    expect(r.steps.map((s) => s.id)).toEqual(["mine", "cut"])
    expect(stepsPayload(["mine", "cut"])).toEqual({ task_template_ids: ["mine", "cut"] })
    expect(stepsPayload([])).toEqual({})
  })
  it("offers production steps and the partner's own, each once", () => {
    expect(addableSteps(all, [cut]).map((s) => s.id)).toEqual(["sew", "mine"])
  })
})

describe("goods transfers", () => {
  it("cancels only an unbooked draft", () => {
    expect(canCancelTransfer({ status: "draft", shipment_id: null } as any)).toBe(true)
    expect(canCancelTransfer({ status: "draft", shipment_id: "s" } as any)).toBe(false)
    for (const status of ["in_transit", "delivered", "cancelled"]) {
      expect(canCancelTransfer({ status, shipment_id: null } as any)).toBe(false)
    }
  })
  it("counts in only what is still coming to the producer's own place", () => {
    const at = (status: string, to: string | null) => canReceiveTransfer({ status, to_location_id: to } as any, ["mine"])
    expect([at("draft", "mine"), at("in_transit", "mine")]).toEqual([true, true])
    expect([at("in_transit", "jyt"), at("in_transit", null), at("delivered", "mine"), at("cancelled", "mine")]).toEqual([false, false, false, false])
  })
  it("a count of 0 is a count, and a stage handover is not a delivery", () => {
    expect(receivedCount({ status: "delivered", quantity: 6, received_quantity: 0 } as any)).toBe(0)
    expect(receivedCount({ status: "in_transit", quantity: 6, received_quantity: null } as any)).toBe(6)
    expect(isStageHandover({ metadata: { handover_to_run_id: "r" } } as any)).toBe(true)
    expect(isStageHandover({ metadata: null } as any)).toBe(false)
  })
})

const quality = (over: Partial<RunQuality>, job: any = null): RunQuality =>
  ({ viewer: "maker", quality_failures: [], count: 0, pay_hold: null, job: job && { id: "j", reworks_used: 1, reworks_allowed: 2, rework_task_id: null, checks: [], ...job }, ...over }) as RunQuality
const failed = (id: string, day: string, over = {}) => ({ id, result: "failed", outcome: "rework", notes: id, photos: null, by: "producer", created_at: `2026-12-${day}T00:00:00Z`, ...over })
const hold = { reason: "awaiting_quality_check", amount: 1, currency_code: "inr", held_until: null }

describe("run quality", () => {
  it("only the latest rework is open; passed checks are not failures", () => {
    const q = quality({}, { state: "rework", checks: [failed("a", "01"), failed("b", "05"), failed("p", "06", { result: "passed", outcome: null })] })
    expect(qualityRows(q).map((r) => [r.id, r.state])).toEqual([["b", "rework"], ["a", "reworked"]])
    const back = quality({}, { state: "awaiting_check", checks: [failed("a", "01")] })
    expect(qualityRows(back)[0].state).toBe("reworked")
  })
  it("a failed sample: asked, then JYT, then settled on one line", () => {
    const asked = (over = {}) => failed("s", "01", { outcome: "asked_maker", ...over })
    const rows = (checks: any[], state = "fault_asked") => qualityRows(quality({}, { state, checks }))
    expect(rows([asked()])[0].state).toBe("asked_maker")
    expect(rows([asked({ fault_answer: "no_answer" })], "fault_with_jyt")[0]).toMatchObject({ state: "with_jyt", fault: { answer: "no_answer" } })
    expect(rows([asked({ fault_answer: "disagreed", fault_answer_note: "As drawn", fault_decision: "not_maker", fault_decision_reason: "It matches" })], "checked")).toEqual([
      expect.objectContaining({ state: "not_maker", fault: { answer: "disagreed", note: "As drawn", decision: "not_maker", reason: "It matches" } }),
    ])
    const redone = rows([asked({ fault_answer: "agreed" }), failed("r", "02")], "rework")
    expect(redone.map((r) => [r.id, r.state, r.fault?.answer])).toEqual([["r", "rework", "agreed"]])
    // Another try failed too: it is asked about on its own.
    expect(rows([asked({ fault_answer: "agreed" }), failed("r", "02"), asked({ id: "s2", created_at: "2026-12-05T00:00:00Z" })]).map((r) => [r.id, r.state])).toEqual([["s2", "asked_maker"], ["r", "reworked"]])
  })
  it("only the maker answers, and only while they are asked", () => {
    expect(canAnswerFault(quality({}, { state: "fault_asked" }))).toBe(true)
    expect(canAnswerFault(quality({ viewer: "producer" }, { state: "fault_asked" }))).toBe(false)
    expect(canAnswerFault(quality({}, { state: "fault_with_jyt" }))).toBe(false)
  })
  it("a failure that is not the maker's fault says so", () => {
    const f = { id: "f", quantity: "2", fault: "not_maker", status: "open", reason: "Dye", notes: null, photos: null, created_at: "2026-12-01T00:00:00Z" }
    expect(qualityRows(quality({ quality_failures: [f] as any, count: 1 }))[0]).toMatchObject({ state: "not_maker", quantity: 2 })
  })
  it("a rework task still being made is not linked", () => {
    expect(openReworkTaskId(quality({}, { state: "rework", rework_task_id: "claiming" }))).toBeNull()
    expect(openReworkTaskId(quality({}, { state: "rework", rework_task_id: "task_1" }))).toBe("task_1")
    expect(openReworkTaskId(quality({}, { state: "awaiting_check", rework_task_id: "task_1" }))).toBeNull()
  })
  it("stays hidden until there is something to say", () => {
    expect(showQuality(quality({ pay_hold: hold as any }, { state: "with_maker" }))).toBe(false)
    expect(showQuality(quality({ pay_hold: hold as any }, { state: "awaiting_check" }))).toBe(true)
    expect(showQuality(quality({ viewer: "producer" }, { state: "awaiting_check" }))).toBe(true)
    expect(showQuality(quality({ viewer: "producer" }, { state: "with_maker" }))).toBe(false)
    expect(showQuality(quality({}))).toBe(false)
  })
})
