jest.mock("../dropship-supplier", () => ({
  ...jest.requireActual("../dropship-supplier"),
  loadSupplierShipments: jest.fn(),
}))
jest.mock("../dropship-maker-actions", () => ({
  ...jest.requireActual("../dropship-maker-actions"),
  acceptDropship: jest.fn(),
  bookDropshipLabel: jest.fn(),
  declineDropship: jest.fn(),
}))

import { loadSupplierShipments } from "../dropship-supplier"
import { bookDropshipLabel, declineDropship } from "../dropship-maker-actions"
import { parseWeightGrams } from "../dropship-whatsapp-actions"
import {
  CONFIRM_TTL_MS,
  handleDropshipConfirmText,
  handleDropshipIntent,
  parseConfirmText,
  PENDING_CONFIRM_KEY,
  pendingConfirm,
  resolveOrderRef,
  shipmentsForIntent,
  weightFromText,
} from "../dropship-whatsapp-ai"

const ship = (over: Partial<any> = {}): any => ({
  order_id: "order_01HAAAAAAAAAAAAAAAAAAA1043",
  display_id: 1043,
  created_at: "2026-12-27T00:00:00Z",
  seller_name: "Cici",
  ship_from: { location_id: "sloc_1", name: "Kantha workshop" },
  ship_to: {},
  items: [{ title: "Quilt", variant_title: null, quantity: 2, thumbnail: null }],
  status: "accepted",
  accepted_at: "2026-12-27T00:00:00Z",
  can_accept: false,
  can_book: true,
  blocked_reason: null,
  shipment: null,
  ...over,
})

describe("weightFromText — a weight anywhere in a message", () => {
  it.each([
    ["order 1043 ready, 900 g, ship it", 900],
    ["1043 pack ho gaya 1.2 kg courier bhej do", 1200],
    ["label for my last order 800gm", 800],
    ["1.2 kilo hai", 1200],
    ["2 kilos", 2000],
    ["750 grams", 750],
    ["900g", 900],
  ])("%s → %d g", (text, grams) => expect(weightFromText(text)).toBe(grams))
  it.each([["order 1043 ready"], ["accept 1043"], ["5 g"], ["60 kg"], [""]])("%s → null", (text) =>
    expect(weightFromText(text)).toBeNull()
  )
  it("a bare weight reply still reads kilo units", () => {
    expect(parseWeightGrams("1.2 kilo")).toBe(1200)
    expect(parseWeightGrams("900")).toBe(900)
  })
})

describe("resolveOrderRef — only this maker's own orders", () => {
  const a = ship()
  const b = ship({ order_id: "order_01HBBBBBBBBBBBBBBBBBBB2001", display_id: 2001 })
  it("exact number, with or without # / 'order'", () => {
    for (const r of ["1043", "#1043", "order 1043"]) expect(resolveOrderRef([a, b], r)).toEqual({ kind: "one", shipment: a })
  })
  it("an id suffix of 4+ characters", () => {
    expect(resolveOrderRef([a, b], "2001")).toEqual({ kind: "one", shipment: b })
    expect(resolveOrderRef([a, b], "bbb2001")).toEqual({ kind: "one", shipment: b })
  })
  it("'last order' with ONE eligible → that one; with TWO → ask, never guess", () => {
    expect(resolveOrderRef([a], "last")).toEqual({ kind: "one", shipment: a })
    expect(resolveOrderRef([a, b], "last").kind).toBe("many")
    expect(resolveOrderRef([a, b], null).kind).toBe("many")
    // Eligibility narrows "last": only one can still be booked.
    const booked = ship({ ...b, can_book: false, status: "label_booked" })
    expect(resolveOrderRef([a, booked], "last", (s) => s.can_book)).toEqual({ kind: "one", shipment: a })
  })
  it("another maker's order number is not on this list → none", () => {
    expect(resolveOrderRef([a], "9999").kind).toBe("none")
    expect(resolveOrderRef([], "1043").kind).toBe("none")
  })
})

