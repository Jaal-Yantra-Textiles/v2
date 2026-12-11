import { foreignSalesChannelIds, storeOwnedSalesChannelIds } from "../channel-scope"

describe("location sales-channel scope", () => {
  const owned = storeOwnedSalesChannelIds({ default_sales_channel_id: "sc_mine" })

  it("owns only the store's default channel", () => {
    expect([...owned]).toEqual(["sc_mine"])
    expect(storeOwnedSalesChannelIds({ default_sales_channel_id: null }).size).toBe(0)
  })

  it("allows add/remove of the store's own channel", () => {
    expect(foreignSalesChannelIds({ add: ["sc_mine"], remove: ["sc_mine"] }, owned)).toEqual([])
    expect(foreignSalesChannelIds({}, owned)).toEqual([])
  })

  it("flags JYT's or another partner's channel in add or remove", () => {
    expect(foreignSalesChannelIds({ add: ["sc_jyt_main"] }, owned)).toEqual(["sc_jyt_main"])
    expect(foreignSalesChannelIds({ remove: ["sc_other"], add: ["sc_mine"] }, owned)).toEqual(["sc_other"])
  })

  it("flags non-string ids", () => {
    expect(foreignSalesChannelIds({ add: [123] as any }, owned)).toEqual(["123"])
  })
})
