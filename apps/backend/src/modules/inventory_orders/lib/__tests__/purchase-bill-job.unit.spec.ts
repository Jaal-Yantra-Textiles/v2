import { balanceHeldForQualityCheck, makerPayoutHold } from "../purchase-bill-job"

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

  it("no job, or a cancelled one, is not held here", () => {
    expect(makerPayoutHold(null, null)).toBeNull()
    expect(makerPayoutHold({ status: "cancelled" }, { status: "deposit_paid" })).toBeNull()
  })
})
