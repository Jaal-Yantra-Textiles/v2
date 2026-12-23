import {
  allocateCredit,
  creditUsability,
  feeBaseFor,
  foldCreditUse,
  funderOf,
  grantBelongsTo,
  grantStatus,
  planGrant,
  redemptionsForOrder,
  type CreditStore,
  type GrantLike,
} from "../rules"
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

describe("grantBelongsTo", () => {
  it("the customer row it was given to", () => {
    expect(grantBelongsTo(grant(), { customerId: "cus_1" })).toBe(true)
    expect(grantBelongsTo(grant(), { customerId: "cus_2" })).toBe(false)
  })
  it("or the address the customer PROVED by an emailed code; a missing address never matches", () => {
    expect(grantBelongsTo(grant(), { customerId: "cus_new", verifiedEmail: "Buyer@Example.test " })).toBe(true)
    expect(grantBelongsTo(grant(), { customerId: "cus_new", verifiedEmail: "other@example.test" })).toBe(false)
    expect(grantBelongsTo(grant({ customer_email: "" }), { customerId: "cus_new", verifiedEmail: "" })).toBe(false)
    expect(grantBelongsTo(grant(), { customerId: "cus_new", verifiedEmail: null })).toBe(false)
  })
})

describe("allocateCredit: how much applies, and from which credit", () => {
  const network = { grant: grant(), remaining: 1000 }
  const own = { grant: partnerGrant("partner_a"), remaining: 300 }

  it("with no amount, uses as much as the order allows", () => {
    expect(allocateCredit([network], 600)).toEqual({
      ok: true,
      applied: 600,
      lines: [{ grant_id: "scgrant_1", account_id: "sc_acc_1", amount: 600 }],
    })
    expect(allocateCredit([network], 2500)).toMatchObject({ ok: true, applied: 1000 })
  })

  it("the partner's own credit goes first: it works nowhere else", () => {
    expect(allocateCredit([network, own], 800)).toEqual({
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
    expect(allocateCredit([network], 600, 0).ok).toBe(false)
  })

  it("nothing to pay means nothing applied", () => {
    expect(allocateCredit([network], 0)).toEqual({ ok: true, applied: 0, lines: [] })
  })
})

describe("redemptionsForOrder: who paid for the credit on an order", () => {
  const grants = new Map<string, GrantLike>([
    ["sc_acc_1", grant()],
    ["sc_acc_partner_a", partnerGrant("partner_a")],
  ])
  const line = (account: string, amount: number, reference = "store-credit") => ({ reference, reference_id: account, amount })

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

  it("leaves out gift cards, other credit lines and accounts that are not grants", () => {
    expect(
      redemptionsForOrder(
        [line("gc_1", 200, "gift-card"), line("order_1", 50, "order"), line("sc_acc_someone", 75)],
        grants,
        { storePartnerId: "partner_a", collectedBy: "seller" }
      )
    ).toEqual([])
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
