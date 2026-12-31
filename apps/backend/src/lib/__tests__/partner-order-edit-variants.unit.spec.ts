import {
  hasItemWithoutVariant,
  requestedVariantIds,
  unownedVariantIds,
} from "../partner-order-edit-variants"

const inChannel = (id: string, ...channels: string[]) => ({
  id,
  product: { sales_channels: channels.map((c) => ({ id: c })) },
})

describe("requestedVariantIds", () => {
  it("collects unique variant ids from items[]", () => {
    expect(
      requestedVariantIds({ items: [{ variant_id: "v1" }, { variant_id: "v2" }, { variant_id: "v1" }] })
    ).toEqual(["v1", "v2"])
  })

  it("returns nothing for a missing or malformed items[]", () => {
    expect(requestedVariantIds(undefined)).toEqual([])
    expect(requestedVariantIds({ items: "x" })).toEqual([])
  })
})

describe("hasItemWithoutVariant", () => {
  it("flags an item with no variant_id", () => {
    expect(hasItemWithoutVariant({ items: [{ variant_id: "v1" }, { quantity: 1 }] })).toBe(true)
    expect(hasItemWithoutVariant({ items: [{ variant_id: "" }] })).toBe(true)
  })

  it("passes when every item names a variant", () => {
    expect(hasItemWithoutVariant({ items: [{ variant_id: "v1" }] })).toBe(false)
  })
})

describe("unownedVariantIds", () => {
  it("allows variants whose product is in the partner's channel", () => {
    expect(unownedVariantIds(["v1", "v2"], [inChannel("v1", "sc_me"), inChannel("v2", "sc_other", "sc_me")], "sc_me")).toEqual([])
  })

  it("refuses a variant sold only in another channel", () => {
    expect(unownedVariantIds(["v1", "v2"], [inChannel("v1", "sc_me"), inChannel("v2", "sc_other")], "sc_me")).toEqual(["v2"])
  })

  it("refuses a variant that does not exist", () => {
    expect(unownedVariantIds(["v1", "ghost"], [inChannel("v1", "sc_me")], "sc_me")).toEqual(["ghost"])
  })

  it("refuses a variant whose product has no channels", () => {
    expect(unownedVariantIds(["v1"], [{ id: "v1", product: { sales_channels: null } }], "sc_me")).toEqual(["v1"])
    expect(unownedVariantIds(["v1"], [{ id: "v1", product: null }], "sc_me")).toEqual(["v1"])
  })

  it("fails closed when the store has no default channel", () => {
    expect(unownedVariantIds(["v1"], [inChannel("v1", "sc_me")], null)).toEqual(["v1"])
  })
})
