import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const { list } = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock("../../../hooks/api/partner-email-templates", () => ({
  usePartnerEmailTemplates: () => ({ data: list(), isPending: false, isError: false }),
}))
vi.mock("../../../components/layout/pages", () => ({
  SingleColumnPage: ({ children }: any) => <div>{children}</div>,
}))

import { previewDocument } from "./email-edit/preview-document"
import { PreviewFrame } from "./email-edit/preview-frame"
import { SettingsEmails } from "./emails"

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <TooltipProvider>
        <SettingsEmails />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("Settings → Emails", () => {
  it("groups the shop's emails into 'To your buyers' and 'To you', each Default or Customised", () => {
    list.mockReturnValue({
      count: 3,
      email_templates: [
        { template_key: "order-placed", name: "Order placed", description: "Sent when a buyer orders", audience: "buyer", status: "customised", updated_at: null },
        { template_key: "order-refunded", name: "Order refunded", description: "Sent on a refund", audience: "buyer", status: "default", updated_at: null },
        { template_key: "partner-order-placed", name: "New order", description: "To you on a new order", audience: "shop_owner", status: "default", updated_at: null },
      ],
    })
    const html = render()
    expect(html).toContain("To your buyers")
    expect(html).toContain("To you<")
    expect(html).toContain("Order placed")
    expect(html.match(/Customised/g)?.length).toBe(1)
    expect(html.match(/>Default</g)?.length).toBe(2)
    // A row is a link: the whole email opens on its own address.
    expect(html).toMatch(/<a[^>]*data-testid="email-row-partner-order-placed"[^>]*href="[^"]*partner-order-placed"/)
  })
})

describe("the preview frame", () => {
  const CSP = 'http-equiv="Content-Security-Policy"'
  it("puts the limits ahead of anything in the email, whatever it starts with", () => {
    for (const html of [
      "<p>Hi</p>",
      '<!DOCTYPE html><html><head><meta charset="utf-8"><base href="https://other.example/"></head><body>Hi</body></html>',
      "  <!doctype HTML PUBLIC 'x'>\n<head></head>",
      '<!-- <head> --><head><script src="https://other.example/x.js"></script></head>',
    ]) {
      const doc = previewDocument(html)
      expect(doc.trim()).toMatch(/^<!doctype/i)
      expect(doc.match(/<!doctype/gi)).toHaveLength(1)
      expect(doc.indexOf(CSP)).toBeGreaterThan(-1)
      expect(doc.indexOf(CSP)).toBeLessThan(doc.search(/Hi|<head>/))
      // The first <base> wins, so ours has to be it.
      expect(doc.indexOf('<base target="_blank">')).toBe(doc.indexOf("<base"))
    }
  })

  it("gives the email no permissions at all", () => {
    for (const width of ["desktop", "phone"] as const) {
      const html = renderToStaticMarkup(<PreviewFrame html="<p>Hi</p>" width={width} />)
      expect(html.match(/ sandbox="[^"]*"/g)).toEqual([' sandbox=""'])
      expect(html).toMatch(/ referrerPolicy="no-referrer"/i)
      expect(html).not.toMatch(/ src="/)
    }
  })

  it("loads only https pictures and the email's own styles, and tells nobody where it is shown", () => {
    const doc = previewDocument("<p>Hi</p>")
    const rules = /Content-Security-Policy" content="([^"]*)"/.exec(doc)![1].split(";").map((r) => r.trim())
    expect(rules).toEqual(["default-src 'none'", "img-src https: data:", "style-src 'unsafe-inline'", "form-action 'none'"])
    expect(doc.indexOf('<meta name="referrer" content="no-referrer">')).toBeGreaterThan(-1)
    expect(doc.indexOf('<meta name="referrer"')).toBeLessThan(doc.indexOf("Hi"))
  })
})
