import { assertMayChoose, choiceAlertDays, planCreditOnBill, selectUnchosenLossesDue } from "../transit-loss-choice"
import { parseChooseBody } from "../transit-loss-remedy"

describe("transit-loss choice (founder 2026-12-28)", () => {
  const row = { id: "tloss_1", producer_partner_id: "prod_1", producer_choice: null, amount: 800, pieces_lost: 1 }

  it("only the producer, or staff, may choose; someone else's loss reads as missing", () => {
    expect(() => assertMayChoose(row, "prod_1")).not.toThrow()
    expect(() => assertMayChoose(row, null)).not.toThrow()
    expect(() => assertMayChoose(row, "maker_1")).toThrow(/not found/)
    expect(() => assertMayChoose(null, null)).toThrow(/not found/)
  })

  it("refuses a second choice, a loss with no producer, and a loss worth nothing", () => {
    expect(() => assertMayChoose({ ...row, producer_choice: "credit" }, "prod_1")).toThrow(/already been settled/)
    expect(() => assertMayChoose({ ...row, producer_partner_id: null }, null)).toThrow(/No producer/)
    expect(() => assertMayChoose({ ...row, amount: 0 }, null)).toThrow(/no value/)
  })

  it("spreads credit over a bill oldest loss first, never above what the bill owes", () => {
    expect(planCreditOnBill(1600, [{ id: "a", remaining: 800 }])).toEqual([{ transit_loss_id: "a", amount: 800 }])
    expect(planCreditOnBill(1000, [{ id: "a", remaining: 800 }, { id: "b", remaining: 800 }])).toEqual([
      { transit_loss_id: "a", amount: 800 },
      { transit_loss_id: "b", amount: 200 },
    ])
    expect(planCreditOnBill(500, [{ id: "a", remaining: 0 }, { id: "b", remaining: 800 }])).toEqual([{ transit_loss_id: "b", amount: 500 }])
    expect(planCreditOnBill(0, [{ id: "a", remaining: 800 }])).toEqual([])
  })

  it("flags a loss to staff only after the delay, once, and only while unchosen", () => {
    const now = new Date("2026-12-28T00:00:00Z")
    const old = new Date("2026-12-10T00:00:00Z")
    const fresh = new Date("2026-12-20T00:00:00Z")
    const rows = [
      { id: "1", producer_partner_id: "p", producer_choice: null, choice_reminded_at: null, created_at: old },
      { id: "2", producer_partner_id: "p", producer_choice: null, choice_reminded_at: null, created_at: fresh },
      { id: "3", producer_partner_id: "p", producer_choice: "credit", choice_reminded_at: null, created_at: old },
      { id: "4", producer_partner_id: "p", producer_choice: null, choice_reminded_at: old, created_at: old },
      { id: "5", producer_partner_id: null, producer_choice: null, choice_reminded_at: null, created_at: old },
    ]
    expect(selectUnchosenLossesDue(rows, now, 14).map((r) => r.id)).toEqual(["1"])
    expect(choiceAlertDays({})).toBe(14)
    expect(choiceAlertDays({ TRANSIT_LOSS_CHOICE_ALERT_DAYS: "10" })).toBe(10)
    expect(choiceAlertDays({ TRANSIT_LOSS_CHOICE_ALERT_DAYS: "x" })).toBe(14)
  })

  it("the choose body: credit or replacement, a maker only with a replacement", () => {
    expect(parseChooseBody({ choice: "credit" })).toEqual({ choice: "credit" })
    expect(parseChooseBody({ choice: "replacement", maker_partner_id: "m" })).toEqual({ choice: "replacement", maker_partner_id: "m" })
    expect(() => parseChooseBody({ choice: "refund" })).toThrow()
    expect(() => parseChooseBody({})).toThrow()
    expect(() => parseChooseBody({ choice: "credit", maker_partner_id: "m" })).toThrow(/replacement only/)
  })
})
