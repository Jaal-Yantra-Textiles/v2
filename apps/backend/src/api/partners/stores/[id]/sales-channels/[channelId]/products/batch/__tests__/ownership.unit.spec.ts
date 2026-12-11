import { unownedSalesChannelBatchIds } from "../ownership"

describe("unownedSalesChannelBatchIds", () => {
  const base = {
    channelId: "sc_mine",
    productChannels: {
      prod_mine: ["sc_mine"],
      prod_linked: ["sc_core"],
      prod_jyt: ["sc_core"],
      prod_other: ["sc_other"],
    },
    linkedProductIds: ["prod_linked"],
  }

  it("allows adding a product already in the partner's channel", () => {
    expect(unownedSalesChannelBatchIds({ ...base, add: ["prod_mine"], remove: [] })).toEqual([])
  })

  it("allows adding a product linked to the partner as owner", () => {
    expect(unownedSalesChannelBatchIds({ ...base, add: ["prod_linked"], remove: [] })).toEqual([])
  })

  it("rejects adding JYT's or another partner's product", () => {
    expect(
      unownedSalesChannelBatchIds({ ...base, add: ["prod_jyt", "prod_other", "prod_mine"], remove: [] })
    ).toEqual(["prod_jyt", "prod_other"])
  })

  it("rejects adding an id that does not exist, even if a link row names it", () => {
    expect(
      unownedSalesChannelBatchIds({
        ...base,
        linkedProductIds: ["prod_ghost"],
        add: ["prod_ghost"],
        remove: [],
      })
    ).toEqual(["prod_ghost"])
  })

  it("allows removing only products in this channel", () => {
    expect(unownedSalesChannelBatchIds({ ...base, add: [], remove: ["prod_mine"] })).toEqual([])
    expect(
      unownedSalesChannelBatchIds({ ...base, add: [], remove: ["prod_other", "prod_linked"] })
    ).toEqual(["prod_other", "prod_linked"])
  })

  it("passes an empty batch", () => {
    expect(unownedSalesChannelBatchIds({ ...base, add: [], remove: [] })).toEqual([])
  })
})
