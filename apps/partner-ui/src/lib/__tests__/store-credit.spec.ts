import { describe, expect, it } from "vitest"

import {
  canVoidCredit,
  checkGiveCreditForm,
  creditMoney,
  creditStatusColor,
  creditUsed,
  expiryDayToIso,
  giveWasEmailed,
  idempotencyKeyFor,
  isGiveRateLimited,
  storeCreditTotals,
  type StoreCredit,
} from "../store-credit"

const credit = (over: Partial<StoreCredit>): StoreCredit => ({
  id: "scgrant_1",
  customer_email: "buyer@example.test",
  currency_code: "inr",
  amount: 500,
  remaining: 500,
  status: "active",
  scope: "partner",
  partner_id: "partner_1",
  funded_by: "partner",
  note: null,
  expires_at: null,
  voided_at: null,
  void_reason: null,
  voided_amount: null,
  created_by: null,
  created_by_type: "partner",
  email_sent_at: null,
  created_at: "2026-12-20T10:00:00.000Z",
  ...over,
})

describe("creditMoney", () => {
  it("shows whole rupees without .00", () => {
    expect(creditMoney(1500)).toBe("₹1,500")
  })

  it("keeps paise when there are some", () => {
    expect(creditMoney(1500.5)).toBe("₹1,500.50")
  })

  it("groups the Indian way", () => {
    expect(creditMoney(250000)).toBe("₹2,50,000")
  })

  it("shows the number and the code for a code it cannot format", () => {
    const out = creditMoney(1234, "zz")
    expect(out).toContain("1,234")
    expect(out).toContain("ZZ")
  })
})

describe("storeCreditTotals", () => {
  it("is all zero for no credits", () => {
    expect(storeCreditTotals([])).toEqual({ given: 0, left: 0, used: 0, active: 0 })
  })

  it("adds what was given, what is left and what was used", () => {
    const totals = storeCreditTotals([
      credit({ amount: 500, remaining: 500 }),
      credit({ id: "b", amount: 1000, remaining: 400 }),
      credit({ id: "c", amount: 300, remaining: 0, status: "spent" }),
    ])
    expect(totals).toEqual({ given: 1800, left: 900, used: 900, active: 2 })
  })

  it("does not count a cancelled leftover as used or as left", () => {
    // ₹1,000 given, ₹250 spent, ₹750 cancelled.
    const totals = storeCreditTotals([
      credit({ amount: 1000, remaining: 0, status: "voided", voided_amount: 750 }),
    ])
    expect(totals).toEqual({ given: 1000, left: 0, used: 250, active: 0 })
  })

  it("does not count an expired leftover as left to spend, or as used", () => {
    const totals = storeCreditTotals([credit({ amount: 800, remaining: 600, status: "expired" })])
    expect(totals).toEqual({ given: 800, left: 0, used: 200, active: 0 })
  })

  it("does not drift on paise", () => {
    const totals = storeCreditTotals([
      credit({ amount: 0.1, remaining: 0.1 }),
      credit({ id: "b", amount: 0.2, remaining: 0.2 }),
    ])
    expect(totals.given).toBe(0.3)
    expect(totals.left).toBe(0.3)
  })
})

describe("creditUsed", () => {
  it("is what was given minus what is left minus what was cancelled", () => {
    expect(creditUsed({ amount: 1000, remaining: 0, voided_amount: 750 })).toBe(250)
    expect(creditUsed({ amount: 500, remaining: 500, voided_amount: null })).toBe(0)
  })
})

describe("canVoidCredit", () => {
  it("allows only an active credit with something left", () => {
    expect(canVoidCredit({ status: "active", remaining: 10 })).toBe(true)
    expect(canVoidCredit({ status: "active", remaining: 0 })).toBe(false)
    expect(canVoidCredit({ status: "spent", remaining: 0 })).toBe(false)
    expect(canVoidCredit({ status: "voided", remaining: 0 })).toBe(false)
    expect(canVoidCredit({ status: "expired", remaining: 50 })).toBe(false)
  })
})

