import {
  creditProblem,
  depositAmount,
  depositClock,
  depositRefundDays,
  depositRules,
  isDepositProvider,
  listedTotal,
  paymentUnderWay,
  refundDecision,
  regionTakesDeposit,
  requestTitle,
  resolveChoices,
  unpaidAcceptanceDue,
} from "../buying-request"
import { enquiryQuoteAddressing, enquiryQuotesGoTo, enquiryRoleFor, shapeEnquiry, supplierSetProblem } from "../enquiry"
import { contentMatchesType, cleanFileName } from "../../../../lib/buyer-files"

const now = new Date("2026-01-10T00:00:00Z")

describe("the deposit amount", () => {
  it("is 5% of the listed price, between the limits", () => {
    const inr = (total: number | null) => depositAmount(1, "inr", total)
    expect(inr(35000)).toEqual({ amount: 1750, basis: "percent" })
    expect(inr(1234.5)).toEqual({ amount: 200, basis: "minimum" })
    expect(inr(4000)).toEqual({ amount: 200, basis: "percent" })
    expect(inr(100000)).toEqual({ amount: 5000, basis: "percent" })
    expect(inr(100001)).toEqual({ amount: 5000, basis: "maximum" })
    expect(inr(10333.33)).toEqual({ amount: 516.67, basis: "percent" })
    for (const none of [null, 0, -5, NaN, Infinity]) expect(inr(none)).toEqual({ amount: 200, basis: "no_price" })
  })
  it("converts only the limits, in what the currency can be charged in", () => {
    expect(depositAmount(0.01797, "aud").amount).toBe(3.59)
    expect(depositAmount(1.7345, "jpy").amount).toBe(347)
    expect(depositAmount(1.7345, "jpy", 12345).amount).toBe(617)
    expect(depositAmount(0.018, "aud", 1000)).toEqual({ amount: 50, basis: "percent" })
    expect(depositAmount(0.018, "aud", 5000)).toEqual({ amount: 90, basis: "maximum" })
  })
  it("never guesses a rate", () => {
    for (const r of [0, -1, NaN, Infinity]) expect(() => depositAmount(r, "usd", 1000)).toThrow()
  })
  it("reads the three settings, and ignores a mistyped one", () => {
    const d = { percent: 5, min_inr: 200, max_inr: 5000 }
    expect(depositRules({})).toEqual(d)
    expect(depositRules({ B2B_DEPOSIT_PERCENT: "7.5", B2B_DEPOSIT_MIN_INR: "300", B2B_DEPOSIT_MAX_INR: "9000" })).toEqual({ percent: 7.5, min_inr: 300, max_inr: 9000 })
    for (const v of ["0", "-5", "51", "abc", "", " "]) expect(depositRules({ B2B_DEPOSIT_PERCENT: v })).toEqual(d)
    expect(depositRules({ B2B_DEPOSIT_MIN_INR: "9000" })).toEqual(d)
    expect(depositRules({ B2B_DEPOSIT_MAX_INR: "0" })).toEqual(d)
  })
  it("adds up what has a price, with its extras in the same currency", () => {
    const extra = { currency_code: "inr", per_piece: 10, once: 500 }
    expect(listedTotal([{ quantity: 2, unit_price: 100, extras: [extra] }], "INR")).toBe(720)
    expect(listedTotal([{ quantity: 2, unit_price: 100, extras: [{ ...extra, currency_code: "eur" }] }], "inr")).toBe(200)
    expect(listedTotal([{ quantity: 2, unit_price: 100 }, { quantity: 9, unit_price: null, extras: [extra] }], "inr")).toBe(200)
    expect(listedTotal([{ quantity: 9, unit_price: null }, { quantity: 1, unit_price: 0 }], "inr")).toBeNull()
    expect(listedTotal([], "inr")).toBeNull()
  })
  it("goes back after 7 days unless the setting says another sensible number", () => {
    expect(depositRefundDays({})).toBe(7)
    expect(depositRefundDays({ B2B_DEPOSIT_REFUND_DAYS: "10" })).toBe(10)
    for (const v of ["0", "-3", "abc", "2.5", "9999", ""]) expect(depositRefundDays({ B2B_DEPOSIT_REFUND_DAYS: v })).toBe(7)
  })
  it("counts only providers that move real money", () => {
    expect(regionTakesDeposit(["pp_system_default"], "inr")).toBe(false)
    expect(regionTakesDeposit(["pp_payu_payu"], "aud")).toBe(false)
    expect(regionTakesDeposit(["pp_payu_payu"], "INR")).toBe(true)
    expect(regionTakesDeposit(["pp_stripe-connect_stripe-connect"], "aud")).toBe(true)
    expect(isDepositProvider("pp_system_default")).toBe(false)
    expect(isDepositProvider(undefined)).toBe(false)
  })
})

