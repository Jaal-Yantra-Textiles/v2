import * as Handlebars from "handlebars"

import {
  ENQUIRY_INVITE_TEMPLATE,
  enquiryInviteData,
  isRealSend,
  supplierRecipients,
} from "../enquiry-supplier-notice"

describe("buying-request email to a supplier (#2856)", () => {
  it("mails active admins only, owner first, each address once", () => {
    const r = supplierRecipients([
      { email: "Staff@Shop.in", first_name: "Ravi", role: "admin", is_active: true },
      { email: "owner@shop.in", first_name: "Asha", role: "owner", is_active: true },
      { email: "gone@shop.in", role: "admin", is_active: false },
      { email: "staff@shop.in ", role: "admin", is_active: true },
      { email: null },
    ])
    expect(r.emails).toEqual(["owner@shop.in", "staff@shop.in"])
    expect(r.first_name).toBe("Asha")
  })

  it("links straight to the request in the partner portal and shows what was asked", () => {
    const data = enquiryInviteData(
      { id: "qenq_1", title: "5 Pashminas", quantity: 5, details: "Natural colour", destination_country_code: "in" },
      "Rune Studio",
      "Asha",
      "https://partner.jaalyantra.com/",
      new Date("2026-12-11T00:00:00Z")
    )
    expect(data.enquiry_url).toBe("https://partner.jaalyantra.com/orders/enquiries/qenq_1")
    const html = Handlebars.compile(ENQUIRY_INVITE_TEMPLATE.html_content)(data)
    const subject = Handlebars.compile(ENQUIRY_INVITE_TEMPLATE.subject)(data)
    expect(subject).toBe("New buying request: 5 Pashminas")
    expect(html).toContain("Rune Studio is looking to buy")
    expect(html).toContain("Hi Asha")
    expect(html).toContain(">5<")
    expect(html).toContain("IN")
    expect(html).toContain("Natural colour")
  })

  it("leaves out empty fields and falls back on names", () => {
    const data = enquiryInviteData({ id: "qenq_2", title: "Stoles" }, null, null, "https://p.example")
    const html = Handlebars.compile(ENQUIRY_INVITE_TEMPLATE.html_content)(data)
    expect(html).not.toContain("Quantity")
    expect(html).not.toContain("Ships to")
    expect(html).toContain("A producer we work with")
    expect(html).toContain("Hi there")
  })

  it("escapes what a producer typed", () => {
    const data = enquiryInviteData({ id: "q", title: "<b>x</b>" }, "<script>", "A", "https://p")
    const html = Handlebars.compile(ENQUIRY_INVITE_TEMPLATE.html_content)(data)
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("<b>x</b>")
  })

  it("counts only a real send, not a suppressed one", () => {
    expect(isRealSend({ status: "success", external_id: "re_123" })).toBe(true)
    expect(isRealSend({ status: "success", external_id: "" })).toBe(false)
    expect(isRealSend({ status: "failure", external_id: "re_1" })).toBe(false)
    expect(isRealSend(null)).toBe(false)
  })
})