describe("creditStatusColor", () => {
  it("gives each status its own colour", () => {
    expect(creditStatusColor("active")).toBe("green")
    expect(creditStatusColor("spent")).toBe("grey")
    expect(creditStatusColor("expired")).toBe("orange")
    expect(creditStatusColor("voided")).toBe("red")
  })
})

describe("expiryDayToIso", () => {
  it("is the last moment of the picked day, local time", () => {
    const iso = expiryDayToIso("2027-03-31") as string
    const d = new Date(iso)
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2027, 2, 31])
    expect([d.getHours(), d.getMinutes(), d.getSeconds()]).toEqual([23, 59, 59])
  })

  it("refuses a day that does not exist instead of rolling into the next month", () => {
    expect(expiryDayToIso("2027-02-31")).toBeNull()
  })

  it("refuses anything that is not a date", () => {
    expect(expiryDayToIso("")).toBeNull()
    expect(expiryDayToIso("31/03/2027")).toBeNull()
    expect(expiryDayToIso("soon")).toBeNull()
  })
})

describe("checkGiveCreditForm", () => {
  const now = new Date(2026, 11, 24, 12, 0, 0)
  const good = { email: " Buyer@Example.test ", amount: "500", note: "  Sorry for the delay  ", expiry: "" }

  it("builds the body: lower-case email, a number, a trimmed note", () => {
    expect(checkGiveCreditForm(good, now)).toEqual({
      ok: true,
      body: { email: "buyer@example.test", amount: 500, note: "Sorry for the delay" },
    })
  })

  it("leaves the note and the expiry out when they are empty", () => {
    const out = checkGiveCreditForm({ ...good, note: "   " }, now)
    expect(out).toEqual({ ok: true, body: { email: "buyer@example.test", amount: 500 } })
  })

  it("never sends a scope, a partner, a currency, preview or confirm", () => {
    const out = checkGiveCreditForm(good, now)
    if (!out.ok) throw new Error("expected ok")
    expect(Object.keys(out.body).sort()).toEqual(["amount", "email", "note"])
  })

  it("sends the expiry as the end of the picked day", () => {
    const out = checkGiveCreditForm({ ...good, expiry: "2027-01-31" }, now)
    if (!out.ok) throw new Error("expected ok")
    expect(out.body.expires_at).toBe(expiryDayToIso("2027-01-31"))
  })

  it("accepts today as the expiry: the credit works until tonight", () => {
    expect(checkGiveCreditForm({ ...good, expiry: "2026-12-24" }, now).ok).toBe(true)
  })

  it("refuses a day that is over", () => {
    expect(checkGiveCreditForm({ ...good, expiry: "2026-12-23" }, now)).toEqual({
      ok: false,
      problems: { expiry: "expiryPast" },
    })
  })

  it("refuses a date that is not one", () => {
    expect(checkGiveCreditForm({ ...good, expiry: "2027-02-31" }, now)).toEqual({
      ok: false,
      problems: { expiry: "expiryInvalid" },
    })
  })

  it("accepts paise and commas in the amount", () => {
    const out = checkGiveCreditForm({ ...good, amount: "1,500.50" }, now)
    if (!out.ok) throw new Error("expected ok")
    expect(out.body.amount).toBe(1500.5)
  })

  it.each([
    ["", "amountMissing"],
    ["0", "amountInvalid"],
    ["-5", "amountInvalid"],
    ["abc", "amountInvalid"],
    ["5e3", "amountInvalid"],
    ["10.555", "amountTooPrecise"],
    ["10000001", "amountTooLarge"],
  ])("refuses the amount %j as %s", (amount, problem) => {
    expect(checkGiveCreditForm({ ...good, amount }, now)).toEqual({ ok: false, problems: { amount: problem } })
  })

  it.each([
    ["", "emailMissing"],
    ["buyer", "emailInvalid"],
    ["buyer@", "emailInvalid"],
    ["buyer @example.test", "emailInvalid"],
  ])("refuses the email %j as %s", (email, problem) => {
    expect(checkGiveCreditForm({ ...good, email }, now)).toEqual({ ok: false, problems: { email: problem } })
  })

  it("refuses a note longer than the server takes", () => {
    expect(checkGiveCreditForm({ ...good, note: "x".repeat(1001) }, now)).toEqual({
      ok: false,
      problems: { note: "noteTooLong" },
    })
  })

  it("reports every wrong field at once", () => {
    const out = checkGiveCreditForm({ email: "", amount: "", note: "", expiry: "nope" }, now)
    expect(out).toEqual({
      ok: false,
      problems: { email: "emailMissing", amount: "amountMissing", expiry: "expiryInvalid" },
    })
  })
})

