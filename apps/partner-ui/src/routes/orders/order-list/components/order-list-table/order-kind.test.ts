import { describe, expect, it } from "vitest"

import { deriveOrderKind, rowLink } from "./order-kind"

describe("#2948 one Orders list", () => {
  it.each([
    ["/orders", "all"],
    ["/orders/all", "all"],
    ["/orders/retail", "retail"],
    ["/orders/design", "design"],
    ["/orders/inventory", "inventory"],
    ["/orders/ship-for-sellers", "ship_for_sellers"],
    ["/orders/incoming", "incoming"],
    ["/orders/incoming/inv_1/receive", "incoming"],
  ])("%s lists kind=%s", (path, kind) => {
    expect(deriveOrderKind(path)).toBe(kind)
  })

  it("a row opens where the server says (drop-ship, incoming, design), else the order", () => {
    expect(rowLink({ id: "order_1" })).toBe("/orders/order_1")
    expect(rowLink({ id: "d1", link: "/designs/d1" })).toBe("/designs/d1")
    expect(rowLink({ id: "o2", link: null })).toBe("/orders/o2")
  })
})
