import {
  PARTNER_CAP_MESSAGE,
  PARTNER_GIVES_PER_DAY,
  allocateCredit,
  channelOwner,
  creditUsability,
  feeBaseFor,
  foldCreditUse,
  funderOf,
  grantBelongsTo,
  grantStatus,
  isReservedCreditLineReference,
  localPartOf,
  partnerCreditCap,
  planGrant,
  redemptionsForOrder,
  restorableAmount,
  splitCreditForTaxInvoice,
  takenPaymentsOf,
  type CreditStore,
  type GrantLike,
} from "../rules"
import { partnerViewOfGive, partnerViewOfGrant } from "../grants"
import { partnerOrderCreditLineSchema } from "../validators"
import { buildStoreCreditEmailVars } from "../store-credit-given-template"

const NOW = new Date("2026-12-23T10:00:00.000Z")

const grant = (over: Partial<GrantLike> = {}): GrantLike => ({
  id: "scgrant_1",
  customer_id: "cus_1",
  customer_email: "buyer@example.test",
  currency_code: "inr",
  scope: "network",
  partner_id: null,
  funded_by: "jyt",
  account_id: "sc_acc_1",
  expires_at: null,
  voided_at: null,
  created_at: "2026-12-01T00:00:00.000Z",
  ...over,
})
const partnerGrant = (partnerId = "partner_a", over: Partial<GrantLike> = {}) =>
  grant({ id: `scgrant_${partnerId}`, account_id: `sc_acc_${partnerId}`, scope: "partner", partner_id: partnerId, funded_by: "partner", ...over })

const JYT_STORE: CreditStore = null
const storeOf = (partnerId: string, acceptsNetworkCredit = true): CreditStore => ({ partnerId, acceptsNetworkCredit })
const inr = (store: CreditStore) => ({ currency_code: "inr", store })

describe("planGrant: scope and who pays are decided together", () => {
  it("network credit is JYT's money and names no partner", () => {
    expect(planGrant({ amount: 500, scope: "network", now: NOW })).toEqual({
      ok: true,
      amount: 500,
      currency_code: "inr",
      scope: "network",
      partner_id: null,
      funded_by: "jyt",
      expires_at: null,
    })
  })

  it("partner credit is the partner's money and names the partner", () => {
    const plan = planGrant({ amount: 250.5, scope: "partner", partner_id: "partner_a", now: NOW })
    expect(plan).toMatchObject({ ok: true, scope: "partner", partner_id: "partner_a", funded_by: "partner", amount: 250.5 })
    expect(funderOf("partner")).toBe("partner")
    expect(funderOf("network")).toBe("jyt")
  })

  it("refuses a partner credit with no partner and a network credit with one", () => {
    expect(planGrant({ amount: 100, scope: "partner", now: NOW }).ok).toBe(false)
    expect(planGrant({ amount: 100, scope: "network", partner_id: "partner_a", now: NOW }).ok).toBe(false)
  })

  it("refuses zero, negative and non-INR credit, and a past expiry", () => {
    expect(planGrant({ amount: 0, scope: "network", now: NOW }).ok).toBe(false)
    expect(planGrant({ amount: -5, scope: "network", now: NOW }).ok).toBe(false)
    expect(planGrant({ amount: 100, scope: "network", currency_code: "aud", now: NOW })).toEqual({
      ok: false,
      reason: "Store credit can only be given in INR for now.",
    })
    expect(planGrant({ amount: 100, scope: "network", expires_at: "2026-12-01T00:00:00Z", now: NOW }).ok).toBe(false)
    expect(planGrant({ amount: 100, scope: "network", expires_at: "2027-03-31T00:00:00Z", now: NOW })).toMatchObject({
      ok: true,
      expires_at: new Date("2027-03-31T00:00:00Z"),
    })
  })
})