describe("idempotencyKeyFor", () => {
  let n = 0
  const make = () => `key-${++n}`
  const body: { email: string; amount: number; note?: string } = { email: "buyer@example.test", amount: 500 }

  it("makes a key for the first checked credit", () => {
    expect(idempotencyKeyFor(null, body, make)).toMatch(/^key-/)
  })

  it("keeps the key when the same credit is checked again, so a retry cannot give it twice", () => {
    const last = { key: "key-a", body }
    expect(idempotencyKeyFor(last, { email: "buyer@example.test", amount: 500 }, make)).toBe("key-a")
  })

  it("makes a new key when anything about the credit changed", () => {
    const last = { key: "key-a", body }
    expect(idempotencyKeyFor(last, { ...body, amount: 600 }, make)).not.toBe("key-a")
    expect(idempotencyKeyFor(last, { ...body, email: "other@example.test" }, make)).not.toBe("key-a")
    expect(idempotencyKeyFor(last, { ...body, note: "Sorry" }, make)).not.toBe("key-a")
  })
})

describe("giveWasEmailed", () => {
  it("is true only when the server says sent", () => {
    expect(giveWasEmailed({ email: { sent: true } })).toBe(true)
    expect(giveWasEmailed({ replayed: false, email: { sent: true } })).toBe(true)
  })

  it("is false for a failed send, an odd answer, and no answer at all", () => {
    expect(giveWasEmailed({ email: { sent: false } })).toBe(false)
    expect(giveWasEmailed({ email: { sent: "yes" } })).toBe(false)
    expect(giveWasEmailed({})).toBe(false)
    expect(giveWasEmailed(null)).toBe(false)
    expect(giveWasEmailed(undefined)).toBe(false)
  })

  it("on a replay, goes by whether the FIRST give was emailed, not by the replay's own 'no second email'", () => {
    // The server answers a replay with email.sent false: no SECOND email. That is not a failed email.
    const replay = { replayed: true, email: { sent: false } }
    expect(giveWasEmailed({ ...replay, grant: { email_sent_at: "2026-12-24T10:00:00.000Z" } })).toBe(true)
    expect(giveWasEmailed({ ...replay, grant: { email_sent_at: null } })).toBe(false)
    expect(giveWasEmailed(replay)).toBe(false)
  })
})

describe("isGiveRateLimited", () => {
  it("is true for the server's 429 and nothing else", () => {
    expect(isGiveRateLimited({ status: 429, message: "You can give store credit 30 times in 24 hours. Try again later." })).toBe(true)
    expect(isGiveRateLimited({ status: 400 })).toBe(false)
    expect(isGiveRateLimited(new Error("Failed to fetch"))).toBe(false)
    expect(isGiveRateLimited(null)).toBe(false)
  })
})

describe("StoreCredit row", () => {
  it("carries no platform customer id: a partner knows the address they typed, nothing more", () => {
    expect(credit({})).not.toHaveProperty("customer_id")
  })
})