describe("when the deposit goes back", () => {
  const base = {
    deposit: { status: "held", refund_due_at: "2026-01-12T00:00:00Z" },
    enquiry: { status: "open", wants_jyt_help: false },
    suppliers: [{ status: "invited" }],
    quotes: [] as { status?: string }[],
    now,
  }
  const late = new Date("2026-01-12T00:00:00Z")
  const at = (day: string) => new Date(day)
  const on = (expires_at: string) => ({ status: "active", expires_at })
  it.each([
    ["waiting", {}, null],
    ["the shop said no", { suppliers: [{ status: "declined" }] }, "declined"],
    ["one of two said no", { suppliers: [{ status: "declined" }, { status: "invited" }] }, null],
    ["a no, but JYT is looking", { suppliers: [{ status: "declined" }], enquiry: { status: "open", wants_jyt_help: true } }, null],
    ["JYT looked and time ran out", { suppliers: [{ status: "declined" }], enquiry: { status: "open", wants_jyt_help: true }, now: late }, "declined"],
    ["out of time", { now: late }, "no_quote"],
    ["quoted, still on offer", { now: late, quotes: [on("2026-01-20")] }, null],
    ["quoted, within the hour after it ran out", { now: at("2026-01-20T00:30:00Z"), quotes: [on("2026-01-20")] }, null],
    ["quoted, and it ran out", { now: at("2026-01-20T01:00:00Z"), quotes: [on("2026-01-20")] }, "quote_expired"],
    ["it ran out before the seven days", { quotes: [on("2026-01-09")] }, "quote_expired"],
    ["an older one ran out, a newer one is on offer", { now: late, quotes: [on("2026-01-11"), on("2026-01-20")] }, null],
    ["replaced by one that ran out", { now: at("2026-01-15"), quotes: [{ status: "superseded", ended_at: "2026-01-11" }, on("2026-01-14")] }, "quote_expired"],
    ["one maker took theirs back, the other's stands", { now: late, quotes: [{ status: "revoked", ended_at: "2026-01-08" }, on("2026-01-20")] }, null],
    ["no end date: 29 days after sending", { now: at("2026-02-07"), quotes: [{ status: "active", quoted_at: "2026-01-09" }] }, null],
    ["no end date: 30 days after sending", { now: at("2026-02-08T01:00:00Z"), quotes: [{ status: "active", quoted_at: "2026-01-09" }] }, "quote_expired"],
    ["only a draft", { now: late, quotes: [{ status: "draft" }] }, "no_quote"],
    ["the quote was taken back early on", { now: late, quotes: [{ status: "revoked", ended_at: "2026-01-08" }] }, "quote_withdrawn"],
    ["taken back, seven days not over", { quotes: [{ status: "revoked", ended_at: "2026-01-08" }] }, null],
    ["taken back just now: a day to send another", { now: at("2026-01-20T23:00:00Z"), quotes: [{ status: "revoked", ended_at: "2026-01-20" }] }, null],
    ["taken back a day ago", { now: at("2026-01-21"), quotes: [{ status: "revoked", ended_at: "2026-01-20" }] }, "quote_withdrawn"],
    ["taken back, and the shop said no", { suppliers: [{ status: "declined" }], quotes: [{ status: "revoked", ended_at: "2026-01-09" }] }, "declined"],
    ["closed by staff", { enquiry: { status: "closed" } }, "closed"],
    ["closed while a quote is on offer", { enquiry: { status: "closed" }, quotes: [on("2026-01-20")] }, null],
    ["nobody asked yet", { suppliers: [] }, null],
    ["already credited", { deposit: { status: "credited", refund_due_at: null }, now: late }, null],
    ["not paid", { deposit: { status: "awaiting_payment", refund_due_at: null }, enquiry: { status: "cancelled" } }, null],
  ])("%s", (_what, over, want) => {
    expect(refundDecision({ ...base, ...(over as any) })).toBe(want)
  })
})

