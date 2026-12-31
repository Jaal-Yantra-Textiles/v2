import i18next from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { MemoryRouter } from "react-router-dom"
import { beforeAll, describe, expect, it, vi } from "vitest"

import en from "../../i18n/translations/en.json"

vi.mock("../../hooks/api/partner-jyt-materials", async (orig) => ({
  ...(await orig<any>()),
  useAttachJytMaterial: () => ({ isPending: false }),
  useDesignJytMaterials: () => ({ freight: null, isLoading: false }),
}))
vi.mock("../../hooks/api/partner-estimate-requests", () => ({ useDecideSample: () => ({}), useCancelEstimateRequest: () => ({}) }))

import { FullOrderLine } from "../../routes/designs/design-detail/components/sample-actions"
import { TakeJytMaterialForm } from "./take-jyt-material"

beforeAll(async () => {
  await i18next.use(initReactI18next).init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } })
})

const m: any = { id: "i1", title: "Plain cloth", unit: "Meter", unit_price: 100, photos: [], jyt: { available_quantity: 20, minimum_quantity: null, fee_bps: 1000, gst_bps: 500 } }
const take = (withSample: boolean, on_account: any = null) =>
  renderToStaticMarkup(
    <TakeJytMaterialForm m={m} terms={{ fee_bps: 1000, gst_bps: 500, hold_days: 5, on_account }} designId="d" defaultQuantity={4} withSample={withSample} onTaken={() => {}} onCancel={() => {}} />
  )

describe("taking JYT fabric", () => {
  it("for a sample: it is paid together with the sample", () => {
    const html = take(true)
    expect(html).toContain("You pay ₹462.00 for it together with the sample.")
    expect(html).toContain(">Take it<")
    expect(html).not.toMatch(/You pay now|Take it and pay|partner\.designs\./)
  })

  it("on its own bill, or on account: as before", () => {
    const own = take(false)
    expect(own).toContain("You pay now")
    expect(own).toContain(">Take it and pay<")
    const account = take(true, { enabled: true, unlimited: true, limit: null, outstanding: 0 })
    expect(account).toContain(">Take it on account<")
    expect(account).not.toContain("together with the sample")
  })
})

describe("the full order's price on a sample", () => {
  const line = (over: any) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <FullOrderLine estimate={{ full_order: { quantity: 40, unit_price: 450, total: 18000, currency_code: "inr", holds: true, firm_until: "2031-03-01T00:00:00Z", ...over } } as any} />
      </MemoryRouter>
    )

  it("says what an approval does to it, with the server's own number of days", () => {
    expect(line({ days_if_approved: 14 })).toContain("Approve the sample and the full-order price holds 14 more days.")
    expect(line({ days_if_approved: 9 })).toContain("holds 9 more days")
  })

  it("promises nothing when the approval gives fewer days, or an older server does not say", () => {
    for (const over of [{ days_if_approved: null }, {}, { days_if_approved: 14, holds: false }]) expect(line(over)).not.toContain("Approve the sample")
  })
})
