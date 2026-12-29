import {
  creditProblem,
  depositAmount,
  depositRefundDays,
  isDepositProvider,
  refundDecision,
  regionTakesDeposit,
  requestTitle,
  resolveChoices,
} from "../buying-request"
import { enquiryQuoteAddressing, enquiryQuotesGoTo, enquiryRoleFor, shapeEnquiry, supplierSetProblem } from "../enquiry"
import { contentMatchesType, cleanFileName } from "../../../../lib/buyer-files"

const now = new Date("2026-01-10T00:00:00Z")

describe("the deposit amount", () => {
  it("is 200 rupees at the day's rate, in what the currency can be charged in", () => {
    expect(depositAmount(1, "inr")).toBe(200)
    expect(depositAmount(0.01797, "aud")).toBe(3.59)
    expect(depositAmount(1.7345, "jpy")).toBe(347)
  })
  it("never guesses a rate", () => {
    for (const r of [0, -1, NaN, Infinity]) expect(() => depositAmount(r, "usd")).toThrow()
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
  it.each([
    ["waiting", {}, null],
    ["the shop said no", { suppliers: [{ status: "declined" }] }, "declined"],
    ["one of two said no", { suppliers: [{ status: "declined" }, { status: "invited" }] }, null],
    ["a no, but JYT is looking", { suppliers: [{ status: "declined" }], enquiry: { status: "open", wants_jyt_help: true } }, null],
    ["JYT looked and time ran out", { suppliers: [{ status: "declined" }], enquiry: { status: "open", wants_jyt_help: true }, now: late }, "declined"],
    ["out of time", { now: late }, "no_quote"],
    ["quoted, out of time", { now: late, quotes: [{ status: "active" }] }, null],
    ["only a draft", { now: late, quotes: [{ status: "draft" }] }, "no_quote"],
    ["the quote was taken back", { now: late, quotes: [{ status: "revoked" }] }, "no_quote"],
    ["closed by staff", { enquiry: { status: "closed" } }, "closed"],
    ["closed after a quote", { enquiry: { status: "closed" }, quotes: [{ status: "active" }] }, null],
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
    expect(resolveChoices(spec, "v1", { color: "saffron", choices: { edge: " fringe " } })).toEqual({
      ok: true,
      options: [{ label: "Colour", value: "Saffron" }, { label: "Edge", value: "Fringe" }],
    })
    expect(resolveChoices(spec, "v2", { choices: { edge: "Fringe" } }).ok).toBe(false)
    expect(resolveChoices(spec, "v1", { choices: { edge: "Gold" } }).ok).toBe(false)
    expect(resolveChoices(spec, "v1", { color: "Indigo" }).ok).toBe(false)
    expect(resolveChoices(spec, "v1", { choices: { invented: "x" } }).ok).toBe(false)
    expect(resolveChoices({ ...spec, accepting_custom_orders: false }, "v1", { color: "Saffron" }).ok).toBe(false)
    expect(resolveChoices(null, "v1", { choices: { edge: "" } })).toEqual({ ok: true, options: [] })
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
