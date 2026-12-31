import Handlebars from "handlebars"

import {
  PARTNER_ORDER_EMAIL_TEMPLATE,
  hashPartnerOrderToken,
  mintPartnerOrderToken,
  partnerOrderLinkCan,
  partnerOrderLinkState,
  partnerOrderLinkUrl,
  partnerOrderRef,
} from "../partner-order-link"

/** The email as a reader sees it: tags out, entities back, one space between things. */
const text = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()

const data = {
  partner_name: "Test Weavers",
  order_ref: "AB12CD",
  lines: [
    { title: "Test cotton", amount: "10 m @ ₹300/m" },
    { title: "Test silk", amount: "4 m @ ₹900/m" },
  ],
  total: "₹6,600",
  place: "Test Warehouse, 1 Example Road, Testpur 000000",
  order_url: "https://portal.example/order-link/tok",
  confirm_url: "https://portal.example/order-link/tok?action=confirm",
  cancel_url: "https://portal.example/order-link/tok?action=cancel",
  ship_url: "https://portal.example/order-link/tok?action=ship",
  current_year: "2027",
}

describe("the order email to a partner", () => {
  it("says exactly the approved words", () => {
    expect(Handlebars.compile(PARTNER_ORDER_EMAIL_TEMPLATE.subject)(data)).toBe("New order from Jaal Yantra Textiles: AB12CD")
    expect(text(Handlebars.compile(PARTNER_ORDER_EMAIL_TEMPLATE.html_content)(data))).toBe(
      "Hello Test Weavers, " +
        "We would like to order these from you: " +
        "Test cotton 10 m @ ₹300/m Test silk 4 m @ ₹900/m " +
        "Total: ₹6,600. " +
        "Deliver to: Test Warehouse, 1 Example Road, Testpur 000000. " +
        "Open this order Confirm Cancel Ship " +
        "On that page you can confirm the order, tell us what you cannot supply, add the courier and tracking number, and send us your bill. You do not need to sign in. " +
        "You can also just reply to this email. Your reply reaches us and is saved with this order. " +
        "You can use the Jaal Yantra app or the partner website for the same things, but it is fine to coordinate here. " +
        "Jaal Yantra Textiles · 2027"
    )
  })

  it("has four links, each to the order's own page, and none of them an action by itself", () => {
    const html = Handlebars.compile(PARTNER_ORDER_EMAIL_TEMPLATE.html_content)(data)
    const hrefs = Array.from(html.matchAll(/href="([^"]+)"/g)).map((m) => m[1].replace(/&#x3D;/g, "="))
    expect(hrefs).toEqual([data.order_url, data.confirm_url, data.cancel_url, data.ship_url])
    // A link in an email is a GET. The API under it has no GET that acts: the
    // pages are portal pages, never /partners/order-links/…/confirm.
    for (const h of hrefs) expect(h).not.toMatch(/\/partners\/order-links\//)
    expect(html).not.toMatch(/<form/i)
  })

  it("leaves the total and the place out when there is none (a sample has no price)", () => {
    const t = text(Handlebars.compile(PARTNER_ORDER_EMAIL_TEMPLATE.html_content)({ ...data, total: "", place: "" }))
    expect(t).not.toContain("Total:")
    expect(t).not.toContain("Deliver to:")
  })
})

describe("the private link", () => {
  it("is 32 random bytes, stored only as its hash", () => {
    const a = mintPartnerOrderToken()
    const b = mintPartnerOrderToken()
    expect(Buffer.from(a.raw, "base64url")).toHaveLength(32)
    expect(a.raw).not.toBe(b.raw)
    expect(a.hash).toBe(hashPartnerOrderToken(a.raw))
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(a.hash).not.toContain(a.raw)
  })

  it("opens the portal page; the action only says what to show", () => {
    const before = process.env.PARTNER_PORTAL_URL
    process.env.PARTNER_PORTAL_URL = "https://portal.example/"
    try {
      expect(partnerOrderLinkUrl("abc")).toBe("https://portal.example/order-link/abc")
      expect(partnerOrderLinkUrl("abc", "ship")).toBe("https://portal.example/order-link/abc?action=ship")
    } finally {
      if (before === undefined) delete process.env.PARTNER_PORTAL_URL
      else process.env.PARTNER_PORTAL_URL = before
    }
  })

  it("is dead once revoked, at its last moment, and without an end date", () => {
    const now = new Date("2027-01-10T00:00:00Z")
    expect(partnerOrderLinkState({ expires_at: "2027-01-10T00:00:01Z" }, now)).toBe("live")
    expect(partnerOrderLinkState({ expires_at: "2027-01-10T00:00:00Z" }, now)).toBe("expired")
    expect(partnerOrderLinkState({ expires_at: "2026-12-01T00:00:00Z" }, now)).toBe("expired")
    expect(partnerOrderLinkState({ expires_at: null }, now)).toBe("expired")
    expect(partnerOrderLinkState({ expires_at: "2027-02-01T00:00:00Z", revoked_at: "2027-01-01T00:00:00Z" }, now)).toBe("revoked")
  })

  it("allows confirm and cancel only before the order is confirmed, ship only after", () => {
    expect(partnerOrderLinkCan("Pending")).toEqual({ confirm: true, cancel: true, ship: false })
    expect(partnerOrderLinkCan("Processing")).toEqual({ confirm: false, cancel: false, ship: true })
    expect(partnerOrderLinkCan("Shipped")).toEqual({ confirm: false, cancel: false, ship: true })
    for (const s of ["Delivered", "Cancelled", "", "anything"]) expect(partnerOrderLinkCan(s)).toEqual({ confirm: false, cancel: false, ship: false })
  })

  it("carries the same order number as the WhatsApp message", () => {
    expect(partnerOrderRef("inv_order_01FAKE0000000000000ab12cd")).toBe("AB12CD")
  })
})
