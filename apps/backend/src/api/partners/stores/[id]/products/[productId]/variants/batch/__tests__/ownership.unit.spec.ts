import { strayBatchVariantIds } from "../ownership"

describe("strayBatchVariantIds", () => {
  const own = ["variant_a", "variant_b"]

  it("passes a batch that only touches the product's own variants", () => {
    expect(
      strayBatchVariantIds(own, {
        update: [{ id: "variant_a", title: "x" }],
        delete: ["variant_b"],
      })
    ).toEqual([])
  })

  it("passes a create-only batch", () => {
    expect(strayBatchVariantIds(own, { update: undefined, delete: undefined })).toEqual([])
  })

  it("flags an update aimed at another product's variant", () => {
    expect(
      strayBatchVariantIds(own, { update: [{ id: "variant_other" }] })
    ).toEqual(["variant_other"])
  })

  it("flags a delete aimed at another product's variant", () => {
    expect(
      strayBatchVariantIds(own, { delete: ["variant_a", "variant_other"] })
    ).toEqual(["variant_other"])
  })

  it("flags everything when the product has no variants", () => {
    expect(
      strayBatchVariantIds([], { update: [{ id: "variant_a" }], delete: ["variant_b"] })
    ).toEqual(["variant_a", "variant_b"])
  })
})
