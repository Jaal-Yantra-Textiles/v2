const completeCart = jest.fn()
jest.mock("../complete-from-external", () => ({
  completeCartFromExternalPayment: (...a: any[]) => completeCart(...a),
}))

const completeCheckoutSession = jest.fn()
jest.mock("../complete-checkout-session", () => ({
  ...jest.requireActual("../complete-checkout-session"),
  completeCartForCheckoutSession: (...a: any[]) => completeCheckoutSession(...a),
}))

import { processPayuLinkWebhook } from "../process-link-webhook"
import { isExtraPayment } from "../../../../../lib/payments/payu-payment-issues"

/**
 * #2572 — a UPI intent cannot be switched off, so money can now arrive that
 * no order can absorb. Each case below must leave a trace a human sees.
 */
const logger = { warn: jest.fn(), error: jest.fn(), info: jest.fn() }
const updateCarts = jest.fn()
const createNotifications = jest.fn()

const scopeWith = (cart: any, schedule: any = null) => {
  let metadata = { ...(cart.metadata ?? {}) }
  updateCarts.mockImplementation(async (_id: string, patch: any) => {
    metadata = patch.metadata
  })
  return {
    scope: {
      resolve: (key: string) => {
        if (key === "logger") return logger
        if (key === "query") return { graph: jest.fn(async () => ({ data: [cart] })) }
        if (key === "payment_schedule") return { findByCartId: jest.fn(async () => schedule) }
        if (key === "cart")
          return { listCarts: jest.fn(async () => [{ id: cart.id, metadata }]), updateCarts }
        if (key === "notification") return { createNotifications }
        throw new Error(`unexpected resolve ${key}`)
      },
    },
    metadata: () => metadata,
  }
}

const verified = (status: string, amount: number, paid: boolean) =>
  jest.fn(async (_t?: string, _m?: number, ref?: string) => ({ paid, status, amount, raw: { udf1: ref } }))

beforeEach(() => {
  jest.clearAllMocks()
  delete process.env.PAYU_CLIENT_ID // no OneAPI fallback in these tests
  completeCart.mockResolvedValue({ order_id: "order_1", already_completed: false })
})

