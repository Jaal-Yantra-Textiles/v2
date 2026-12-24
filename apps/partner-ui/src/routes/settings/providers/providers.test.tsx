import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const data = vi.fn()
vi.mock("../../../hooks/api/partner-providers", () => ({
  usePartnerProviders: () => ({ data: data(), isPending: false }),
  useSavePartnerProvider: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useDeletePartnerProvider: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))
vi.mock("../../../components/layout/pages", () => ({
  SingleColumnPage: ({ children }: any) => <div>{children}</div>,
}))
vi.mock("@medusajs/ui", async (orig) => ({
  ...(await orig<any>()),
  toast: { success: vi.fn(), error: vi.fn() },
  usePrompt: () => vi.fn(),
}))
// No i18n instance in unit tests: render each string's English default.
vi.mock("react-i18next", async (orig) => {
  const t = (key: string, def?: any, opts?: Record<string, any>) => {
    const text = typeof def === "string" ? def : key
    const vars = typeof def === "object" ? def : opts
    return text.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(vars?.[k] ?? ""))
  }
  return { ...(await orig<any>()), useTranslation: () => ({ t, i18n: { language: "en" } }) }
})

import { SettingsProviders } from "./providers"

const categories = (emailMode: "default" | "own", providerId: string | null = null) => [
  { category: "email", mode: emailMode, provider: emailMode === "own" ? "resend" : null, provider_id: providerId, can_own: true },
  { category: "storage", mode: "default", provider: null, provider_id: null, can_own: false },
]

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <TooltipProvider>
        <SettingsProviders />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("Settings → Providers (#343)", () => {
  it("shows JYT default for every category when the partner has none of their own", () => {
    data.mockReturnValue({ providers: [], categories: categories("default") })
    const html = render()
    expect(html).toContain("Email")
    expect(html).toContain("File storage")
    expect(html.match(/JYT default/g)?.length).toBe(2)
    expect(html).not.toContain("Your own<")
    expect(html).toContain("Use my account")
    expect(html).not.toContain("Remove my account")
  })

  it("shows the partner's own email with only the masked key hint", () => {
    data.mockReturnValue({
      providers: [
        {
          id: "sp_a",
          category: "email",
          provider: "resend",
          name: "Resend",
          status: "active",
          from_email: "hello@a-shop.test",
          from_name: "A Shop",
          api_key_hint: "…1234",
          api_key_present: true,
          created_at: null,
          updated_at: null,
        },
      ],
      categories: categories("own", "sp_a"),
    })
    const html = render()
    expect(html).toContain("Your own")
    expect(html).toContain("hello@a-shop.test")
    expect(html).toContain("…1234")
    expect(html).toContain("Remove my account")
    expect(html).toContain("Save changes")
  })
})