describe("pending ask + typed confirm", () => {
  const now = Date.parse("2026-12-27T10:00:00Z")
  const p = { kind: "label", order_id: "order_x", display_id: 1043, carrier: "delhivery", weight_grams: 900 }
  it("live for 30 minutes, then gone", () => {
    const at = (ms: number) => ({ [PENDING_CONFIRM_KEY]: { ...p, asked_at: new Date(now - ms).toISOString() } })
    expect(pendingConfirm(at(CONFIRM_TTL_MS - 1000), now)).toBeTruthy()
    expect(pendingConfirm(at(CONFIRM_TTL_MS + 1000), now)).toBeNull()
    expect(pendingConfirm({ [PENDING_CONFIRM_KEY]: null }, now)).toBeNull()
    expect(pendingConfirm({}, now)).toBeNull()
  })
  it("YES must name the order; NO need not", () => {
    expect(parseConfirmText("YES 1043")).toEqual({ yes: true, ref: "1043" })
    expect(parseConfirmText("haan #1043")).toEqual({ yes: true, ref: "1043" })
    expect(parseConfirmText("yes")).toBeNull()
    expect(parseConfirmText("ok")).toBeNull()
    expect(parseConfirmText("no")).toEqual({ yes: false, ref: null })
    expect(parseConfirmText("nahi")).toEqual({ yes: false, ref: null })
    expect(parseConfirmText("1043 ready 900g")).toBeNull()
  })
})

describe("shipmentsForIntent — what the planner sees", () => {
  it("open orders only, no prices or buyer details", () => {
    const out = shipmentsForIntent([ship(), ship({ display_id: 5, status: "shipped" })])
    expect(out).toEqual([{ order_ref: "1043", items: "2 × Quilt", status: "accepted", has_label: false }])
  })
})

describe("handleDropshipIntent — books nothing on a model's reading", () => {
  const load = loadSupplierShipments as jest.Mock
  const book = bookDropshipLabel as jest.Mock
  const decline = declineDropship as jest.Mock
  let sent: any[]
  let meta: Record<string, any>
  const ctx = () => ({
    scope: { resolve: () => ({ graph: async () => ({ data: [] }) }) },
    wa: {
      sendTextMessage: async (_: string, t: string) => sent.push(["text", t]),
      sendInteractiveMessage: async (_: string, i: any) => sent.push(["interactive", i]),
    },
    phone: "919100000001",
    partnerId: "partner_maker",
    meta,
    saveMeta: async (m: any) => {
      meta = m
    },
  })
  beforeEach(() => {
    sent = []
    meta = {}
    load.mockReset()
    book.mockReset()
    decline.mockReset()
  })

  it("an order the maker does not have: 'not on your list', nothing booked, nothing asked", async () => {
    load.mockResolvedValue([])
    const out = await handleDropshipIntent(ctx(), { action: "ds_book_label", order_ref: "1043", weight_grams: 900, reason: null }, "1043 ready 900g ship it")
    expect(out).toBe("ds_not_found")
    expect(sent[0][1]).toMatch(/not on your list/)
    expect(book).not.toHaveBeenCalled()
    expect(meta[PENDING_CONFIRM_KEY]).toBeUndefined()
  })

  it("two eligible orders and 'my last order': asks which, offers both as buttons, books nothing", async () => {
    load.mockResolvedValue([ship(), ship({ order_id: "order_01HBBBB2001", display_id: 2001 })])
    const out = await handleDropshipIntent(ctx(), { action: "ds_book_label", order_ref: "last", weight_grams: 800, reason: null }, "label for my last order 800gm")
    expect(out).toBe("ds_which_order")
    expect(sent[0][1].action.buttons.map((b: any) => b.reply.title)).toEqual(["#1043", "#2001"])
    expect(book).not.toHaveBeenCalled()
  })

  it("decline with a reason is ASKED (Yes/No) — and 'no' drops it without declining", async () => {
    load.mockResolvedValue([ship({ status: "new", can_accept: true })])
    const out = await handleDropshipIntent(ctx(), { action: "ds_decline", order_ref: "1043", weight_grams: null, reason: "stock khatam" }, "1043 nahi bana sakte, stock khatam")
    expect(out).toBe("ds_decline_confirm_asked")
    expect(decline).not.toHaveBeenCalled()
    expect(meta[PENDING_CONFIRM_KEY]).toEqual(expect.objectContaining({ kind: "decline", reason: "stock khatam" }))
    expect(await handleDropshipConfirmText(ctx(), "no")).toBe("ds_confirm_no")
    expect(decline).not.toHaveBeenCalled()
    expect(pendingConfirm(meta)).toBeNull()
  })
})