describe("processPayuLinkWebhook — #2572 guards", () => {
  it("completes a cart paid in full and stamps the completing txn", async () => {
    const { scope, metadata } = scopeWith({ id: "cart_1", total: 1100, metadata: {} })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "upiA" },
      { verifyTransaction: verified("success", 1100, true) }
    )
    expect(out).toEqual({ completed: true, order_id: "order_1" })
    expect(metadata().payu_completed_txnid).toBe("upiA")
    expect(createNotifications).not.toHaveBeenCalled()
  })

  it("🔴 records a SHORT payment (old QR after a reprice) instead of dropping it", async () => {
    const { scope, metadata } = scopeWith({ id: "cart_1", total: 1500, metadata: {} })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "upiOld", mihpayid: "999" },
      { verifyTransaction: verified("success", 1100, false) }
    )
    expect(out).toEqual({ completed: false, order_id: null, reason: "paid_short" })
    expect(completeCart).not.toHaveBeenCalled()
    expect(metadata().payu_payment_issues).toEqual([
      expect.objectContaining({ kind: "short", txnid: "upiOld", paid: 1100, due: 1500 }),
    ])
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("₹1100.00"))
    expect(createNotifications).toHaveBeenCalledTimes(1)
  })

  it("does not record anything for a payment PayU says is NOT successful", async () => {
    const { scope, metadata } = scopeWith({ id: "cart_1", total: 1100, metadata: {} })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "upiX" },
      { verifyTransaction: verified("pending", 1100, false) }
    )
    expect(out.reason).toBe("not_verified")
    expect(metadata().payu_payment_issues).toBeUndefined()
  })

  it("🔴 flags a second payment on an already-completed cart (link AND QR paid)", async () => {
    const { scope, metadata } = scopeWith({
      id: "cart_1",
      total: 1100,
      completed_at: "2026-11-22T00:00:00Z",
      metadata: { payu_completed_txnid: "linkTxn" },
    })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "upiB" },
      { verifyTransaction: verified("success", 1100, true) }
    )
    expect(out.reason).toBe("extra_payment")
    expect(completeCart).not.toHaveBeenCalled()
    expect(metadata().payu_payment_issues).toEqual([
      expect.objectContaining({ kind: "extra", txnid: "upiB" }),
    ])
  })

  it("treats a repeat webhook for the completing txn as a no-op, not extra", async () => {
    completeCart.mockResolvedValue({ order_id: "order_1", already_completed: true })
    const { scope, metadata } = scopeWith({
      id: "cart_1",
      total: 1100,
      completed_at: "2026-11-22T00:00:00Z",
      metadata: {},
      // A cart completed before the stamp existed: the session has the txnid.
      payment_collection: { payment_sessions: [{ data: { txnid: "upiA" } }] },
    })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "upiA" },
      { verifyTransaction: verified("success", 1100, true) }
    )
    expect(out).toEqual({ completed: true, order_id: "order_1" })
    expect(metadata().payu_payment_issues).toBeUndefined()
  })

  it("completes but flags an OVERPAYMENT (old QR after the price went down)", async () => {
    const { scope, metadata } = scopeWith({ id: "cart_1", total: 900, metadata: {} })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "upiOld" },
      { verifyTransaction: verified("success", 1100, true) }
    )
    expect(out.completed).toBe(true)
    expect(metadata().payu_payment_issues).toEqual([
      expect.objectContaining({ kind: "over", paid: 1100, due: 900 }),
    ])
  })

  /**
   * #2645 — the buyer paid an OLD full-total link/QR after a 50% deposit was
   * set. The cart completes (paid ≥ deposit) and the order records only the
   * deposit, so the balance would be asked for again: the alert must say so.
   */
  it("🔴 a FULL payment on a DEPOSIT cart is flagged as 'do not raise the balance'", async () => {
    const { scope, metadata } = scopeWith(
      { id: "cart_1", total: 25200, metadata: {} },
      {
        id: "psch_1",
        source_type: "manual",
        deposit_status: "pending",
        deposit_pct: 50,
        deposit_amount: 12600,
      }
    )
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "oldLink" },
      { verifyTransaction: verified("success", 25200, true) }
    )
    expect(out.completed).toBe(true)
    expect(metadata().payu_payment_issues).toEqual([
      expect.objectContaining({ kind: "over", paid: 25200, due: 12600, deposit_cart_total: 25200 }),
    ])
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("Do NOT raise the balance"))
  })

  it("does not stack the same issue twice on a retried webhook", async () => {
    const { scope, metadata } = scopeWith({ id: "cart_1", total: 1500, metadata: {} })
    const payload = { status: "success", udf1: "cart_1", txnid: "upiOld" }
    const deps = { verifyTransaction: verified("success", 1100, false) }
    await processPayuLinkWebhook(scope, payload, deps)
    await processPayuLinkWebhook(scope, payload, deps)
    expect(metadata().payu_payment_issues).toHaveLength(1)
  })
})

