import { recordDelhiveryCostForFulfillment } from "../record-courier-cost"

const container = (rows: Record<string, any[]>, billing: any) => ({
  resolve: (key: string) =>
    key === "query"
      ? { graph: async ({ entity }: any) => ({ data: rows[entity] ?? [] }) }
      : billing,
})

const base = {
  fulfillment: [{ id: "ful_1", provider_id: "delhivery_delhivery", location_id: "sloc_neelkala", data: { waybill: "AWB1", weight_grams: 300 } }],
  stock_location: [{ id: "sloc_neelkala", address: { postal_code: "742304" } }],
  order: [{ id: "order_5026", currency_code: "inr", shipping_address: { postal_code: "400093" } }],
}

describe("recordDelhiveryCostForFulfillment", () => {
  it("prices the lane and weight we declared and charges it to the partner's fee row", async () => {
    const calls: any[] = []
    const billing = { recordShippingChargeForOrder: async (id: string, c: any) => (calls.push([id, c]), { id: "fee" }) }
    const quotes: any[] = []
    const r = await recordDelhiveryCostForFulfillment(
      container(base, billing) as any,
      { order_id: "order_5026", fulfillment_id: "ful_1" },
      { quote: async (q) => (quotes.push(q), 71.5) }
    )
    expect(r).toEqual({ recorded: true, reason: "recorded", amount: 71.5 })
    expect(quotes).toEqual([{ origin_pincode: "742304", destination_pincode: "400093", weight_grams: 300 }])
    expect(calls).toEqual([["order_5026", { fulfillment_id: "ful_1", amount: 71.5, currency_code: "INR", carrier: "delhivery", awb: "AWB1", weight_kg: 0.3 }]])
  })
  it("leaves a self-shipped (manual) fulfilment alone", async () => {
    const billing = { recordShippingChargeForOrder: jest.fn() }
    const rows = { ...base, fulfillment: [{ ...base.fulfillment[0], provider_id: "manual_manual" }] }
    const r = await recordDelhiveryCostForFulfillment(container(rows, billing) as any, { order_id: "order_5026", fulfillment_id: "ful_1" }, { quote: async () => 70 })
    expect(r.reason).toBe("not delhivery")
    expect(billing.recordShippingChargeForOrder).not.toHaveBeenCalled()
  })
  it("records nothing when Delhivery gives no price", async () => {
    const billing = { recordShippingChargeForOrder: jest.fn() }
    const r = await recordDelhiveryCostForFulfillment(container(base, billing) as any, { order_id: "order_5026", fulfillment_id: "ful_1" }, { quote: async () => null })
    expect(r.reason).toBe("no quote")
    expect(billing.recordShippingChargeForOrder).not.toHaveBeenCalled()
  })
})
