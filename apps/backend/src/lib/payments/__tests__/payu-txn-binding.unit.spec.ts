/**
 * 🔴 A PayU transaction settles ONLY the record it was paid for.
 *
 * `verify_payment` says "this txnid succeeded for at least ₹X" — true of any real
 * payment on the merchant account. PayU's OWN record of the txn (its `udf1`) must
 * name the record being settled, and one txnid is counted on one payment only.
 */
jest.mock("@medusajs/core-flows", () => ({
  ...jest.requireActual("@medusajs/core-flows"),
  markPaymentCollectionAsPaid: jest.fn(() => ({ run: jest.fn(async () => ({})) })),
}))

import { verifiedTxnIsFor, verifiedUdf1 } from "../../../api/store/payu/lib/verify-payment"
import { settlePayuBalance } from "../payu-balance"
import { settlePurchaseBillPayment } from "../purchase-bill-payu"
import { settlePartnerBillFromPayu } from "../../partner-bill-payment"

const paidFor = (udf1?: string) => async () =>
  ({ paid: true, status: "success", amount: 5000, raw: udf1 === undefined ? {} : { udf1 } }) as any

describe("verifiedTxnIsFor", () => {
  it("matches PayU's own udf1, trimmed", () => {
    expect(verifiedTxnIsFor({ paid: true, status: "success", amount: 1, raw: { udf1: " pbill:pbpay_1 " } }, "pbill:pbpay_1")).toBe(true)
    expect(verifiedUdf1({ paid: true, status: "success", amount: 1, raw: { udf1: "x" } })).toBe("x")
  })
  it("refuses another record's txn, a txn PayU gave no udf1 for, and an empty ref", () => {
    expect(verifiedTxnIsFor({ paid: true, status: "success", amount: 1, raw: { udf1: "pbill:pbpay_2" } }, "pbill:pbpay_1")).toBe(false)
    expect(verifiedTxnIsFor({ paid: true, status: "success", amount: 1, raw: {} }, "pbill:pbpay_1")).toBe(false)
    expect(verifiedTxnIsFor(null, "pbill:pbpay_1")).toBe(false)
    expect(verifiedTxnIsFor({ paid: true, status: "success", amount: 1, raw: { udf1: "" } }, "")).toBe(false)
  })
})

