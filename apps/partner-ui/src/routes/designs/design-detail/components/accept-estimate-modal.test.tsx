import i18next from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { initReactI18next } from "react-i18next"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import en from "../../../../i18n/translations/en.json"

const price = vi.fn()
const bill = vi.fn()
const courier = vi.fn()
vi.mock("../../../../hooks/api/partner-estimate-requests", () => ({ useFinishedDesignPrice: () => price(), useCourierTerms: () => courier() }))
vi.mock("../../../../hooks/api/partner-jyt-materials", () => ({ useDesignJytMaterials: () => ({ freight: { producer_share: 1, text: "You pay the courier to the maker." }, isLoading: false }) }))
const inspection = vi.fn()
vi.mock("../../../../hooks/api/partner-inspection", () => ({ useRequestInspection: () => inspection(), useSetInspection: () => ({ isPending: false, mutate: vi.fn() }) }))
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
    <AcceptEstimateModal designId="d" request={{ id: "q" } as any} estimate={estimate} technique="stitching" laterStage={false} moreStages={false} isPending={false} onAccept={() => {}} onClose={() => {}} {...over} />
  )

beforeAll(async () => {
  await i18next.use(initReactI18next).init({ lng: "en", resources: { en: { translation: en } }, interpolation: { escapeValue: false } })
})
beforeEach(() => {
  price.mockReturnValue(read())
  courier.mockReturnValue({ courier: null, isPending: false })
  inspection.mockReturnValue({ isPending: false, inspection: undefined })
})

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
    expect(html).not.toContain("half of everything else")
    expect(html).not.toContain("18,575")
  })

  it("a later stage says it has its own bill; fabric that cannot be read is said too", () => {
    expect(show({ laterStage: true })).toContain("This stage has its own bill, for the work only.")
    expect(show({ laterStage: true })).not.toContain("Mulmul")
    expect(show({ moreStages: true })).toContain("Your later stages each have their own bill.")
    price.mockReturnValue(read({ fabric_read: false, fabric: [], quotes: [] }))
    expect(show()).toContain("You can still accept the making alone")
  })

  it("the courier: who pays and about what, on the screen before it can be accepted", () => {
    courier.mockReturnValue({ courier: null, isPending: true })
    expect(show()).toMatch(/<button[^>]*disabled=""[^>]*>Accept</)
    courier.mockReturnValue({ isPending: false, courier: { who_pays: "producer", amount: 178, days: null, text: "Courier about ₹178. You pay what it really costs.", own_courier_text: "You settle that between you." } })
    const html = show()
    for (const t of ["Courier about ₹178.", "You settle that between you.", "Accept and pay"]) expect(html).toContain(t)
    // Not in the sum: it is not known until the parcel is booked.
    expect(html).toContain("18,575")
  })

  it("while the price is read nothing can be accepted", () => {
    price.mockReturnValue({ isPending: true, isError: false, price: undefined })
    expect(show()).toMatch(/<button[^>]*disabled=""[^>]*>Accept</)
  })
})

describe("JYT's inspection on the accept window", () => {
  const quote = { response_id: "r1", price: { fee: 1060, gst: 53, rounding: 0, amount: 1113 }, why: null }
  const has = (over: any = {}) => inspection.mockReturnValue({ isPending: false, inspection: { wanted: false, can_change: true, blocked: null, sent_to: { name: "JYT", city: "Testpur" }, quotes: [quote], ...over } })

  it("off: the switch and its amount show, and nothing is added", () => {
    has()
    const html = show()
    for (const t of ["JYT inspects the pieces", "1,113", "18,575"]) expect(html).toContain(t)
    expect(html).not.toContain("Testpur")
    expect(html).toMatch(/role="switch"[^>]*aria-checked="false"|aria-checked="false"[^>]*role="switch"/)
  })

  it("on: its own line, and the total, the deposit and the rest hold it", () => {
    has({ wanted: true })
    const html = show()
    // 8,000 + 1,113 + 10,575 of fabric; half of 9,113 waits for the check.
    for (const t of ["JYT inspection", "19,688", "15,132", "4,556", "half of the making and the inspection", "parcel goes to JYT in Testpur"]) expect(html).toContain(t)
  })

  it("on, with no amount yet: the reason is said and it cannot be accepted", () => {
    has({ wanted: true, quotes: [{ response_id: "r1", price: null, why: "There is no price for Slub now." }] })
    const html = show()
    expect(html).toContain("There is no price for Slub now.")
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Accept and pay/)
  })

  it("its line stands on the bill", () => {
    bill.mockReturnValue({ isPending: false, bill: { currency_code: "inr", jobs: [{ id: "j", quantity: 10, amount: 8000, maker: { name: "Test Tailor" }, inspection: { price: { amount: 1113 } } }], materials: [], orders: [], credits: 0, owed_total: 9113, paid: 0, due_now: null } })
    const html = renderToStaticMarkup(<BillContents billId="b" />)
    for (const t of ["JYT inspection", "GST included", "1,113", "9,113"]) expect(html).toContain(t)
  })
})

