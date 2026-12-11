import {
  partnerCanSeeShippingOptionType,
  partnerOwnsShippingOptionType,
  pickShippingOptionTypeFields,
  presentShippingOptionType,
  shippingOptionTypeOwner,
  stampOwnerCode,
} from "../ownership"

describe("shipping option type ownership", () => {
  const mine = { code: "partner:p_1:express" }
  const theirs = { code: "partner:p_2:express" }
  const shared = { code: "standard" }

  it("reads the owner from the stored code", () => {
    expect(shippingOptionTypeOwner(mine.code)).toBe("p_1")
    expect(shippingOptionTypeOwner(shared.code)).toBeNull()
    expect(shippingOptionTypeOwner("partner:")).toBeNull()
    expect(shippingOptionTypeOwner(null)).toBeNull()
  })

  it("lets a partner see shared types and their own, not another partner's", () => {
    expect(partnerCanSeeShippingOptionType(shared, "p_1")).toBe(true)
    expect(partnerCanSeeShippingOptionType(mine, "p_1")).toBe(true)
    expect(partnerCanSeeShippingOptionType(theirs, "p_1")).toBe(false)
    expect(partnerCanSeeShippingOptionType(shared, "")).toBe(false)
  })

  it("lets a partner change only the types they created", () => {
    expect(partnerOwnsShippingOptionType(mine, "p_1")).toBe(true)
    expect(partnerOwnsShippingOptionType(shared, "p_1")).toBe(false)
    expect(partnerOwnsShippingOptionType(theirs, "p_1")).toBe(false)
    expect(partnerOwnsShippingOptionType(undefined, "p_1")).toBe(false)
  })

  it("stamps the owner once, and a spoofed prefix stays owned by the caller", () => {
    expect(stampOwnerCode("express", "p_1")).toBe("partner:p_1:express")
    expect(stampOwnerCode("partner:p_1:express", "p_1")).toBe("partner:p_1:express")
    const spoof = stampOwnerCode("partner:p_2:express", "p_1")
    expect(shippingOptionTypeOwner(spoof)).toBe("p_1")
  })

  it("shows the owner their bare code and leaves others untouched", () => {
    expect(presentShippingOptionType(mine, "p_1").code).toBe("express")
    expect(presentShippingOptionType(shared, "p_1").code).toBe("standard")
  })

  it("keeps only label, code and description from a body", () => {
    expect(
      pickShippingOptionTypeFields({ label: "L", code: "c", description: "d", id: "x", shipping_options: [] })
    ).toEqual({ label: "L", code: "c", description: "d" })
    expect(pickShippingOptionTypeFields(undefined)).toEqual({})
  })
})
