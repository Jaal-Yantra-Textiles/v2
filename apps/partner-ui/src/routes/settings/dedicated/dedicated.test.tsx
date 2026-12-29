import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import en from "../../../i18n/translations/en.json"

const status = vi.fn()
const enabledWith = vi.fn()
const server = vi.fn()
vi.mock("../../../hooks/api/dedicated", () => ({
  DEDICATED_STATUS_QUERY_KEY: ["partner-dedicated-status"],
  SERVER_STATUS_QUERY_KEY: ["partner-server-status"],
  useServerStatus: () => server(),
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

const SHARED = { plan: "shared", server: null, checklist: [] }
const SERVER = {
  answering: true,
  checked_at: "2026-12-29T10:00:00.000Z",
  shop_on: "jyt",
  version: { commit: "abc1234", built_at: "2026-12-20T10:00:00.000Z" },
  latest: { commit: "def5678", built_at: "2026-12-28T10:00:00.000Z" },
  update: "update_available",
  last_update: null,
  last_heard_at: "2026-12-29T09:55:00.000Z",
}
const CHECKS = [
  { key: "link", state: "ready", title: "Server connected to JYT", detail: "Your server is talking to JYT.", at: "2026-12-29T09:55:00.000Z", action: null },
  { key: "designs", state: "needs_you", title: "Designs on JYT", detail: "Add the first design you want made.", at: null, action: { label: "Open designs", to: "/designs" } },
  { key: "couriers", state: "needs_jyt", title: "Couriers through JYT", detail: "The last courier booking did not go through.", at: "2026-12-29T08:00:00.000Z", action: null },
  { key: "materials", state: "not_checked", title: "Materials", detail: "Agreed in each estimate.", at: null, action: null },
]
const answers = (over: Record<string, any> = {}, checklist: any[] = CHECKS) =>
  server.mockReturnValue({
    data: { plan: "dedicated", server: { ...SERVER, ...over }, checklist },
    isPending: false,
    isError: false,
  })

beforeEach(() => {
  answers()
  status.mockReturnValue({ data: undefined, isPending: false, isError: false })
})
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
    server.mockReturnValue({ data: SHARED, isPending: false, isError: false })
    const html = render()
    expect(html).not.toContain('data-testid="dedicated-checklist"')
    expect(html).toContain("This account has no dedicated server")
    expect(html).not.toContain('data-testid="dedicated-server"')
    expect(html).not.toContain("Sign in to your server")
    expect(enabledWith).not.toHaveBeenCalledWith(true)
  })

  it("the last nightly update: worked, failed, or none yet", () => {
    expect(render()).not.toContain('data-testid="dedicated-last-update"')
    const shown = (result: string, at = "2026-12-28T21:40:00.000Z") => {
      answers({ last_update: { result, at } })
      const html = render()
      expect(html).not.toContain("MISSING:")
      return html
    }
    expect(shown("updated")).toContain("Updated last night")
    expect(shown("updated", "2026-12-20T21:40:00.000Z")).not.toContain("last night")
    for (const result of ["went_back", "stopped"]) expect(shown(result)).toContain("still on the previous version")
    for (const result of ["down", "unclear"]) expect(shown(result)).not.toContain("still on the previous version")
  })

  it("signed in to the instance: server, plan and each provider's status", () => {
    __setInstanceState({ status: "connected", api_url: "https://sila-api.jaalyantra.com" })
    status.mockReturnValue({ data: STATUS, isPending: false, isError: false })
    const html = render()
    expect(html).not.toContain("MISSING:")
    expect(html).toContain('data-testid="dedicated-server"')
    // The server's address is nobody's business on this screen.
    expect(html).not.toContain("sila-api.jaalyantra.com")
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

  it("a server that is there while the shop still opens on JYT reads: ready, not switched on", () => {
    __setInstanceState({ status: "connected", api_url: "https://shop-api.example" })
    const html = render()
    expect(html).not.toContain("MISSING:")
    expect(html).toContain("Answering")
    expect(html).toContain("Ready, not switched on")
    expect(html).not.toContain("On your server")
    expect(html).toContain("Built Dec 20, 2026")
    expect(html).toContain("Update available")
  })

  it("a server that does not answer: no version is guessed, and it is never called ready", () => {
    __setInstanceState({ status: "unreachable", api_url: "https://shop-api.example" })
    answers({ answering: false, version: null, update: "not_known" })
    const html = render()
    expect(html).not.toContain("MISSING:")
    expect(html).toContain("Not answering")
    expect(html).toContain("Not known")
    expect(html).toContain("Not switched on")
    expect(html).not.toContain("Ready, not switched on")
    expect(html).not.toMatch(/Up to date|Update available|Built /)
  })

  it("the checklist: the four states, one fix link, when it last failed", () => {
    __setInstanceState({ status: "connected", api_url: "https://shop-api.example" })
    const html = render()
    expect(html).toContain("1 of 4 ready")
    for (const word of ["Ready", "Needs you", "Needs JYT", "Not checked"]) expect(html).toContain(`>${word}<`)
    expect(html).toContain('href="/designs"')
    expect(html.match(/Last: /g)).toHaveLength(1)
  })

  it("while it loads: skeletons, no words", () => {
    __setInstanceState({ status: "connected", api_url: "https://shop-api.example" })
    server.mockReturnValue({ data: undefined, isPending: true, isError: false })
    const html = render()
    expect(html.match(/data-testid="rows-skeleton"/g)).toHaveLength(2)
    expect(html).not.toContain('data-testid="dedicated-version"')
    expect(html).not.toContain('data-testid="dedicated-checklist"')
    expect(html).not.toContain("Could not read")
  })

  it("JYT cannot be read: says so, shows no checklist", () => {
    __setInstanceState({ status: "connected", api_url: "https://shop-api.example" })
    server.mockReturnValue({ data: undefined, isPending: false, isError: true })
    const html = render()
    expect(html).toContain("Could not read your server")
    expect(html).not.toContain('data-testid="dedicated-checklist"')
  })

  it("a ready address can still be changed from its row", () => {
    __setInstanceState({ status: "connected", api_url: "https://shop-api.example" })
    const to = "/settings/dedicated/delivery-address"
    answers({}, [{ key: "address", state: "ready", title: "Delivery address on JYT", detail: "Ok.", at: null, action: { label: "Change address", to } }])
    const html = render()
    expect(html).toContain(`href="${to}"`)
    expect(html).toContain("Change address")
  })
})
