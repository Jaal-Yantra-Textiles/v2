import { describe, expect, it } from "vitest"

import {
  accountCreditRows,
  accountCreditTotals,
  accountNeedsCodeSignIn,
  coveredByCredit,
  creditBlockState,
  creditExpiryText,
  creditMovedNote,
  creditOnTotals,
  creditWhere,
  parseCreditAmount,
  safeReturnPath,
  signInHref,
  type AccountCredit,
  type CartCredit,
  type CartCreditView,
} from "../store-credit"

const credit = (over: Partial<CartCredit> = {}): CartCredit => ({
  id: "scg_1",
  scope: "network",
  store_name: null,
  currency_code: "inr",
  amount: 500,
  remaining: 500,
  expires_at: null,
  status: "active",
  usable: true,
  reason: null,
  message: null,
  ...over,
})

const view = (over: Partial<CartCreditView> = {}): CartCreditView => ({
  cart_id: "cart_1",
  currency_code: "inr",
  cart_is_yours: true,
  store: { partner_id: null, name: null, accepts_network_credit: true },
  to_pay: 1200,
  applied_total: 0,
  applied: [],
  total_after_credit: 1200,
  available_total: 500,
  max_applicable: 500,
  credits: [credit()],
  ...over,
})

describe("creditBlockState", () => {
  it("shows the sign-in line to a guest, whatever the answer", () => {
    expect(creditBlockState(null, false)).toEqual({ kind: "sign_in" })
    expect(creditBlockState(view(), false)).toEqual({ kind: "sign_in" })
  })

  it("shows nothing when the lookup failed", () => {
    expect(creditBlockState(null, true)).toEqual({ kind: "hidden" })
  })

  it("shows nothing when the customer has no credit at all", () => {
    expect(
      creditBlockState(
        view({ credits: [], available_total: 0, max_applicable: 0 }),
        true
      )
    ).toEqual({ kind: "hidden" })
  })

  it("offers usable credit, up to what the order allows", () => {
    expect(creditBlockState(view(), true)).toEqual({
      kind: "credit",
      currency_code: "inr",
      available: 500,
      max: 500,
      applied: 0,
      left_to_pay: 1200,
      can_apply: true,
      cap_message: null,
      unusable: [],
    })
  })

  it("caps what can be used at the order total", () => {
    const s = creditBlockState(
      view({
        to_pay: 300,
        total_after_credit: 300,
        available_total: 500,
        max_applicable: 300,
      }),
      true
    )
    expect(s).toMatchObject({ available: 500, max: 300, can_apply: true })
  })

  it("shows what is applied and what is left to pay", () => {
    const s = creditBlockState(
      view({
        applied_total: 500,
        applied: [{ credit_id: "scg_1", scope: "network", amount: 500 }],
        total_after_credit: 700,
      }),
      true
    )
    expect(s).toMatchObject({ applied: 500, left_to_pay: 700 })
  })

  it("reports nothing left to pay on a fully covered order", () => {
    const s = creditBlockState(
      view({
        to_pay: 400,
        applied_total: 400,
        total_after_credit: 0,
        max_applicable: 400,
      }),
      true
    )
    expect(s).toMatchObject({ applied: 400, left_to_pay: 0 })
  })

  it("lists credit that does not work here with the backend's own message", () => {
    const s = creditBlockState(
      view({
        available_total: 0,
        max_applicable: 0,
        credits: [
          credit({
            id: "scg_2",
            scope: "partner",
            store_name: "Hill Weaves",
            remaining: 250,
            usable: false,
            reason: "other_store",
            message: "This credit is for a different store.",
          }),
        ],
      }),
      true
    )
    expect(s).toMatchObject({
      kind: "credit",
      available: 0,
      can_apply: false,
      unusable: [
        {
          id: "scg_2",
          where: "Hill Weaves",
          remaining: 250,
          message: "This credit is for a different store.",
        },
      ],
    })
  })

  it("still shows the block when credit is applied but the list is empty", () => {
    const s = creditBlockState(
      view({ credits: [], applied_total: 100, total_after_credit: 1100 }),
      true
    )
    expect(s.kind).toBe("credit")
  })

  it("cannot apply when there is nothing to pay", () => {
    const s = creditBlockState(
      view({ to_pay: 0, total_after_credit: 0, max_applicable: 0 }),
      true
    )
    expect(s).toMatchObject({ available: 500, can_apply: false })
  })
})

