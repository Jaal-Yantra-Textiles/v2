import { foldRunClaimTallies, priorRunLineFromItem } from "../run-claims"
import { heldTwinIdsOf } from "../apply-run-retention"
import { netPayoutAmount } from "../applied-credits"
import { failedPiecesOutstanding, madeQuantity } from "../../../production-runs/lib/run-quality-failures"

const held = (status: string) => ({
  source_type: "retention",
  production_run_ids: [],
  quantity: 1,
  amount: 1440,
  cost_breakdown: { production_run_id: "run_1", pay_now_submission_id: "sub_pay" },
  submission: { id: "sub_held", status, held_for_run_id: "run_1" },
})

describe("#3095 — a held line is part of its run's claim", () => {
  it("claims its run wholly while it lives", () => {
    const tally = foldRunClaimTallies([priorRunLineFromItem(held("Draft"))!]).get("run_1")
    expect(tally?.claimed_wholly).toBe(true)
  })
  it("releases the run once Rejected", () => {
    expect(foldRunClaimTallies([priorRunLineFromItem(held("Rejected"))!]).get("run_1")).toBeUndefined()
  })
  it("does not block its own pay-now twin", () => {
    expect(priorRunLineFromItem(held("Draft"), "sub_pay")).toBeNull()
    expect(priorRunLineFromItem(held("Draft"), "sub_other")).not.toBeNull()
  })
  it("leaves ordinary lines as they were", () => {
    const line = priorRunLineFromItem({ production_run_ids: ["run_2"], quantity: 3, submission: { id: "s", status: "Draft" } })
    expect(line).toMatchObject({ production_run_ids: ["run_2"], quantity: 3 })
  })
  it("finds the held twins named on a pay-now line", () => {
    expect(heldTwinIdsOf([{ cost_breakdown: { retention: { held_submission_id: "sub_held" } } }, { cost_breakdown: null }])).toEqual([
      "sub_held",
    ])
  })
})

describe("#3095 — owed credits come off what is paid", () => {
  it("pays total less applied credits, never below 0", () => {
    expect(netPayoutAmount(6000, 3360)).toBe(2640)
    expect(netPayoutAmount("6000", 0)).toBe(6000)
    expect(netPayoutAmount(100, 500)).toBe(0)
  })
})

describe("#3095 — the failure cap", () => {
  it("is the pieces paid for: min(made, ordered)", () => {
    expect(madeQuantity({ quantity: 10, produced_quantity: 12 })).toBe(10)
    expect(madeQuantity({ quantity: 10, produced_quantity: 8 })).toBe(8)
    expect(madeQuantity({ quantity: 10, produced_quantity: null })).toBe(10)
  })
  it("ignores a maker's own not-my-fault report when staff record", () => {
    const rows = [
      { quantity: 8, status: "open", fault: "not_maker", recorded_by_type: "partner" },
      { quantity: 1, status: "rework", fault: "maker", recorded_by_type: "admin" },
    ]
    expect(failedPiecesOutstanding(rows)).toBe(9)
    expect(failedPiecesOutstanding(rows, { forStaff: true })).toBe(1)
  })
})