describe("taking it off an order", () => {
  it("needs the same currency and something left to pay", () => {
    const d = { amount: 200, currency_code: "inr" }
    expect(creditProblem(d, { total: 5000, currency_code: "INR" })).toBeNull()
    expect(creditProblem(d, { total: 5000, currency_code: "usd" })).toBeTruthy()
    expect(creditProblem(d, { total: 200, currency_code: "inr" })).toBeTruthy()
    expect(creditProblem(d, { total: NaN, currency_code: "inr" })).toBeTruthy()
  })
})

describe("extras", () => {
  const spec = {
    accepting_custom_orders: true,
    colors: [{ name: "Saffron" }, { name: "Indigo", available: false }],
    options: [{ key: "edge", label: "Edge", variant_ids: ["v1"], values: [{ label: "Fringe" }, { label: "Gold", available: false }] }],
  }
  it("takes only what this piece offers", () => {
    expect(resolveChoices(spec, "v1", { color: "saffron", choices: { edge: " fringe " } })).toMatchObject({
      ok: true,
      options: [{ label: "Colour", value: "Saffron" }, { label: "Edge", value: "Fringe" }],
    })
    expect(resolveChoices(spec, "v2", { choices: { edge: "Fringe" } }).ok).toBe(false)
    expect(resolveChoices(spec, "v1", { choices: { edge: "Gold" } }).ok).toBe(false)
    expect(resolveChoices(spec, "v1", { color: "Indigo" }).ok).toBe(false)
    expect(resolveChoices(spec, "v1", { choices: { invented: "x" } }).ok).toBe(false)
    expect(resolveChoices({ ...spec, accepting_custom_orders: false }, "v1", { color: "Saffron" }).ok).toBe(false)
    expect(resolveChoices(null, "v1", { choices: { edge: "" } })).toMatchObject({ ok: true, options: [], prices: [] })
  })
})

