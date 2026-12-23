import {
  buildGiveBody,
  canVoidCredit,
  checkCreditStep,
  checkScopeStep,
  creditMoney,
  creditUsed,
  expiryDayToIso,
  filterCredits,
  giveWasEmailed,
  idempotencyKeyFor,
  type AdminGiveForm,
} from "../store-credit"

const now = new Date(2026, 11, 24, 12, 0, 0)

const form = (over: Partial<AdminGiveForm> = {}): AdminGiveForm => ({
  scope: "network",
  partner_id: "",
  email: "buyer@example.test",
  amount: "500",
  note: "",
  expiry: "",
  ...over,
})

describe("creditMoney", () => {
  it("shows whole rupees without .00 and keeps paise that are there", () => {
    expect(creditMoney(1500)).toBe("₹1,500")
    expect(creditMoney(1500.5)).toBe("₹1,500.50")
    expect(creditMoney(250000)).toBe("₹2,50,000")
  })
})

describe("checkScopeStep", () => {
  it("needs a scope", () => {
    expect(checkScopeStep({ scope: "", partner_id: "" })).toEqual({ scope: "Choose where the credit works." })
  })

  it("needs a partner for a partner credit, and none for a network credit", () => {
    expect(checkScopeStep({ scope: "partner", partner_id: " " })).toEqual({
      partner_id: "Choose the partner whose store it is for.",
    })
    expect(checkScopeStep({ scope: "partner", partner_id: "partner_1" })).toEqual({})
    expect(checkScopeStep({ scope: "network", partner_id: "" })).toEqual({})
  })
})

describe("checkCreditStep", () => {
  it("passes a good form", () => {
    expect(checkCreditStep(form(), now)).toEqual({})
  })

  it.each([
    ["", "Enter how much credit to give."],
    ["0", "The amount must be a number more than 0."],
    ["-5", "The amount must be a number more than 0."],
    ["5e3", "The amount must be a number more than 0."],
    ["10.555", "Use at most two decimal places."],
    ["10000001", "That is more than can be given in one credit."],
  ])("refuses the amount %j", (amount, message) => {
    expect(checkCreditStep(form({ amount }), now)).toEqual({ amount: message })
  })

  it("refuses a missing or broken email", () => {
    expect(checkCreditStep(form({ email: "" }), now).email).toBe("Enter the customer's email address.")
    expect(checkCreditStep(form({ email: "buyer@" }), now).email).toBe("That is not an email address.")
  })

  it("accepts today as the expiry, refuses yesterday and a day that does not exist", () => {
    expect(checkCreditStep(form({ expiry: "2026-12-24" }), now)).toEqual({})
    expect(checkCreditStep(form({ expiry: "2026-12-23" }), now).expiry).toMatch(/already over/)
    expect(checkCreditStep(form({ expiry: "2027-02-31" }), now).expiry).toBe("That is not a date.")
  })

  it("refuses a note longer than the server takes", () => {
    expect(checkCreditStep(form({ note: "x".repeat(1001) }), now).note).toMatch(/too long/)
  })
})

describe("buildGiveBody", () => {
  it("builds a network credit with no partner on it", () => {
    expect(buildGiveBody(form({ email: " Buyer@Example.test ", amount: "1,500.50", note: " Thank you " }), now)).toEqual({
      scope: "network",
      email: "buyer@example.test",
      amount: 1500.5,
      note: "Thank you",
    })
  })

  it("drops a partner that was picked before the scope went back to network", () => {
    const body = buildGiveBody(form({ scope: "network", partner_id: "partner_1" }), now)
    expect(body).not.toBeNull()
    expect(body).not.toHaveProperty("partner_id")
  })

  it("carries the partner for a partner credit, and the expiry as the end of the day", () => {
    expect(buildGiveBody(form({ scope: "partner", partner_id: "partner_1", expiry: "2027-01-31" }), now)).toEqual({
      scope: "partner",
      partner_id: "partner_1",
      email: "buyer@example.test",
      amount: 500,
      expires_at: expiryDayToIso("2027-01-31"),
    })
  })

  it("never carries preview, confirm or a currency", () => {
    const body = buildGiveBody(form(), now) as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(["amount", "email", "scope"])
  })

  it("is null while any step still has a problem", () => {
    expect(buildGiveBody(form({ scope: "partner" }), now)).toBeNull()
    expect(buildGiveBody(form({ amount: "0" }), now)).toBeNull()
    expect(buildGiveBody(form({ scope: "" }), now)).toBeNull()
  })
})

describe("expiryDayToIso", () => {
  it("is the last moment of the picked day, local time", () => {
    const d = new Date(expiryDayToIso("2027-03-31") as string)
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2027, 2, 31, 23, 59])
  })
})

describe("filterCredits", () => {
  const rows = [
    { id: "a", status: "active", scope: "network", customer_email: "asha@example.test", note: "Welcome" },
    { id: "b", status: "voided", scope: "partner", customer_email: "ravi@example.test", note: null },
    { id: "c", status: "spent", scope: "partner", customer_email: "meera@example.test", note: "Late order" },
  ] as any[]
  const ids = (out: any[]) => out.map((r) => r.id)

  it("returns everything for an empty filter", () => {
    expect(ids(filterCredits(rows, {}))).toEqual(["a", "b", "c"])
    expect(ids(filterCredits(rows, { statuses: [], scopes: [], search: "  " }))).toEqual(["a", "b", "c"])
  })

  it("narrows by status, by scope, and by both", () => {
    expect(ids(filterCredits(rows, { statuses: ["voided", "spent"] }))).toEqual(["b", "c"])
    expect(ids(filterCredits(rows, { scopes: ["network"] }))).toEqual(["a"])
    expect(ids(filterCredits(rows, { scopes: ["partner"], statuses: ["spent"] }))).toEqual(["c"])
  })

  it("searches the email and the note, any case", () => {
    expect(ids(filterCredits(rows, { search: "RAVI" }))).toEqual(["b"])
    expect(ids(filterCredits(rows, { search: "late" }))).toEqual(["c"])
    expect(ids(filterCredits(rows, { search: "nobody" }))).toEqual([])
  })
})

describe("canVoidCredit / creditUsed", () => {
  it("allows cancelling only an active credit with something left", () => {
    expect(canVoidCredit({ status: "active", remaining: 10 })).toBe(true)
    expect(canVoidCredit({ status: "active", remaining: 0 })).toBe(false)
    expect(canVoidCredit({ status: "voided", remaining: 0 })).toBe(false)
    expect(canVoidCredit({ status: "expired", remaining: 10 })).toBe(false)
  })

  it("works out what was spent", () => {
    expect(creditUsed({ amount: 1000, remaining: 0, voided_amount: 750 })).toBe(250)
    expect(creditUsed({ amount: 500, remaining: 500, voided_amount: null })).toBe(0)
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
