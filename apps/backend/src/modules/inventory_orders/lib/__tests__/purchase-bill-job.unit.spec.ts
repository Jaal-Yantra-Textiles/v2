import {
  MAX_REWORK_TRIES,
  balanceHeldForQualityCheck,
  estimateJobState,
  jobCommission,
  jobNetAmount,
  makerOwedForJob,
  makerPayoutHold,
  makerTakeHome,
  nextFailureOutcome,
  reworkCount,
} from "../purchase-bill-job"

describe("#2753 QC — a maker's job holds the balance and the payout until checked", () => {
  const checked = new Date("2026-12-05T10:00:00Z")

  it("holds the balance while a sent job's work is unchecked", () => {
    expect(balanceHeldForQualityCheck([{ status: "sent", quality_checked_at: null }])).toBe(true)
    expect(balanceHeldForQualityCheck([{ status: "sent" }])).toBe(true)
  })

  it("releases the balance once every sent job is checked", () => {
    expect(balanceHeldForQualityCheck([{ status: "sent", quality_checked_at: checked }])).toBe(false)
    expect(
      balanceHeldForQualityCheck([
        { status: "sent", quality_checked_at: checked },
        { status: "sent", quality_checked_at: null },
      ])
    ).toBe(true)
  })

  it("a cancelled or not-yet-sent job holds nothing; a bill with no jobs is never held", () => {
    expect(balanceHeldForQualityCheck([{ status: "cancelled" }])).toBe(false)
    expect(balanceHeldForQualityCheck([{ status: "awaiting_payment" }])).toBe(false)
    expect(balanceHeldForQualityCheck([])).toBe(false)
    expect(balanceHeldForQualityCheck(null)).toBe(false)
  })

  it("the maker's payout waits for the check, then for the bill paid in full", () => {
    expect(makerPayoutHold({ status: "sent" }, { status: "deposit_paid" })).toBe("awaiting_quality_check")
    // Paid in full up front still waits for the producer to look at the work.
    expect(makerPayoutHold({ status: "sent" }, { status: "paid" })).toBe("awaiting_quality_check")
    expect(makerPayoutHold({ status: "sent", quality_checked_at: checked }, { status: "deposit_paid" })).toBe("bill_not_paid")
    expect(makerPayoutHold({ status: "sent", quality_checked_at: checked }, { status: "paid" })).toBeNull()
  })

  it("no job is not held here; a cancelled job is never paid", () => {
    expect(makerPayoutHold(null, null)).toBeNull()
    expect(makerPayoutHold({ status: "cancelled" }, { status: "deposit_paid" })).toBe("job_cancelled")
    expect(makerPayoutHold({ status: "cancelled", quality_checked_at: checked }, { status: "paid" })).toBe("job_cancelled")
  })
})

describe("#2753 QC failed — rework twice, then money back; partial credits come off the maker", () => {
  const rework = { result: "failed", outcome: "rework" }
  it("the first two failures ask for rework, the third returns the money", () => {
    expect(nextFailureOutcome([])).toBe("rework")
    expect(nextFailureOutcome([rework])).toBe("rework")
    expect(nextFailureOutcome([rework, rework])).toBe("money_back")
    expect(MAX_REWORK_TRIES).toBe(2)
  })
  it("a pass or a partial credit is not a rework try", () => {
    expect(nextFailureOutcome([{ result: "passed" }, { result: "failed", outcome: "partial_credit", credit_amount: 100 }, rework])).toBe("rework")
    expect(reworkCount([rework, { result: "passed" }])).toBe(1)
  })
  it("the maker is owed the agreed amount less JYT's partial credits", () => {
    expect(makerOwedForJob(9600, [])).toBe(9600)
    expect(makerOwedForJob("9600", [{ result: "failed", outcome: "partial_credit", credit_amount: "1200.5" }])).toBe(8399.5)
    expect(makerOwedForJob(100, [{ result: "failed", outcome: "partial_credit", credit_amount: 500 }])).toBe(0)
  })
})

describe("#2732 — a job reads by its state, not its stored status", () => {
  it("a checked job is 'checked' though its status stays 'sent'", () => {
    expect(estimateJobState({ status: "sent", quality_checked_at: new Date() })).toBe("checked")
  })
  it("walks the job's life", () => {
    expect(estimateJobState({ status: "awaiting_payment" })).toBe("awaiting_payment")
    expect(estimateJobState({ status: "sent" })).toBe("with_maker")
    expect(estimateJobState({ status: "sent", quality_check_task_id: "claiming" })).toBe("with_maker")
    expect(estimateJobState({ status: "sent", quality_check_task_id: "task_1" })).toBe("awaiting_check")
    expect(estimateJobState({ status: "sent", quality_check_task_id: "task_1", rework_task_id: "task_2" })).toBe("rework")
    expect(estimateJobState({ status: "cancelled", quality_checked_at: new Date() })).toBe("cancelled")
  })
})

describe("#2791 — JYT keeps its share FROM the maker's pay", () => {
  it("₹10,000 quoted at 15% → the maker gets ₹8,500", () => {
    expect(makerOwedForJob(10000, [], 1500)).toBe(8500)
    expect(makerTakeHome(10000, 1500)).toBe(8500)
    expect(jobCommission(10000, 1500)).toBe(1500)
  })

  it("a job accepted before #2791 (no rate) pays the maker in full", () => {
    expect(makerOwedForJob(9600, [], null)).toBe(9600)
    expect(makerOwedForJob(9600, [])).toBe(9600)
    expect(jobCommission(9600, undefined)).toBe(0)
  })

  it("the share is taken after a partial credit; the producer's side never includes it twice", () => {
    const credit = [{ result: "failed", outcome: "partial_credit", credit_amount: 1600 }]
    expect(jobNetAmount(9600, credit)).toBe(8000)
    expect(makerOwedForJob(9600, credit, 1500)).toBe(6800)
    expect(jobCommission(jobNetAmount(9600, credit), 1500)).toBe(1200)
  })

  it("rounds to paise and never goes below 0 or above 100%", () => {
    expect(makerOwedForJob(333.33, [], 1500)).toBe(283.33)
    expect(makerOwedForJob(100, [{ result: "failed", outcome: "partial_credit", credit_amount: 500 }], 1500)).toBe(0)
    expect(makerOwedForJob(100, [], 20000)).toBe(0)
  })
})
