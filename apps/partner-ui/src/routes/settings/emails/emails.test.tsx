import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const { list, mutation } = vi.hoisted(() => ({
  list: vi.fn(),
  mutation: () => ({ isPending: false, mutateAsync: async () => ({}) }),
}))
vi.mock("../../../hooks/api/partner-email-templates", () => ({
  usePartnerEmailTemplates: () => ({ data: list(), isPending: false, isError: false }),
  usePartnerEmailTemplate: () => ({ data: undefined, isPending: true }),
  useSavePartnerEmailTemplate: mutation,
  usePreviewPartnerEmailTemplate: mutation,
  useTestPartnerEmailTemplate: mutation,
  useResetPartnerEmailTemplate: mutation,
}))
vi.mock("../../../components/layout/pages", () => ({
  SingleColumnPage: ({ children }: any) => <div>{children}</div>,
}))
vi.mock("@medusajs/ui", async (orig) => ({
  ...(await orig<any>()),
  toast: { success: vi.fn(), error: vi.fn() },
  usePrompt: () => vi.fn(),
}))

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
    expect(html).toContain('data-testid="email-row-partner-order-placed"')
  })
})
