import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const data = vi.fn()
vi.mock("../../../hooks/api/partner-providers", () => ({
  usePartnerProviders: () => ({ data: data(), isPending: false }),
  useSavePartnerProvider: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useDeletePartnerProvider: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdatePartnerProvider: () => ({ isPending: false, mutateAsync: vi.fn() }),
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

vi.mock("../../../components/modals", () => {
  const Part = ({ children }: any) => <div>{children}</div>
  const modal = Object.assign(Part, {
    Header: Part, Title: Part, Description: Part, Body: Part, Footer: Part, Close: Part, Trigger: Part, Content: () => null,
  })
  return { RouteFocusModal: modal, StackedFocusModal: modal, useRouteModal: () => ({ handleSuccess: vi.fn() }) }
})

import { AssistantForm } from "./assistant/assistant-provider"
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

describe("Settings → Providers → Shipping, own Delhivery (#343)", () => {
  const shippingCategories = (canOwn: boolean, own: string | null = null) => [
    ...categories("default"),
    {
      category: "shipping",
      mode: own ? "own" : "default",
      provider: own ? "delhivery" : null,
      provider_id: own,
      can_own: canOwn,
    },
  ]
  const OWN_DLV = {
    id: "sp_dlv",
    category: "shipping",
    provider: "delhivery",
    name: "Delhivery",
    status: "active",
    from_email: null,
    from_name: null,
    api_key_hint: "…9x7Q",
    api_key_present: true,
    mode: "test",
    created_at: null,
    updated_at: null,
  }

  it("on JYT (shipping not ownable): no Delhivery form", () => {
    data.mockReturnValue({ providers: [], categories: shippingCategories(false) })
    const html = render()
    expect(html).not.toContain('data-testid="shipping-provider-form"')
    expect(html).not.toContain("Delhivery API token")
  })

  it("on the dedicated server with no account yet: an empty token field, Live picked, add button", () => {
    data.mockReturnValue({ providers: [], categories: shippingCategories(true) })
    const html = render()
    expect(html).toContain('data-testid="shipping-provider-form"')
    expect(html).toContain("Delhivery API token")
    expect(html).toContain("Paste your Delhivery API token")
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="shipping-mode-live"/)
    expect(html).toMatch(/aria-pressed="false"[^>]*data-testid="shipping-mode-test"/)
    expect(html).toContain("Use my Delhivery")
    expect(html).not.toContain("Remove my Delhivery")
  })

  it("with the partner's own account: only the masked hint, its test/live choice, remove + save", () => {
    data.mockReturnValue({ providers: [OWN_DLV], categories: shippingCategories(true, "sp_dlv") })
    const html = render()
    expect(html).toContain("Saved (…9x7Q). Paste a new token to replace it.")
    expect(html).toContain("Delhivery · Test · …9x7Q")
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="shipping-mode-test"/)
    expect(html).toContain("staging")
    expect(html).toContain("Remove my Delhivery")
    expect(html).not.toContain("Use my Delhivery")
    // The token input never carries a saved value.
    expect(html).toMatch(/id="provider-delhivery-token"[^>]*value=""/)
  })
})

describe("Settings → Providers → AI assistant", () => {
  const assistant = (over: any = {}) => ({
    model: "claude-haiku-5-5",
    source: "standard",
    period: { start: "2026-12-17T00:00:00.000Z", end: "2027-01-17T00:00:00.000Z" },
    provided: { enabled: false, limit_usd: 45, limit_reached: false, questions: 0, cost_usd: 0 },
    own: null,
    ...over,
  })
  const own = {
    provider: { id: "sp_ai", category: "ai", api_key_hint: "…cret", status: "active" },
    problem: "Claude did not accept the key.",
    questions: 4,
    cost_usd: 0.02,
  }
  const page = (over?: any) => {
    data.mockReturnValue({
      providers: [],
      categories: [{ category: "ai", mode: "default", provider: null, provider_id: null, can_own: true }],
      ai_assistant: assistant(over),
    })
    return render()
  }
  const form = (over?: any) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <TooltipProvider>
          <AssistantForm assistant={assistant(over) as any} />
        </TooltipProvider>
      </MemoryRouter>
    )

  it("says who answers", () => {
    expect(page()).toContain("standard model")
    expect(page({ source: "jyt", provided: { enabled: true, limit_usd: 45, limit_reached: false, questions: 3, cost_usd: 1 } })).toContain(
      "Claude, provided by JYT"
    )
    expect(page({ provided: { enabled: true, limit_usd: 45, limit_reached: true, questions: 3, cost_usd: 45 } })).toContain(
      "Claude limit reached this month"
    )
    const html = page({ source: "own", own })
    expect(html).toContain("Claude · …cret")
    expect(html).toContain("Claude did not accept the key.")
  })

  it("still opens on a server that does not send it yet", () => {
    data.mockReturnValue({ providers: [], categories: [{ category: "ai", mode: "default", provider: null, provider_id: null, can_own: false }] })
    expect(render()).toContain("coming soon")
  })

  it("form: JYT's usage and limit are shown, with nothing to change them", () => {
    const html = form({ source: "jyt", provided: { enabled: true, limit_usd: 45, limit_reached: false, questions: 37, cost_usd: 1.2 } })
    expect(html).toContain("$1.20 of $45.00")
    expect(html).toContain("37 questions answered")
    expect(html.match(/<input/g)).toHaveLength(1)
    expect(html).not.toContain('role="switch"')
  })

  it("form: a partner without Claude sees no usage, only the key field, empty", () => {
    const html = form()
    expect(html).not.toContain("questions answered")
    expect(html).toMatch(/id="provider-claude-key"[^>]*value=""/)
    expect(html).toContain("Use my key")
    expect(html).not.toContain("Remove my key")
  })

  it("form: an own key shows its hint and its problem", () => {
    const html = form({ source: "own", own })
    expect(html).toContain("Saved (…cret). Paste a new key to replace it.")
    expect(html).toContain("Claude did not accept the key.")
    expect(html).toContain("Remove my key")
    expect(html).toContain("Replace key")
  })
})
