import { renderToStaticMarkup } from "react-dom/server"
import { TooltipProvider } from "@medusajs/ui"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

const seller = vi.fn()
const supply = vi.fn()
vi.mock("../../../hooks/api/partner-terms", () => ({
  usePartnerTerms: () => ({ data: seller(), isPending: false }),
  usePartnerSupplyTerms: () => ({ data: supply() }),
  useAcceptPartnerTerms: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useAcceptPartnerSupplyTerms: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))
vi.mock("../../../components/layout/pages", () => ({
  SingleColumnPage: ({ children }: any) => <div>{children}</div>,
}))
vi.mock("@medusajs/ui", async (orig) => ({ ...(await orig<any>()), toast: { success: vi.fn(), error: vi.fn() } }))
// No i18n instance in unit tests: render each string's English default.
vi.mock("react-i18next", async (orig) => {
  const t = (key: string, def?: any, opts?: Record<string, any>) => {
    const text = typeof def === "string" ? def : key
    const vars = typeof def === "object" ? def : opts
    return text.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(vars?.[k] ?? ""))
  }
  return { ...(await orig<any>()), useTranslation: () => ({ t, i18n: { language: "en" } }) }
})

import { SELLER_TERMS_VERSION } from "../../register/seller-terms-summary"
import { SUPPLY_TERMS_VERSION } from "../../register/supply-terms-summary"
import { SettingsTerms } from "./terms"

const st = (version: string, over: Record<string, any> = {}) => ({
  current_version: version,
  url: "https://www.jaalyantra.com/x",
  accepted_version: null,
  accepted_at: null,
  needs_acceptance: true,
  ...over,
})

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <TooltipProvider>
        <SettingsTerms />
      </TooltipProvider>
    </MemoryRouter>
  )

describe("Settings → Terms (#2732, table #2945)", () => {
  it("lists both documents in a table and opens the one still to accept", () => {
    seller.mockReturnValue(
      st(SELLER_TERMS_VERSION, { accepted_version: SELLER_TERMS_VERSION, accepted_at: "2026-12-08T00:00:00Z", needs_acceptance: false })
    )
    supply.mockReturnValue({ ...st(SUPPLY_TERMS_VERSION), kind: "supply", applies: true })
    const html = render()
    // Table header + one row per document.
    expect(html).toContain("<table")
    for (const col of ["Document", "Version", "Status", "Accepted on"]) expect(html).toContain(col)
    expect(html).toContain("Seller and maker terms")
    expect(html).toContain("Making and supplying for JYT")
    expect(html).toContain(SELLER_TERMS_VERSION)
    expect(html).toContain("8 December 2026")
    expect(html).toContain("Accepted")
    expect(html).toContain("To accept")
    // The supply terms are owed, so their summary and Accept box show below.
    expect(html).toContain('data-testid="terms-supply"')
    expect(html).toContain("Within 15 days of the goods reaching us")
    expect(html).toContain("I have read and accept the")
    expect(html).not.toContain('data-testid="terms-seller"')
  })

  it("shows the accepted seller terms' summary when nothing is owed", () => {
    seller.mockReturnValue(
      st(SELLER_TERMS_VERSION, { accepted_version: SELLER_TERMS_VERSION, accepted_at: "2026-12-08T00:00:00Z", needs_acceptance: false })
    )
    supply.mockReturnValue({ ...st(SUPPLY_TERMS_VERSION, { needs_acceptance: false }), kind: "supply", applies: false })
    const html = render()
    expect(html).toContain('data-testid="terms-seller"')
    expect(html).toContain(`You accepted version ${SELLER_TERMS_VERSION} on 8 December 2026`)
  })

  it("marks an older acceptance as a new version to accept, naming the old version", () => {
    seller.mockReturnValue(
      st(SELLER_TERMS_VERSION, { accepted_version: "2020-01", accepted_at: "2020-01-05T00:00:00Z", needs_acceptance: true })
    )
    supply.mockReturnValue(null)
    const html = render()
    expect(html).toContain("New version to accept")
    expect(html).toContain("(version 2020-01)")
  })

  it("hides the supply terms from a partner JYT sends no work to", () => {
    seller.mockReturnValue(st(SELLER_TERMS_VERSION))
    supply.mockReturnValue({ ...st(SUPPLY_TERMS_VERSION, { needs_acceptance: false }), kind: "supply", applies: false })
    const html = render()
    expect(html).toContain("Seller and maker terms")
    expect(html).not.toContain("Making and supplying for JYT")
  })
})
