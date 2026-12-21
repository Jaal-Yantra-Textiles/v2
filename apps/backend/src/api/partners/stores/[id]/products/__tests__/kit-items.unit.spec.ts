import { foreignKitItemIds, kitItemIdsInBody } from "../kit-items"

describe("kitItemIdsInBody", () => {
  it("collects kit item ids across variants, once each", () => {
    expect(
      kitItemIdsInBody({
        variants: [
          { inventory_items: [{ inventory_item_id: "iitem_cone", required_quantity: 12 }] },
          { inventory_items: [{ inventory_item_id: "iitem_cone", required_quantity: 12 }] },
          { title: "no kit" },
        ],
      })
    ).toEqual(["iitem_cone"])
  })

  it("is empty when nothing is kitted", () => {
    expect(kitItemIdsInBody({ variants: [{ title: "x" }] })).toEqual([])
    expect(kitItemIdsInBody(null)).toEqual([])
  })
})

describe("foreignKitItemIds", () => {
  const mine = new Set(["sloc_mine"])

  it("accepts an item stocked at the partner's location", () => {
    expect(
      foreignKitItemIds(["iitem_cone"], [{ inventory_item_id: "iitem_cone", location_id: "sloc_mine" }], mine)
    ).toEqual([])
  })

  it("refuses an item that only has stock somewhere else (another partner, or ours)", () => {
    expect(
      foreignKitItemIds(
        ["iitem_cone", "iitem_theirs"],
        [
          { inventory_item_id: "iitem_cone", location_id: "sloc_mine" },
          { inventory_item_id: "iitem_theirs", location_id: "sloc_theirs" },
        ],
        mine
      )
    ).toEqual(["iitem_theirs"])
  })

  it("refuses an item with no stock level anywhere", () => {
    expect(foreignKitItemIds(["iitem_ghost"], [], mine)).toEqual(["iitem_ghost"])
  })
})
