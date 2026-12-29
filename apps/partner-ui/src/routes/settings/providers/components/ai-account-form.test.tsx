import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { describe, expect, it, vi } from "vitest"

const { data, mutation } = vi.hoisted(() => ({
  data: vi.fn(),
  mutation: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))
vi.mock("../../../../hooks/api/partner-providers", () => ({
  usePartnerProviders: () => ({ data: data(), isPending: false }),
  useSavePartnerProvider: mutation,
  useDeletePartnerProvider: mutation,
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

import { AiAccountForm, AiUsageNote } from "./ai-account-form"
import { keySchema } from "./account-form"

const provided = { enabled: false, limit_usd: 45, limit_reached: false, questions: 0, cost_usd: 0 }
const current = { id: "sp_ai", category: "ai", api_key_hint: "…cret", status: "active" } as any
const having = (over: any = {}) =>
  data.mockReturnValue({
    ai_assistant: {
      model: "claude-haiku-5-5",
      source: "standard",
      period: { start: "2026-12-17T00:00:00.000Z", end: "2027-01-17T00:00:00.000Z" },
      provided,
      own: null,
      ...over,
    },
  })
const note = () => renderToStaticMarkup(<AiUsageNote category="ai" />)
const form = (row?: any, hasOthers = false) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <AiAccountForm current={row} hasOthers={hasOthers} />
    </TooltipProvider>
  )

describe("the assistant's one line", () => {
  it("standard model", () => {
    having()
    expect(note()).toContain("standard model")
  })
  it("Claude from JYT, with the limit", () => {
    having({ source: "jyt", provided: { ...provided, enabled: true, questions: 37, cost_usd: 1.2 } })
    expect(note()).toContain("37 questions this month, $1.20 of $45.00")
  })
  it("limit reached, until the day it renews", () => {
    having({ provided: { ...provided, enabled: true, limit_reached: true, questions: 900, cost_usd: 45 } })
    expect(note()).toMatch(/standard model answers until January 17/)
  })
  it("an own key that stopped working", () => {
    having({ source: "own", own: { provider: current, problem: "Claude did not accept the key.", questions: 4, cost_usd: 0.02 } })
    expect(note()).toContain("4 questions this month, $0.02")
    expect(note()).toContain("Claude did not accept the key.")
  })
  it("a server that does not send it yet: nothing", () => {
    data.mockReturnValue({ providers: [], categories: [] })
    expect(note()).toBe("")
  })
})

describe("the form", () => {
  it("is one empty key field, and nothing that changes JYT's side", () => {
    having({ source: "jyt", provided: { ...provided, enabled: true } })
    const html = form()
    expect(html.match(/<input/g)).toHaveLength(1)
    expect(html).toMatch(/<input[^>]*type="password"[^>]*/)
    expect(html).toContain("Your Claude API key")
    expect(html).not.toContain("Use this account from now on")
  })
  it("asks whether to switch only when there is one already", () => {
    having()
    expect(form(undefined, true)).toContain("Use this account from now on")
    expect(form(current, true)).not.toContain("Use this account from now on")
  })
  it("shows only the hint of a saved key", () => {
    having()
    const html = form(current)
    expect(html).toContain("Saved (…cret). Paste a new one to replace it.")
    expect(html).toMatch(/type="password"[^>]*value=""/)
  })
})

it("adding needs a key; editing with an empty field keeps the saved one", () => {
  expect(keySchema(false).safeParse("  ").success).toBe(false)
  expect(keySchema(true).safeParse("  ")).toMatchObject({ success: true, data: "" })
  expect(keySchema(true).safeParse("short").success).toBe(false)
  expect(keySchema(false).safeParse(" long_enough_key ")).toMatchObject({ data: "long_enough_key" })
})
