import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import * as backendTerms from "../../../../../backend/src/lib/seller-terms"
import { SUPPLY_TERMS_URL, SUPPLY_TERMS_VERSION } from "../../../routes/register/supply-terms-summary"

const seller = vi.fn()
const supply = vi.fn()
vi.mock("../../../hooks/api/partner-terms", () => ({
  usePartnerTerms: () => ({ data: seller() }),
  usePartnerSupplyTerms: () => ({ data: supply() }),
  useAcceptPartnerSupplyTerms: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))
vi.mock("@medusajs/ui", async (orig) => ({ ...(await orig<any>()), toast: { success: vi.fn(), error: vi.fn() } }))

import { SupplyTermsGate } from "./supply-terms-gate"

const status = (over: Record<string, any> = {}) => ({
  kind: "supply",
  applies: true,
  current_version: SUPPLY_TERMS_VERSION,
  url: SUPPLY_TERMS_URL,
  accepted_version: null,
  accepted_at: null,
  needs_acceptance: true,
  ...over,
})

describe("SupplyTermsGate (#2732)", () => {
  it("asks a partner JYT sends work to, with the summary and the link", () => {
    seller.mockReturnValue({ needs_acceptance: false })
    supply.mockReturnValue(status())
    const html = renderToStaticMarkup(<SupplyTermsGate />)
    expect(html).toContain("Our terms for making for JYT")
    expect(html).toContain("Within 15 days of the goods reaching us")
    expect(html).toContain(SUPPLY_TERMS_URL)
  })

  it("waits behind the seller terms gate, and is silent when nothing is owed", () => {
    seller.mockReturnValue({ needs_acceptance: true })
    supply.mockReturnValue(status())
    expect(renderToStaticMarkup(<SupplyTermsGate />)).toBe("")
    seller.mockReturnValue({ needs_acceptance: false })
    supply.mockReturnValue(status({ applies: false, needs_acceptance: false }))
    expect(renderToStaticMarkup(<SupplyTermsGate />)).toBe("")
    supply.mockReturnValue(null)
    expect(renderToStaticMarkup(<SupplyTermsGate />)).toBe("")
  })

  it("a newer server version asks for a reload instead of showing old text", () => {
    seller.mockReturnValue({ needs_acceptance: false })
    supply.mockReturnValue(status({ current_version: "2099-01-01" }))
    const html = renderToStaticMarkup(<SupplyTermsGate />)
    expect(html).toContain("Reload")
    expect(html).not.toContain("supply-terms-summary")
  })

  it("the summary describes the version and URL the server asks for", () => {
    expect(SUPPLY_TERMS_VERSION).toBe(backendTerms.SUPPLY_TERMS_VERSION)
    expect(SUPPLY_TERMS_URL).toBe(backendTerms.SUPPLY_TERMS_URL)
  })
})
