import { reverseVoidedShippingChargeJob } from "../reverse-voided-shipping-charge-job"

// Neelkala #5026's real fee row (2026-12-15), trimmed.
const feeRow = () => ({
  id: "01FAKE01710000000000000171",
  order_id: "order_5026",
  currency_code: "inr",
  shipping_amount: 68.94,
  shipping_currency_code: "INR",
  shipping_carrier: "delhivery",
  metadata: {
    kind: "retail",
    shipping_charges: [
      {
        fx: null,
        awb: "41712510000195",
        amount: 68.94,
        carrier: "delhivery",
        weight_kg: 0.035,
        recorded_at: "2026-12-15T04:46:52.534Z",
        currency_code: "INR",
        fulfillment_id: "ful_5026",
      },
    ],
  },
})

const container = (fee: any) => {
  const updates: any[] = []
  return {
    updates,
    resolve: () => ({
      findFeeForOrder: async () => fee,
      updatePartnerFees: async (u: any[]) => updates.push(...u),
    }),
  }
}

const params = { order_id: "order_5026", fulfillment_id: "ful_5026", awb: "41712510000195", reason: "voided at Delhivery" }

describe("reverse-voided-shipping-charge", () => {
  it("preview writes nothing and names the line", async () => {
    const c = container(feeRow())
    const r = await reverseVoidedShippingChargeJob.run(c as any, { dry_run: true, params } as any)
    expect(r.applied).toBe(false)
    expect(c.updates).toHaveLength(0)
    expect(r.changes[0]).toMatchObject({ before: 68.94, after: 0 })
  })

  it("apply removes the charge and keeps an audit line", async () => {
    const c = container(feeRow())
    const r = await reverseVoidedShippingChargeJob.run(c as any, { dry_run: false, params } as any)
    expect(r.applied).toBe(true)
    const u = c.updates[0]
    expect(u.metadata.shipping_charges).toEqual([])
    expect(Number(u.shipping_amount ?? 0)).toBe(0)
    expect(u.metadata.shipping_reversals[0]).toMatchObject({ awb: "41712510000195", amount: 68.94, reason: "voided at Delhivery" })
  })

  it("reverses Delhivery AND records the real DTDC cost in one write (#5026)", async () => {
    const c = container(feeRow())
    const r = await reverseVoidedShippingChargeJob.run(c as any, {
      dry_run: false,
      params: { ...params, record_carrier: "dtdc", record_awb: "7X118428140", record_amount: 101.47 },
    } as any)
    expect(r.applied).toBe(true)
    expect(c.updates).toHaveLength(1)
    const u = c.updates[0]
    expect(u.metadata.shipping_charges).toEqual([
      expect.objectContaining({ carrier: "dtdc", awb: "7X118428140", amount: 101.47, fulfillment_id: "ful_5026" }),
    ])
    expect(Number(u.shipping_amount)).toBe(101.47)
    expect(u.metadata.shipping_reversals[0]).toMatchObject({ carrier: "delhivery", awb: "41712510000195", amount: 68.94 })
  })

  it("refuses a partial record_* set", async () => {
    const c = container(feeRow())
    await expect(
      reverseVoidedShippingChargeJob.run(c as any, { dry_run: true, params: { ...params, record_amount: 101.47 } } as any)
    ).rejects.toThrow(/go together/)
  })

  it("refuses a different AWB (never another box's freight)", async () => {
    const c = container(feeRow())
    const r = await reverseVoidedShippingChargeJob.run(c as any, { dry_run: false, params: { ...params, awb: "7X118428140" } } as any)
    expect(r.applied).toBe(false)
    expect(c.updates).toHaveLength(0)
  })
})
