import { checkoutSessionIdFromUdf1, completeCartForCheckoutSession } from "../complete-checkout-session"

/**
 * 2026-12-03 — a partner store's PayU checkout captured ₹6,574.44 and made no
 * order: the redirect lost its publishable key, and the webhook answered
 * `cart_not_found` because a checkout's `udf1` is the payment SESSION id.
 */
const logger = { info: jest.fn(), warn: jest.fn() }

const scopeWith = (opts: {
  session?: any
  links?: any[]
  cart?: any
}) => {
  const graph = jest.fn(async ({ entity, filters }: any) => {
    if (entity === "cart_payment_collection") {
      // The guard under test: an undefined filter must never be sent.
      expect(filters.payment_collection_id).toBeTruthy()
      return { data: opts.links ?? [] }
    }
    if (entity === "cart") return { data: opts.cart ? [opts.cart] : [] }
    // No cart: is it a payment link on an order? Not here.
    if (entity === "payment_session") return { data: [] }
    throw new Error(`unexpected entity ${entity}`)
  })
  return {
    graph,
    scope: {
      resolve: (key: string) => {
        if (key === "logger") return logger
        if (key === "query") return { graph }
        if (key === "payment")
          return { listPaymentSessions: jest.fn(async () => (opts.session ? [opts.session] : [])) }
        throw new Error(`unexpected resolve ${key}`)
      },
    },
  }
}

const payuSession = { id: "payses_1", provider_id: "pp_payu_payu", payment_collection_id: "pay_col_1" }

beforeEach(() => jest.clearAllMocks())

describe("checkoutSessionIdFromUdf1", () => {
  it("recognises a payment session id and nothing else", () => {
    expect(checkoutSessionIdFromUdf1("payses_01FAKE01680000000000000168")).toBe("payses_01FAKE01680000000000000168")
    expect(checkoutSessionIdFromUdf1("cart_01FAKE9013")).toBeNull()
    expect(checkoutSessionIdFromUdf1("pbill:pbpay_1")).toBeNull()
    expect(checkoutSessionIdFromUdf1("balance:sched_1")).toBeNull()
    expect(checkoutSessionIdFromUdf1("payses_")).toBeNull()
    expect(checkoutSessionIdFromUdf1(undefined)).toBeNull()
  })
})

describe("completeCartForCheckoutSession", () => {
  it("finds the cart behind the session and completes it (the order #5024 case)", async () => {
    const { scope } = scopeWith({ session: payuSession, links: [{ cart_id: "cart_1" }], cart: { id: "cart_1", completed_at: null } })
    const completeCart = jest.fn(async () => ({ order_id: "order_5024" }))
    const out = await completeCartForCheckoutSession(scope, "payses_1", { completeCart })
    expect(completeCart).toHaveBeenCalledWith(scope, "cart_1")
    expect(out).toEqual({ completed: true, order_id: "order_5024", reason: "completed" })
  })

  /**
   * 🔴 A dedicated instance pays PayU through JYT (#343): its session's
   * provider is `pp_jyt-link-payu_jyt-link-payu`. It used to be refused as
   * "not a PayU session", so the buyer paid and no order was placed.
   */
  it("completes a cart paid by PayU through the JYT link (dedicated instance)", async () => {
    const session = { ...payuSession, provider_id: "pp_jyt-link-payu_jyt-link-payu" }
    const { scope } = scopeWith({ session, links: [{ cart_id: "cart_1" }], cart: { id: "cart_1", completed_at: null } })
    const completeCart = jest.fn(async () => ({ order_id: "order_inst_1" }))
    const out = await completeCartForCheckoutSession(scope, "payses_1", { completeCart })
    expect(out).toEqual({ completed: true, order_id: "order_inst_1", reason: "completed" })
  })

  it("does nothing twice: an already completed cart is left alone", async () => {
    const { scope } = scopeWith({ session: payuSession, links: [{ cart_id: "cart_1" }], cart: { id: "cart_1", completed_at: new Date() } })
    const completeCart = jest.fn()
    const out = await completeCartForCheckoutSession(scope, "payses_1", { completeCart })
    expect(completeCart).not.toHaveBeenCalled()
    expect(out.reason).toBe("already_completed")
  })

  it("never touches a session that is not PayU's", async () => {
    const { scope } = scopeWith({ session: { ...payuSession, provider_id: "pp_stripe_stripe" } })
    const completeCart = jest.fn()
    const out = await completeCartForCheckoutSession(scope, "payses_1", { completeCart })
    expect(completeCart).not.toHaveBeenCalled()
    expect(out.reason).toBe("not_a_payu_session")
  })

  it("refuses before querying when the session has no collection (an undefined filter is no filter)", async () => {
    const { scope, graph } = scopeWith({ session: { ...payuSession, payment_collection_id: null } })
    const out = await completeCartForCheckoutSession(scope, "payses_1", { completeCart: jest.fn() })
    expect(graph).not.toHaveBeenCalled()
    expect(out.reason).toBe("no_payment_collection")
  })

  it("reports an unknown session or cart instead of guessing", async () => {
    expect((await completeCartForCheckoutSession(scopeWith({}).scope, "payses_x")).reason).toBe("session_not_found")
    expect(
      (await completeCartForCheckoutSession(scopeWith({ session: payuSession, links: [] }).scope, "payses_1")).reason
    ).toBe("cart_not_found")
  })

  it("a refused authorisation (PayU has no success yet) is a soft failure, not a throw", async () => {
    const { scope } = scopeWith({ session: payuSession, links: [{ cart_id: "cart_1" }], cart: { id: "cart_1", completed_at: null } })
    const completeCart = jest.fn(async () => {
      throw new Error("Payment authorization failed")
    })
    const out = await completeCartForCheckoutSession(scope, "payses_1", { completeCart })
    expect(out).toEqual({ completed: false, order_id: null, reason: "complete_failed" })
    expect(logger.warn).toHaveBeenCalled()
  })
})