describe("parseCreditAmount", () => {
  it("treats blank as 'as much as possible'", () => {
    expect(parseCreditAmount("", 500)).toEqual({ ok: true, amount: null })
    expect(parseCreditAmount("   ", 500)).toEqual({ ok: true, amount: null })
  })

  it("accepts an amount up to the most that can be used", () => {
    expect(parseCreditAmount("250", 500)).toEqual({ ok: true, amount: 250 })
    expect(parseCreditAmount("250.50", 500)).toEqual({ ok: true, amount: 250.5 })
    expect(parseCreditAmount("1,000", 1000)).toEqual({ ok: true, amount: 1000 })
    expect(parseCreditAmount("500", 500)).toEqual({ ok: true, amount: 500 })
  })

  it("refuses more than can be used", () => {
    expect(parseCreditAmount("500.01", 500).ok).toBe(false)
  })

  it("refuses zero, negatives and words", () => {
    expect(parseCreditAmount("0", 500).ok).toBe(false)
    expect(parseCreditAmount("-5", 500).ok).toBe(false)
    expect(parseCreditAmount("all", 500).ok).toBe(false)
    expect(parseCreditAmount("1.234", 500).ok).toBe(false)
  })
})

describe("totals", () => {
  it("reads the credit off Medusa's own total", () => {
    expect(creditOnTotals({ credit_line_total: 500 })).toBe(500)
    expect(creditOnTotals({ credit_line_total: null })).toBe(0)
    expect(creditOnTotals({})).toBe(0)
    expect(creditOnTotals(null)).toBe(0)
  })

  it("is covered by credit only when credit brought the total to zero", () => {
    expect(coveredByCredit({ total: 0, credit_line_total: 400 })).toBe(true)
    // Partly covered: normal payment for the rest.
    expect(coveredByCredit({ total: 700, credit_line_total: 500 })).toBe(false)
    // Free for another reason: not ours to short-circuit.
    expect(coveredByCredit({ total: 0, credit_line_total: 0 })).toBe(false)
    expect(coveredByCredit({ total: 0 })).toBe(false)
    expect(coveredByCredit(null)).toBe(false)
  })
})

describe("account page", () => {
  const row = (over: Partial<AccountCredit> = {}): AccountCredit => ({
    id: "scg_1",
    scope: "network",
    store_name: null,
    store_url: null,
    currency_code: "inr",
    amount: 500,
    remaining: 350,
    status: "active",
    note: null,
    expires_at: null,
    created_at: "2026-12-20T10:00:00.000Z",
    ...over,
  })

  it("says where a credit can be spent", () => {
    expect(creditWhere({ scope: "network" })).toBe("Any JYT store")
    expect(creditWhere({ scope: "partner", store_name: "Hill Weaves" })).toBe(
      "Hill Weaves"
    )
    expect(creditWhere({ scope: "partner", store_name: null })).toBe(
      "One partner store"
    )
  })

  it("links a partner credit to its store and never links network credit", () => {
    const rows = accountCreditRows([
      row({
        id: "a",
        scope: "partner",
        store_name: "Hill Weaves",
        store_url: "https://hillweaves.example",
      }),
      row({ id: "b", store_url: "https://ignored.example" }),
      row({ id: "c", scope: "partner", store_url: "javascript:alert(1)" }),
    ])
    expect(rows.find((r) => r.id === "a")?.url).toBe("https://hillweaves.example")
    expect(rows.find((r) => r.id === "b")?.url).toBeNull()
    expect(rows.find((r) => r.id === "c")?.url).toBeNull()
  })

  it("puts usable credit first and names the state of the rest", () => {
    const rows = accountCreditRows([
      row({ id: "old", status: "spent", remaining: 0, created_at: "2026-12-22T00:00:00.000Z" }),
      row({ id: "exp", status: "expired", remaining: 80, created_at: "2026-12-21T00:00:00.000Z" }),
      row({ id: "live", created_at: "2026-12-01T00:00:00.000Z" }),
      row({ id: "void", status: "voided", created_at: "2026-11-01T00:00:00.000Z" }),
    ])
    expect(rows.map((r) => r.id)).toEqual(["live", "old", "exp", "void"])
    expect(rows.map((r) => r.state)).toEqual([null, "Used up", "Expired", "Cancelled"])
    // Nothing is left to spend on a credit that is no longer active.
    expect(rows.find((r) => r.id === "exp")?.remaining).toBe(0)
    expect(rows[0]).toMatchObject({ remaining: 350, amount: 500, active: true })
  })

  it("adds up balances and drops empty ones", () => {
    expect(
      accountCreditTotals([
        { currency_code: "inr", network: 350, partner_stores: 250.5 },
        { currency_code: "aud", network: 0, partner_stores: 0 },
      ])
    ).toEqual([
      { currency_code: "inr", network: 350, partner_stores: 250.5, total: 600.5 },
    ])
    expect(accountCreditTotals(null)).toEqual([])
  })

  it("writes an expiry date, or nothing", () => {
    expect(creditExpiryText("2027-03-31T23:59:59.000Z")).toBe("31 Mar 2027")
    expect(creditExpiryText(null)).toBeNull()
    expect(creditExpiryText("not a date")).toBeNull()
  })
})

