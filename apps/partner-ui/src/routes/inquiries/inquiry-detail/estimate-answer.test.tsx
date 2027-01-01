import i18next from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { MemoryRouter } from "react-router-dom"
import { beforeAll, describe, expect, it, vi } from "vitest"

import en from "../../../i18n/translations/en.json"

vi.mock("../../../hooks/api/partner-inquiries", () => ({
  useSubmitPartnerInquiry: () => ({ isPending: false }),
  useOfferOwnFabric: () => ({ isPending: false }),
  useWithdrawOwnFabric: () => ({ isPending: false }),
}))
vi.mock("../../../components/work-messages", () => ({ WorkMessages: () => null }))
vi.mock("../../../components/common/info-layer", () => ({ InfoLayer: () => null }))
vi.mock("../../../components/common/photo-strip", () => ({ PhotoStrip: () => null }))
vi.mock("../../../components/modals", () => {
  const Box = ({ children }: any) => <div>{children}</div>
  return { RouteFocusModal: Object.assign(Box, { Header: Box, Title: Box, Body: Box, Footer: Box, Close: Box }) }
})

import { EstimateAnswer } from "./estimate-answer"

const detail: any = {
  inquiry: {
    id: "q",
    title: "Shirt",
    status: "open",
    purpose: "sample",
    full_quantity: 40,
    facets: {
      technique: "stitching",
      quantity: 1,
      pick_one_fabric: true,
      materials: [{ option: 0, name: "Test cloth", metres_per_piece: 2, metres: 2 }],
    },
  },
  design: { name: "Shirt" },
  response: { id: "r", prefill: { unit_price: 900, unit: "piece", setup_fee: 50, currency_code: "inr", fits_quantity: true } },
}
const show = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <EstimateAnswer detail={detail} />
    </MemoryRouter>
  )

beforeAll(async () => {
  await i18next.use(initReactI18next).init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } })
})

describe("the maker's price form", () => {
  it("every number box takes a part of one, like 0.4 kg", () => {
    const boxes = show().match(/<input[^>]*type="number"[^>]*>/g) ?? []
    // 4 for the sample, 3 for the full order, 4 for the parcel, 1 for the fabric.
    expect(boxes).toHaveLength(12)
    for (const box of boxes) expect(box).toContain('step="any"')
  })

  it("writes rupees as the producer sees them", () => {
    const html = show()
    expect(html).toContain("₹900")
    expect(html).not.toContain("INR")
  })
})