describe("creditUsability: which credit works in which store", () => {
  it("a partner credit works in that partner's store only", () => {
    const g = partnerGrant("partner_a")
    expect(creditUsability(g, 500, inr(storeOf("partner_a")), NOW)).toEqual({ usable: true })
    expect(creditUsability(g, 500, inr(storeOf("partner_b")), NOW)).toMatchObject({ usable: false, reason: "other_store" })
    expect(creditUsability(g, 500, inr(JYT_STORE), NOW)).toMatchObject({ usable: false, reason: "other_store" })
  })

  it("a partner's opt-out of network credit does not touch their own credit", () => {
    expect(creditUsability(partnerGrant("partner_a"), 500, inr(storeOf("partner_a", false)), NOW)).toEqual({ usable: true })
  })

  it("a network credit works on JYT's own store and on partner stores that accept it", () => {
    const g = grant()
    expect(creditUsability(g, 500, inr(JYT_STORE), NOW)).toEqual({ usable: true })
    expect(creditUsability(g, 500, inr(storeOf("partner_a", true)), NOW)).toEqual({ usable: true })
    expect(creditUsability(g, 500, inr(storeOf("partner_a", false)), NOW)).toMatchObject({
      usable: false,
      reason: "store_opted_out",
      message: "This store does not accept JYT credit.",
    })
  })

  it("never across currencies", () => {
    expect(creditUsability(grant(), 500, { currency_code: "aud", store: JYT_STORE }, NOW)).toMatchObject({
      usable: false,
      reason: "currency",
    })
  })

  it("never once expired, voided or used up", () => {
    expect(creditUsability(grant({ expires_at: "2026-12-23T09:59:59.000Z" }), 500, inr(JYT_STORE), NOW)).toMatchObject({
      usable: false,
      reason: "expired",
    })
    expect(creditUsability(grant({ expires_at: "2026-12-23T10:00:01.000Z" }), 500, inr(JYT_STORE), NOW)).toEqual({ usable: true })
    expect(creditUsability(grant({ voided_at: "2026-12-20T00:00:00.000Z" }), 500, inr(JYT_STORE), NOW)).toMatchObject({
      usable: false,
      reason: "voided",
    })
    expect(creditUsability(grant(), 0, inr(JYT_STORE), NOW)).toMatchObject({ usable: false, reason: "spent" })
    expect(grantStatus(grant(), 0.004, NOW)).toBe("spent")
  })
})

describe("grantBelongsTo: only a PROVEN address owns a credit", () => {
  it("the address proved by an emailed code owns it, whatever the case or spacing", () => {
    expect(grantBelongsTo(grant(), { provenEmails: ["Buyer@Example.test "] })).toBe(true)
    expect(grantBelongsTo(grant(), { provenEmails: ["other@example.test", "buyer@example.test"] })).toBe(true)
  })
  it("another address, no address, or an empty one never does", () => {
    expect(grantBelongsTo(grant(), { provenEmails: ["other@example.test"] })).toBe(false)
    expect(grantBelongsTo(grant(), { provenEmails: [] })).toBe(false)
    expect(grantBelongsTo(grant(), { provenEmails: [null, undefined, ""] })).toBe(false)
    expect(grantBelongsTo(grant({ customer_email: "" }), { provenEmails: [""] })).toBe(false)
  })
  it("the customer row the grant was filed under proves nothing", () => {
    // Someone registered an account for an address they do not own; the credit
    // given to that address was filed under their row. They proved nothing.
    const filedUnderSquatter = grant({ customer_id: "cus_squatter" })
    expect(grantBelongsTo(filedUnderSquatter, { provenEmails: [], customerId: "cus_squatter" } as any)).toBe(false)
  })
})

