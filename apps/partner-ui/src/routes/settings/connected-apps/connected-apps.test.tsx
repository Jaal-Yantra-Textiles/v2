import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const apps = vi.fn()
vi.mock("../../../hooks/api/partner-connected-apps", () => ({
  usePartnerConnectedApps: () => ({ data: apps(), isPending: false }),
  useDisconnectPartnerConnectedApp: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))
vi.mock("../../../lib/client/client", () => ({ backendUrl: "https://api.example/" }))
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

import { SettingsConnectedApps } from "./connected-apps"

const app = (over: Record<string, any> = {}) => ({
  id: "mcpt_1",
  client_name: "ChatGPT",
  connected_by: "owner@partner.test",
  revoked_at: null,
  last_used_at: "2026-12-20T10:00:00Z",
  access_expires_at: "2099-01-01T00:00:00Z",
  refresh_expires_at: "2099-01-01T00:00:00Z",
  created_at: "2026-12-08T00:00:00Z",
  ...over,
})

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <TooltipProvider>
        <SettingsConnectedApps />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("Settings → Connected apps (#2937)", () => {
  it("shows the address to paste, built from the backend URL", () => {
    apps.mockReturnValue([])
    const html = render()
    expect(html).toContain("https://api.example/mcp/partner")
    expect(html).toContain("No apps connected")
  })

  it("lists each app with who connected it, when, and its status", () => {
    apps.mockReturnValue([
      app(),
      app({ id: "mcpt_2", client_name: "Claude", revoked_at: "2026-12-21T00:00:00Z" }),
      app({ id: "mcpt_3", client_name: null, refresh_expires_at: "2020-01-01T00:00:00Z", last_used_at: null }),
    ])
    const html = render()
    expect(html).toContain("<table")
    for (const col of ["App", "Status", "Connected on", "Last used"]) expect(html).toContain(col)
    expect(html).toContain("ChatGPT")
    expect(html).toContain("Connected by owner@partner.test")
    expect(html).toContain("8 Dec 2026")
    expect(html).toContain("20 Dec 2026")
    expect(html).toContain("Claude")
    expect(html).toContain("Disconnected")
    expect(html).toContain("Unnamed app")
    expect(html).toContain("Expired")
  })
})
