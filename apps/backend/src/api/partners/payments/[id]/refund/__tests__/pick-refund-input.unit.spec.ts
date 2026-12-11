import { pickRefundInput } from "../pick-refund-input"

describe("pickRefundInput", () => {
  it("passes what partner-ui sends: amount, note, refund_reason_id", () => {
    expect(
      pickRefundInput({ amount: 250, note: "damaged", refund_reason_id: "refr_1" }, "pay_1", "partner_1")
    ).toEqual({
      payment_id: "pay_1",
      created_by: "partner_1",
      amount: 250,
      note: "damaged",
      refund_reason_id: "refr_1",
    })
  })

  it("a body payment_id / created_by can never override the URL and auth", () => {
    const out = pickRefundInput(
      { payment_id: "pay_someone_else", created_by: "admin_x", amount: 10 },
      "pay_1",
      "partner_1"
    )
    expect(out.payment_id).toBe("pay_1")
    expect(out.created_by).toBe("partner_1")
  })

  it("drops unknown fields and wrong types", () => {
    expect(
      pickRefundInput(
        { amount: "100", note: 5, refund_reason_id: "", idempotency_key: "k", extra: true },
        "pay_1",
        undefined
      )
    ).toEqual({ payment_id: "pay_1" })
  })

  it("omits amount when absent (workflow refunds in full)", () => {
    expect(pickRefundInput({}, "pay_1", "partner_1")).toEqual({
      payment_id: "pay_1",
      created_by: "partner_1",
    })
    expect(pickRefundInput(null, "pay_1", "partner_1").amount).toBeUndefined()
  })

  it("rejects non-finite amounts", () => {
    expect(pickRefundInput({ amount: NaN }, "pay_1", undefined).amount).toBeUndefined()
    expect(pickRefundInput({ amount: Infinity }, "pay_1", undefined).amount).toBeUndefined()
  })
})
