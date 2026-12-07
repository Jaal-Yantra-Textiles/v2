import { normalizePartnerFlags } from "../partner-flag-fields"

describe("normalizePartnerFlags", () => {
  it("turns text true/false into booleans (the 2026-12-07 500)", () => {
    const d: Record<string, unknown> = { dropship_listed: "false", accepts_partner_work: "true" }
    expect(normalizePartnerFlags(d)).toEqual({ ok: true })
    expect(d).toEqual({ dropship_listed: false, accepts_partner_work: true })
  })

  it("keeps real booleans and a null 'undecided' maker flag", () => {
    const d: Record<string, unknown> = { is_verified: true, accepts_partner_work: null }
    expect(normalizePartnerFlags(d)).toEqual({ ok: true })
    expect(d).toEqual({ is_verified: true, accepts_partner_work: null })
  })

  it("refuses null where the column is not nullable, and junk anywhere", () => {
    expect(normalizePartnerFlags({ dropship_listed: null })).toMatchObject({ ok: false })
    expect(normalizePartnerFlags({ is_public: "yes" })).toMatchObject({ ok: false, error: expect.stringContaining("is_public") })
    expect(normalizePartnerFlags({ accepts_partner_work: 1 })).toMatchObject({ ok: false })
  })

  it("leaves other fields alone", () => {
    const d: Record<string, unknown> = { name: "Ratanlal" }
    expect(normalizePartnerFlags(d)).toEqual({ ok: true })
    expect(d).toEqual({ name: "Ratanlal" })
  })
})