describe("channelOwner: whose store a sales channel is (fails closed)", () => {
  it("no store, or stores nobody is linked to: JYT's own", () => {
    expect(channelOwner([], [])).toEqual({ kind: "jyt" })
    expect(channelOwner(["store_1"], [])).toEqual({ kind: "jyt" })
    expect(channelOwner(["store_1"], [{ partner_id: "partner_a", store_id: "store_other" }])).toEqual({ kind: "jyt" })
  })
  it("every store linked to the same one partner: that partner's", () => {
    const links = [
      { partner_id: "partner_a", store_id: "store_1" },
      { partner_id: "partner_a", store_id: "store_2" },
    ]
    expect(channelOwner(["store_1", "store_2"], links)).toEqual({ kind: "partner", partnerId: "partner_a" })
  })
  it("two partners, or a partner's store beside an unlinked one: unclear", () => {
    expect(
      channelOwner(["store_1", "store_2"], [
        { partner_id: "partner_a", store_id: "store_1" },
        { partner_id: "partner_b", store_id: "store_2" },
      ])
    ).toEqual({ kind: "unclear" })
    expect(channelOwner(["store_1", "store_2"], [{ partner_id: "partner_a", store_id: "store_1" }])).toEqual({ kind: "unclear" })
    expect(
      channelOwner(["store_1"], [
        { partner_id: "partner_a", store_id: "store_1" },
        { partner_id: "partner_b", store_id: "store_1" },
      ])
    ).toEqual({ kind: "unclear" })
  })
  it("no credit of any kind works in an unclear store", () => {
    const unclear: CreditStore = { partnerId: null, acceptsNetworkCredit: false, unclear: true }
    expect(creditUsability(grant(), 100, inr(unclear), NOW)).toMatchObject({ usable: false, reason: "store_unclear" })
    expect(creditUsability(partnerGrant("partner_a"), 100, inr(unclear), NOW)).toMatchObject({ usable: false, reason: "other_store" })
  })
})

describe("a partner's own credit is capped at what the partner earns on the order", () => {
  const own = { grant: partnerGrant("partner_a"), remaining: 5000 }
  const net = { grant: grant(), remaining: 1000 }

  it("the cap is the earnings, never below 0", () => {
    expect(partnerCreditCap(1500)).toBe(1500)
    expect(partnerCreditCap(-20)).toBe(0)
    expect(partnerCreditCap(undefined)).toBe(0)
  })
  it("₹5,000 of the store's credit on an order the store earns ₹1,500 on: ₹1,500 applies", () => {
    const plan = allocateCredit([own], 10000, null, { partnerFundedCap: 1500 })
    expect(plan).toMatchObject({ ok: true, applied: 1500, available: 1500 })
  })
  it("asking for more than the cap is refused with the real ceiling", () => {
    expect(allocateCredit([own], 10000, 5000, { partnerFundedCap: 1500 })).toEqual({
      ok: false,
      reason: "Only 1500 of credit can be used here.",
    })
  })
  it("JYT's own credit is not capped: it tops up past the store's cap", () => {
    const plan = allocateCredit([own, net], 10000, null, { partnerFundedCap: 1500 })
    expect(plan).toMatchObject({ ok: true, applied: 2500, available: 2500 })
    expect((plan as any).lines).toEqual([
      { grant_id: "scgrant_partner_a", account_id: "sc_acc_partner_a", amount: 1500 },
      { grant_id: "scgrant_1", account_id: "sc_acc_1", amount: 1000 },
    ])
  })
  it("with no cap given (not a partner's store) nothing changes", () => {
    expect(allocateCredit([net], 10000)).toMatchObject({ ok: true, applied: 1000 })
  })
})

describe("credit lines only checkout may write", () => {
  it("store-credit and gift-card are reserved, however they are spelled", () => {
    for (const r of ["store-credit", "gift-card", " Store-Credit ", "STORE_CREDIT", "gift card"]) {
      expect(isReservedCreditLineReference(r)).toBe(true)
    }
    for (const r of ["refund", "order", "", null, undefined]) expect(isReservedCreditLineReference(r)).toBe(false)
  })
  it("the partner credit-line body refuses them and lets nothing else through", () => {
    const ok = partnerOrderCreditLineSchema.safeParse({ amount: 50, reference: "refund", reference_id: "order_1" })
    expect(ok.success).toBe(true)
    for (const reference of ["store-credit", "gift-card", "Store_Credit"]) {
      const forged = partnerOrderCreditLineSchema.safeParse({ amount: 100000, reference, reference_id: "sc_acc_1" })
      expect(forged.success).toBe(false)
    }
    expect(
      partnerOrderCreditLineSchema.safeParse({ amount: 1, reference: "refund", reference_id: "o", order_id: "order_other" }).success
    ).toBe(false)
  })
})