describe("a request with no producer", () => {
  const row: any = {
    id: "qenq_1",
    buyer_partner_id: null,
    title: "Shawl",
    for_customer_name: null,
    for_customer_email: "a@b.test",
    for_customer_company: "Verma",
    status: "open",
    created_by_type: "customer",
    suppliers: [{ id: "s1", supplier_partner_id: "p1", status: "invited", quote_id: null }],
    deposits: [{ status: "refund_failed", amount: "200", currency_code: "inr", refund_error: "secret reason" }],
  }
  const view = (audience: any) => shapeEnquiry(row, { audience, viewerPartnerId: "p1", partners: new Map(), quotes: [] })
  it("gives partners text where the phone apps need it, and keeps the refund error for staff", () => {
    const partner = view("supplier")
    expect(partner.buyer_partner_id).toBe("")
    expect(partner.buyer_partner).toEqual({ id: "", name: "A buyer on your shop", handle: null })
    expect(partner.deposit).not.toHaveProperty("refund_error")
    expect(view("admin").buyer_partner_id).toBeNull()
    expect(view("admin").deposit?.refund_error).toBe("secret reason")
  })
  it("has no producer role, and its quotes always go to the buyer", () => {
    expect(enquiryRoleFor(row, null)).toBeNull()
    expect(enquiryRoleFor(row, "")).toBeNull()
    expect(enquiryRoleFor(row, "p2")).toBeNull()
    expect(enquiryQuotesGoTo({ ...row, for_customer_email: null })).toBe("customer")
    expect(supplierSetProblem(null, ["p1"])).toBeNull()
    const none = { email: null, name: null, company: null }
    expect(enquiryQuoteAddressing(row, none, { buyer_email: "other@x.test" })).toMatchObject({
      buyer_email: "a@b.test",
      recipient_company: "Verma",
      buyer_partner_id: null,
    })
    expect(enquiryQuoteAddressing({ ...row, for_customer_email: null }, none, {}).buyer_email).toBeNull()
  })
  it("names the request after its first piece", () => {
    expect(requestTitle([{ title: "Shawl", variant_title: "Twill" }])).toBe("Shawl · Twill")
    expect(requestTitle([{ title: "Shawl" }, { title: "Stole" }, { title: "Scarf" }])).toBe("Shawl and 2 more pieces")
  })
})

describe("a buyer's file", () => {
  it("must be what it says it is", () => {
    expect(contentMatchesType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg")).toBe(true)
    expect(contentMatchesType(Buffer.from("<html>"), "image/jpeg")).toBe(false)
    expect(contentMatchesType(Buffer.from("RIFF0000WEBP"), "image/webp")).toBe(true)
    expect(contentMatchesType(Buffer.from("%PDF-1.7"), "application/pdf")).toBe(true)
    expect(contentMatchesType(Buffer.from("x"), "text/html")).toBe(false)
    expect(cleanFileName("..\\..\\a b<c>.jpg")).toBe("a-b-c-.jpg")
  })
})

describe("an accepted quote nobody paid for", () => {
  const due = (q: any) => unpaidAcceptanceDue(q).toISOString()
  it("waits for the quote's end, and at least a week after accepting", () => {
    expect(due({ status: "active", expires_at: "2026-01-20", accepted_at: "2026-01-10" })).toBe("2026-01-20T01:00:00.000Z")
    expect(due({ status: "active", expires_at: "2026-01-12", accepted_at: "2026-01-11" })).toBe("2026-01-18T00:00:00.000Z")
    expect(due({ status: "superseded", expires_at: "2026-03-01", ended_at: "2026-01-20", accepted_at: "2026-01-10" })).toBe("2026-01-21T00:00:00.000Z")
  })
  it.each([
    ["no payment page opened", null, false],
    ["an old attempt left open", { payment_sessions: [{ status: "pending", created_at: "2026-01-01" }] }, false],
    ["a page opened this morning", { payment_sessions: [{ status: "pending", created_at: "2026-01-09T09:00:00Z" }] }, true],
    ["a bank debit on its way", { payment_sessions: [{ status: "pending", data: { status: "processing" }, created_at: "2026-01-01" }] }, true],
    ["an old failed try", { payment_sessions: [{ status: "error", created_at: "2026-01-09T23:00:00Z" }] }, false],
    ["paid", { payments: [{ canceled_at: null }] }, true],
    ["a payment that was cancelled", { payments: [{ canceled_at: "2026-01-02" }] }, false],
  ])("payment under way? %s", (_what, collection, want) => {
    expect(paymentUnderWay(collection as any, now)).toBe(want)
  })
})

it("tells the buyer the day the quote runs out, not the first seven days", () => {
  const deposit = { refund_due_at: "2026-01-12" }
  expect(depositClock(deposit, []).due_at).toEqual(new Date("2026-01-12"))
  expect(depositClock(deposit, [{ status: "active", expires_at: "2026-01-20" }])).toMatchObject({ quoted: true, due_at: new Date("2026-01-20T01:00:00Z") })
})
