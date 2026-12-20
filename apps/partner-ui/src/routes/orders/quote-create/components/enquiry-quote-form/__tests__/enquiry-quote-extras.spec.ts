import { describe, expect, it } from "vitest"

import {
  EnquiryQuoteValues,
  buildExtrasPayload,
  buildMintPayload,
  buildReadinessPayload,
  extraPerPhrase,
  extrasNeeded,
} from "../enquiry-quote"

/** Optional extras on a buying-request quote: mint only, never readiness. */

const base = (over: Partial<EnquiryQuoteValues> = {}): EnquiryQuoteValues => ({
  buyer_email: "",
  enquiry_id: "qenq_1",
  recipient_name: "",
  recipient_company: "sila.you",
  buyer_tax_id: "",
  buyer_tax_id_type: "",
  partner_note: "",
  destination_country_code: "in",
  destination_postal_code: "110001",
  destination_city: "Delhi",
  currency_code: "inr",
  ttl_days: 14,
  lines: [
    { product_id: "prod_1", variant_id: "var_1", quantity: 5, override: null, unit_weight_grams: 180 },
  ],
  ready_in_days: null,
  freight_mode: "auto",
  duties_prepaid: false,
  duty_rate_percent: null,
  import_tax_rate_percent: null,
  ddp_fee_total: null,
  duty_basis: null,
  ...over,
})

const EXTRAS: EnquiryQuoteValues["extras"] = [
  { label: "Her own colour", amount: 500, per: "each", each_label: "colour" },
  { label: "Fibre certificate", amount: 500, per: "order", each_label: "ignored" },
  { label: "GI tag for the embroidery", amount: 500, per: "piece", each_label: "" },
]

describe("extras in the mint payload", () => {
  it("sends the three kinds, each_label only with per=each", () => {
    const p = buildMintPayload(base({ extras: EXTRAS }), { domestic: true })
    expect(p.extras).toEqual([
      { label: "Her own colour", amount: 500, per: "each", each_label: "colour" },
      { label: "Fibre certificate", amount: 500, per: "order" },
      { label: "GI tag for the embroidery", amount: 500, per: "piece" },
    ])
  })

  it("sends no extras key when there are none (or only blank rows)", () => {
    expect("extras" in buildMintPayload(base(), { domestic: true })).toBe(false)
    const blank = base({ extras: [{ label: "", amount: null, per: "piece", each_label: "" }] })
    expect("extras" in buildMintPayload(blank, { domestic: true })).toBe(false)
  })

  it("is never in the readiness payload", () => {
    const r = buildReadinessPayload(base({ extras: EXTRAS }))
    expect("extras" in r).toBe(false)
  })
})

describe("extrasNeeded", () => {
  it("flags half-typed rows and ignores blank ones", () => {
    expect(
      extrasNeeded([
        { label: "", amount: null, per: "piece", each_label: "" },
        { label: "Own colour", amount: null, per: "piece" },
        { label: "Own colour", amount: 500, per: "each", each_label: " " },
        { label: "", amount: 500, per: "order" },
        { label: "Ok", amount: 500, per: "order" },
      ]).map((m) => m.index)
    ).toEqual([1, 2, 3])
  })

  it("buildExtrasPayload drops what extrasNeeded flags", () => {
    expect(
      buildExtrasPayload([{ label: "Own colour", amount: 0, per: "order" }])
    ).toEqual([])
  })
})

describe("extraPerPhrase", () => {
  it("reads like the mockup", () => {
    expect(extraPerPhrase({ per: "each", each_label: "colour" })).toBe("a colour")
    expect(extraPerPhrase({ per: "order" })).toBe("for the whole order")
    expect(extraPerPhrase({ per: "piece" })).toBe("a piece")
  })
})