describe("restorableAmount: what a cancelled order gives back", () => {
  it("what the ledger took, never more than the row, less what was already given back", () => {
    expect(restorableAmount({ amount: 800 }, 800)).toBe(800)
    expect(restorableAmount({ amount: 800, restored_amount: 300 }, 800)).toBe(500)
    expect(restorableAmount({ amount: 800 }, 500)).toBe(500)
    expect(restorableAmount({ amount: 800, restored_amount: 800 }, 800)).toBe(0)
  })
  it("no ledger debit, nothing back: a row alone is not proof", () => {
    expect(restorableAmount({ amount: 100000 }, 0)).toBe(0)
    expect(restorableAmount({ amount: 100000 }, undefined)).toBe(0)
  })
})

describe("splitCreditForTaxInvoice", () => {
  it("JYT's credit is a payment; the rest of the credit lines stay a discount", () => {
    expect(splitCreditForTaxInvoice(500, { jyt_funded: 500, partner_funded: 0 })).toEqual({ discount: 0, paid_by_store_credit: 500 })
    expect(splitCreditForTaxInvoice(800, { jyt_funded: 500, partner_funded: 300 })).toEqual({ discount: 300, paid_by_store_credit: 500 })
    expect(splitCreditForTaxInvoice(500, { jyt_funded: 0, partner_funded: 0 })).toEqual({ discount: 500, paid_by_store_credit: 0 })
  })
  it("never treats more as paid than the credit lines on the order", () => {
    expect(splitCreditForTaxInvoice(200, { jyt_funded: 500, partner_funded: 0 })).toEqual({ discount: 0, paid_by_store_credit: 200 })
  })
})

describe("takenPaymentsOf: was the buyer's money already taken", () => {
  it("a pending session with nothing paid is not", () => {
    expect(takenPaymentsOf([{ provider_id: "pp_system_default", status: "pending", amount: 500, data: {} }])).toEqual([])
  })
  it("a PayU redirect that came back, a paid link, and an authorised session are", () => {
    expect(
      takenPaymentsOf([
        { provider_id: "pp_payu_payu", status: "pending", amount: 950, data: { payu_redirect_txnid: "txn_1" } },
        { provider_id: "pp_payu_payu", status: "pending", amount: 950, data: { external_payment: { mihpayid: "m_2" } } },
        { provider_id: "pp_stripe_stripe", status: "authorized", amount: 950, data: {} },
      ])
    ).toEqual([
      { provider_id: "pp_payu_payu", reference: "txn_1", amount: 950 },
      { provider_id: "pp_payu_payu", reference: "m_2", amount: 950 },
      { provider_id: "pp_stripe_stripe", reference: null, amount: 950 },
    ])
  })
})

describe("what a partner sees of the customer", () => {
  it("only the address they typed: no customer id, no 'exists', no 'has a login', no plugin account", () => {
    const out = partnerViewOfGive({
      preview: true,
      grant: { id: "scgrant_1", customer_id: "cus_1", account_id: "sc_acc_1", amount: 300 },
      customer: { id: "cus_1", email: "buyer@example.test", exists: true, has_account: true, would_create: false },
    })
    expect(out.customer).toEqual({ email: "buyer@example.test" })
    expect(out.grant).toEqual({ id: "scgrant_1", amount: 300 })
    expect(JSON.stringify(out)).not.toContain("cus_1")
    expect(partnerViewOfGrant({ id: "scgrant_1", customer_id: "cus_1", account_id: "sc_acc_1", customer_email: "b@x.test" } as any)).toEqual({
      id: "scgrant_1",
      customer_email: "b@x.test",
    })
  })
  it("greets by the address when the partner does not know the customer", () => {
    expect(localPartOf("asha.k@example.test")).toBe("asha.k")
    expect(PARTNER_GIVES_PER_DAY).toBe(30)
  })
})

