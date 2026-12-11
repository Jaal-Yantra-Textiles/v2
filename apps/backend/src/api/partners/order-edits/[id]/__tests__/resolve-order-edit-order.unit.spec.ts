import { orderIdForOrderEdit } from "../resolve-order-edit-order"

describe("orderIdForOrderEdit", () => {
  it("uses the order_change's order when :id is an order change", () => {
    expect(orderIdForOrderEdit("ordch_1", { order_id: "order_A" })).toBe("order_A")
  })

  it("accepts a bare order id (what partner-ui sends)", () => {
    expect(orderIdForOrderEdit("order_B", null)).toBe("order_B")
  })

  it("an order_change row wins over the shape of :id", () => {
    expect(orderIdForOrderEdit("order_X", { order_id: "order_A" })).toBe("order_A")
  })

  it("fails closed: order_change with no order resolves to nothing", () => {
    expect(orderIdForOrderEdit("ordch_1", { order_id: null })).toBeNull()
    expect(orderIdForOrderEdit("order_B", { order_id: undefined })).toBeNull()
  })

  it("fails closed: unknown id that is not an order id resolves to nothing", () => {
    expect(orderIdForOrderEdit("ordch_missing", null)).toBeNull()
    expect(orderIdForOrderEdit("", null)).toBeNull()
    expect(orderIdForOrderEdit(undefined, undefined)).toBeNull()
  })
})
