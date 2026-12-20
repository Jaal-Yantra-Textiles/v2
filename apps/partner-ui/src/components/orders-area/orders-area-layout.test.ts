import { describe, expect, it } from "vitest"

import { ordersTabForPath } from "./orders-area-layout"

describe("#2943 ordersTabForPath", () => {
  it.each([
    ["/orders", "all"],
    ["/orders/all", "all"],
    ["/orders/drafts", "all"],
    ["/orders/drafts/create", "all"],
    ["/orders/design", "design"],
    ["/orders/designs", "design"],
    ["/orders/inventory", "inventory"],
    // Incoming deliveries belong to Inventory.
    ["/orders/incoming", "inventory"],
    ["/orders/incoming/io_1/receive", "inventory"],
    ["/orders/ship-for-sellers", "ship-for-sellers"],
    ["/orders/quotes", "quotes"],
    ["/orders/quotes/create", "quotes"],
    ["/orders/enquiries", "buying-requests"],
  ])("%s → %s", (path, tab) => {
    expect(ordersTabForPath(path)).toBe(tab)
  })
})