describe("signed in by password, the cap, and a credit moved from another cart", () => {
  it("asks a password sign-in for a code, whatever else the answer says", () => {
    const s = creditBlockState(view({ email_verified: false, credits: [], available_total: 0 }), true)
    expect(s).toEqual({ kind: "verify_email" })
    // Never for a guest: they get the plain sign-in line.
    expect(creditBlockState(view({ email_verified: false }), false)).toEqual({ kind: "sign_in" })
  })

  it("reads a missing email_verified (older backend) as proved", () => {
    expect(creditBlockState(view(), true).kind).toBe("credit")
    expect(creditBlockState(view({ email_verified: true }), true).kind).toBe("credit")
  })

  it("carries the backend's cap sentence, and nothing when there is none", () => {
    const capped = creditBlockState(
      view({
        available_total: 400,
        max_applicable: 400,
        partner_credit_cap: 400,
        partner_credit_cap_message:
          "At most 400 of Hill Weaves's own credit can be used on this order.",
      }),
      true
    )
    expect(capped.kind).toBe("credit")
    if (capped.kind === "credit") {
      expect(capped.cap_message).toBe("At most 400 of Hill Weaves's own credit can be used on this order.")
      expect(capped.max).toBe(400)
    }
    // A cap that does not bite has no message: nothing is shown.
    const free = creditBlockState(view({ partner_credit_cap: 900, partner_credit_cap_message: null }), true)
    if (free.kind === "credit") expect(free.cap_message).toBe(null)
    const blank = creditBlockState(view({ partner_credit_cap_message: "  " }), true)
    if (blank.kind === "credit") expect(blank.cap_message).toBe(null)
  })

  it("says so once when applying took the credit off another cart", () => {
    expect(creditMovedNote(view({ removed_from_other_carts: ["cart_9"] }))).toBe("This credit was taken off another cart of yours.")
    expect(creditMovedNote(view({ removed_from_other_carts: [] }))).toBe(null)
    expect(creditMovedNote(view())).toBe(null)
    expect(creditMovedNote(null)).toBe(null)
  })

  it("only ever returns to a path on this site", () => {
    expect(safeReturnPath("/in/checkout?step=payment")).toBe("/in/checkout?step=payment")
    expect(safeReturnPath("//evil.example/x")).toBe(null)
    expect(safeReturnPath("/\\evil.example")).toBe(null)
    expect(safeReturnPath("https://evil.example")).toBe(null)
    expect(safeReturnPath("")).toBe(null)
    expect(safeReturnPath(null)).toBe(null)
    expect(signInHref("/in/checkout")).toBe("/account?redirect_to=%2Fin%2Fcheckout")
    expect(signInHref("https://evil.example")).toBe("/account")
  })

  it("asks the account page for a code sign-in only on an explicit false", () => {
    expect(accountNeedsCodeSignIn({ email_verified: false })).toBe(true)
    expect(accountNeedsCodeSignIn({ email_verified: true })).toBe(false)
    expect(accountNeedsCodeSignIn({})).toBe(false)
    expect(accountNeedsCodeSignIn(null)).toBe(false)
  })
})