describe("processPayuLinkWebhook — duplicate deliveries (live 2026-11-22)", () => {
  it("🔴 a second delivery of the SAME payment, seen after completion, is not a second payment", async () => {
    // The race seen live: delivery 2 reads the cart already completed by
    // delivery 1, whose txn is on the cart only as a CLAIM (no stamp yet).
    const { scope, metadata } = scopeWith({
      id: "cart_1",
      total: 1.05,
      completed_at: "2026-11-22T07:17:28Z",
      metadata: { payu_claimed_txnids: ["upiA"] },
    })
    completeCart.mockResolvedValue({ order_id: "order_1", already_completed: true })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "upiA" },
      { verifyTransaction: verified("success", 1.05, true) }
    )
    expect(out.completed).toBe(true)
    expect(metadata().payu_payment_issues).toBeUndefined()
    expect(createNotifications).not.toHaveBeenCalled()
  })

  it("claims the txn on the cart BEFORE completing it", async () => {
    const { scope, metadata } = scopeWith({ id: "cart_1", total: 1100, metadata: {} })
    let claimedAtCompletion: unknown = null
    completeCart.mockImplementation(async () => {
      claimedAtCompletion = metadata().payu_claimed_txnids
      return { order_id: "order_1", already_completed: false }
    })
    await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "upiA" },
      { verifyTransaction: verified("success", 1100, true) }
    )
    expect(claimedAtCompletion).toEqual(["upiA"])
  })

  it("flags a DIFFERENT payment that lost the race to complete the cart", async () => {
    // Both read an open cart; the other payment completed it first.
    const { scope, metadata } = scopeWith({
      id: "cart_1",
      total: 1100,
      metadata: { payu_claimed_txnids: ["linkTxn"] },
    })
    completeCart.mockResolvedValue({ order_id: "order_1", already_completed: true })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "upiB" },
      { verifyTransaction: verified("success", 1100, true) }
    )
    expect(out.reason).toBe("extra_payment")
    expect(metadata().payu_payment_issues).toEqual([
      expect.objectContaining({ kind: "extra", txnid: "upiB" }),
    ])
  })
})

describe("isExtraPayment", () => {
  it("is false for an open cart and for a known txn, true otherwise", () => {
    expect(isExtraPayment({ completedAt: null, knownTxnids: [], txnid: "a" })).toBe(false)
    expect(isExtraPayment({ completedAt: "x", knownTxnids: [undefined, "a"], txnid: "a" })).toBe(false)
    expect(isExtraPayment({ completedAt: "x", knownTxnids: [undefined, null], txnid: "a" })).toBe(true)
  })
})

describe("processPayuLinkWebhook — checkout session webhooks (2026-12-03, order #5024)", () => {
  it("routes a payses_ udf1 to the checkout-session completer instead of answering cart_not_found", async () => {
    completeCheckoutSession.mockResolvedValue({ completed: true, order_id: "order_5024", reason: "completed" })
    const { scope } = scopeWith({ id: "unused", total: 0, metadata: {} })
    const out = await processPayuLinkWebhook(scope, {
      status: "success",
      udf1: "payses_01FAKE01680000000000000168",
      txnid: "medusa_1796293052951_1fd09002",
    })
    expect(completeCheckoutSession).toHaveBeenCalledWith(scope, "payses_01FAKE01680000000000000168")
    expect(out).toEqual({ completed: true, order_id: "order_5024", reason: "completed" })
    expect(completeCart).not.toHaveBeenCalled()
  })
})

