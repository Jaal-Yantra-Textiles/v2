import {
  ESTIMATE_FIRM_DAYS,
  estimateFromSubmission,
  estimateState,
  estimateTotal,
  firmUntil,
  pickRate,
  whyNotAcceptable,
  prefillFromRates,
} from "../lib/estimate"

const rate = (over: Record<string, unknown> = {}) => ({
  id: "pcrate_1",
  technique: "hand_embroidery",
  unit: "piece",
  min_qty: null,
  max_qty: null,
  currency_code: "inr",
  price_low: 1000,
  price_high: 1500,
  setup_fee: 500,
  lead_days: 20,
  status: "confirmed",
  observed_at: "2026-12-01T00:00:00Z",
  ...over,
})

describe("pickRate", () => {
  it("only confirmed rates of the asked technique are prices", () => {
    expect(pickRate([rate({ status: "proposed" })], { technique: "hand_embroidery", quantity: 10 })).toBeNull()
    expect(pickRate([rate({ technique: "block_print" })], { technique: "hand_embroidery", quantity: 10 })).toBeNull()
  })

  it("prefers a band that fits the quantity, then per-piece, then newest", () => {
    const small = rate({ id: "small", max_qty: 5 })
    const fitting = rate({ id: "fit", min_qty: 10, max_qty: 100 })
    expect(pickRate([small, fitting], { technique: "hand_embroidery", quantity: 20 })!.id).toBe("fit")

    const metre = rate({ id: "metre", unit: "metre" })
    const piece = rate({ id: "piece" })
    expect(pickRate([metre, piece], { technique: "hand_embroidery", quantity: 20 })!.id).toBe("piece")

    const older = rate({ id: "old", observed_at: "2026-01-01T00:00:00Z" })
    const newer = rate({ id: "new", observed_at: "2026-11-01T00:00:00Z" })
    expect(pickRate([older, newer], { technique: "hand_embroidery", quantity: 20 })!.id).toBe("new")
  })
})

describe("prefillFromRates", () => {
  it("rate × quantity + setup fee, from the LOW end of the maker's range", () => {
    expect(prefillFromRates([rate()], { technique: "hand_embroidery", quantity: 12 })).toEqual({
      rate_id: "pcrate_1",
      unit: "piece",
      currency_code: "inr",
      unit_price: 1000,
      setup_fee: 500,
      lead_days: 20,
      fits_quantity: true,
      total: 12500,
    })
  })

  it("leaves the total blank when the rate is not per piece", () => {
    const p = prefillFromRates([rate({ unit: "metre" })], { technique: "hand_embroidery", quantity: 12 })
    expect(p).toMatchObject({ unit: "metre", unit_price: 1000, total: null })
  })

  it("says when the maker's band does not cover the quantity", () => {
    const p = prefillFromRates([rate({ max_qty: 5 })], { technique: "hand_embroidery", quantity: 12 })
    expect(p!.fits_quantity).toBe(false)
  })

  it("no confirmed rate → no prefill (maker fills it in)", () => {
    expect(prefillFromRates([], { technique: "hand_embroidery", quantity: 1 })).toBeNull()
  })
})

describe("estimate submission", () => {
  const at = new Date("2026-12-04T10:00:00Z")

  it("computes the total from its parts and holds it 14 days", () => {
    const e = estimateFromSubmission({ verdict: "can_make", unit_price: 950, setup_fee: 400 }, { quantity: 12, unit: "piece" }, at)
    expect(e).toMatchObject({ quantity: 12, unit: "piece", unit_price: 950, setup_fee: 400, indicative_price: 11800 })
    expect(e.firm_until!.toISOString()).toBe("2026-12-18T10:00:00.000Z")
    expect(ESTIMATE_FIRM_DAYS).toBe(14)
  })

  it("the maker may change the quantity, but not of a sample", () => {
    const body = { verdict: "with_changes" as const, unit_price: 100, quantity: 20 }
    expect(estimateFromSubmission(body, { quantity: 12 }, at).indicative_price).toBe(2000)
    expect(() => estimateFromSubmission(body, { quantity: 2, quantity_fixed: true }, at)).toThrow(/asked for 2 pieces/)
    expect(estimateFromSubmission({ ...body, quantity: 2 }, { quantity: 2, quantity_fixed: true }, at).indicative_price).toBe(200)
  })

  it("a price is required unless the maker declines", () => {
    expect(() => estimateFromSubmission({ verdict: "can_make" }, { quantity: 1 }, at)).toThrow(/unit_price/)
    expect(estimateFromSubmission({ verdict: "cannot_make" }, { quantity: 1 }, at)).toEqual({
      quantity: null, unit: null, unit_price: null, setup_fee: null, indicative_price: null, firm_until: null,
    })
  })

  it("rounds to paise", () => {
    expect(estimateTotal(33.335, 3, 0.001)).toBe(100.01)
  })
})

describe("estimateState", () => {
  const now = new Date("2026-12-10T00:00:00Z")
  it("awaiting → firm → expired; declined stays declined", () => {
    expect(estimateState({}, now)).toBe("awaiting")
    expect(estimateState({ verdict: "cannot_make", submitted_at: now }, now)).toBe("declined")
    expect(estimateState({ verdict: "can_make", submitted_at: now, firm_until: firmUntil(now) }, now)).toBe("firm")
    expect(estimateState({ verdict: "can_make", submitted_at: "2026-11-01T00:00:00Z", firm_until: "2026-11-15T00:00:00Z" }, now)).toBe("expired")
  })
})

describe("whyNotAcceptable (S2d)", () => {
  const now = new Date("2026-12-10T00:00:00Z")
  const firm = { verdict: "can_make", submitted_at: now, firm_until: firmUntil(now), unit_price: 950, indicative_price: 11800 }

  it("a firm, priced estimate can be accepted", () => {
    expect(whyNotAcceptable(firm, [firm], now)).toBeNull()
  })

  it("refuses awaiting, declined, expired and price-less answers", () => {
    expect(whyNotAcceptable({}, [], now)).toMatch(/not sent/)
    expect(whyNotAcceptable({ verdict: "cannot_make", submitted_at: now }, [], now)).toMatch(/cannot make/)
    expect(whyNotAcceptable({ ...firm, firm_until: "2026-12-01T00:00:00Z" }, [], now)).toMatch(/run out/)
    expect(whyNotAcceptable({ ...firm, unit_price: null }, [], now)).toMatch(/no price/)
  })

  it("one request is one job — a second acceptance is refused", () => {
    expect(whyNotAcceptable(firm, [firm, { ...firm, accepted_at: now }], now)).toMatch(/already been accepted/)
    expect(estimateState({ ...firm, accepted_at: now }, now)).toBe("accepted")
  })

  it("a maker who turned the job down cannot be accepted again", () => {
    expect(whyNotAcceptable({ ...firm, metadata: { declined_run_id: "prun_1" } }, [], now)).toMatch(/turned the job down/)
    expect(estimateState({ ...firm, metadata: { declined_run_id: "prun_1" } }, now)).toBe("turned_down")
  })
})
