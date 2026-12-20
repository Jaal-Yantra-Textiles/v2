import { describe, expect, it } from "vitest"

import {
  EnquiryQuoteSchema,
  EnquiryQuoteValues,
  appendReadyIn,
  buildMintPayload,
  buildQuoteLines,
  buildReadinessPayload,
  catalogueWeight,
  isDomesticLane,
  matchProductByTitle,
  stillNeeded,
  termsSummary,
} from "../enquiry-quote"

/**
 * #2856 — the one-page quote on a buying request. The cases are the ones that
 * decide money: which lines go out, which freight, whether import costs apply.
 */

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
    {
      product_id: "prod_1",
      variant_id: "var_1",
      quantity: 5,
      override: null,
      unit_weight_grams: 180,
    },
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

describe("isDomesticLane", () => {
  it("a known origin decides it", () => {
    expect(isDomesticLane("IN", "in", "usd")).toBe(true)
    expect(isDomesticLane("in", "AU", "inr")).toBe(false)
  })

  it("unknown origin: India in rupees is domestic (founder rule)", () => {
    expect(isDomesticLane(null, "in", "inr")).toBe(true)
    expect(isDomesticLane(undefined, "IN", "INR")).toBe(true)
  })

  it("unknown origin is NOT domestic otherwise", () => {
    expect(isDomesticLane(null, "in", "usd")).toBe(false)
    expect(isDomesticLane(null, "au", "inr")).toBe(false)
    expect(isDomesticLane("", "", "inr")).toBe(false)
  })
})

describe("appendReadyIn", () => {
  it("appends the sentence to the note", () => {
    expect(appendReadyIn("Photos tomorrow.", 4)).toBe(
      "Photos tomorrow.\n\nReady in 4 days."
    )
  })
  it("stands alone on an empty note, singular for one day", () => {
    expect(appendReadyIn("", 1)).toBe("Ready in 1 day.")
  })
  it("blank days leave the note alone", () => {
    expect(appendReadyIn("  hi ", null)).toBe("hi")
    expect(appendReadyIn(undefined, 0)).toBe("")
  })
})

describe("catalogueWeight", () => {
  it("variant over product, ignores zero", () => {
    expect(catalogueWeight({ weight: 200 }, { weight: 500 })).toBe(200)
    expect(catalogueWeight({ weight: 0 }, { weight: 500 })).toBe(500)
    expect(catalogueWeight({ weight: null }, { weight: null })).toBeNull()
  })
})

describe("buildQuoteLines", () => {
  it("drops blank/zero quantities and never sends a zero price", () => {
    const lines = buildQuoteLines([
      { product_id: "p", variant_id: "a", quantity: 0, override: 10, unit_weight_grams: null },
      { product_id: "p", variant_id: "b", quantity: null, override: null, unit_weight_grams: null },
      { product_id: "p", variant_id: "c", quantity: 3, override: 0, unit_weight_grams: null },
    ])
    expect(lines).toEqual([{ variant_id: "c", quantity: 3, position: 0 }])
  })

  it("sends the override and the typed weight (rounded grams)", () => {
    const [line] = buildQuoteLines([
      { product_id: "p", variant_id: "a", quantity: 5, override: 10500, unit_weight_grams: 180.4 },
    ])
    expect(line).toEqual({
      variant_id: "a",
      quantity: 5,
      position: 0,
      override_unit_amount: 10500,
      unit_weight_grams: 180,
    })
  })

  it("merges the same variant picked twice", () => {
    const lines = buildQuoteLines([
      { product_id: "p", variant_id: "a", quantity: 2, override: null, unit_weight_grams: null },
      { product_id: "p", variant_id: "a", quantity: 3, override: null, unit_weight_grams: null },
    ])
    expect(lines).toHaveLength(1)
    expect(lines[0].quantity).toBe(5)
  })
})

describe("buildReadinessPayload", () => {
  it("carries unit_weight_grams per line and no hand freight in auto mode", () => {
    const payload = buildReadinessPayload(
      base({ freight_override_amount: 900 })
    )
    expect(payload.lines).toEqual([
      { variant_id: "var_1", quantity: 5, unit_weight_grams: 180 },
    ])
    expect(payload.freight_override_amount).toBeNull()
    expect(payload.destination_postal_code).toBe("110001")
  })

  it("sends the typed freight in hand mode", () => {
    const payload = buildReadinessPayload(
      base({ freight_mode: "hand", freight_override_amount: 900 })
    )
    expect(payload.freight_override_amount).toBe(900)
  })
})

