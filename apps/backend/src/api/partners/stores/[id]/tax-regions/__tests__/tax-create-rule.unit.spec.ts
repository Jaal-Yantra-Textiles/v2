import {
  partnerMayCreateTaxRegionFor,
  sharedTaxCountryMessage,
} from "../tax-scope"

describe("partnerMayCreateTaxRegionFor", () => {
  const regions = [
    { id: "reg_au_mine", countries: [{ iso_2: "au" }] },
    { id: "reg_in_jyt", countries: [{ iso_2: "in" }] },
    { id: "reg_it_other", countries: [{ iso_2: "it" }] },
    { id: "reg_nz_shared", countries: [{ iso_2: "nz" }] },
  ]
  const links = [
    { region_id: "reg_au_mine", partner_id: "p_1" },
    { region_id: "reg_it_other", partner_id: "p_2" },
    { region_id: "reg_nz_shared", partner_id: "p_1" },
    { region_id: "reg_nz_shared", partner_id: "p_2" },
  ]
  const base = { partnerId: "p_1", regions, links, existingTaxRegions: [] as any[] }

  it("allows a country used only by this partner's regions", () => {
    expect(partnerMayCreateTaxRegionFor({ ...base, countryCode: "au" })).toBe(true)
    expect(partnerMayCreateTaxRegionFor({ ...base, countryCode: "AU" })).toBe(true)
  })

  it("refuses a country in a JYT (unlinked) region", () => {
    expect(partnerMayCreateTaxRegionFor({ ...base, countryCode: "in" })).toBe(false)
  })

  it("refuses a country in another partner's region", () => {
    expect(partnerMayCreateTaxRegionFor({ ...base, countryCode: "it" })).toBe(false)
  })

  it("refuses a region linked to this partner AND others (propagated JYT region)", () => {
    expect(partnerMayCreateTaxRegionFor({ ...base, countryCode: "nz" })).toBe(false)
  })

  it("refuses when the country is also in a second region that isn't solely theirs", () => {
    const r = [...regions, { id: "reg_au_jyt", countries: [{ iso_2: "au" }] }]
    expect(partnerMayCreateTaxRegionFor({ ...base, regions: r, countryCode: "au" })).toBe(false)
  })

  it("refuses when a tax region for the country exists that they didn't create", () => {
    expect(
      partnerMayCreateTaxRegionFor({
        ...base,
        countryCode: "au",
        existingTaxRegions: [{ country_code: "au", metadata: null }],
      })
    ).toBe(false)
    expect(
      partnerMayCreateTaxRegionFor({
        ...base,
        countryCode: "au",
        existingTaxRegions: [{ country_code: "au", metadata: { partner_id: "p_2" } }],
      })
    ).toBe(false)
  })

  it("allows when the existing tax regions for the country are their own (province under own parent)", () => {
    expect(
      partnerMayCreateTaxRegionFor({
        ...base,
        countryCode: "au",
        existingTaxRegions: [
          { country_code: "au", metadata: { partner_id: "p_1" } },
          { country_code: "in", metadata: null },
        ],
      })
    ).toBe(true)
  })

  it("refuses an unknown country, an empty code, or no partner", () => {
    expect(partnerMayCreateTaxRegionFor({ ...base, countryCode: "fr" })).toBe(false)
    expect(partnerMayCreateTaxRegionFor({ ...base, countryCode: "" })).toBe(false)
    expect(partnerMayCreateTaxRegionFor({ ...base, partnerId: "", countryCode: "au" })).toBe(false)
  })

  it("names the country in plain words", () => {
    expect(sharedTaxCountryMessage("in")).toBe(
      "Tax for IN is shared with other stores and is set by JYT"
    )
  })
})
