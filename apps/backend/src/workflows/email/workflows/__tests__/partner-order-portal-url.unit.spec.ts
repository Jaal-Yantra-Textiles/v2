import { partnerOrderPortalUrl } from "../send-partner-order-email"

describe("partnerOrderPortalUrl (2026-12-03: the new-order email linked the storefront)", () => {
  it("links the order in the partner portal, never the storefront", () => {
    expect(partnerOrderPortalUrl("order_1", {})).toBe("https://partner.jaalyantra.com/orders/order_1")
  })
  it("uses the configured portal and trims a trailing slash", () => {
    expect(partnerOrderPortalUrl("order_1", { PARTNER_DASHBOARD_URL: "https://p.example.com/" })).toBe(
      "https://p.example.com/orders/order_1"
    )
    expect(partnerOrderPortalUrl("order_1", { PARTNER_PORTAL_URL: "https://q.example.com" })).toBe(
      "https://q.example.com/orders/order_1"
    )
  })
  it("no order, no link", () => {
    expect(partnerOrderPortalUrl(null, {})).toBe("")
  })
})
