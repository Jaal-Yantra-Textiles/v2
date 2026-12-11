import { describe, expect, it } from "vitest"

import { QuoteBuyerSchema } from "../schema"

const base = {
  destination_country_code: "in",
  currency_code: "inr",
}

describe("QuoteBuyerSchema — buyer email and enquiry quotes (#2856)", () => {
  it("requires the buyer email on an ordinary quote", () => {
    const r = QuoteBuyerSchema.safeParse({ ...base, buyer_email: "" })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0].path).toEqual(["buyer_email"])
  })

  it("allows a blank email on an enquiry quote (the producer's email is used)", () => {
    expect(
      QuoteBuyerSchema.safeParse({ ...base, buyer_email: "", enquiry_id: "qenq_1" }).success
    ).toBe(true)
  })

  it("still refuses a malformed email on an enquiry quote", () => {
    expect(
      QuoteBuyerSchema.safeParse({ ...base, buyer_email: "nope", enquiry_id: "qenq_1" }).success
    ).toBe(false)
  })

  it("accepts a real email either way", () => {
    expect(QuoteBuyerSchema.safeParse({ ...base, buyer_email: "a@b.co" }).success).toBe(true)
  })
})