describe("allocateCredit: how much applies, and from which credit", () => {
  const network = { grant: grant(), remaining: 1000 }
  const own = { grant: partnerGrant("partner_a"), remaining: 300 }

  it("with no amount, uses as much as the order allows", () => {
    expect(allocateCredit([network], 600)).toMatchObject({
      ok: true,
      applied: 600,
      lines: [{ grant_id: "scgrant_1", account_id: "sc_acc_1", amount: 600 }],
    })
    expect(allocateCredit([network], 2500)).toMatchObject({ ok: true, applied: 1000 })
  })

  it("the partner's own credit goes first: it works nowhere else", () => {
    expect(allocateCredit([network, own], 800)).toMatchObject({
      ok: true,
      applied: 800,
      lines: [
        { grant_id: "scgrant_partner_a", account_id: "sc_acc_partner_a", amount: 300 },
        { grant_id: "scgrant_1", account_id: "sc_acc_1", amount: 500 },
      ],
    })
  })

  it("then the one that expires soonest", () => {
    const soon = { grant: grant({ id: "g_soon", account_id: "a_soon", expires_at: "2027-01-01T00:00:00Z" }), remaining: 100 }
    const never = { grant: grant({ id: "g_never", account_id: "a_never" }), remaining: 100 }
    const r = allocateCredit([never, soon], 150)
    expect(r.ok && r.lines.map((l) => [l.grant_id, l.amount])).toEqual([
      ["g_soon", 100],
      ["g_never", 50],
    ])
  })

  it("a partial amount is allowed; too much is refused with the real ceiling", () => {
    expect(allocateCredit([network], 600, 250)).toMatchObject({ ok: true, applied: 250 })
    expect(allocateCredit([network], 600, 700)).toEqual({
      ok: false,
      reason: "The order comes to 600, so at most 600 of credit can be used.",
    })
    expect(allocateCredit([network], 5000, 1200)).toEqual({ ok: false, reason: "Only 1000 of credit can be used here." })
    // With the cart's currency every amount a customer reads is money, never a bare number.
    expect(allocateCredit([network], 5000, 1200, { currency: "inr" })).toEqual({
      ok: false,
      reason: "Only ₹1,000.00 of credit can be used here.",
    })
    expect(allocateCredit([network], 600.5, 700, { currency: "inr" })).toEqual({
      ok: false,
      reason: "The order comes to ₹600.50, so at most ₹600.50 of credit can be used.",
    })
    expect(PARTNER_CAP_MESSAGE(1877.71, "Store alpha", "inr")).toBe(
      "At most ₹1,877.71 of Store alpha's own credit can be used on this order."
    )
    expect(PARTNER_CAP_MESSAGE(830, null, "INR")).toBe("At most ₹830.00 of this store's own credit can be used on this order.")
    expect(allocateCredit([network], 600, 0).ok).toBe(false)
  })

  it("nothing to pay means nothing applied", () => {
    expect(allocateCredit([network], 0)).toMatchObject({ ok: true, applied: 0, lines: [] })
  })
})

