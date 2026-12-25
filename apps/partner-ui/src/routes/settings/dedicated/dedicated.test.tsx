import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import en from "../../../i18n/translations/en.json"

const status = vi.fn()
const enabledWith = vi.fn()
vi.mock("../../../hooks/api/dedicated", () => ({
  DEDICATED_STATUS_QUERY_KEY: ["partner-dedicated-status"],
  useDedicatedStatus: (opts: { enabled: boolean }) => {
    enabledWith(opts.enabled)
    return opts.enabled ? status() : { data: undefined, isPending: true, isError: false }
  },
}))
vi.mock("../../../lib/client/client", () => ({ jytFetch: vi.fn(), sdk: { client: { fetch: vi.fn() } } }))
vi.mock("../../../lib/query-client", () => ({ queryClient: { invalidateQueries: vi.fn() } }))
vi.mock("../../../components/layout/pages", () => ({
  SingleColumnPage: ({ children }: any) => <div>{children}</div>,
}))
vi.mock("@medusajs/ui", async (orig) => ({
  ...(await orig<any>()),
  toast: { success: vi.fn(), error: vi.fn() },
}))
// Real English strings from en.json, so a key missing there shows up here.
vi.mock("react-i18next", async (orig) => {
  const t = (key: string, vars?: Record<string, any>) => {
    const text = key.split(".").reduce((o: any, k) => (o == null ? o : o[k]), en as any)
    if (typeof text !== "string") return `MISSING:${key}`
    return text.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(vars?.[k] ?? ""))
  }
  return { ...(await orig<any>()), useTranslation: () => ({ t, i18n: { language: "en" } }) }
})

import { __setInstanceState } from "../../../lib/client/instance"
import { dedicatedSettingsRoute } from "../../../components/layout/settings-layout/dedicated-route"
import { SettingsDedicated } from "./dedicated"

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <TooltipProvider>
        <SettingsDedicated />
      </TooltipProvider>
    </MemoryRouter>
  )

const STATUS = {
  dedicated: true,
  plan: "dedicated",
  partner_id: "partner_sila",
  providers: {
    email: { mode: "own", label: "Resend · hello@sila.you" },
    payments: { provider: "payu", mode: "not_set", registered: true, can_store_secrets: true, payu_mode: null },
    files: { mode: "default", folder: "tenants/sila/" },
    couriers: { mode: "default", linked: true, provider_id: "jyt-link_jyt-link" },
  },
}

afterEach(() => {
  __setInstanceState({ status: "none" })
  status.mockReset()
  enabledWith.mockReset()
})

describe("Settings → Dedicated server (#343)", () => {
  it("the sidebar entry is hidden without an instance and shown with one", () => {
    expect(dedicatedSettingsRoute(false, "Dedicated server")).toEqual([])
    expect(dedicatedSettingsRoute(true, "Dedicated server")).toEqual([
      { label: "Dedicated server", to: "/settings/dedicated" },
    ])
  })

  it("without an instance: no server section, and the instance is never asked", () => {
    __setInstanceState({ status: "none" })
    const html = render()
    expect(html).toContain("This account has no dedicated server")
    expect(html).not.toContain('data-testid="dedicated-server"')
    expect(html).not.toContain("Sign in to your server")
    expect(enabledWith).not.toHaveBeenCalledWith(true)
  })

  it("signed in to the instance: server, plan and each provider's status", () => {
    __setInstanceState({ status: "connected", api_url: "https://sila-api.jaalyantra.com" })
    status.mockReturnValue({ data: STATUS, isPending: false, isError: false })
    const html = render()
    expect(html).not.toContain("MISSING:")
    expect(html).toContain('data-testid="dedicated-server"')
    expect(html).toContain("https://sila-api.jaalyantra.com")
    expect(html).toContain("Dedicated")
    expect(html).toContain("Signed in")
    expect(html).not.toContain("Sign in to your server")
    // email: own, with a link to the Providers screen
    expect(html).toContain("Resend · hello@sila.you")
    expect(html).toContain('href="/settings/providers"')
    // payments: not set yet, with the way to add the partner's PayU account
    expect(html).toContain("Until then, PayU checkout is off on your shop")
    expect(html).toContain("Add PayU account")
    expect(html).toContain('href="/settings/payment-providers"')
    // files + couriers: read-only
    expect(html).toContain("tenants/sila/")
    expect(html).toContain("Via JYT")
    expect(html).toContain("Booked through JYT")
  })

  it("an instance this session is not signed in to: a sign-in button, no provider call", () => {
    __setInstanceState({ status: "unreachable", api_url: "https://sila-api.jaalyantra.com" })
    const html = render()
    expect(html).not.toContain("MISSING:")
    expect(html).toContain("Not signed in")
    expect(html).toContain("Sign in to your server")
    expect(html).toContain("Sign in to your server to see its providers")
    expect(enabledWith).toHaveBeenCalledWith(false)
    expect(enabledWith).not.toHaveBeenCalledWith(true)
  })

  it("the partner's own PayU account shows its mode", () => {
    __setInstanceState({ status: "connected", api_url: "https://sila-api.jaalyantra.com" })
    status.mockReturnValue({
      data: {
        ...STATUS,
        providers: {
          ...STATUS.providers,
          payments: { provider: "payu", mode: "own", registered: true, can_store_secrets: true, payu_mode: "live" },
        },
      },
      isPending: false,
      isError: false,
    })
    const html = render()
    expect(html).toContain("Your own PayU account, live mode.")
  })

  it("the partner's own Delhivery account shows on the Couriers row (#343)", () => {
    __setInstanceState({ status: "connected", api_url: "https://sila-api.jaalyantra.com" })
    status.mockReturnValue({
      data: {
        ...STATUS,
        providers: {
          ...STATUS.providers,
          couriers: { mode: "own", linked: true, provider_id: "delhivery_delhivery", label: "Your own Delhivery" },
        },
      },
      isPending: false,
      isError: false,
    })
    const html = render()
    expect(html).not.toContain("MISSING:")
    expect(html).toContain("Your own Delhivery account. Prices and bookings use it.")
    expect(html).not.toContain("Booked through JYT")
  })
})
