import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const data = vi.fn()
vi.mock("../../../hooks/api/partner-providers", () => ({
  usePartnerProviders: () => ({ data: data(), isPending: false, isError: false }),
  useMakeDefaultPartnerProvider: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useDeletePartnerProvider: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useTestPartnerProvider: () => ({ isPending: false, mutateAsync: vi.fn() }),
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

// The menu is closed in static markup: write out what it holds.
vi.mock("../../../components/common/action-menu", () => ({
  ActionMenu: ({ groups }: any) => (
    <ul>{groups.flatMap((g: any) => g.actions).map((a: any) => <li key={a.label}>{`[${a.label}${a.to ? ` ${a.to}` : ""}]`}</li>)}</ul>
  ),
}))

import { accountLine, afterRemoval } from "./components/account-text"
import { SettingsProviders } from "./providers"

const cat = (category: string, over: any = {}) => ({
  category, mode: "default", status: "default", provider: null, provider_id: null, can_own: ["email", "shipping", "ai"].includes(category), jyt_default: true, ...over,
})
const account = (id: string, over: any = {}) => ({
  id, category: "email", provider: "resend", name: "Resend", status: "active", from_email: `${id}@shop.example`, from_name: null,
  api_key_hint: "…1234", api_key_present: true, is_default: false, needs_attention: false, last_check: null, mode: null, created_at: null, updated_at: null, ...over,
})
const render = (categories: any[], providers: any[] = []) => {
  data.mockReturnValue({ categories, providers })
  return renderToStaticMarkup(
    <MemoryRouter>
      <TooltipProvider>
        <SettingsProviders />
      </TooltipProvider>
    </MemoryRouter>
  )
}

describe("Settings → Providers", () => {
  it("no account of their own: says what JYT gives, offers Add account only where one is used, no open form", () => {
    const html = render([
      cat("email"),
      cat("storage"),
      cat("payment", { accounts: [] }),
      cat("shipping"),
      cat("ai", { jyt_provided: { on: true, name: "Claude, provided by JYT", note: "Limit reached this month" } }),
      cat("social_login", { status: "not_available", jyt_default: false }),
    ])
    expect(html.match(/JYT default/g)).toHaveLength(5)
    expect(html.match(/Not available yet/g)).toHaveLength(1)
    expect(html.match(/\[Add account [^\]]*\]/g)).toEqual(["[Add account email/add]", "[Add account shipping/add]", "[Add account ai/add]"])
    expect(html).toContain("[Manage payment accounts /settings/payment-providers]")
    expect(html).toContain("Claude, provided by JYT · Limit reached this month")
    expect(html).not.toContain("<input")
    expect(html).not.toContain("[Remove]")
  })

  it("one account: its actions are in the row's own menu", () => {
    const html = render([cat("email", { mode: "own", status: "own", provider_id: "one" })], [account("one", { is_default: true })])
    expect(html).toContain("Resend · one@shop.example · …1234")
    expect(html).toContain("[actions.edit email/one/edit]")
    expect(html).toContain("[Test]")
    expect(html).toContain("[Remove]")
    expect(html).not.toContain("[Make default]")
    expect(html).not.toContain("provider-account-one")
  })

  it("several: a line each, one In use, Make default on the others", () => {
    const html = render(
      [cat("email", { mode: "own", status: "own", provider_id: "b" })],
      [account("b", { is_default: true }), account("a"), account("c")]
    )
    expect(html.match(/In use/g)).toHaveLength(1)
    expect(html.match(/\[Make default\]/g)).toHaveLength(2)
    expect(html.match(/\[actions.edit [^\]]*\]/g)).toHaveLength(3)
  })

  it("a failed check is said in the row", () => {
    const check = { ok: false, message: "Resend refused this key.", at: null }
    const html = render(
      [cat("email", { mode: "own", status: "needs_attention", provider_id: "one" })],
      [account("one", { is_default: true, needs_attention: true, last_check: check })]
    )
    expect(html).toContain("Needs attention")
    expect(html).toContain("Resend refused this key.")
  })

  const method = (over: any) => ({ provider: "payu", name: "PayU", owner: "own", ready: true, mode: "live", reason: null, ...over })
  const stripe = method({ provider: "stripe", name: "Stripe", owner: "jyt" })
  const payments = (...methods: any[]) => render([cat("payment", { status: "own", methods, accounts: [] })])
  /** What one method's line says, without tags. */
  const said = (html: string, id: string) =>
    (html.split(`data-testid="payment-method-${id}"`)[1] ?? "").split("data-testid")[0].replace(/<[^>]*>/g, "|").replace(/&#x27;/g, "'")

  it("each way to pay has its own line and owner, never one JYT default badge", () => {
    const html = payments(method({ mode: "test", reason: "test" }), stripe)
    expect(said(html, "payu-own")).toMatch(/PayU · Test\|.*No real money is taken\..*Your own/)
    expect(said(html, "stripe-jyt")).toMatch(/\|Stripe\|.*\|JYT\|/)
    expect(html).toContain("How your buyers pay.")
    expect(html).not.toContain("JYT default")
    expect(html).toContain("[Manage payment accounts /settings/payment-providers]")
  })

  it("test only, unfinished and switched off are never read as taking money", () => {
    expect(payments(method({ mode: "test", reason: "test" }))).toContain("Test only. No real money is taken yet.")
    const half = method({ provider: "stripe", name: "Stripe", ready: false, reason: "unfinished" })
    expect(said(payments(half, stripe), "stripe-own")).toContain("Buyers pay through JYT's.")
    const alone = payments(half)
    expect(said(alone, "stripe-own")).toContain("Buyers can't use it.")
    expect(alone.replace(/&#x27;/g, "'")).toContain("Your shop can't take payments yet.")
    expect(said(payments(method({ ready: false, reason: "not_at_checkout" }), stripe), "payu-own")).toContain("Not switched on")
    expect(said(payments(method({ owner: "jyt", ready: false, mode: null, reason: "no_answer" })), "payu-jyt")).toContain("isn't answering")
  })

  it("an older server that sends no list: the row still works", () => {
    const { accounts: _a, status: _s, ...bare } = cat("payment", { accounts: [] })
    for (const row of [cat("payment"), cat("payment", { methods: null }), bare]) {
      const html = render([row])
      expect(html).toContain("JYT default")
      expect(html).not.toContain("payment-method-")
    }
  })

  it("payments show the real accounts, and which one is not finished", () => {
    const html = render([
      cat("payment", {
        mode: "own", status: "needs_attention",
        accounts: [
          { provider: "payu", name: "PayU", ready: true, mode: "test" },
          { provider: "stripe", name: "Stripe", ready: false, mode: null },
        ],
      }),
    ])
    // React puts nothing between the parts of one string.
    expect(html).toMatch(/PayU · Test, Stripe isn(&#x27;|')t finished/)
  })

  it("social sign-in: Google and Facebook side by side, each with its own account in use", () => {
    const social = (id: string, provider: string, over: any = {}) =>
      account(id, { category: "social_login", provider, name: provider === "google" ? "Google" : "Facebook", from_email: null, ...over })
    const row = (over: any) => cat("social_login", { can_own: true, ...over })
    const app = (provider: string, status: string, provider_id: string | null = null) => ({ provider, status, provider_id, jyt_default: true })

    expect(render([row({ status: "not_set_up", apps: [app("google", "not_set_up"), app("facebook", "not_set_up")] })])).toContain("a code sent by email")
    expect(render([row({ apps: [app("google", "default"), app("facebook", "not_set_up")] })])).toContain(">Google through JYT<")

    const html = render(
      [row({ mode: "own", status: "own", provider_id: "g", apps: [app("google", "own", "g"), app("facebook", "own", "f")] })],
      [
        social("g", "google", { is_default: true, client_id: "123456789012-abcdefghijklmnop.apps.googleusercontent.com" }),
        social("f", "facebook", { is_default: true, client_id: "100000000000001" }),
        social("g2", "google"),
      ]
    )
    expect(html).toContain("Google on your account · Facebook on your account")
    expect(html).toContain("Google · 1234567890…klmnop · …1234")
    expect(html.match(/In use/g)).toHaveLength(2)
    expect(html.match(/\[Make default\]/g)).toHaveLength(1)
    expect(html).toContain("[Add account social_login/add]")
  })

  it("a dedicated server with no courier says so", () => {
    expect(render([cat("shipping", { status: "not_set_up", jyt_default: false })])).toContain("Not set up")
  })

  it("a server that is not updated yet: no Test, and no second account that would replace the first", () => {
    const { is_default: _d, ...old } = account("one")
    const { status: _s, ...row } = cat("email", { mode: "own", provider_id: "one" })
    const html = render([row], [old])
    expect(html).toContain("Your own")
    expect(html).not.toContain("[Test]")
    expect(html).not.toContain("[Add account")
  })
})

describe("what removing says", () => {
  const t = ((_k: string, d: string, o: any = {}) => d.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => o[k])) as any
  const say = (a: any, after: any) => afterRemoval(a, { inUse: true, jytDefault: true, ...after }, t)
  it("follows what really happens", () => {
    const ship = account("s", { category: "shipping", name: "Delhivery", from_email: null, mode: "live" })
    expect(say(account("a"), { inUse: false })).toContain("nothing changes")
    expect(say(account("a"), { next: account("b") })).toContain("Resend · b@shop.example · …1234")
    expect(say(account("a"), {})).toContain("through JYT again")
    expect(say(ship, {})).toContain("JYT's account again")
    expect(say(ship, { jytDefault: false })).toContain("can't price or book")
    const fb = account("f", { category: "social_login", provider: "facebook", name: "Facebook", from_email: null })
    expect(say(fb, {})).toContain("with Facebook through JYT")
    expect(say(fb, { jytDefault: false })).toContain("Facebook button goes away")
    expect(accountLine(ship, t)).toBe("Delhivery · Live · …1234")
  })
})