describe("redemptionsForOrder: who paid for the credit on an order", () => {
  const grants = new Map<string, GrantLike>([
    ["sc_acc_1", grant()],
    ["sc_acc_partner_a", partnerGrant("partner_a")],
  ])
  /** A debit in the plugin's ledger for the order's cart. */
  const line = (account: string, amount: number) => ({ account_id: account, amount })

  it("network credit on a JYT-collected partner store: JYT pays, nothing is owed to the partner", () => {
    expect(redemptionsForOrder([line("sc_acc_1", 1000)], grants, { storePartnerId: "partner_a", collectedBy: "jyt" })).toEqual([
      {
        grant_id: "scgrant_1",
        amount: 1000,
        scope: "network",
        funded_by: "jyt",
        grant_partner_id: null,
        store_partner_id: "partner_a",
        collected_by: "jyt",
        jyt_owes_partner_amount: 0,
      },
    ])
  })

  it("network credit on a store that collected its own payment: JYT owes the partner the credit", () => {
    const [row] = redemptionsForOrder([line("sc_acc_1", 1000)], grants, { storePartnerId: "partner_a", collectedBy: "seller" })
    expect(row.jyt_owes_partner_amount).toBe(1000)
  })

  it("a partner's own credit is never owed back to them, whoever collected", () => {
    for (const collectedBy of ["jyt", "seller"] as const) {
      const [row] = redemptionsForOrder([line("sc_acc_partner_a", 400)], grants, { storePartnerId: "partner_a", collectedBy })
      expect(row).toMatchObject({ funded_by: "partner", amount: 400, jyt_owes_partner_amount: 0 })
    }
  })

  it("network credit on JYT's own store owes nobody", () => {
    const [row] = redemptionsForOrder([line("sc_acc_1", 1000)], grants, { storePartnerId: null, collectedBy: "jyt" })
    expect(row).toMatchObject({ store_partner_id: null, jyt_owes_partner_amount: 0 })
  })

  it("leaves out debits on accounts that are not grants (a gift card, the plugin's own balance)", () => {
    expect(
      redemptionsForOrder([line("gc_acc_1", 200), line("sc_acc_someone", 75)], grants, {
        storePartnerId: "partner_a",
        collectedBy: "seller",
      })
    ).toEqual([])
  })

  it("an order credit LINE is not a debit: a forged ₹100,000 line with no ledger debit is nothing", () => {
    // What a partner could write on their own order. It is not in the ledger,
    // so it is not passed here at all, and the answer is no redemption.
    const forgedLine = { reference: "store-credit", reference_id: "sc_acc_1", amount: 100000 }
    expect(redemptionsForOrder([], grants, { storePartnerId: "partner_a", collectedBy: "seller" })).toEqual([])
    // Even handed over by mistake, a line has no `account_id` and is skipped.
    expect(redemptionsForOrder([forgedLine as any], grants, { storePartnerId: "partner_a", collectedBy: "seller" })).toEqual([])
  })

  it("folds to the three figures the payout code reads", () => {
    const rows = redemptionsForOrder([line("sc_acc_1", 1000), line("sc_acc_partner_a", 400)], grants, {
      storePartnerId: "partner_a",
      collectedBy: "seller",
    })
    expect(foldCreditUse(rows)).toEqual({ jyt_funded: 1000, partner_funded: 400, jyt_owes_partner: 1000 })
    expect(foldCreditUse([])).toEqual({ jyt_funded: 0, partner_funded: 0, jyt_owes_partner: 0 })
  })
})

describe("feeBaseFor", () => {
  it("JYT's credit goes back into the fee base; a partner's credit does not", () => {
    expect(feeBaseFor(9500, { jyt_funded: 1000 })).toBe(10500)
    expect(feeBaseFor(9500, { jyt_funded: 0 })).toBe(9500)
    expect(feeBaseFor({ value: "9500" }, { jyt_funded: 1000 })).toBe(10500)
  })
})

describe("the email", () => {
  it("names the partner's store for a partner credit", () => {
    const v = buildStoreCreditEmailVars({
      email: "buyer@example.test",
      amount: 500,
      currency_code: "inr",
      scope: "partner",
      partner_name: "Loom House",
      store_url: "https://loomhouse.example/account",
      expires_at: "2027-03-31T00:00:00+05:30",
      now: NOW,
    })
    expect(v.credit_amount).toBe("₹500.00")
    expect(v.where).toBe("Loom House")
    expect(v.where_detail).toBe("It works only at Loom House, on orders in INR.")
    expect(v.expires_on).toBe("31 March 2027")
    expect(v.customer_first_name).toBe("buyer")
  })

  it("says 'any JYT store' for network credit and never names a partner", () => {
    const v = buildStoreCreditEmailVars({
      email: "buyer@example.test",
      first_name: "Asha",
      amount: 1250,
      currency_code: "inr",
      scope: "network",
      partner_name: "Loom House",
      now: NOW,
    })
    expect(v.where).toBe("any JYT store")
    expect(v.partner_name).toBe("")
    expect(v.expires_on).toBe("")
    expect(v.customer_first_name).toBe("Asha")
  })
})