describe("purchase-bill payment: the txn must be this payment's", () => {
  const build = (opts: { others?: any[]; claimed?: boolean } = {}) => {
    const payment = { id: "pbpay_1", bill_id: "pbill_1", status: "pending", amount: 5000, payu_invoice: null }
    const createNotifications = jest.fn(async () => [])
    const raw = jest.fn(async () => ({ rows: opts.claimed === false ? [] : [{ id: "pbpay_1" }] }))
    const svc = {
      retrievePurchaseBillPayment: jest.fn(async () => payment),
      listPurchaseBillPayments: jest.fn(async () => opts.others ?? []),
      retrievePurchaseBill: jest.fn(async () => {
        throw new Error("stop after the claim") // the rest of settle is not under test here
      }),
    }
    const container = {
      resolve: (key: string) => {
        if (key === "logger") return { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
        if (key === "notification") return { createNotifications }
        if (key === "__pg_connection__" || key === "pg_connection") return { raw }
        return svc
      },
    }
    return { container, svc, raw, createNotifications }
  }

  it("refuses a real txn PayU recorded for ANOTHER payment, and tells admin", async () => {
    const h = build()
    const out = await settlePurchaseBillPayment(h.container, "pbpay_1", { txnid: "T1" }, {
      verifyTransaction: paidFor("pbill:pbpay_OTHER"),
    })
    expect(out).toMatchObject({ settled: false, reason: "not_verified" })
    expect(h.raw).not.toHaveBeenCalled()
    expect(h.createNotifications).toHaveBeenCalledTimes(1)
  })

  it("refuses a store-order txn (udf1 = a cart id) replayed onto a bill", async () => {
    const h = build()
    const out = await settlePurchaseBillPayment(h.container, "pbpay_1", { txnid: "T-cart" }, {
      verifyTransaction: paidFor("cart_01ABC"),
    })
    expect(out.reason).toBe("not_verified")
    expect(h.raw).not.toHaveBeenCalled()
  })

  it("fails closed when PayU's answer carries no udf1", async () => {
    const h = build()
    const out = await settlePurchaseBillPayment(h.container, "pbpay_1", { txnid: "T1" }, {
      verifyTransaction: paidFor(undefined),
    })
    expect(out.reason).toBe("not_verified")
    expect(h.raw).not.toHaveBeenCalled()
  })

  it("refuses a txnid already recorded on another payment", async () => {
    const h = build({ others: [{ id: "pbpay_DEPOSIT", payu_txnid: "T1" }] })
    const out = await settlePurchaseBillPayment(h.container, "pbpay_1", { txnid: "T1" }, {
      verifyTransaction: paidFor("pbill:pbpay_1"),
    })
    expect(out).toMatchObject({ settled: false, reason: "txn_already_used" })
    expect(h.raw).not.toHaveBeenCalled()
  })

  it("refuses when the unique index catches a race", async () => {
    const h = build()
    h.raw.mockRejectedValueOnce(Object.assign(new Error("duplicate key"), { code: "23505" }))
    const out = await settlePurchaseBillPayment(h.container, "pbpay_1", { txnid: "T1" }, {
      verifyTransaction: paidFor("pbill:pbpay_1"),
    })
    expect(out.reason).toBe("txn_already_used")
  })

  it("claims a txn bound to THIS payment with one conditional update", async () => {
    const h = build()
    await expect(
      settlePurchaseBillPayment(h.container, "pbpay_1", { txnid: "T1" }, { verifyTransaction: paidFor("pbill:pbpay_1") })
    ).rejects.toThrow("stop after the claim")
    expect(h.raw).toHaveBeenCalledTimes(1)
    const [sql, params] = h.raw.mock.calls[0] as any[]
    expect(sql).toMatch(/where id = \? and deleted_at is null and status not in \('paid', 'cancelled'\)/)
    // Recorded on the bill it was asked for: no shared bill has taken this one over.
    expect(sql).toMatch(/set status = 'paid', bill_id = \?, payu_txnid = \?/)
    expect(params).toEqual(["pbill_1", "T1", "pbpay_1"])
  })

  it("a repeat webhook that loses the claim records nothing", async () => {
    const h = build({ claimed: false })
    const out = await settlePurchaseBillPayment(h.container, "pbpay_1", { txnid: "T1" }, {
      verifyTransaction: paidFor("pbill:pbpay_1"),
    })
    expect(out).toMatchObject({ settled: true, reason: "already_paid" })
    expect(h.svc.retrievePurchaseBill).not.toHaveBeenCalled()
  })
})

describe("order balance: the txn must be this balance's", () => {
  const build = () => {
    const markBalancePaid = jest.fn(async () => ({}))
    const createNotifications = jest.fn(async () => [])
    const schedule = { id: "psch_1", order_id: "order_1", balance_status: "due", balance_amount: 5000, metadata: {} as any }
    const scope = {
      resolve: (key: string) => {
        if (key === "logger") return { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
        if (key === "notification") return { createNotifications }
        if (key === "query")
          return { graph: jest.fn(async () => ({ data: [{ id: "order_1", payment_collections: [] }] })) }
        return { retrievePaymentSchedule: jest.fn(async () => schedule), markBalancePaid }
      },
    }
    return { scope, schedule, markBalancePaid, createNotifications }
  }

  it("refuses a real txn PayU recorded for another record", async () => {
    const h = build()
    const out = await settlePayuBalance(h.scope, "psch_1", { txnid: "T9" }, { verifyTransaction: paidFor("pbill:pbpay_1") })
    expect(out).toMatchObject({ settled: false, reason: "not_verified" })
    expect(h.markBalancePaid).not.toHaveBeenCalled()
    expect(h.createNotifications).toHaveBeenCalledTimes(1)
  })

  it("settles a txn bound to it", async () => {
    const h = build()
    const out = await settlePayuBalance(h.scope, "psch_1", { txnid: "T9" }, { verifyTransaction: paidFor("balance:psch_1") })
    expect(out.settled).toBe(true)
    expect(h.markBalancePaid).toHaveBeenCalledWith("psch_1", "T9")
  })

  it("an unbound txn still settles through the link's OWN invoice, recording the invoice's txn", async () => {
    const h = build()
    h.schedule.metadata = { payu_balance_invoice: "inv1" }
    const out = await settlePayuBalance(h.scope, "psch_1", { txnid: "T-replayed" }, {
      verifyTransaction: paidFor("cart_x"),
      verifyInvoice: async () => ({ paid: true, transaction_id: "T-real" }),
    })
    expect(out.settled).toBe(true)
    expect(h.markBalancePaid).toHaveBeenCalledWith("psch_1", "T-real")
    // The invoice settled it: nothing for staff to do.
    expect(h.createNotifications).not.toHaveBeenCalled()
  })
})

describe("partner monthly bill: money PayU has that this bill cannot take", () => {
  const settle = async (verifyTransaction: any) => {
    const createNotifications = jest.fn(async () => [])
    const container = {
      resolve: (key: string) => {
        if (key === "logger") return { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
        if (key === "notification") return { createNotifications }
        return { retrievePartnerBill: jest.fn(async () => ({ id: "b1", status: "open", amount_due: 5000 })) }
      },
    }
    const out = await settlePartnerBillFromPayu(container, "b1", { txnid: "T1" }, { verifyTransaction })
    return { out, createNotifications }
  }

  it("tells staff when PayU names another record or none, and leaves the bill open", async () => {
    for (const udf1 of ["ptbill:b2", undefined]) {
      const h = await settle(paidFor(udf1))
      expect(h.out).toMatchObject({ settled: false, reason: "not_verified" })
      expect(h.createNotifications).toHaveBeenCalledTimes(1)
    }
  })

  it("says nothing when PayU does not confirm the payment", async () => {
    const h = await settle(async () => ({ paid: false, status: "failure", amount: 5000, raw: {} }))
    expect(h.createNotifications).not.toHaveBeenCalled()
  })
})
