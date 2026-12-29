import { TooltipProvider } from "@medusajs/ui"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const { data, mutation } = vi.hoisted(() => ({
  data: vi.fn(),
  mutation: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))
vi.mock("../../../../hooks/api/partner-providers", () => ({
  usePartnerProviders: () => ({ data: data(), isPending: false }),
  useSavePartnerProvider: mutation,
  useUpdatePartnerProvider: mutation,
}))
vi.mock("../../../../components/modals", async () => {
  const { FormProvider } = await vi.importActual<any>("react-hook-form")
  const Part = ({ children }: any) => <div>{children}</div>
  const parts = { Header: Part, Title: Part, Description: Part, Body: Part, Footer: Part, Close: Part, Trigger: Part }
  return {
    StackedDrawer: Object.assign(({ children }: any) => <div>{children}</div>, { ...parts, Content: () => null }),
    RouteDrawer: { ...parts, Form: ({ form, children }: any) => <FormProvider {...form}>{children}</FormProvider> },
    useRouteModal: () => ({ handleSuccess: vi.fn() }),
  }
})
vi.mock("react-i18next", async (orig) => {
  const t = (key: string, def?: any, opts?: Record<string, any>) =>
    (typeof def === "string" ? def : key).replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(opts?.[k] ?? ""))
  return { ...(await orig<any>()), useTranslation: () => ({ t, i18n: { language: "en" } }) }
})

import { SocialAccountForm, socialSchema } from "./social-account-form"

const URL = "https://api.shop.example/social-sign-in/callback"
const row = (provider: string, over: any = {}) =>
  ({ id: provider, category: "social_login", provider, name: provider, api_key_hint: "…abcd", status: "active", ...over }) as any
const draw = (props: any, providers: any[] = []) => {
  data.mockReturnValue({ providers, categories: [], social_callback_url: URL })
  return renderToStaticMarkup(
    <TooltipProvider>
      <SocialAccountForm hasOthers={providers.length > 0} {...props} />
    </TooltipProvider>
  )
}

describe("own Google or Facebook app", () => {
  it("adding: asks which, shows the return address, and asks to switch only for a second of the same kind", () => {
    const html = draw({})
    expect(html).toContain("Sign in with")
    expect(html).toContain(URL)
    expect(html).toContain("Authorized redirect URIs")
    expect(html).not.toContain("Use this account from now on")
    // They have Google: Facebook is offered first, and does not replace it.
    const second = draw({}, [row("google")])
    expect(second).toContain("App secret")
    expect(second).not.toContain("Use this account from now on")
    expect(draw({}, [row("google"), row("facebook")])).toContain("Use this account from now on")
  })

  it("editing: the public ID is filled in, the secret only by its last four", () => {
    const html = draw({ current: row("facebook", { client_id: "100000000000001" }) }, [row("facebook")])
    expect(html).toContain('value="100000000000001"')
    expect(html).toContain("Saved (…abcd)")
    expect(html).toContain("Valid OAuth Redirect URIs")
    expect(html).not.toContain("Sign in with")
  })

  it("an ID of the wrong kind is said before saving", () => {
    const ok = (provider: string, client_id: string) =>
      socialSchema(false).safeParse({ provider, client_id, api_key: "12345678", make_default: true }).success
    expect(ok("google", "1234-abc.apps.googleusercontent.com")).toBe(true)
    expect(ok("facebook", "100000000000001")).toBe(true)
    expect(ok("google", "100000000000001")).toBe(false)
    expect(ok("facebook", "1234-abc.apps.googleusercontent.com")).toBe(false)
  })
})
