import { indiaPostOnNewStores, indiaPostStoreProviderOptions } from "../india-post/store-parcel"
import { estimateParcel } from "../parcel-estimate"

describe("estimateParcel", () => {
  it("never weighs nothing, and packs a box when nobody measured it", () => {
    expect(estimateParcel([{ quantity: 3, variant: {} }])).toEqual({
      weightGrams: 1200,
      box: { length: 30, breadth: 25, height: 6 },
    })
    expect(estimateParcel([]).weightGrams).toBe(400)
  })
  it("adds weights, takes the widest piece and stacks the heights", () => {
    const items = [
      { quantity: 2, variant: { weight: 300, length: 40, width: 20, height: 4 } },
      { quantity: 1, variant: { weight: 500, length: 20, width: 35, height: 2 } },
    ]
    expect(estimateParcel(items)).toEqual({ weightGrams: 1100, box: { length: 40, breadth: 35, height: 10 } })
  })
})

describe("the India Post checkout option", () => {
  const relay = { INDIA_POST_API_URL: "https://relay.test", INDIA_POST_API_KEY: "k" }
  it("needs the relay, and is never on a partner's own server", () => {
    expect(indiaPostStoreProviderOptions(relay)).toEqual({})
    expect(indiaPostStoreProviderOptions({ INDIA_POST_API_URL: relay.INDIA_POST_API_URL })).toBeNull()
    expect(indiaPostStoreProviderOptions({ ...relay, JYT_INSTANCE_PROFILE: "store" })).toBeNull()
  })
  it("is not given to new stores unless switched on", () => {
    expect(indiaPostOnNewStores({})).toBe(false)
    expect(indiaPostOnNewStores({ INDIA_POST_STORE_ORDERS: "1" })).toBe(true)
  })
})
