import i18next from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import en from "../../../../i18n/translations/en.json"

const price = vi.fn()
const bill = vi.fn()
vi.mock("../../../../hooks/api/partner-estimate-requests", () => ({ useFinishedDesignPrice: () => price() }))
vi.mock("../../../../hooks/api/partner-purchases", () => ({ usePurchaseBill: () => bill() }))
vi.mock("../../../../hooks/api/partner-task-templates", () => ({ usePartnerTaskTemplates: () => ({ data: undefined }) }))
vi.mock("../../../../components/work-orders/run-steps-picker", () => ({ RunStepsPicker: () => null }))
vi.mock("../../../../components/common/info-layer", () => ({ InfoLayer: ({ children }: any) => <aside>{children}</aside> }))
vi.mock("../../../../components/modals/stacked-modal-provider", () => ({ StackedModalProvider: ({ children }: any) => <>{children}</> }))
vi.mock("@medusajs/ui", async (orig) => {
  const Box = ({ children }: any) => <div>{children}</div>
  return { ...(await orig<any>()), FocusModal: Object.assign(Box, { Content: Box, Header: Box, Body: Box, Footer: Box, Title: Box, Description: Box }) }
})

import { BillContents } from "../../../../components/purchase-bill/bill-contents"
import { AcceptEstimateModal } from "./accept-estimate-modal"

const estimate: any = { response_id: "r1", maker: { id: "mk", name: "Neemstitch" }, total: 8000, quantity: 40, currency_code: "inr", lead_time_days: 12 }
const fabric = [
  { key: "a", kind: "jyt_material", state: "unpaid", title: "Mulmul", seller: { id: null, name: "JYT" }, amount: 5775, material_ids: ["m1"], purchase_ids: [], for_this_design: true },
  { key: "b", kind: "purchase", state: "unpaid", title: "Silk", seller: { id: "l", name: "Loomhouse" }, amount: 4800, material_ids: [], purchase_ids: ["o1"], for_this_design: true },
  { key: "c", kind: "purchase", state: "paid", title: "Lining", seller: { id: "l", name: "Loomhouse" }, amount: 1000, material_ids: [], purchase_ids: ["o2"], for_this_design: true },
]
const read = (over: any = {}) => ({
  isPending: false,
  isError: false,
  price: {
    currency_code: "inr",
    fabric_read: true,
    fabric,
    quotes: [{ response_id: "r1", request_id: "q", quantity: 40, making: 8000, first_stage: true, fabric: fabric.map((f) => ({ key: f.key, can_add: f.state === "unpaid", reason: f.state === "unpaid" ? null : "already paid" })) }],
    ...over,
  },
})
const show = (over: any = {}) =>
  renderToStaticMarkup(
    <AcceptEstimateModal designId="d" estimate={estimate} technique="stitching" laterStage={false} moreStages={false} isPending={false} onAccept={() => {}} onClose={() => {}} {...over} />
  )

beforeAll(async () => {
  await i18next.use(initReactI18next).init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } })
})
beforeEach(() => void price.mockReturnValue(read()))

describe("accepting an estimate with the design's fabric", () => {
  it("lists the fabric, ticks what can be added, and says one price, per piece, now and later", () => {
    const html = show()
    for (const t of ["Mulmul", "Silk", "Lining", "18,575", "14,575", "4,000", "Per finished piece, with fabric paid separately", "489.38"]) expect(html).toContain(t)
    const boxes = html.match(/<button[^>]*role="checkbox"[^>]*>/g) ?? []
    expect(boxes.map((b) => [/aria-checked="true"/.test(b), /disabled=""/.test(b)])).toEqual([[true, false], [true, false], [false, true]])
    expect(html).toContain("Accept and pay")
    expect(html).not.toMatch(/partner\.designs\./)
  })

  it("no fabric: the making alone, as before", () => {
    price.mockReturnValue(read({ fabric: [], quotes: [{ response_id: "r1", first_stage: true, fabric: [] }] }))
    const html = show()
    expect(html).not.toContain("Fabric to include")
    expect(html).toContain("8,000")
    expect(html).not.toContain("18,575")
  })

  it("a later stage says it has its own bill; fabric that cannot be read is said too", () => {
    expect(show({ laterStage: true })).toContain("This stage has its own bill, for the work only.")
    expect(show({ laterStage: true })).not.toContain("Mulmul")
    expect(show({ moreStages: true })).toContain("Your later stages each have their own bill.")
    price.mockReturnValue(read({ fabric_read: false, fabric: [], quotes: [] }))
    expect(show()).toContain("You can still accept the making alone")
  })

  it("while the price is read nothing can be accepted", () => {
    price.mockReturnValue({ isPending: true, isError: false, price: undefined })
    expect(show()).toMatch(/<button[^>]*disabled=""[^>]*>Accept</)
  })
})

describe("what is on the bill", () => {
  it("making, JYT fabric and bought fabric, with where each goes, then now and later", () => {
    bill.mockReturnValue({
      isPending: false,
      bill: {
        id: "b", currency_code: "inr", total: 18575, owed_total: 18575, paid: 0, credits: 0, waived: 0, balance_on_hold: false,
        due_now: { kind: "deposit", amount: 14575 },
        jobs: [{ id: "j", quantity: 40, amount: 8000, maker: { id: "mk", name: "Neemstitch" } }],
        materials: [{ id: "m1", title: "Mulmul", amount: 5775, freight_amount: null, maker: { id: "mk", name: "Neemstitch" } }],
        orders: [{ id: "o1", title: "Silk", total_price: 4800, supplier: { id: "l", name: "Loomhouse" }, deliver_to: { id: "mk", name: "Neemstitch" } }],
      },
    })
    const html = renderToStaticMarkup(<BillContents billId="b" />)
    for (const t of ["Making 40 pieces", "Mulmul", "from JYT, sent to Neemstitch", "from Loomhouse, sent to Neemstitch", "18,575", "14,575", "After you check the work", "4,000"]) expect(html).toContain(t)
  })
})
