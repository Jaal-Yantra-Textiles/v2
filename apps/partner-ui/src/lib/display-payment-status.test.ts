import { describe, expect, it } from "vitest"

import { displayPaymentStatus } from "../hooks/api/partner-payment-submissions"

describe("displayPaymentStatus", () => {
  it("shows Paid for a Pending payout whose money arrived outside the app (Shramdaan)", () => {
    expect(displayPaymentStatus({ status: "Pending", paid_in_full: true })).toBe("Paid")
    expect(displayPaymentStatus({ status: "Draft", paid_in_full: true })).toBe("Paid")
  })
  it("keeps the stored status otherwise", () => {
    expect(displayPaymentStatus({ status: "Pending", paid_in_full: false })).toBe("Pending")
    expect(displayPaymentStatus({ status: "Draft" })).toBe("Draft")
    expect(displayPaymentStatus({ status: "Rejected", paid_in_full: true })).toBe("Rejected")
  })
})
