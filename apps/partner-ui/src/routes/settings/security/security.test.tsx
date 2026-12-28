import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const status = vi.fn()
vi.mock("../../../hooks/api/two-step", () => ({
  useTwoStepStatus: () => status(),
  useStartTwoStep: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useTurnOffTwoStep: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useNewRecoveryCodes: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useConfirmTwoStep: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))
vi.mock("../../../hooks/api/users", () => ({ useMe: () => ({ user: { email: "owner@partner.test" } }) }))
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

import { SettingsSecurity } from "./security"

const loaded = (over: Record<string, any> = {}) => ({
  isPending: false,
  isError: false,
  data: { available: true, status: "off", enabled_factor_id: null, pending_factor_id: null, ...over },
})

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <TooltipProvider>
        <SettingsSecurity />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("Settings → Security: two-step sign-in", () => {
  it("off: says Off, offers Turn on, and says the phone apps ask for the code too", () => {
    status.mockReturnValue(loaded())
    const html = render()
    expect(html).toContain("Two-step sign-in")
    expect(html).toContain(">Off<")
    expect(html).toContain('data-testid="two-step-turn-on"')
    expect(html).not.toContain('data-testid="two-step-turn-off"')
    expect(html).toContain("The JYT phone apps ask for this code when you sign in")
    // #3041 — the old "the app cannot ask for the code" warning is gone for good.
    expect(html).not.toContain("cannot ask for this code")
    expect(html).not.toContain("will sign you out")
    // Recovery codes only exist once it is on.
    expect(html).not.toContain('data-testid="two-step-new-codes"')
  })

  it("on: says On, offers Turn off and new recovery codes, and never Turn on", () => {
    status.mockReturnValue(loaded({ status: "on", enabled_factor_id: "authmfa_1" }))
    const html = render()
    expect(html).toContain(">On<")
    expect(html).toContain('data-testid="two-step-turn-off"')
    expect(html).toContain('data-testid="two-step-new-codes"')
    expect(html).not.toContain('data-testid="two-step-turn-on"')
    expect(html).toContain("The JYT phone apps ask for this code when you sign in")
    expect(html).not.toContain("on this website only")
  })

  it("🔴 server not set up for it: says so plainly and offers NO button to press", () => {
    status.mockReturnValue(loaded({ available: false }))
    const html = render()
    expect(html).toContain("Not available yet")
    expect(html).toContain('data-testid="two-step-unavailable"')
    expect(html).toContain("Nothing is wrong with your account")
    expect(html).not.toContain('data-testid="two-step-turn-on"')
    expect(html).not.toContain('data-testid="two-step-turn-off"')
    // No point warning about a switch that is not there.
    expect(html).not.toContain('data-testid="two-step-app-warning"')
  })

  it("already on when the server loses its key: still shows On and the way to turn it off", () => {
    status.mockReturnValue(loaded({ available: false, status: "on", enabled_factor_id: "authmfa_1" }))
    const html = render()
    expect(html).toContain(">On<")
    expect(html).toContain('data-testid="two-step-turn-off"')
    expect(html).not.toContain('data-testid="two-step-unavailable"')
  })

  it("half-finished set-up reads as Off with Turn on (it starts afresh)", () => {
    status.mockReturnValue(loaded({ status: "setting_up", pending_factor_id: "authmfa_p" }))
    const html = render()
    expect(html).toContain(">Off<")
    expect(html).toContain('data-testid="two-step-turn-on"')
  })

  it("while loading, and when the check fails, it offers nothing it cannot stand behind", () => {
    status.mockReturnValue({ isPending: true, isError: false, data: undefined })
    let html = render()
    expect(html).not.toContain('data-testid="two-step-turn-on"')
    expect(html).not.toContain('data-testid="two-step-turn-off"')

    status.mockReturnValue({ isPending: false, isError: true, data: undefined })
    html = render()
    expect(html).toContain("Could not check")
    expect(html).not.toContain('data-testid="two-step-turn-on"')
    expect(html).not.toContain('data-testid="two-step-turn-off"')
  })
})
