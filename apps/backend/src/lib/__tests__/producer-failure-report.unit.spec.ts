import { estimatePieceShare, runPayableOffer } from "../../workflows/production-runs/lib/run-payable"
import { ESTIMATE_RUN_SOURCE } from "../../workflows/design-inquiries/estimate-job-constants"
import { failureReportWindow, passedPieces } from "../producer-failure-report"

describe("until when a producer may report failed pieces", () => {
  const passed = "2026-06-01T10:00:00.000Z"
  const job = (over: any = {}) => ({ production_run_id: "run_1", quality_checked_at: passed, checks: [{ result: "passed" }], ...over })
  const at = (iso: string) => new Date(iso)

  it("seven days from the pass, the last moment included", () => {
    expect(failureReportWindow(job(), "run_1", at("2026-06-08T10:00:00.000Z"))).toEqual({ until: "2026-06-08T10:00:00.000Z", blocked: null })
    expect(failureReportWindow(job(), "run_1", at("2026-06-08T10:00:00.001Z")).blocked).toBe("window_closed")
  })

  it("not before the pass, not on a run the job left, not when JYT settled the check", () => {
    const now = at("2026-06-02T10:00:00.000Z")
    expect(failureReportWindow(job({ quality_checked_at: null }), "run_1", now).blocked).toBe("not_passed")
    expect(failureReportWindow(null, "run_1", now).blocked).toBe("not_passed")
    expect(failureReportWindow(job(), "run_old", now).blocked).toBe("other_maker")
    expect(failureReportWindow(job({ checks: [{ result: "failed", outcome: "partial_credit" }] }), "run_1", now).blocked).toBe("settled_by_jyt")
  })

  it("pieces passed: the good ones, never above what was ordered or what arrived", () => {
    expect(passedPieces({ quantity: 10, produced_quantity: 8, rejected_quantity: 2 })).toBe(8)
    expect(passedPieces({ quantity: 10, produced_quantity: 12 })).toBe(10)
    expect(passedPieces({ quantity: 10, produced_quantity: 8, arrived_quantity: 5 })).toBe(5)
    expect(passedPieces({ quantity: 10, produced_quantity: 8, arrived_quantity: 0 })).toBe(0)
    expect(passedPieces({ quantity: 10, produced_quantity: 8, arrived_quantity: null })).toBe(8)
  })
})

describe("a maker's job is paid for the good pieces", () => {
  const run = (over: any) =>
    ({ quantity: 6, partner_cost_estimate: 4800, cost_type: "total", metadata: { source: ESTIMATE_RUN_SOURCE }, ...over }) as any

  it("4 good and 2 failed pays four sixths; all failed pays nothing; no count yet offers what was ordered", () => {
    expect(runPayableOffer(run({ produced_quantity: 4, rejected_quantity: 2 })).amount).toBe(3200)
    expect(runPayableOffer(run({ produced_quantity: 0, rejected_quantity: 6 })).amount).toBe(0)
    expect(estimatePieceShare(run({ produced_quantity: 0, rejected_quantity: 6 }))).toBe(0)
    expect(estimatePieceShare(run({ produced_quantity: null }))).toBe(1)
  })
})
