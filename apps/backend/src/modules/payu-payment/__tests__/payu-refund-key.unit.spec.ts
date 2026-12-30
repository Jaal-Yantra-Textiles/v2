import { refundTokenOf } from "../../../lib/payments/payu-refund"
import PayUPaymentProviderService from "../service"

/** Medusa hands the provider a key on every refund. Only one the caller gave means "the same refund". */
const provider = () =>
  new (PayUPaymentProviderService as any)(
    { logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } },
    { merchant_key: "K", merchant_salt: "S", mode: "test" }
  )

describe("PayU refunds by key", () => {
  const realFetch = global.fetch
  const sent: URLSearchParams[] = []
  beforeEach(() => {
    sent.length = 0
    global.fetch = (async (_u: string, init: any) => {
      sent.push(new URLSearchParams(init.body))
      return { json: async () => ({ status: 1, msg: "Refund Request Queued", error_code: 102, request_id: "9", transaction_details: {} }) }
    }) as any
  })
  afterAll(() => {
    global.fetch = realFetch
  })
  const refund = (idempotency_key?: string) =>
    provider().refundPayment({ data: { mihpayid: "1" }, amount: 5, context: { idempotency_key } })

  it("a caller's key: PayU is asked first, and the token follows from the key", async () => {
    const out = await refund("deposit:1")
    expect(sent.map((s) => s.get("command"))).toEqual(["check_action_status", "cancel_refund_transaction"])
    expect(sent[1].get("var2")).toBe(refundTokenOf("deposit:1", 0))
    expect(out.data).toMatchObject({ refund_id: refundTokenOf("deposit:1", 0), refund_request_id: "9" })
  })
  it.each([undefined, "ref_01ABC"])("no caller's key (%s): one call with a fresh token, as before", async (key) => {
    await refund(key)
    await refund(key)
    expect(sent.map((s) => s.get("command"))).toEqual(["cancel_refund_transaction", "cancel_refund_transaction"])
    expect(sent[0].get("var2")).toMatch(/^rf/)
    expect(sent[0].get("var2")).not.toBe(sent[1].get("var2"))
  })
})
