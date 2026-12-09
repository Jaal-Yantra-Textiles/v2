import { renderToStaticMarkup } from "react-dom/server"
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

describe("Settings → Terms (#2732)", () => {
  it("shows the seller terms accepted, and the supply terms to accept for a partner JYT sends work to", () => {
    seller.mockReturnValue(
      st(SELLER_TERMS_VERSION, { accepted_version: SELLER_TERMS_VERSION, accepted_at: "2026-12-08T00:00:00Z", needs_acceptance: false })
    )
    supply.mockReturnValue({ ...st(SUPPLY_TERMS_VERSION), kind: "supply", applies: true })
    const html = renderToStaticMarkup(<SettingsTerms />)
    expect(html).toContain("Seller and maker terms")
    expect(html).toContain(`You accepted version ${SELLER_TERMS_VERSION} on 8 December 2026`)
    expect(html).toContain("Making and supplying for JYT")
    expect(html).toContain("Within 15 days of the goods reaching us")
    expect(html).toContain("To accept")
  })

  it("hides the supply terms from a partner JYT sends no work to", () => {
    seller.mockReturnValue(st(SELLER_TERMS_VERSION))
    supply.mockReturnValue({ ...st(SUPPLY_TERMS_VERSION, { needs_acceptance: false }), kind: "supply", applies: false })
    const html = renderToStaticMarkup(<SettingsTerms />)
    expect(html).toContain("Seller and maker terms")
    expect(html).not.toContain("Making and supplying for JYT")
  })
})
