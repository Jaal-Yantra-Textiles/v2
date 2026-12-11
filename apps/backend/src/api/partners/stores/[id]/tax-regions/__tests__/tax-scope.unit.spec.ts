import {
  partnerCanReadTaxRegion,
  partnerCanWriteTaxRegion,
  pickTaxRateFields,
} from "../tax-scope"

describe("partner tax scope", () => {
  const india = new Set(["in"])
  const jytGst = { country_code: "in", metadata: null }
  const mineIn = { country_code: "IN", metadata: { partner_id: "p_1" } }
  const otherPartnerIn = { country_code: "in", metadata: { partner_id: "p_2" } }
  const us = { country_code: "us", metadata: { partner_id: "p_1" } }

  it("reads only regions in the partner's countries (case-insensitive)", () => {
    expect(partnerCanReadTaxRegion(jytGst, india)).toBe(true)
    expect(partnerCanReadTaxRegion(mineIn, india)).toBe(true)
    expect(partnerCanReadTaxRegion(us, india)).toBe(false)
    expect(partnerCanReadTaxRegion(jytGst, new Set())).toBe(false)
    expect(partnerCanReadTaxRegion(undefined, india)).toBe(false)
  })

  it("never writes JYT's (unstamped) India GST region", () => {
    expect(partnerCanWriteTaxRegion(jytGst, india, "p_1")).toBe(false)
  })

  it("writes only a region this partner created, inside their countries", () => {
    expect(partnerCanWriteTaxRegion(mineIn, india, "p_1")).toBe(true)
    expect(partnerCanWriteTaxRegion(otherPartnerIn, india, "p_1")).toBe(false)
    expect(partnerCanWriteTaxRegion(us, india, "p_1")).toBe(false)
    expect(partnerCanWriteTaxRegion(mineIn, india, "")).toBe(false)
  })

  it("builds tax-rate input from known fields only", () => {
    const body = {
      tax_region_id: "txreg_1",
      rate: 5,
      code: "GST5",
      name: "GST",
      is_default: true,
      is_combinable: false,
      rules: [{ reference: "product_type", reference_id: "ptyp_1", extra: 1 }, { bad: true }],
      metadata: { a: 1 },
      id: "txr_hijack",
      created_by: "someone",
    }
    expect(pickTaxRateFields(body, { forCreate: true })).toEqual({
      tax_region_id: "txreg_1",
      rate: 5,
      code: "GST5",
      name: "GST",
      is_default: true,
      is_combinable: false,
      rules: [{ reference: "product_type", reference_id: "ptyp_1" }],
      metadata: { a: 1 },
    })
    // an update can't move the rate to another region
    expect(pickTaxRateFields(body, { forCreate: false }).tax_region_id).toBeUndefined()
  })
})
