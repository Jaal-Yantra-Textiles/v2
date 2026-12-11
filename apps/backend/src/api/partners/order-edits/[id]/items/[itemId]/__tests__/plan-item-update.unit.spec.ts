import { planOrderEditItemUpdate } from "../plan-item-update"

describe("planOrderEditItemUpdate", () => {
  it("a line item id updates an ORIGINAL item via items[] (orderEditUpdateItemQuantityWorkflow shape)", () => {
    expect(planOrderEditItemUpdate("ordli_1", { quantity: 3 })).toEqual({
      kind: "original_item",
      items: [{ id: "ordli_1", quantity: 3 }],
    })
  })

  it("an action id updates an ADDED item via action_id + data (updateOrderEditAddItemWorkflow shape)", () => {
    expect(planOrderEditItemUpdate("ordchact_1", { quantity: 2, unit_price: 500 })).toEqual({
      kind: "added_item",
      action_id: "ordchact_1",
      data: { quantity: 2, unit_price: 500 },
    })
  })

  it("forwards only the admin-validated fields (no order_id / item id from the body)", () => {
    const plan = planOrderEditItemUpdate("ordli_1", {
      quantity: 1,
      order_id: "order_someone_else",
      id: "ordli_other",
      internal_note: "n",
    })
    expect(plan).toEqual({
      kind: "original_item",
      items: [{ id: "ordli_1", quantity: 1, internal_note: "n" }],
    })
    const added = planOrderEditItemUpdate("ordchact_1", { quantity: 1, order_id: "order_x", action_id: "ordchact_x" })
    expect(added).toEqual({ kind: "added_item", action_id: "ordchact_1", data: { quantity: 1 } })
  })
})
