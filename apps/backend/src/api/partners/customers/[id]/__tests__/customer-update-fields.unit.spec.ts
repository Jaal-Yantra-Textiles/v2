import {
  mergePartnerCustomerMetadata,
  partnerCustomerUpdate,
  presentCustomerForPartner,
} from "../customer-update-fields"

const current = {
  email: "asha@example.com",
  metadata: {
    platform_flag: true,
    partner_metadata: { partner_other: { vip: true }, partner_me: { note: "old", size: "M" } },
  },
}

describe("partnerCustomerUpdate", () => {
  it("passes plain profile fields only", () => {
    const update = partnerCustomerUpdate(
      {
        first_name: "Asha",
        last_name: null,
        phone: "+91",
        company_name: "Co",
        has_account: true,
        groups: [{ id: "cusgroup_x" }],
        addresses: [{ address_1: "x" }],
        created_by: "someone",
      },
      current,
      "partner_me"
    )
    expect(update).toEqual({ first_name: "Asha", last_name: null, phone: "+91", company_name: "Co" })
  })

  it("ignores an unchanged email (the edit form always re-sends it)", () => {
    expect(partnerCustomerUpdate({ email: " ASHA@example.com " }, current, "partner_me")).toEqual({})
  })

  it("refuses to change the shared email", () => {
    expect(() =>
      partnerCustomerUpdate({ email: "thief@example.com" }, current, "partner_me")
    ).toThrow(/email/)
  })

  it("writes metadata into this partner's namespace only, keeping others", () => {
    const update = partnerCustomerUpdate(
      { metadata: { note: "", colour: "red" } },
      current,
      "partner_me"
    )
    expect(update.metadata).toEqual({
      platform_flag: true,
      partner_metadata: { partner_other: { vip: true }, partner_me: { size: "M", colour: "red" } },
    })
  })

  it("null metadata clears only this partner's namespace", () => {
    expect(mergePartnerCustomerMetadata(current.metadata, "partner_me", null)).toEqual({
      platform_flag: true,
      partner_metadata: { partner_other: { vip: true } },
    })
  })

  it("ignores a non-object metadata", () => {
    expect(partnerCustomerUpdate({ metadata: "x" }, current, "partner_me")).toEqual({})
  })
})

describe("presentCustomerForPartner", () => {
  it("shows only the caller's metadata slice", () => {
    expect(presentCustomerForPartner({ id: "cus_1", ...current }, "partner_me").metadata).toEqual({
      note: "old",
      size: "M",
    })
    expect(presentCustomerForPartner({ id: "cus_1", ...current }, "partner_new").metadata).toEqual({})
  })
})