describe("buildMintPayload", () => {
  it("addresses the producer (blank email omitted) and appends Ready in", () => {
    const payload = buildMintPayload(
      base({ partner_note: "Photos tomorrow.", ready_in_days: 4 }),
      { domestic: true }
    )
    expect(payload).not.toHaveProperty("buyer_email")
    expect(payload.enquiry_id).toBe("qenq_1")
    expect(payload.partner_note).toBe("Photos tomorrow.\n\nReady in 4 days.")
    expect(payload.lines[0].unit_weight_grams).toBe(180)
  })

  it("keeps a 0% deposit as 0, and blank as null", () => {
    expect(buildMintPayload(base({ deposit_pct: 0 }), { domestic: true }).deposit_pct).toBe(0)
    expect(buildMintPayload(base(), { domestic: true }).deposit_pct).toBeNull()
  })

  it("drops hand freight and its basis once back on worked-out", () => {
    const payload = buildMintPayload(
      base({ freight_override_amount: 900, freight_basis: "India Post" }),
      { domestic: true }
    )
    expect(payload.freight_override_amount).toBeNull()
    expect(payload.freight_basis).toBeNull()
  })

  it("sends hand freight with its basis", () => {
    const payload = buildMintPayload(
      base({
        freight_mode: "hand",
        freight_override_amount: 900,
        freight_basis: " India Post ",
      }),
      { domestic: true }
    )
    expect(payload.freight_override_amount).toBe(900)
    expect(payload.freight_basis).toBe("India Post")
  })

  it("DDP fields only with the promise, and never on a domestic lane", () => {
    const ddp = base({
      destination_country_code: "au",
      currency_code: "aud",
      buyer_tax_id: "ABN 1",
      duties_prepaid: true,
      duty_rate_percent: 0,
      import_tax_rate_percent: 10,
      duty_basis: "AI-ECTA",
    })
    const exportPayload = buildMintPayload(ddp, { domestic: false })
    expect(exportPayload.duties_prepaid).toBe(true)
    expect(exportPayload.duty_rate_percent).toBe(0)
    expect(exportPayload.import_tax_rate_percent).toBe(10)
    expect(exportPayload.buyer_tax_id).toBe("ABN 1")

    const domesticPayload = buildMintPayload(ddp, { domestic: true })
    expect(domesticPayload.duties_prepaid).toBe(false)
    expect(domesticPayload).not.toHaveProperty("duty_rate_percent")
    expect(domesticPayload.buyer_tax_id).toBeNull()

    const noPromise = buildMintPayload(
      base({ duties_prepaid: false, duty_rate_percent: 5 }),
      { domestic: false }
    )
    expect(noPromise).not.toHaveProperty("duty_rate_percent")
  })
})

describe("termsSummary", () => {
  it("defaults read as the backend applies them", () => {
    expect(termsSummary({})).toBe(
      "30% deposit · balance when the goods ship · quote valid 14 days"
    )
  })
  it("reflects the chosen terms", () => {
    expect(
      termsSummary({ deposit_pct: 50, balance_trigger: "sample_approved", ttl_days: 7 })
    ).toBe("50% deposit · balance when the buyer approves a sample · quote valid 7 days")
    expect(termsSummary({ deposit_pct: 0, balance_trigger: "manual", ttl_days: 1 })).toBe(
      "no deposit · balance when you ask for it · quote valid 1 day"
    )
    expect(termsSummary({ deposit_pct: 100 })).toBe(
      "100% deposit · quote valid 14 days"
    )
  })
})

describe("matchProductByTitle", () => {
  const products = [
    { id: "a", title: "Embroidered pashmina stole — ready" },
    { id: "b", title: "Plain wool scarf" },
    { id: "c", title: "Kashida shawl" },
  ]
  it("picks the one clear match", () => {
    expect(matchProductByTitle("5 embroidered pashmina stoles", products)?.id).toBe("a")
  })
  it("returns null on no overlap or a tie", () => {
    expect(matchProductByTitle("cotton tunic", products)).toBeNull()
    expect(
      matchProductByTitle("pashmina", [
        { id: "x", title: "Pashmina stole" },
        { id: "y", title: "Pashmina shawl" },
      ])
    ).toBeNull()
  })
})

describe("stillNeeded", () => {
  const info = (known: boolean) => () => ({ weightKnown: known, title: "stole" })

  it("names the missing weight", () => {
    const v = base({
      lines: [
        { product_id: "p", variant_id: "var_1", quantity: 5, override: null, unit_weight_grams: null },
      ],
    })
    expect(stillNeeded(v, info(false))).toEqual([{ code: "weight", title: "stole" }])
    expect(stillNeeded(v, info(true))).toEqual([])
  })

  it("asks for a product, a ship-to and hand freight", () => {
    const v = base({
      lines: [
        { product_id: "", variant_id: "", quantity: 5, override: null, unit_weight_grams: null },
      ],
      destination_postal_code: "",
      destination_city: "",
      freight_mode: "hand",
    })
    expect(stillNeeded(v, info(true)).map((m) => m.code)).toEqual([
      "product",
      "destination",
      "freight",
    ])
  })
})

describe("EnquiryQuoteSchema", () => {
  it("accepts a blank email on an enquiry quote and refuses DDP without rates", () => {
    expect(EnquiryQuoteSchema.safeParse(base()).success).toBe(true)
    expect(
      EnquiryQuoteSchema.safeParse(base({ duties_prepaid: true })).success
    ).toBe(false)
  })
})

describe("a piece with no price on file (draft from photos)", () => {
  const values = (override: number | null) =>
    ({
      lines: [{ product_id: "p1", variant_id: "v1", quantity: 5, override, unit_weight_grams: null }],
      destination_country_code: "in",
      destination_postal_code: "560001",
      destination_city: "",
      freight_mode: "auto",
      freight_override_amount: null,
    }) as any

  const info = () => ({ weightKnown: true, priceKnown: false, title: "Teal Pashmina Stole" })

  it("asks for the partner's price until one is typed", () => {
    expect(stillNeeded(values(null), info)).toEqual([{ code: "price", title: "Teal Pashmina Stole" }])
    expect(stillNeeded(values(18000), info)).toEqual([])
  })

  it("sends the typed price to the check, not only to the mint", () => {
    const payload = buildReadinessPayload({ ...values(18000), currency_code: "inr" } as any)
    expect(payload.lines[0]).toMatchObject({ variant_id: "v1", quantity: 5, override_unit_amount: 18000 })
  })
})
