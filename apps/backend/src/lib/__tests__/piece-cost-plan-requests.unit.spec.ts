import { latestPieces, planMakersFrom } from "../read-piece-cost-plan"

/** Which answers may stand in a cost plan. Invented figures. */
const now = new Date("2026-12-31T00:00:00Z")
const answer = (id: string, over: any = {}) => ({ response_id: id, maker: { id, name: id }, state: "firm", unit: "piece", unit_price: 300, setup_fee: 0, quantity: 60, currency_code: "inr", ...over })
const request = (id: string, over: any = {}) => ({ id, purpose: "production", facets: { technique: "stitching", quantity: 60 }, created_at: "2026-12-01", estimates: [answer(`${id}_a`)], ...over })
const kinds = (...rs: any[]) => planMakersFrom(rs, now).map((m) => [m.response_id, m.kind, m.unit_price])

describe("what a request puts in the plan", () => {
  it("firm and accepted answers; nothing expired, declined, cancelled or priced by another unit", () => {
    expect(kinds(request("r"))).toEqual([["r_a", "firm", 300]])
    for (const over of [{ state: "expired" }, { state: "declined" }, { state: "turned_down" }, { unit_price: null }, { unit: "meter" }]) {
      expect(kinds(request("r", { estimates: [answer("x", over)] }))).toEqual([])
    }
    expect(kinds(request("r", { cancelled_at: "2026-12-02" }))).toEqual([])
  })
  it("a rate card only when it fits these pieces and is per piece", () => {
    const card = { unit_price: 250, setup_fee: 0, currency_code: "inr", fits_quantity: true, total: 15000, lead_days: 9 }
    const waiting = (c: any) => kinds(request("r", { estimates: [answer("x", { state: "awaiting", unit_price: null, from_rate_card: c })] }))
    expect(waiting(card)).toEqual([["x", "estimate", 250]])
    expect(waiting({ ...card, fits_quantity: false })).toEqual([])
    expect(waiting({ ...card, total: null })).toEqual([])
    expect(waiting(null)).toEqual([])
  })
  it("a sample's own price is never the full order's: only the price given beside it, while it holds", () => {
    const sample = (full: any, over: any = {}) =>
      request("s", { purpose: "sample", full_quantity: 80, estimates: [answer("x", { unit_price: 2000, quantity: 1, full_order: full })], ...over })
    expect(kinds(sample({ unit_price: 400, quantity: 80, firm_until: "2027-01-10" }))).toEqual([["x", "firm", 400]])
    expect(kinds(sample({ unit_price: 400, quantity: 80, firm_until: "2026-12-30" }))).toEqual([])
    expect(kinds(sample(null))).toEqual([])
    expect(kinds(sample({ unit_price: 400, quantity: 80, firm_until: "2027-01-10" }, { sample: { full_request_id: "r" } }))).toEqual([])
    expect(kinds(sample({ unit_price: 400, quantity: 80, firm_until: "2027-01-10" }, { sample: { decision: { decision: "stop" } } }))).toEqual([])
    expect(latestPieces([sample(null)])).toBe(80)
  })
  it("asked twice is one job; twice in one chain is two", () => {
    const slots = (...rs: any[]) => new Set(planMakersFrom(rs, now).map((m) => m.slot)).size
    expect(slots(request("a"), request("b"))).toBe(1)
    expect(slots(request("a"), request("b", { after_request_id: "a" }))).toBe(2)
    expect(slots(request("a", { after_request_id: "b" }), request("b", { after_request_id: "a" }))).toBeGreaterThan(0)
  })
  it("starts from the job given, else the newest request that stands", () => {
    const older = request("a", { facets: { technique: "stitching", quantity: 40 }, created_at: "2026-11-01", estimates: [answer("x", { accepted_at: "2026-11-02" })] })
    expect(latestPieces([request("b")])).toBe(60)
    expect(latestPieces([request("b"), older])).toBe(40)
    expect(latestPieces([request("b", { cancelled_at: "x" })])).toBeNull()
  })
})