describe("accepting a sample in one of several fabrics", () => {
  const rule = { maker_bps: 1000, jyt_bps: 1000, pattern_fee: 1000 }
  const option = (id: string, name: string, cost: number, amount: number, total: number, jobAmount: number, extra: number) => ({
    inventory_item_id: id, name, picked: false, rule, fabric_not_priced: [], pattern_made_before: false, total,
    fabric: [{ inventory_item_id: id, name, metres_used: 2, metres_billed: 2, price_per_metre: cost / 2, cost, fee: cost / 10, gst: 0, amount, taken: false, line_id: null, location_id: "l", earmark_id: null, at_maker: false }],
    job: { making_amount: 400, maker_extra_amount: extra, pattern_amount: 1000, maker_amount: 1400 + extra, jyt_fee_amount: 40, jyt_fee_gst_amount: 2, rounding: 0, amount: jobAmount },
  })
  const options = [option("i1", "Plain cloth", 1200, 1320, 2922, 1602, 160), option("i2", "Slub", 1400, 1540, 3162, 1622, 180)]
  const sample = { ...estimate, state: "firm", quantity: 1, total: 400, sample_price: { rule, fabric: [], fabric_not_priced: [], pattern_made_before: false, job: null, total: null, options } }
  const request = (picked_id: string | null) => ({
    id: "q",
    fabric: [{ inventory_item_id: "i1", asked: { state: "in_stock" } }, { inventory_item_id: "i2", asked: { state: "woven_to_order" } }],
    fabric_pick: { picked_id, can_change: true, options: options.map((o) => ({ inventory_item_id: o.inventory_item_id, name: o.name, photo: null, metres_per_piece: 2 })) },
  })
  beforeEach(() => void price.mockReturnValue(read({ fabric: [], quotes: [] })))

  it("shows a total for each, and nothing can be accepted before one is picked", () => {
    const html = show({ estimate: sample, request: request(null) })
    for (const t of ["Plain cloth", "Slub", "2,922", "3,162", "Woven to order"]) expect(html).toContain(t)
    // Never one sum for both.
    expect(html).not.toContain("6,084")
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Pick a fabric first</)
    expect(html).not.toContain("Pay a deposit")
  })

  it("with a pick: that fabric and the work, half of the work later", () => {
    const html = show({ estimate: sample, request: request("i1") })
    expect(html).toContain("Accept and pay ₹2,121.00")
    expect(html).toContain("now: the fabric and half of everything else.")
    expect(html).toContain("For the fabric, handling the money, and help if something goes wrong.")
    expect(html).not.toMatch(/partner\.designs\./)
  })

  it("fabric that is not in stock can be accepted, and says how long it waits", () => {
    const waits = (days: number | null) => ({
      ...sample,
      sample_price: { ...options[0], options: null, fabric: [], total: null, fabric_not_priced: ["Plain cloth"], fabric_waiting: [{ inventory_item_id: "i1", name: "Plain cloth", metres_needed: 2, metres_ready: 0, price_per_metre: 600, cost: 1800, wait_days: days }] },
    })
    const plain = { ...request(null), fabric_pick: null }
    const html = show({ estimate: waits(25), request: plain })
    for (const t of ["Plain cloth: 2 m at ₹600.00 a metre, not in stock", "Ready in about 25 days", "Not known yet"]) expect(html).toContain(t)
    expect(html).not.toContain("No JYT price yet")
    expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*>Accept/)
    expect(show({ estimate: waits(null), request: plain })).toContain("JYT will tell you when it is ready")
  })

  it("already accepted: only another fabric can be sent", () => {
    expect(show({ estimate: { ...sample, state: "accepted" }, request: request("i1") })).toMatch(/<button[^>]*disabled=""[^>]*>Pick another fabric</)
  })
})

describe("what is on the bill", () => {
  it("the courier is one line, and only when there is one", () => {
    const base = { id: "b", currency_code: "inr", total: 4920, owed_total: 4920, paid: 0, credits: 0, due_now: null, jobs: [{ id: "j", quantity: 6, amount: 4800, maker: { id: "mk", name: "Neemstitch" } }], materials: [], orders: [] }
    const html = (courier_total?: number) => {
      bill.mockReturnValue({ isPending: false, bill: { ...base, courier_total } })
      return renderToStaticMarkup(<BillContents billId="b" />)
    }
    expect(html(120).match(/At what it cost, with no JYT fee/g)).toHaveLength(1)
    expect(html(120)).toContain("₹120")
    for (const none of [0, undefined]) expect(html(none)).not.toContain("Courier")
  })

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

describe("a maker's own fabric", () => {
  // Invented: 40 pieces, 1.7 m each at 250 a metre, 5% GST.
  const own: any = {
    offer_id: "o1", name: "Test twill", photo_urls: ["https://x.test/a.jpg"], price_per_metre: 250, metres_per_piece: 1.7, metres: 68,
    metres_available: 90, instead_of: "Mulmul", cost: 17000, fee: 0, gst: 850, amount: 17850, job_amount: 25850, sample_price: null,
    total: 25850, required: false, blocked: null, replaced_line_ids: ["m1"],
  }
  const withOwn = (over: any = {}) => show({ estimate: { ...estimate, maker_fabric: { ...own, ...over } } })

  it("is a choice beside the fabric asked for, which stays the price until it is chosen", () => {
    const html = withOwn()
    for (const t of ["Test twill", "68 m at", "They have 90 m", "The fabric on your request", "25,850", "18,575"]) expect(html).toContain(t)
    expect(html).not.toMatch(/partner\.designs\./)
  })

  it("after a sample made in it: no choice, its own total, and the fabric it replaced is off the bill", () => {
    const html = withOwn({ required: true })
    expect(html).not.toContain("The fabric on your request")
    expect(html).not.toContain("Mulmul")
    // 25,850 and the silk of 4,800 that is ticked.
    for (const t of ["17,850", "8,000", "30,650"]) expect(html).toContain(t)
  })

  it("cannot be accepted when the maker has too little of it", () => {
    const html = withOwn({ required: true, blocked: "The maker has 60 m of Test twill, and 68 m are needed" })
    expect(html).toContain("60 m of Test twill")
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Accept</)
  })
})
