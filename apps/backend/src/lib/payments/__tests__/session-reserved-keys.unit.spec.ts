import { paymentCollectedBy } from "../../dropship-supplier-pay"
import { stripReservedPayuSessionKeys } from "../payu-session-reserved-keys"

const order = (data: any) => ({ payment_collections: [{ payments: [{ provider_id: "pp_stripe_stripe", captured_at: "2026-12-29", data }] }] }) as any

describe("a buyer cannot say whose account took the money", () => {
  it("paid to the shop's own Stripe: the seller has it, JYT owes nothing", () => {
    expect(paymentCollectedBy(order({ id: "pi_1", connect_account_id: "acct_invented" }), "ours")).toBe("seller")
    expect(paymentCollectedBy(order({ id: "pi_1" }), "ours")).not.toBe("seller")
  })
  it("the buyer's own value never reaches the session", () => {
    const sent = { connect_account_id: "acct_invented", btcpay_store_id: "s", locale: "en" }
    const kept = stripReservedPayuSessionKeys(sent) as any
    expect(kept).toEqual({ locale: "en" })
    expect(paymentCollectedBy(order(kept), "ours")).not.toBe("seller")
  })
})
