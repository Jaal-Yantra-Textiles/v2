import PayUPaymentProviderService from "../../../modules/payu-payment/service"
import { providerAmount } from "../provider-amount"

describe("the amount Medusa hands a provider", () => {
  it("reads a refund's raw database value as well as a number", () => {
    for (const v of [200, "200", { value: "200", precision: 20 }]) expect(providerAmount(v)).toBe(200)
  })

  it("PayU is asked for the real refund amount", async () => {
    const realFetch = global.fetch
    const bodies: string[] = []
    global.fetch = jest.fn(async (_u: any, init: any) => {
      bodies.push(String(init.body))
      return { text: async () => `{"status":1,"error_code":102,"request_id":"r1"}`, json: async () => ({ status: 1, error_code: 102, request_id: "r1" }) }
    }) as any
    try {
      const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as any
      const payu = new PayUPaymentProviderService({ logger } as any, { merchant_key: "k", merchant_salt: "s", mode: "test", auto_capture: true } as any)
      await payu.refundPayment({ data: { mihpayid: "m1", txnid: "t1" }, amount: { value: "199.5", precision: 20 } } as any)
      expect(new URLSearchParams(bodies[0]).get("var3")).toBe("199.50")
    } finally {
      global.fetch = realFetch
    }
  })
})
