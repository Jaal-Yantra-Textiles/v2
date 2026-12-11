import {
  partnerMayUseShippingOptionType,
  requestedShippingOptionTypeId,
  stampInlineShippingOptionType,
} from "../type-scope"

describe("shipping option type scope", () => {
  it("reads the type id from type_id or type.id", () => {
    expect(requestedShippingOptionTypeId({ type_id: "sotype_1" })).toBe("sotype_1")
    expect(requestedShippingOptionTypeId({ type: { id: "sotype_2" } })).toBe("sotype_2")
    expect(requestedShippingOptionTypeId({ type: { label: "X", code: "x" } })).toBeNull()
    expect(requestedShippingOptionTypeId({ type_id: "" })).toBeNull()
    expect(requestedShippingOptionTypeId(null)).toBeNull()
  })

  it("allows shared types and the partner's own; refuses another partner's or a missing one", () => {
    expect(partnerMayUseShippingOptionType({ code: "standard" }, "p_1")).toBe(true)
    expect(partnerMayUseShippingOptionType({ code: "partner:p_1:express" }, "p_1")).toBe(true)
    expect(partnerMayUseShippingOptionType({ code: "partner:p_2:express" }, "p_1")).toBe(false)
    expect(partnerMayUseShippingOptionType(null, "p_1")).toBe(false)
    expect(partnerMayUseShippingOptionType({ code: "standard" }, "")).toBe(false)
  })

  it("stamps an inline new type as the partner's", () => {
    expect(stampInlineShippingOptionType({ label: "Express", code: "express" }, "p_1")).toEqual({
      label: "Express",
      code: "partner:p_1:express",
    })
    expect(stampInlineShippingOptionType(undefined, "p_1")).toBeUndefined()
  })
})
