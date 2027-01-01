const runMock = jest.fn().mockResolvedValue({ result: {} })

jest.mock("@medusajs/core-flows", () => ({
  createPaymentSessionsWorkflow: jest.fn(() => ({ run: runMock })),
}))
jest.mock("@medusajs/framework/http", () => ({
  refetchEntity: jest.fn().mockResolvedValue({ id: "pay_col_1" }),
}))
jest.mock(
  "../../../../../../modules/payu-payment/lib/resolve-partner-creds",
  () => ({
    resolvePartnerPayuCredentials: jest.fn().mockResolvedValue(null),
    resolveSalesChannelForCollection: jest.fn().mockResolvedValue(undefined),
    payuContext: jest.fn(() => ({})),
  })
)
jest.mock(
  "../../../../../../modules/stripe-connect-payment/lib/resolve-connect",
  () => ({
    resolvePartnerConnect: jest.fn().mockResolvedValue(null),
    connectContext: jest.fn(() => ({})),
  })
)

/**
 * #2643 — the route re-aligns a deposit before opening a session, reading the
 * collection's cart through `query`. These cases are about the customer and
 * the save-card flag, so the collection has no cart: the re-align is a no-op.
 * Nor is it a buying request's deposit (#2984), which this route refuses.
 */
const noCartScope = () => ({
  resolve: jest.fn(() => ({
    graph: jest.fn().mockResolvedValue({ data: [] }),
    listPartnerQuoteEnquiryDeposits: jest.fn().mockResolvedValue([]),
  })),
})

const resolveCollectionPaymentContext = jest.fn()
jest.mock("../../../../../../lib/payments/resolve-collection-customer", () => ({
  resolveCollectionPaymentContext: (...a: any[]) =>
    resolveCollectionPaymentContext(...a),
}))

import { POST } from "../route"

const makeRes = () =>
  ({ status: jest.fn().mockReturnThis(), json: jest.fn() }) as any

/**
 * The guest B2B buyer's card must still be attachable (#1792 tail).
 *
 * `auth_context.actor_id` is undefined for a guest, and a quote buyer is
 * DELIBERATELY a guest — the token is the credential, no account required. So
 * reading the customer from auth meant precisely the buyers whose card we want
 * to keep were the ones who never got a Stripe Customer.
 *
 * 🔑 Asserted on `mock.calls` AFTER the call rather than inside the mock: an
 * `expect()` thrown inside a mocked function can be swallowed by a `catch` in
 * the code under test, and the spec then passes while the bug stands.
 */
describe("POST /store/payment-collections/:id/payment-sessions", () => {
  beforeEach(() => {
    runMock.mockClear()
    resolveCollectionPaymentContext.mockReset()
  })

  it("takes the customer from the CART when the caller is a guest", async () => {
    resolveCollectionPaymentContext.mockResolvedValue({
      customer_id: "cus_from_cart",
      plan: { basis: "deposit" },
    })

    await POST(
      {
        params: { id: "pay_col_1" },
        body: { provider_id: "pp_stripe_stripe" },
        scope: noCartScope(),
        // No auth_context at all — this IS the guest case.
      } as any,
      makeRes()
    )

    const input = runMock.mock.calls[0][0].input
    expect(input.customer_id).toBe("cus_from_cart")
  })

  it("asks Stripe to keep the card when a balance follows", async () => {
    resolveCollectionPaymentContext.mockResolvedValue({
      customer_id: "cus_from_cart",
      plan: { basis: "deposit" },
    })

    await POST(
      {
        params: { id: "pay_col_1" },
        body: { provider_id: "pp_stripe_stripe" },
        scope: noCartScope(),
      } as any,
      makeRes()
    )

    expect(runMock.mock.calls[0][0].input.data).toEqual({
      setup_future_usage: "off_session",
    })
  })

  /**
   * Afterpay: a top-level `setup_future_usage` makes Stripe hide it. An AUD
   * deposit on the Australian account asks for the card per method instead.
   */
  it("does not hide Afterpay on an AUD deposit on the Australian account", async () => {
    resolveCollectionPaymentContext.mockResolvedValue({
      customer_id: "cus_from_cart",
      plan: { basis: "deposit" },
      currency_code: "aud",
    })

    await POST(
      {
        params: { id: "pay_col_1" },
        body: { provider_id: "pp_stripe_stripe-au" },
        scope: noCartScope(),
      } as any,
      makeRes()
    )

    const data = runMock.mock.calls[0][0].input.data
    expect("setup_future_usage" in data).toBe(false)
    expect(data).toEqual({
      payment_method_options: { card: { setup_future_usage: "off_session" } },
    })
  })

  it("an AUD deposit on the main account is unchanged", async () => {
    resolveCollectionPaymentContext.mockResolvedValue({
      customer_id: "cus_from_cart",
      plan: { basis: "deposit" },
      currency_code: "aud",
    })

    await POST(
      {
        params: { id: "pay_col_1" },
        body: { provider_id: "pp_stripe_stripe" },
        scope: noCartScope(),
      } as any,
      makeRes()
    )

    expect(runMock.mock.calls[0][0].input.data).toEqual({
      setup_future_usage: "off_session",
    })
  })

  it("keeps no card when the whole total is being paid now", async () => {
    resolveCollectionPaymentContext.mockResolvedValue({
      customer_id: "cus_from_cart",
      plan: { basis: "full" },
    })

    await POST(
      {
        params: { id: "pay_col_1" },
        body: { provider_id: "pp_stripe_stripe" },
        scope: noCartScope(),
      } as any,
      makeRes()
    )

    const data = runMock.mock.calls[0][0].input.data
    expect("setup_future_usage" in data).toBe(false)
  })

  /**
   * A signed-in shopper on a cart with no customer bound must still work —
   * the cart is preferred, but auth remains the fallback, not the other way
   * round.
   */
  it("falls back to the authenticated caller when the cart names nobody", async () => {
    resolveCollectionPaymentContext.mockResolvedValue({
      customer_id: undefined,
      plan: undefined,
    })

    await POST(
      {
        params: { id: "pay_col_1" },
        body: { provider_id: "pp_stripe_stripe" },
        scope: noCartScope(),
        auth_context: { actor_id: "cus_signed_in" },
      } as any,
      makeRes()
    )

    expect(runMock.mock.calls[0][0].input.customer_id).toBe("cus_signed_in")
  })
})
