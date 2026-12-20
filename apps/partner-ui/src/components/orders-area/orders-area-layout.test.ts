import { describe, expect, it } from "vitest"

import { isRequestsTab, ordersTabForPath } from "./orders-area-layout"

describe("#2948 ordersTabForPath", () => {
  it.each([
    ["/orders", "all"],
    ["/orders/all", "all"],
    ["/orders/drafts", "all"],
    ["/orders/drafts/create", "all"],
    ["/orders/retail", "retail"],
    ["/orders/design", "design"],
    // the old Designs list address forwards to Design
    ["/orders/designs", "design"],
    ["/orders/inventory", "inventory"],
    // Incoming deliveries are a Type of their own now, not under Inventory.
    ["/orders/incoming", "incoming"],
    ["/orders/incoming/io_1/receive", "incoming"],
    ["/orders/ship-for-sellers", "ship-for-sellers"],
    ["/orders/quotes", "quotes"],
    ["/orders/quotes/create", "quotes"],
    ["/orders/enquiries", "buying-requests"],
  ])("%s → %s", (path, tab) => {
    expect(ordersTabForPath(path)).toBe(tab)
  })

  it("Quotes and Buying requests are the Quotes & requests page; the rest are Types", () => {
    expect(isRequestsTab("quotes")).toBe(true)
    expect(isRequestsTab("buying-requests")).toBe(true)
    expect(isRequestsTab("ship-for-sellers")).toBe(false)
    expect(isRequestsTab("all")).toBe(false)
  })
})
