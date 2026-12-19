import { HANDOVER_TO_RUN_KEY, isEstimateRun, stageReadiness } from "../estimate-stage"
import { whyEarlierStageBlocksAccept } from "../../../design-inquiries/earlier-stage"

/** #2935 — when a later stage of a producer's quote job may start. */
describe("stageReadiness", () => {
  const handover = (over: Record<string, any> = {}) => ({
    production_run_id: "up",
    status: "delivered",
    metadata: { [HANDOVER_TO_RUN_KEY]: "down" },
    ...over,
  })

  it("starts when the earlier run is completed and its pieces were received for this run", () => {
    expect(stageReadiness("down", ["up"], [{ id: "up", status: "completed" }], [handover()])).toEqual({
      ready: true,
      waiting_on: [],
    })
  })

  it("waits for the earlier maker to finish, even if pieces arrived", () => {
    const r = stageReadiness("down", ["up"], [{ id: "up", status: "in_progress" }], [handover()])
    expect(r).toEqual({ ready: false, waiting_on: [{ run_id: "up", reason: "not_finished" }] })
  })

  it("waits while the pieces are still in transit", () => {
    const r = stageReadiness("down", ["up"], [{ id: "up", status: "completed" }], [handover({ status: "in_transit" })])
    expect(r.waiting_on).toEqual([{ run_id: "up", reason: "not_received" }])
  })

  it("does not count pieces handed to a different stage", () => {
    const r = stageReadiness(
      "down",
      ["up"],
      [{ id: "up", status: "completed" }],
      [handover({ metadata: { [HANDOVER_TO_RUN_KEY]: "other" } }), handover({ metadata: null })]
    )
    expect(r.ready).toBe(false)
  })

  it("does not count a transfer off some other run", () => {
    const r = stageReadiness("down", ["up"], [{ id: "up", status: "completed" }], [handover({ production_run_id: "x" })])
    expect(r.ready).toBe(false)
  })

  it("reports a cancelled or missing earlier stage instead of waiting silently", () => {
    expect(stageReadiness("down", ["up"], [{ id: "up", status: "cancelled" }], []).waiting_on).toEqual([
      { run_id: "up", reason: "cancelled" },
    ])
    expect(stageReadiness("down", ["up"], [], []).waiting_on).toEqual([{ run_id: "up", reason: "missing" }])
  })

  it("needs every earlier stage when there are several", () => {
    const r = stageReadiness(
      "down",
      ["a", "b"],
      [
        { id: "a", status: "completed" },
        { id: "b", status: "completed" },
      ],
      [handover({ production_run_id: "a" })]
    )
    expect(r.waiting_on).toEqual([{ run_id: "b", reason: "not_received" }])
  })
})

describe("isEstimateRun", () => {
  it("is true only for runs born from an accepted estimate", () => {
    expect(isEstimateRun({ metadata: { source: "partner.estimate_accepted" } })).toBe(true)
    expect(isEstimateRun({ metadata: { source: "partner.self_serve" } })).toBe(false)
    expect(isEstimateRun({ metadata: null })).toBe(false)
    expect(isEstimateRun(null)).toBe(false)
  })
})

describe("whyEarlierStageBlocksAccept", () => {
  it("lets a standalone request be accepted", () => {
    expect(whyEarlierStageBlocksAccept(null)).toBeNull()
  })
  it("refuses a later stage until the earlier stage is a job", () => {
    expect(whyEarlierStageBlocksAccept({ inquiry_id: "i", maker_run_id: null, maker_id: null })).toMatch(
      /earlier stage first/
    )
  })
  it("accepts a later stage once the earlier stage has a maker run", () => {
    expect(whyEarlierStageBlocksAccept({ inquiry_id: "i", maker_run_id: "r", maker_id: "m" })).toBeNull()
  })
})
