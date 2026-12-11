import { buildPartnerProductTypeInput, partnerOwnsProductType } from "../ownership"

describe("product type ownership", () => {
  it("only the creating partner owns a type", () => {
    expect(partnerOwnsProductType({ metadata: { partner_id: "p_1" } }, "p_1")).toBe(true)
    expect(partnerOwnsProductType({ metadata: { partner_id: "p_2" } }, "p_1")).toBe(false)
    expect(partnerOwnsProductType({ metadata: null }, "p_1")).toBe(false)
    expect(partnerOwnsProductType(undefined, "p_1")).toBe(false)
    expect(partnerOwnsProductType({ metadata: { partner_id: "p_1" } }, "")).toBe(false)
  })

  it("builds input from value + metadata only and forces the owner stamp", () => {
    const input = buildPartnerProductTypeInput(
      { value: "Saree", id: "ptyp_x", metadata: { partner_id: "p_2", colour: "red" } },
      "p_1"
    )
    expect(input).toEqual({ value: "Saree", metadata: { partner_id: "p_1", colour: "red" } })
  })

  it("keeps existing metadata on update", () => {
    const input = buildPartnerProductTypeInput({ value: "Kurta" }, "p_1", { partner_id: "p_1", note: "x" })
    expect(input).toEqual({ value: "Kurta", metadata: { partner_id: "p_1", note: "x" } })
  })
})
