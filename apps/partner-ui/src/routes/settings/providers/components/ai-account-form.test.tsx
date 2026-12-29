import { renderToStaticMarkup } from "react-dom/server"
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
vi.mock("../../../../components/modals", () => {
  const Part = ({ children }: any) => <div>{children}</div>
  return {
    StackedDrawer: Object.assign(Part, {
      Header: Part, Title: Part, Description: Part, Body: Part, Trigger: Part, Content: () => null,
    }),
  }
})
vi.mock("@medusajs/ui", async (orig) => {
  const Part = ({ children }: any) => <div>{children}</div>
  return { ...(await orig<any>()), usePrompt: () => vi.fn(), Drawer: { Body: Part, Footer: Part } }
})
vi.mock("react-i18next", async (orig) => {
  const t = (key: string, def?: any, opts?: Record<string, any>) =>
    (typeof def === "string" ? def : key).replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(opts?.[k] ?? ""))
  return { ...(await orig<any>()), useTranslation: () => ({ t, i18n: { language: "en" } }) }
})

import { AiAccountForm, AiUsageNote } from "./ai-account-form"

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
const form = (row?: any) => renderToStaticMarkup(<AiAccountForm current={row} onDone={vi.fn()} />)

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
    expect(html).toMatch(/id="provider-claude-key"[^>]*value=""/)
    expect(html).toContain("Use my key")
    expect(html).not.toContain("Remove my key")
  })
  it("shows only the hint of a saved key", () => {
    having()
    const html = form(current)
    expect(html).toContain("Saved (…cret). Paste a new key to replace it.")
    expect(html).toContain("Replace key")
    expect(html).toContain("Remove my key")
  })
})
