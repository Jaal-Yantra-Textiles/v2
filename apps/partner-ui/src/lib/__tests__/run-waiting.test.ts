import { describe, expect, it } from "vitest"

import { trackingPhase } from "../../components/work-orders/estimate-job-tracking"
import { isWaitingStage } from "../run-phase"

const job = { status: "approved", metadata: { source: "partner.estimate_accepted" } }

describe("isWaitingStage", () => {
  it("is a maker's job that has not opened yet", () => {
    expect(isWaitingStage(job)).toBe(true)
    expect(isWaitingStage({ ...job, status: "sent_to_partner" })).toBe(false)
    expect(isWaitingStage(null)).toBe(false)
  })

  it("is not the producer's own run, nor a JYT run", () => {
    expect(isWaitingStage({ ...job, estimate_job: { state: "sent" } })).toBe(false)
    expect(isWaitingStage({ status: "approved", metadata: null })).toBe(false)
  })
})

describe("trackingPhase", () => {
  const run = { status: "in_progress", started_at: null, finished_at: null, completed_at: null }
  it("says who made it once the maker is done", () => {
    expect(trackingPhase({ ...run, status: "sent_to_partner" })).toBe("waiting")
    expect(trackingPhase({ ...run, started_at: "2026-12-01" })).toBe("making")
    expect(trackingPhase({ ...run, started_at: "2026-12-01", finished_at: "2026-12-02" })).toBe("made")
    expect(trackingPhase({ ...run, status: "completed" })).toBe("made")
    expect(trackingPhase({ ...run, status: "awaiting_reassignment", started_at: "2026-12-01" })).toBe("stopped")
  })
})
