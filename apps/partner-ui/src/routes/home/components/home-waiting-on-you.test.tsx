import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const asks = vi.fn()
vi.mock("../../../hooks/api/partner-asks", () => ({ usePartnerAsks: () => asks() }))
vi.mock("react-i18next", async (orig) => {
  const t = (key: string, def?: any, opts?: Record<string, any>) => {
    const text = typeof def === "string" ? def : key
    const vars = typeof def === "object" ? def : opts
    return text.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(vars?.[k] ?? ""))
  }
  return { ...(await orig<any>()), useTranslation: () => ({ t, i18n: { language: "en" } }) }
})

import { askWhen, HomeWaitingOnYou } from "./home-waiting-on-you"

const row = (i: number, over: Record<string, any> = {}) => ({
  id: `task:t${i}`,
  kind: "task",
  title: `Thing ${i}`,
  line: `Line ${i}`,
  priority: "normal",
  since: null,
  due_at: null,
  age_days: i,
  resource_type: "task",
  resource_id: `t${i}`,
  related: {},
  web_path: `/tasks/t${i}`,
  app: { screen: "task", id: `t${i}` },
  ...over,
})

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <TooltipProvider>
        <HomeWaitingOnYou />
      </TooltipProvider>
    </MemoryRouter>
  )

const t = (_k: string, def: string, opts?: Record<string, unknown>) =>
  def.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(opts?.[k] ?? ""))

describe("Home → Waiting on you", () => {
  it("shows at most five rows, in plain words, with See all for the rest", () => {
    asks.mockReturnValue({ isPending: false, isError: false, data: { asks: [1, 2, 3, 4, 5, 6, 7].map((i) => row(i)), count: 7, partial: [] } })
    const html = render()
    expect(html).toContain("Waiting on you")
    expect(html).toContain("7 things need you")
    expect(html.match(/data-testid="waiting-on-you-row"/g)?.length).toBe(5)
    expect(html).toContain("Thing 5")
    expect(html).not.toContain("Thing 6")
    expect(html).toContain('data-testid="waiting-on-you-all"')
    // No internal ids or kinds on screen.
    expect(html).not.toContain("task:t1")
    expect(html).not.toContain(">task<")
  })

  it("no See all when everything fits", () => {
    asks.mockReturnValue({ isPending: false, isError: false, data: { asks: [row(1)], count: 1, partial: [] } })
    const html = render()
    expect(html).toContain("1 thing needs you")
    expect(html).not.toContain('data-testid="waiting-on-you-all"')
  })

  it("an empty list says so plainly", () => {
    asks.mockReturnValue({ isPending: false, isError: false, data: { asks: [], count: 0, partial: [] } })
    const html = render()
    expect(html).toContain('data-testid="waiting-on-you-empty"')
    expect(html).toContain("Nothing is waiting on you")
  })

  it("says when the list may be short", () => {
    asks.mockReturnValue({ isPending: false, isError: false, data: { asks: [row(1)], count: 1, partial: ["bill_to_pay"] } })
    expect(render()).toContain("Some items could not be loaded just now")
  })

  it("shows a skeleton on first load, and stays out of the way on error", () => {
    asks.mockReturnValue({ isPending: true, isError: false, data: undefined })
    expect(render()).toContain('aria-busy="true"')
    asks.mockReturnValue({ isPending: false, isError: true, data: undefined })
    expect(render()).toBe("")
  })

  it("askWhen: overdue, due date, today, days", () => {
    const now = new Date("2026-12-28T12:00:00Z")
    expect(askWhen({ due_at: "2026-12-27T00:00:00Z", age_days: 3 }, t, now)).toBe("Overdue")
    expect(askWhen({ due_at: "2027-01-05T00:00:00Z", age_days: 3 }, t, now)).toMatch(/^Due /)
    expect(askWhen({ due_at: null, age_days: 0 }, t, now)).toBe("Today")
    expect(askWhen({ due_at: null, age_days: 1 }, t, now)).toBe("1 day")
    expect(askWhen({ due_at: null, age_days: 4 }, t, now)).toBe("4 days")
    expect(askWhen({ due_at: null, age_days: null }, t, now)).toBeNull()
  })
})
