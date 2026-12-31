/**
 * Partner app: a payout paid outside the system and LINKED (never settled)
 * reads as paid. Suryaloom, 2026-12-08: two Pending payouts, owed ₹0.
 *
 * Run: TEST_TYPE=unit npx jest --testPathPattern="partners/payment-submissions/__tests__/paid-state"
 */
import { paidStateFor } from "../paid-state"

describe("paidStateFor", () => {
  it("a Pending payout fully covered by linked payments is paid in full (Suryaloom ₹72,760)", () => {
    expect(
      paidStateFor({ status: "Pending", total_amount: 72760 }, { kind: "payout", settled_amount: 72760 })
    ).toEqual({ paid_amount: 72760, paid_in_full: true })
  })

  it("a Draft partly covered is not paid in full (Neelkala Nov bill)", () => {
    expect(
      paidStateFor({ status: "Draft", total_amount: 116416 }, { kind: "payout", settled_amount: 2078.25 })
    ).toEqual({ paid_amount: 2078.25, paid_in_full: false })
  })

  it("credits count, and a gap under ₹1 is paid (the #2815 rule)", () => {
    expect(
      paidStateFor(
        { status: "Pending", total_amount: 1000 },
        { kind: "payout", settled_amount: 600, credited_amount: 399.5 }
      ).paid_in_full
    ).toBe(true)
  })

  it("status Paid is paid even with no linked payment row (Neelkala 4 Oct ₹30,000)", () => {
    expect(paidStateFor({ status: "Paid", total_amount: 30000 }, undefined)).toEqual({
      paid_amount: 30000,
      paid_in_full: true,
    })
  })

  it("Rejected is never paid, and no ledger row means nothing covered", () => {
    expect(
      paidStateFor({ status: "Rejected", total_amount: 4800 }, { kind: "payout", settled_amount: 4800 }).paid_in_full
    ).toBe(false)
    expect(paidStateFor({ status: "Pending", total_amount: 500 }, undefined)).toEqual({
      paid_amount: 0,
      paid_in_full: false,
    })
  })
})