describe("processPayuLinkWebhook — a txn completes only the cart it was paid for", () => {
  const paidFor = (udf1?: string) =>
    jest.fn(async () => ({ paid: true, status: "success", amount: 1100, raw: udf1 === undefined ? {} : { udf1 } }))

  it("🔴 never completes a cart with a real txn PayU recorded for ANOTHER cart", async () => {
    const { scope } = scopeWith({ id: "cart_1", total: 1100, metadata: {} })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "T-other" },
      { verifyTransaction: paidFor("cart_2") }
    )
    expect(out).toMatchObject({ completed: false, reason: "not_verified" })
    expect(completeCart).not.toHaveBeenCalled()
    // Staff hear of it, but nothing is written on a cart PayU did not name.
    expect(createNotifications).toHaveBeenCalledTimes(1)
    const [[note]] = createNotifications.mock.calls[0]
    expect(note).toMatchObject({ channel: "feed", idempotency_key: "payu-unmatched:T-other" })
    expect(note.data.description).toContain("₹1100.00")
    expect(note.data.description).toContain("cart_2")
    expect(updateCarts).not.toHaveBeenCalled()
  })

  it("🔴 a completed cart whose INVOICE is paid gets nothing written for a txn PayU does not tie to it", async () => {
    Object.assign(process.env, { PAYU_CLIENT_ID: "c", PAYU_CLIENT_SECRET: "s", PAYU_MERCHANT_ID: "m" })
    const realFetch = global.fetch
    global.fetch = jest.fn(async (url: any) => ({
      json: async () =>
        String(url).includes("token")
          ? { access_token: "t" }
          : { status: 0, result: { data: [{ status: "success", settledAmount: 1100, transactionId: "T-real" }] } },
    })) as any
    try {
      const cart = {
        id: "cart_1",
        total: 1100,
        completed_at: "2026-12-01T00:00:00Z",
        metadata: { payu_invoice_number: "inv1", payu_completed_txnid: "T-real" },
      }
      // Forged: PayU has no such payment. Silence.
      const forged = await processPayuLinkWebhook(
        scopeWith(cart).scope,
        { status: "success", udf1: "cart_1", txnid: "made-up" },
        { verifyTransaction: jest.fn(async () => ({ paid: false, status: null, amount: null, raw: {} })) }
      )
      expect(forged.completed).toBe(false)
      expect(createNotifications).not.toHaveBeenCalled()
      // Real money, but PayU says it was for another cart: told, not written.
      await processPayuLinkWebhook(
        scopeWith(cart).scope,
        { status: "success", udf1: "cart_1", txnid: "T-other" },
        { verifyTransaction: paidFor("cart_2") }
      )
      expect(createNotifications).toHaveBeenCalledTimes(1)
      expect(updateCarts).not.toHaveBeenCalled()
      expect(completeCart).not.toHaveBeenCalled()
    } finally {
      global.fetch = realFetch
      for (const k of ["PAYU_CLIENT_ID", "PAYU_CLIENT_SECRET", "PAYU_MERCHANT_ID"]) delete process.env[k]
    }
  })

  it("🔴 fails closed when PayU's answer carries no udf1", async () => {
    const { scope } = scopeWith({ id: "cart_1", total: 1100, metadata: {} })
    const out = await processPayuLinkWebhook(
      scope,
      { status: "success", udf1: "cart_1", txnid: "T-x" },
      { verifyTransaction: paidFor(undefined) }
    )
    expect(out.completed).toBe(false)
    expect(completeCart).not.toHaveBeenCalled()
    expect(createNotifications).toHaveBeenCalledTimes(1)
    expect(updateCarts).not.toHaveBeenCalled()
  })

  it("🔴 says nothing when PayU does not confirm the money, or cannot be reached", async () => {
    for (const verifyTransaction of [
      jest.fn(async () => ({ paid: false, status: "pending", amount: 1100, raw: {} })),
      jest.fn(async () => null),
      jest.fn(async () => {
        throw new Error("PayU is down")
      }),
    ]) {
      const { scope } = scopeWith({ id: "cart_1", total: 1100, metadata: {} })
      await processPayuLinkWebhook(scope, { status: "success", udf1: "cart_1", txnid: "T-x" }, { verifyTransaction })
      await processPayuLinkWebhook(scope, { status: "success", txnid: "T-x" }, { verifyTransaction })
    }
    expect(createNotifications).not.toHaveBeenCalled()
  })

  it("a confirmed payment whose webhook names nothing is told to staff", async () => {
    const { scope } = scopeWith({ id: "cart_1", total: 1100, metadata: {} })
    const out = await processPayuLinkWebhook(scope, { status: "success", txnid: "T-x" }, { verifyTransaction: paidFor(undefined) })
    expect(out.reason).toBe("no_cart_id")
    expect(createNotifications).toHaveBeenCalledTimes(1)
  })
})
